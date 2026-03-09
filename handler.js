const { WebSocketServer, WebSocket } = require('ws');
const { URL } = require('url');
const { verifyWsToken } = require('../middleware/auth');
const store = require('../store/sessionStore');
const config = require('../config');
const { transcribeAudio } = require('../services/transcription');
const { generateSuggestion } = require('../services/ai');
const { textToSpeech, estimateDurationMs } = require('../services/tts');
const { v4: uuidv4 } = require('uuid');

// ─────────────────────────────────────────────────────────────────────────────
// WebSocket Handler
//
// Manages all real-time communication between the two hosts.
// Each host maintains one persistent WebSocket connection throughout the session.
//
// Message flow:
//   Host browser  →  binary frames (raw audio)  →  server transcribes
//   Host browser  →  JSON { type: "request_suggestion" }  →  server generates AI audio
//   Server  →  JSON { type: "transcription_update" }  →  BOTH hosts
//   Server  →  JSON { type: "suggestion_incoming" }  →  ONLY requesting host
//   Server  →  binary frame (MP3 audio)  →  ONLY requesting host
// ─────────────────────────────────────────────────────────────────────────────

// Map<sessionId, Map<hostId, WebSocket>>
// Tracks which WebSocket belongs to which host in which session
const sessionClients = new Map();

// Map<sessionId+hostId, Buffer[]>
// Buffers incoming audio chunks until they're big enough to transcribe
const audioBuffers = new Map();

// Minimum audio buffer size before we attempt transcription (~3 seconds at 16kHz mono 16-bit)
const MIN_BUFFER_SIZE = 16000 * 2 * 3; // 96,000 bytes

// Cooldown tracker for suggestion requests — Map<sessionId+hostId, timestamp>
const lastSuggestionTime = new Map();
const SUGGESTION_COOLDOWN_MS = 10000;

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

function getHostSocket(sessionId, hostId) {
  const session = sessionClients.get(sessionId);
  return session ? session.get(hostId) : null;
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function sendBinary(ws, buffer) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(buffer, { binary: true });
  }
}

/**
 * Broadcast a JSON message to all hosts in a session.
 * Exposed to HTTP routes via app.locals.broadcastToSession.
 */
function broadcastToSession(sessionId, payload) {
  const clients = sessionClients.get(sessionId);
  if (!clients) return;
  for (const ws of clients.values()) {
    sendJson(ws, payload);
  }
}

/**
 * Send a JSON message (and optionally binary audio) to a specific host only.
 * CRITICAL: This is what ensures suggestion audio is private to one host.
 * Exposed to HTTP routes via app.locals.sendToHost.
 */
function sendToHost(sessionId, hostId, jsonPayload, binaryPayload = null) {
  const ws = getHostSocket(sessionId, hostId);
  if (!ws) {
    console.warn(`[WS] sendToHost: no socket found for ${hostId} in ${sessionId}`);
    return;
  }
  sendJson(ws, jsonPayload);
  if (binaryPayload) {
    sendBinary(ws, binaryPayload);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Audio buffer management
// ─────────────────────────────────────────────────────────────────────────────

function getBufferKey(sessionId, hostId) {
  return `${sessionId}::${hostId}`;
}

function appendAudioChunk(sessionId, hostId, chunk) {
  const key = getBufferKey(sessionId, hostId);
  const existing = audioBuffers.get(key) || [];
  existing.push(chunk);
  audioBuffers.set(key, existing);

  // Calculate total buffered bytes
  const totalBytes = existing.reduce((sum, b) => sum + b.length, 0);
  return totalBytes;
}

function flushAudioBuffer(sessionId, hostId) {
  const key = getBufferKey(sessionId, hostId);
  const chunks = audioBuffers.get(key) || [];
  audioBuffers.set(key, []);
  return chunks.length > 0 ? Buffer.concat(chunks) : null;
}

function clearAudioBuffer(sessionId, hostId) {
  const key = getBufferKey(sessionId, hostId);
  audioBuffers.delete(key);
}

// ─────────────────────────────────────────────────────────────────────────────
// Core pipeline: transcribe audio and broadcast result
// ─────────────────────────────────────────────────────────────────────────────

async function processAudioBuffer(sessionId, hostId) {
  const session = store.getSession(sessionId);
  if (!session) return;

  const audioBuffer = flushAudioBuffer(sessionId, hostId);
  if (!audioBuffer || audioBuffer.length === 0) return;

  const hostName = hostId === 'host_a' ? session.hostAName : session.hostBName;
  const language = session.language || 'en-US';

  try {
    const text = await transcribeAudio(audioBuffer, language);
    if (!text) return; // silent chunk — ignore

    const line = {
      lineId: `line_${uuidv4()}`,
      hostId,
      hostName,
      text,
      timestamp: new Date().toISOString(),
    };

    store.addTranscriptLine(sessionId, line);

    // Broadcast transcript update to BOTH hosts
    broadcastToSession(sessionId, {
      type: 'transcription_update',
      hostId,
      text,
      timestamp: line.timestamp,
    });

    console.log(`[WS] Transcript [${hostId}]: "${text}"`);
  } catch (err) {
    console.error(`[WS] Transcription failed for ${hostId}:`, err.message);

    // Notify the speaker their audio chunk failed (not both hosts)
    const ws = getHostSocket(sessionId, hostId);
    sendJson(ws, {
      type: 'error',
      code: 'TRANSCRIPTION_FAILED',
      message: 'Audio chunk could not be transcribed. Please try again.',
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Core pipeline: generate AI suggestion and deliver privately to requesting host
// ─────────────────────────────────────────────────────────────────────────────

async function handleSuggestionRequest(sessionId, hostId) {
  const session = store.getSession(sessionId);
  if (!session) return;

  const ws = getHostSocket(sessionId, hostId);
  if (!ws) return;

  // Enforce per-host cooldown
  const cooldownKey = `${sessionId}::${hostId}`;
  const lastTime = lastSuggestionTime.get(cooldownKey) || 0;
  const now = Date.now();

  if (now - lastTime < SUGGESTION_COOLDOWN_MS) {
    const waitSecs = Math.ceil((SUGGESTION_COOLDOWN_MS - (now - lastTime)) / 1000);
    sendJson(ws, {
      type: 'error',
      code: 'SUGGESTION_COOLDOWN',
      message: `Please wait ${waitSecs} more seconds before requesting another suggestion.`,
    });
    return;
  }

  lastSuggestionTime.set(cooldownKey, now);

  const hostName = hostId === 'host_a' ? session.hostAName : session.hostBName;
  const context = store.getContextString(sessionId, config.ai.contextLines);

  // Step 1: Flush any buffered audio first so context is up to date
  const pendingAudio = flushAudioBuffer(sessionId, hostId);
  if (pendingAudio && pendingAudio.length > 0) {
    try {
      const flushText = await transcribeAudio(pendingAudio, session.language);
      if (flushText) {
        store.addTranscriptLine(sessionId, {
          lineId: `line_${uuidv4()}`,
          hostId,
          hostName,
          text: flushText,
          timestamp: new Date().toISOString(),
        });
      }
    } catch (_) {
      // Non-fatal — proceed with existing context
    }
  }

  try {
    // Step 2: Generate AI text suggestion
    console.log(`[WS] Generating suggestion for ${hostId} in ${sessionId}`);
    const freshContext = store.getContextString(sessionId, config.ai.contextLines);
    const suggestionText = await generateSuggestion(freshContext, hostId, hostName);

    // Step 3: Convert to speech
    const audioBuffer = await textToSpeech(suggestionText);
    const durationMs = estimateDurationMs(audioBuffer);

    // Step 4: Send JSON header THEN binary audio — ONLY to the requesting host
    sendToHost(sessionId, hostId, {
      type: 'suggestion_incoming',
      durationMs,
      text: suggestionText,
    }, audioBuffer);

    console.log(`[WS] Suggestion delivered privately to ${hostId}: "${suggestionText}"`);
  } catch (err) {
    console.error(`[WS] Suggestion pipeline failed for ${hostId}:`, err.message);
    sendJson(ws, {
      type: 'error',
      code: 'SUGGESTION_FAILED',
      message: 'Could not generate a suggestion right now. Please try again.',
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Connection handler — called for every new WebSocket client
// ─────────────────────────────────────────────────────────────────────────────

function handleConnection(ws, req) {
  let sessionId, hostId, userId;

  // ── Parse and validate query parameters ────────────────────────────────────
  try {
    const urlObj = new URL(`ws://localhost${req.url}`);
    const token = urlObj.searchParams.get('token');
    sessionId = urlObj.searchParams.get('sessionId');
    hostId = urlObj.searchParams.get('hostId');

    if (!token || !sessionId || !hostId) {
      sendJson(ws, { type: 'error', code: 'WS_MISSING_PARAMS', message: 'token, sessionId, and hostId are required' });
      ws.close(1008, 'Missing parameters');
      return;
    }

    if (!['host_a', 'host_b'].includes(hostId)) {
      sendJson(ws, { type: 'error', code: 'WS_INVALID_HOST', message: 'hostId must be host_a or host_b' });
      ws.close(1008, 'Invalid hostId');
      return;
    }

    // Verify JWT
    const decoded = verifyWsToken(token);
    userId = decoded.userId;
  } catch (err) {
    sendJson(ws, { type: 'error', code: 'WS_AUTH_FAILED', message: 'Authentication failed' });
    ws.close(1008, 'Authentication failed');
    return;
  }

  // ── Validate session ────────────────────────────────────────────────────────
  const session = store.getSession(sessionId);
  if (!session) {
    sendJson(ws, { type: 'error', code: 'SESSION_NOT_FOUND', message: 'Session not found' });
    ws.close(1008, 'Session not found');
    return;
  }

  if (session.status === 'ended') {
    sendJson(ws, { type: 'session_ended', message: 'This session has already ended' });
    ws.close(1000, 'Session ended');
    return;
  }

  // ── Register this client ────────────────────────────────────────────────────
  if (!sessionClients.has(sessionId)) {
    sessionClients.set(sessionId, new Map());
  }

  const previousSocket = getHostSocket(sessionId, hostId);
  if (previousSocket && previousSocket !== ws) {
    // Close old stale connection gracefully
    previousSocket.close(1000, 'Replaced by new connection');
  }

  sessionClients.get(sessionId).set(hostId, ws);

  // Update session connection state
  const connectedField = hostId === 'host_a' ? 'hostAConnected' : 'hostBConnected';
  store.updateSession(sessionId, { [connectedField]: true });

  // Activate the session once both hosts are connected
  const updatedSession = store.getSession(sessionId);
  if (updatedSession.hostAConnected && updatedSession.hostBConnected && updatedSession.status === 'waiting') {
    store.updateSession(sessionId, { status: 'active', startedAt: new Date().toISOString() });
    console.log(`[WS] Session ${sessionId} is now ACTIVE — both hosts connected`);
  }

  // ── Confirm connection to this host ─────────────────────────────────────────
  sendJson(ws, {
    type: 'connection_confirmed',
    hostId,
    sessionId,
    message: 'Connected successfully',
  });

  console.log(`[WS] ${hostId} connected to session ${sessionId}`);

  // ── Set up keep-alive ping/pong ─────────────────────────────────────────────
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  // ── Message handler ─────────────────────────────────────────────────────────
  ws.on('message', async (data, isBinary) => {
    // Binary frame = raw audio chunk from Blue microphone
    if (isBinary) {
      const totalBuffered = appendAudioChunk(sessionId, hostId, data);

      // Once we have enough audio, transcribe it
      if (totalBuffered >= MIN_BUFFER_SIZE) {
        await processAudioBuffer(sessionId, hostId);
      }
      return;
    }

    // Text frame = JSON control message
    let message;
    try {
      message = JSON.parse(data.toString());
    } catch {
      sendJson(ws, {
        type: 'error',
        code: 'WS_INVALID_JSON',
        message: 'Could not parse message as JSON',
      });
      return;
    }

    switch (message.type) {
      case 'request_suggestion':
        await handleSuggestionRequest(sessionId, hostId);
        break;

      case 'audio_stop':
        // Host stopped recording — flush any remaining buffered audio
        await processAudioBuffer(sessionId, hostId);
        break;

      case 'ping':
        sendJson(ws, { type: 'pong' });
        break;

      default:
        sendJson(ws, {
          type: 'error',
          code: 'WS_UNKNOWN_MESSAGE',
          message: `Unknown message type: ${message.type}`,
        });
    }
  });

  // ── Close handler ───────────────────────────────────────────────────────────
  ws.on('close', () => {
    console.log(`[WS] ${hostId} disconnected from session ${sessionId}`);

    // Flush any remaining audio before cleaning up
    clearAudioBuffer(sessionId, hostId);

    // Remove from clients map
    const clients = sessionClients.get(sessionId);
    if (clients) {
      clients.delete(hostId);
      if (clients.size === 0) {
        sessionClients.delete(sessionId);
      }
    }

    // Update session state
    const disconnectedField = hostId === 'host_a' ? 'hostAConnected' : 'hostBConnected';
    store.updateSession(sessionId, { [disconnectedField]: false });

    // Notify the other host
    const otherHostId = hostId === 'host_a' ? 'host_b' : 'host_a';
    const otherWs = getHostSocket(sessionId, otherHostId);
    sendJson(otherWs, {
      type: 'error',
      code: 'HOST_DISCONNECTED',
      message: `The other host disconnected. Waiting for them to reconnect.`,
    });
  });

  // ── Error handler ───────────────────────────────────────────────────────────
  ws.on('error', (err) => {
    console.error(`[WS] Error for ${hostId} in ${sessionId}:`, err.message);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Initialize WebSocket server
// ─────────────────────────────────────────────────────────────────────────────

function initWebSocket(server, app) {
  const wss = new WebSocketServer({ server });

  wss.on('connection', handleConnection);

  // Expose helper functions to HTTP routes via app.locals
  app.locals.broadcastToSession = broadcastToSession;
  app.locals.sendToHost = sendToHost;

  // Keep-alive interval — ping all clients every 30 seconds
  // Clients that don't respond with pong are terminated
  const keepAliveInterval = setInterval(() => {
    wss.clients.forEach((ws) => {
      if (!ws.isAlive) {
        ws.terminate();
        return;
      }
      ws.isAlive = false;
      ws.ping();
    });
  }, 30000);

  wss.on('close', () => clearInterval(keepAliveInterval));

  console.log('[WS] WebSocket server initialized');
  return wss;
}

module.exports = { initWebSocket, broadcastToSession, sendToHost };

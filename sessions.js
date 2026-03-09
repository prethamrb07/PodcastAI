const express = require('express');
const { v4: uuidv4 } = require('uuid');
const rateLimit = require('express-rate-limit');
const { requireAuth } = require('../middleware/auth');
const store = require('../store/sessionStore');
const config = require('../config');
const { generateSuggestion } = require('../services/ai');
const { textToSpeech, estimateDurationMs } = require('../services/tts');

const router = express.Router();

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

function generateJoinCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no ambiguous chars
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

// Rate limiter for the /suggest endpoint — 1 request per 10 seconds per IP
const suggestLimiter = rateLimit({
  windowMs: config.rateLimit.suggestWindowMs,
  max: config.rateLimit.suggestMax,
  message: {
    error: 'Too many suggestion requests. Wait before requesting again.',
    code: 'RATE_LIMIT_EXCEEDED',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /v1/sessions — Create a new session
// ─────────────────────────────────────────────────────────────────────────────

router.post('/', requireAuth, (req, res) => {
  try {
    const { title, hostAName, hostBName, language } = req.body;

    if (!title || !hostAName || !hostBName) {
      return res.status(400).json({
        error: 'title, hostAName, and hostBName are all required',
        code: 'VALIDATION_ERROR',
      });
    }

    const sessionId = `sess_${uuidv4()}`;
    let joinCode = generateJoinCode();

    // Ensure join code is unique (collision is extremely unlikely but handle it)
    while (store.getSessionByJoinCode(joinCode)) {
      joinCode = generateJoinCode();
    }

    const session = {
      sessionId,
      title: title.trim(),
      hostAName: hostAName.trim(),
      hostBName: hostBName.trim(),
      language: language || 'en-US',
      status: 'waiting',
      createdBy: req.user.userId,
      joinCode,
      createdAt: new Date().toISOString(),
      startedAt: null,
      endedAt: null,
      hostAConnected: false,
      hostBConnected: false,
    };

    store.createSession(session);

    console.log(`[Session] Created: ${sessionId} | Code: ${joinCode}`);

    return res.status(201).json({
      sessionId,
      title: session.title,
      status: session.status,
      hostAName: session.hostAName,
      hostBName: session.hostBName,
      createdAt: session.createdAt,
      joinCode,
    });
  } catch (err) {
    console.error('[Sessions] Create error:', err);
    return res.status(500).json({ error: 'Failed to create session', code: 'SERVER_ERROR' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /v1/sessions/join — Join an existing session by join code
// ─────────────────────────────────────────────────────────────────────────────

router.post('/join', requireAuth, (req, res) => {
  try {
    const { joinCode, hostRole } = req.body;

    if (!joinCode || !hostRole) {
      return res.status(400).json({
        error: 'joinCode and hostRole are required',
        code: 'VALIDATION_ERROR',
      });
    }

    if (!['host_a', 'host_b'].includes(hostRole)) {
      return res.status(400).json({
        error: 'hostRole must be "host_a" or "host_b"',
        code: 'VALIDATION_ERROR',
        field: 'hostRole',
      });
    }

    const session = store.getSessionByJoinCode(joinCode.toUpperCase());

    if (!session) {
      return res.status(404).json({
        error: 'Session not found. Check the join code and try again.',
        code: 'SESSION_NOT_FOUND',
      });
    }

    if (session.status === 'ended') {
      return res.status(400).json({
        error: 'This session has already ended',
        code: 'SESSION_ENDED',
      });
    }

    // Build the WebSocket URL the client should connect to
    const wsUrl = `ws://localhost:${config.port}?sessionId=${session.sessionId}&hostId=${hostRole}`;

    return res.status(200).json({
      sessionId: session.sessionId,
      title: session.title,
      status: session.status,
      hostAName: session.hostAName,
      hostBName: session.hostBName,
      wsUrl,
    });
  } catch (err) {
    console.error('[Sessions] Join error:', err);
    return res.status(500).json({ error: 'Failed to join session', code: 'SERVER_ERROR' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /v1/sessions/:sessionId — Get session status
// ─────────────────────────────────────────────────────────────────────────────

router.get('/:sessionId', requireAuth, (req, res) => {
  try {
    const session = store.getSession(req.params.sessionId);

    if (!session) {
      return res.status(404).json({
        error: 'Session not found',
        code: 'SESSION_NOT_FOUND',
      });
    }

    const transcript = store.getTranscript(session.sessionId);

    return res.status(200).json({
      sessionId: session.sessionId,
      title: session.title,
      status: session.status,
      hostAConnected: session.hostAConnected,
      hostBConnected: session.hostBConnected,
      startedAt: session.startedAt,
      transcriptLength: transcript.length,
    });
  } catch (err) {
    console.error('[Sessions] Get error:', err);
    return res.status(500).json({ error: 'Failed to get session', code: 'SERVER_ERROR' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /v1/sessions/:sessionId/end — End the session
// ─────────────────────────────────────────────────────────────────────────────

router.post('/:sessionId/end', requireAuth, (req, res) => {
  try {
    const session = store.getSession(req.params.sessionId);

    if (!session) {
      return res.status(404).json({ error: 'Session not found', code: 'SESSION_NOT_FOUND' });
    }

    // Only the session creator can end it
    if (session.createdBy !== req.user.userId) {
      return res.status(403).json({
        error: 'Only the session creator can end the session',
        code: 'FORBIDDEN',
      });
    }

    store.endSession(session.sessionId);

    // Notify all connected WebSocket clients (injected by the WS handler)
    if (req.app.locals.broadcastToSession) {
      req.app.locals.broadcastToSession(session.sessionId, {
        type: 'session_ended',
        message: 'The session has been ended by the host',
      });
    }

    console.log(`[Session] Ended: ${session.sessionId}`);

    return res.status(200).json({ message: 'Session ended successfully' });
  } catch (err) {
    console.error('[Sessions] End error:', err);
    return res.status(500).json({ error: 'Failed to end session', code: 'SERVER_ERROR' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /v1/sessions/:sessionId/suggest — HTTP fallback to trigger AI suggestion
// The response audio arrives via WebSocket, not in this HTTP response.
// ─────────────────────────────────────────────────────────────────────────────

router.post('/:sessionId/suggest', requireAuth, suggestLimiter, async (req, res) => {
  try {
    const { hostId, contextOverride } = req.body;

    if (!hostId) {
      return res.status(400).json({ error: 'hostId is required', code: 'VALIDATION_ERROR' });
    }

    const session = store.getSession(req.params.sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Session not found', code: 'SESSION_NOT_FOUND' });
    }

    // Acknowledge immediately — suggestion arrives via WebSocket
    res.status(202).json({
      message: 'Suggestion is being generated',
      estimatedMs: 3000,
    });

    // Now generate asynchronously and push via WebSocket
    const hostName = hostId === 'host_a' ? session.hostAName : session.hostBName;
    const context = contextOverride || store.getContextString(session.sessionId, config.ai.contextLines);

    try {
      const suggestionText = await generateSuggestion(context, hostId, hostName);
      const audioBuffer = await textToSpeech(suggestionText);
      const durationMs = estimateDurationMs(audioBuffer);

      if (req.app.locals.sendToHost) {
        req.app.locals.sendToHost(session.sessionId, hostId, {
          type: 'suggestion_incoming',
          durationMs,
          text: suggestionText,
        }, audioBuffer);
      }
    } catch (innerErr) {
      console.error('[Sessions] Suggest async error:', innerErr);
      if (req.app.locals.sendToHost) {
        req.app.locals.sendToHost(session.sessionId, hostId, {
          type: 'error',
          code: 'SUGGESTION_FAILED',
          message: 'Failed to generate suggestion. Please try again.',
        });
      }
    }
  } catch (err) {
    console.error('[Sessions] Suggest error:', err);
    // Response already sent — just log
  }
});

module.exports = router;

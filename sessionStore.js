// ─────────────────────────────────────────────────────────────────────────────
// In-memory session store.
//
// Holds all active sessions, users, and transcripts in memory.
// For production at scale, replace the Maps here with Redis calls —
// the interface stays exactly the same so nothing else needs to change.
// ─────────────────────────────────────────────────────────────────────────────

// Map<userId, { userId, name, email, passwordHash, createdAt }>
const users = new Map();

// Map<email, userId>  — for fast lookup by email at login
const usersByEmail = new Map();

// Map<sessionId, Session>
const sessions = new Map();

// Map<joinCode, sessionId>
const joinCodes = new Map();

// Map<sessionId, TranscriptLine[]>
const transcripts = new Map();

// ─── Users ────────────────────────────────────────────────────────────────────

function createUser(user) {
  users.set(user.userId, user);
  usersByEmail.set(user.email.toLowerCase(), user.userId);
}

function getUserById(userId) {
  return users.get(userId) || null;
}

function getUserByEmail(email) {
  const userId = usersByEmail.get(email.toLowerCase());
  return userId ? users.get(userId) : null;
}

// ─── Sessions ─────────────────────────────────────────────────────────────────

function createSession(session) {
  sessions.set(session.sessionId, session);
  joinCodes.set(session.joinCode, session.sessionId);
  transcripts.set(session.sessionId, []);
}

function getSession(sessionId) {
  return sessions.get(sessionId) || null;
}

function getSessionByJoinCode(joinCode) {
  const sessionId = joinCodes.get(joinCode.toUpperCase());
  return sessionId ? sessions.get(sessionId) : null;
}

function updateSession(sessionId, updates) {
  const session = sessions.get(sessionId);
  if (!session) return null;
  const updated = { ...session, ...updates };
  sessions.set(sessionId, updated);
  return updated;
}

function endSession(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) return;
  sessions.set(sessionId, { ...session, status: 'ended', endedAt: new Date().toISOString() });
}

// ─── Transcripts ──────────────────────────────────────────────────────────────

function addTranscriptLine(sessionId, line) {
  const lines = transcripts.get(sessionId) || [];
  lines.push(line);
  transcripts.set(sessionId, lines);
}

function getTranscript(sessionId) {
  return transcripts.get(sessionId) || [];
}

/**
 * Returns the last N lines of the transcript as a formatted string
 * ready to be sent to GPT-4 as conversation context.
 */
function getContextString(sessionId, maxLines = 20) {
  const lines = transcripts.get(sessionId) || [];
  const recent = lines.slice(-maxLines);
  return recent
    .map((l) => `${l.hostName || l.hostId}: ${l.text}`)
    .join('\n');
}

module.exports = {
  createUser,
  getUserById,
  getUserByEmail,
  createSession,
  getSession,
  getSessionByJoinCode,
  updateSession,
  endSession,
  addTranscriptLine,
  getTranscript,
  getContextString,
};

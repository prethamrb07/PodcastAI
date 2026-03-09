const express = require('express');
const { requireAuth } = require('../middleware/auth');
const store = require('../store/sessionStore');

const router = express.Router({ mergeParams: true });

// ─────────────────────────────────────────────────────────────────────────────
// GET /v1/sessions/:sessionId/transcript
// Returns the full conversation transcript for a session.
// Supports optional query params: ?limit=50&hostId=host_a
// ─────────────────────────────────────────────────────────────────────────────

router.get('/', requireAuth, (req, res) => {
  try {
    const session = store.getSession(req.params.sessionId);

    if (!session) {
      return res.status(404).json({ error: 'Session not found', code: 'SESSION_NOT_FOUND' });
    }

    let lines = store.getTranscript(session.sessionId);

    // Optional filter by host
    const { hostId, limit } = req.query;
    if (hostId) {
      lines = lines.filter((l) => l.hostId === hostId);
    }

    // Optional limit (most recent N lines)
    if (limit) {
      const n = parseInt(limit, 10);
      if (!isNaN(n) && n > 0) {
        lines = lines.slice(-n);
      }
    }

    return res.status(200).json({
      sessionId: session.sessionId,
      totalLines: lines.length,
      transcript: lines,
    });
  } catch (err) {
    console.error('[Transcript] Error:', err);
    return res.status(500).json({ error: 'Failed to retrieve transcript', code: 'SERVER_ERROR' });
  }
});

module.exports = router;

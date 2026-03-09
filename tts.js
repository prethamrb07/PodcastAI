const fetch = require('node-fetch');
const config = require('../config');

// ─────────────────────────────────────────────────────────────────────────────
// Text-to-Speech Service — ElevenLabs
//
// Converts the AI-generated suggestion text into an MP3 audio buffer.
// The audio buffer is then streamed directly to the requesting host's
// WebSocket connection — never sent to the other host.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Convert text to spoken audio using ElevenLabs.
 *
 * @param {string} text   The suggestion text to convert
 * @returns {Promise<Buffer>}  MP3 audio buffer ready to send via WebSocket
 */
async function textToSpeech(text) {
  try {
    const voiceId = config.elevenlabs.voiceId;
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'xi-api-key': config.elevenlabs.apiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({
        text,
        model_id: 'eleven_monolingual_v1',
        voice_settings: {
          stability: 0.5,
          similarity_boost: 0.75,
          style: 0.0,
          use_speaker_boost: true,
        },
      }),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`ElevenLabs API error ${response.status}: ${errorBody}`);
    }

    // Read the full audio response as a Buffer
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = Buffer.from(arrayBuffer);

    if (audioBuffer.length === 0) {
      throw new Error('ElevenLabs returned empty audio');
    }

    return audioBuffer;
  } catch (err) {
    console.error('[TTS] Error:', err.message);
    throw err;
  }
}

/**
 * Estimate audio duration in milliseconds from an MP3 buffer.
 * Uses a rough approximation based on file size and typical bitrate.
 *
 * @param {Buffer} audioBuffer  MP3 audio buffer
 * @returns {number}            Estimated duration in ms
 */
function estimateDurationMs(audioBuffer) {
  // ElevenLabs outputs ~128kbps MP3
  const bitrateKbps = 128;
  const bytes = audioBuffer.length;
  const bits = bytes * 8;
  const durationMs = (bits / (bitrateKbps * 1000)) * 1000;
  return Math.round(durationMs);
}

module.exports = { textToSpeech, estimateDurationMs };

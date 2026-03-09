const fetch = require('node-fetch');
const FormData = require('form-data');
const config = require('../config');

// ─────────────────────────────────────────────────────────────────────────────
// Transcription Service — OpenAI Whisper
//
// Takes a raw audio Buffer (PCM/WAV from the Blue microphone WebSocket stream)
// and returns a transcribed text string.
//
// The frontend sends ~250ms audio chunks via WebSocket. We buffer those here
// and transcribe once we have a meaningful chunk (typically every ~3-5 seconds).
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Transcribe a raw audio buffer using OpenAI Whisper.
 *
 * @param {Buffer} audioBuffer  Raw audio bytes from the Blue microphone
 * @param {string} language     BCP-47 language code e.g. "en"
 * @returns {Promise<string>}   Transcribed text, or empty string if silent
 */
async function transcribeAudio(audioBuffer, language = 'en') {
  try {
    const form = new FormData();

    // Whisper requires a file — we wrap the buffer as a WAV file
    form.append('file', audioBuffer, {
      filename: 'audio.wav',
      contentType: 'audio/wav',
    });
    form.append('model', config.openai.whisperModel);
    form.append('language', language.split('-')[0]); // "en-US" → "en"
    form.append('response_format', 'json');

    const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.openai.apiKey}`,
        ...form.getHeaders(),
      },
      body: form,
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`Whisper API error ${response.status}: ${errorBody}`);
    }

    const data = await response.json();
    const text = (data.text || '').trim();

    // Whisper sometimes returns filler phrases for silence — filter them out
    const silencePhrases = ['thank you', 'thanks for watching', ''];
    if (silencePhrases.includes(text.toLowerCase())) return '';

    return text;
  } catch (err) {
    console.error('[Transcription] Error:', err.message);
    throw err;
  }
}

module.exports = { transcribeAudio };

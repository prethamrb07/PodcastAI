const fetch = require('node-fetch');
const config = require('../config');

// ─────────────────────────────────────────────────────────────────────────────
// AI Suggestion Service — OpenAI GPT-4
//
// Takes the last N lines of conversation context and the requesting host's
// role, and returns a natural, concise spoken suggestion they can say next.
// ─────────────────────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are a real-time podcast assistant. 
You are given a live transcript of a two-person podcast conversation.
One of the hosts has pressed a HELP button because they don't know what to say next.

Your job is to suggest ONE short, natural thing they can say next — a follow-up question, 
a comment, or a smooth continuation of the conversation. 

Rules:
- Keep it to 1-2 sentences maximum. It must be spoken in under 10 seconds.
- Sound completely natural and conversational — like something a real person would say.
- Do NOT include stage directions, quotes, or explanations. Just the words they should say.
- Match the tone and topic of the existing conversation.
- Never start with "You could say..." or similar meta-phrases. Just give the line directly.`;

/**
 * Generate a spoken suggestion for a host who needs help.
 *
 * @param {string} conversationContext  Recent transcript as a formatted string
 * @param {string} requestingHostId     'host_a' or 'host_b'
 * @param {string} requestingHostName   Display name of the host who needs help
 * @returns {Promise<string>}           The suggested text to say
 */
async function generateSuggestion(conversationContext, requestingHostId, requestingHostName) {
  try {
    const userPrompt = `Here is the recent podcast conversation transcript:

---
${conversationContext || '(No transcript yet — this is the start of the podcast)'}
---

${requestingHostName} (${requestingHostId}) has pressed the HELP button. 
What should they say next?`;

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.openai.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: config.openai.model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
        max_tokens: 150,
        temperature: 0.8, // slightly creative, but not random
      }),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`GPT-4 API error ${response.status}: ${errorBody}`);
    }

    const data = await response.json();
    const suggestion = data.choices?.[0]?.message?.content?.trim();

    if (!suggestion) throw new Error('GPT-4 returned an empty suggestion');

    return suggestion;
  } catch (err) {
    console.error('[AI] Error generating suggestion:', err.message);
    throw err;
  }
}

module.exports = { generateSuggestion };

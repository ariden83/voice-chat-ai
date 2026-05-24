export function createSessionHandler({ apiKey, voice, instructions, fetch = globalThis.fetch }) {
  return async function handleSession(req, res) {
    try {
      const r = await fetch('https://api.openai.com/v1/realtime/sessions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'gpt-realtime',
          voice,
          instructions,
        }),
      });

      if (!r.ok) {
        const errText = await r.text();
        return res.status(r.status).json({ error: errText });
      }

      const data = await r.json();
      return res.status(200).json(data);
    } catch (err) {
      return res.status(502).json({ error: `OpenAI request failed: ${err.message}` });
    }
  };
}

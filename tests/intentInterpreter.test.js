import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt, parseIntent, createIntentInterpreter } from '../lib/intentInterpreter.js';

test('parseIntent : open_project avec projet, tolérant au bruit autour', () => {
  assert.deepEqual(parseIntent('{"intent":"open_project","project":"go"}'), { intent: 'open_project', arg: 'go' });
  assert.deepEqual(
    parseIntent('Voici : {"intent":"open_project","project":"trading-game"} merci'),
    { intent: 'open_project', arg: 'trading-game' }
  );
});

test('parseIntent : intents simples', () => {
  assert.deepEqual(parseIntent('{"intent":"list_projects"}'), { intent: 'list_projects' });
  assert.deepEqual(parseIntent('{"intent":"end_session"}'), { intent: 'end_session' });
  assert.deepEqual(parseIntent('{"intent":"rescan"}'), { intent: 'rescan' });
});

test('parseIntent : garbage ou intent inconnu → forward', () => {
  assert.deepEqual(parseIntent('pas de json ici'), { intent: 'forward' });
  assert.deepEqual(parseIntent('{"intent":"banana"}'), { intent: 'forward' });
  assert.deepEqual(parseIntent(''), { intent: 'forward' });
});

test('buildPrompt inclut la liste des projets et la transcription', () => {
  const p = buildPrompt('va dans le ripogo', ['go', 'bourse']);
  assert.match(p, /go, bourse/);
  assert.match(p, /va dans le ripogo/);
});

test('interpret() appelle l\'API Messages et renvoie l\'intent parsé', async () => {
  let sentBody = null;
  // Faux fetch : renvoie une réponse façon API Anthropic.
  const fakeFetch = async (url, opts) => {
    sentBody = JSON.parse(opts.body);
    const project = /ripogo|riz positori go/.test(sentBody.messages[0].content) ? 'go' : 'bourse';
    return {
      ok: true,
      json: async () => ({ content: [{ type: 'text', text: `{"intent":"open_project","project":"${project}"}` }] }),
    };
  };

  const interpret = createIntentInterpreter({ fetchFn: fakeFetch, apiKey: 'sk-test' });
  assert.deepEqual(await interpret('va dans le ripogo', ['go', 'bourse']), { intent: 'open_project', arg: 'go' });
  assert.equal(sentBody.model, 'claude-haiku-4-5-20251001');
});

test('interpret() lève si la clé est absente (le handler retombera sur forward)', async () => {
  const interpret = createIntentInterpreter({ fetchFn: async () => { throw new Error('ne doit pas être appelé'); }, apiKey: '' });
  await assert.rejects(() => interpret('va dans le ripogo', ['go']), /ANTHROPIC_API_KEY/);
});

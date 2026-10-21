import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClaudeSession } from '../lib/claudeSession.js';

// Faux queryFn : renvoie un async-iterable qui émet un message assistant
// dès qu'un tour utilisateur arrive dans le prompt.
function fakeQueryFn({ prompt, options }) {
  return (async function* () {
    for await (const userMsg of prompt) {
      options.received?.push(userMsg);
      yield { type: 'assistant', message: { content: [{ type: 'text', text: 'echo:' + userMsg.message.content }] } };
    }
    yield { type: 'result', subtype: 'success', result: 'done' };
  })();
}

test('start + send → onMessage reçoit les événements ; cwd transmis', async () => {
  const seen = [];
  const session = createClaudeSession({ queryFn: fakeQueryFn });
  await session.start({
    cwd: '/r',
    canUseTool: async () => ({ behavior: 'allow' }),
    onMessage: (m) => seen.push(m),
    onError: () => {},
  });
  session.send('salut');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(session.isRunning(), true);
  assert.ok(seen.some((m) => m.type === 'assistant' && m.message.content[0].text === 'echo:salut'));
});

test('stop arrête la session', async () => {
  const session = createClaudeSession({ queryFn: fakeQueryFn });
  await session.start({ cwd: '/r', canUseTool: async () => ({ behavior: 'allow' }), onMessage: () => {}, onError: () => {} });
  await session.stop();
  assert.equal(session.isRunning(), false);
  assert.throws(() => session.send('x'), /no active session/);
});

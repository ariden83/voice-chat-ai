import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConnectionHandler } from '../lib/connectionHandler.js';

function fakeRegistry() {
  const projects = [{ name: 'bourse', path: '/r/bourse', root: 'github.com' }];
  return {
    projects,
    readManifest: () => ({ projects }),
    writeManifest: () => {},
    scan: () => ({ projects }),
    match: (q, ps) => ps.find((p) => p.name === q) || null,
  };
}

function fakeSession() {
  let running = false;
  let cb = null;
  return {
    start: async (opts) => { running = true; cb = opts; },
    send: () => {},
    stop: async () => { running = false; },
    isRunning: () => running,
    _cb: () => cb,
  };
}

test('open_project démarre la session et annonce le projet', async () => {
  const sent = [];
  const session = fakeSession();
  const h = createConnectionHandler({
    session, registry: fakeRegistry(), manifestPath: '/tmp/m.json',
    projectsRoots: ['/r'], send: (m) => sent.push(m),
  });
  await h.onMessage(JSON.stringify({ type: 'utterance', text: 'va dans le repo bourse' }));
  assert.equal(session.isRunning(), true);
  assert.ok(sent.some((m) => m.type === 'say' && /bourse/i.test(m.text)));
});

test('forward sans session ouverte invite à choisir un repo', async () => {
  const sent = [];
  const h = createConnectionHandler({
    session: fakeSession(), registry: fakeRegistry(), manifestPath: '/tmp/m.json',
    projectsRoots: ['/r'], send: (m) => sent.push(m),
  });
  await h.onMessage(JSON.stringify({ type: 'utterance', text: 'corrige le bug' }));
  assert.ok(sent.some((m) => m.type === 'say' && /aucun projet ouvert/i.test(m.text)));
});

test('end_session ferme la session de code sans rien casser d\'autre', async () => {
  const sent = [];
  const session = fakeSession();
  const h = createConnectionHandler({
    session, registry: fakeRegistry(), manifestPath: '/tmp/m.json',
    projectsRoots: ['/r'], send: (m) => sent.push(m),
  });
  await h.onMessage(JSON.stringify({ type: 'utterance', text: 'va dans le repo bourse' }));
  await h.onMessage(JSON.stringify({ type: 'utterance', text: 'termine la session' }));
  assert.equal(session.isRunning(), false);
  assert.ok(sent.some((m) => m.type === 'say' && /ferm/i.test(m.text)));
});

test('action risquée → permission_request, puis permission_reply débloque', async () => {
  const sent = [];
  const session = fakeSession();
  const h = createConnectionHandler({
    session, registry: fakeRegistry(), manifestPath: '/tmp/m.json',
    projectsRoots: ['/r'], send: (m) => sent.push(m),
  });
  await h.onMessage(JSON.stringify({ type: 'utterance', text: 'va dans le repo bourse' }));
  const canUseTool = session._cb().canUseTool;
  const pending = canUseTool('Bash', { command: 'git push' }, {});
  await new Promise((r) => setTimeout(r, 5));
  assert.ok(sent.some((m) => m.type === 'permission_request'));
  await h.onMessage(JSON.stringify({ type: 'permission_reply', allow: true }));
  assert.deepEqual(await pending, { behavior: 'allow' });
});

test('fallback LLM : un forward sans session est ré-interprété en open_project', async () => {
  const sent = [];
  const session = fakeSession();
  // interprète factice : « ripogo » (forward via regex) → open_project go
  const interpret = async () => ({ intent: 'open_project', arg: 'bourse' });
  const h = createConnectionHandler({
    session, registry: fakeRegistry(), manifestPath: '/tmp/m.json',
    projectsRoots: ['/r'], send: (m) => sent.push(m), interpret,
  });
  await h.onMessage(JSON.stringify({ type: 'utterance', text: 'va dans le ripogo' }));
  assert.equal(session.isRunning(), true, 'la session est ouverte via le fallback');
  assert.ok(sent.some((m) => m.type === 'say' && /bourse/i.test(m.text)));
});

test('fallback LLM : pas appelé si une session est déjà ouverte', async () => {
  const sent = [];
  const session = fakeSession();
  let called = 0;
  const interpret = async () => { called++; return { intent: 'open_project', arg: 'bourse' }; };
  const h = createConnectionHandler({
    session, registry: fakeRegistry(), manifestPath: '/tmp/m.json',
    projectsRoots: ['/r'], send: (m) => sent.push(m), interpret,
  });
  await h.onMessage(JSON.stringify({ type: 'utterance', text: 'va dans le repo bourse' })); // ouvre
  await h.onMessage(JSON.stringify({ type: 'utterance', text: 'corrige le bug du parseur' })); // forward, session ouverte
  assert.equal(called, 0, 'interpret ne doit pas être appelé quand une session tourne');
});

test('list_projects énonce le total et tous les noms', async () => {
  const sent = [];
  const h = createConnectionHandler({
    session: fakeSession(), registry: fakeRegistry(), manifestPath: '/tmp/m.json',
    projectsRoots: ['/r'], send: (m) => sent.push(m),
  });
  await h.onMessage(JSON.stringify({ type: 'utterance', text: 'quels sont les repos disponibles' }));
  const say = sent.find((m) => m.type === 'say');
  assert.ok(say, 'un say est émis');
  assert.match(say.text, /1 projet\b/);
  assert.match(say.text, /bourse/);
});

test('onClose résout une permission en attente en refus et arrête la session', async () => {
  const sent = [];
  const session = fakeSession();
  const h = createConnectionHandler({
    session, registry: fakeRegistry(), manifestPath: '/tmp/m.json',
    projectsRoots: ['/r'], send: (m) => sent.push(m),
  });
  await h.onMessage(JSON.stringify({ type: 'utterance', text: 'va dans le repo bourse' }));
  const pending = session._cb().canUseTool('Bash', { command: 'git push' }, {});
  await new Promise((r) => setTimeout(r, 5));
  await h.onClose();
  assert.deepEqual(await pending, { behavior: 'deny', message: "Refusé par l'utilisateur." });
  assert.equal(session.isRunning(), false);
});

test('un result success n\'annonce pas de complétion cannée mais repasse en écoute', () => {
  const sent = [];
  const session = fakeSession();
  const h = createConnectionHandler({
    session, registry: fakeRegistry(), manifestPath: '/tmp/m.json',
    projectsRoots: ['/r'], send: (m) => sent.push(m),
  });
  return h.onMessage(JSON.stringify({ type: 'utterance', text: 'va dans le repo bourse' })).then(() => {
    sent.length = 0;
    session._cb().onMessage({ type: 'result', subtype: 'success', result: 'Test ajouté.' });
    assert.ok(!sent.some((m) => m.type === 'say'), 'aucun say sur result success');
    assert.ok(sent.some((m) => m.type === 'state' && m.value === 'idle'));
  });
});

# Oral — Voice AI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construire un mini-serveur Node + client web qui permet une conversation vocale bidirectionnelle avec OpenAI Realtime API, lançable en une commande `make run`.

**Architecture:** Express sert un client statique et un endpoint `/session` qui mint des tokens éphémères OpenAI. Le client browser établit une connexion WebRTC directe avec OpenAI Realtime — la clé API ne sort jamais du serveur. Audio bidirectionnel via WebRTC, transcription via DataChannel.

**Tech Stack:** Node.js ≥ 20 (ESM), Express 4, dotenv, vanilla HTML/CSS/JS browser-side. Tests via le runner intégré `node:test`. Pas de framework frontend.

**Référence spec:** `docs/superpowers/specs/2026-05-17-oral-voice-ai-design.md`

---

## Structure des fichiers

```
oral/
├── server.js                # Bootstrap Express + lifecycle
├── lib/
│   └── session-handler.js   # Factory du handler GET /session (testable isolément)
├── public/
│   ├── index.html
│   ├── client.js            # State machine + WebRTC
│   └── style.css
├── tests/
│   └── session-handler.test.js
├── .env.example
├── .gitignore
├── Makefile
├── package.json
└── README.md
```

**Boundaries :**
- `server.js` : assemble Express, monte les routes, gère SIGINT. Ne connaît pas le détail de l'appel OpenAI.
- `lib/session-handler.js` : pure factory qui prend `{ apiKey, voice, instructions, fetch }` et renvoie un handler Express. Testable sans réseau.
- `public/*` : zéro dépendance Node. Portable tel quel en Chrome extension (avec un mint de token côté service worker).

---

## Task 1: Bootstrap du projet (git, package.json, .gitignore, .env.example)

**Files:**
- Create: `.gitignore`
- Create: `.env.example`
- Create: `package.json`

- [ ] **Step 1: Initialiser git**

Run:
```bash
git init
git config --local user.email "$(git config --global user.email || echo 'dev@local')"
git config --local user.name  "$(git config --global user.name  || echo 'dev')"
```

Expected: `Initialized empty Git repository in .git/`

- [ ] **Step 2: Créer `.gitignore`**

```
node_modules/
.env
*.log
.DS_Store
```

- [ ] **Step 3: Créer `.env.example`**

```
# Clé API OpenAI (requis)
OPENAI_API_KEY=sk-...

# Port HTTP du serveur (default 3000)
PORT=3000

# Voix : alloy, echo, fable, onyx, nova, shimmer, coral, sage, verse
VOICE=alloy

# Chemin vers un fichier texte contenant le system prompt (optionnel)
# SYSTEM_PROMPT_FILE=prompt.txt

# Auto-open du navigateur au démarrage (true/false)
OPEN_BROWSER=false
```

- [ ] **Step 4: Créer `package.json`**

```json
{
  "name": "oral",
  "version": "0.1.0",
  "description": "Conversation vocale bidirectionnelle avec OpenAI Realtime API",
  "type": "module",
  "main": "server.js",
  "scripts": {
    "start": "node server.js",
    "test": "node --test tests/"
  },
  "engines": {
    "node": ">=20"
  },
  "dependencies": {
    "dotenv": "^16.4.5",
    "express": "^4.19.2"
  },
  "license": "UNLICENSED"
}
```

- [ ] **Step 5: Installer les dépendances**

Run: `npm install`
Expected: `node_modules/` créé, pas d'erreur. Présence de `package-lock.json`.

- [ ] **Step 6: Commit**

```bash
git add .gitignore .env.example package.json package-lock.json
git commit -m "chore: bootstrap project (package.json, gitignore, env example)"
```

Note: le spec `docs/superpowers/specs/...` existe déjà dans le working tree mais n'est pas ajouté ici — il sera commité à part en Task 11 avec le README et autres docs.

---

## Task 2: Handler /session — test unitaire en premier

**Files:**
- Create: `tests/session-handler.test.js`
- Create: `lib/session-handler.js`

- [ ] **Step 1: Écrire le test qui échoue**

Créer `tests/session-handler.test.js` :

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSessionHandler } from '../lib/session-handler.js';

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(obj) { this.body = obj; return this; },
  };
}

test('createSessionHandler renvoie le client_secret OpenAI sans leak de la clé', async () => {
  const fakeFetch = async (url, opts) => {
    assert.equal(url, 'https://api.openai.com/v1/realtime/sessions');
    assert.equal(opts.method, 'POST');
    assert.equal(opts.headers['Authorization'], 'Bearer sk-test');
    const body = JSON.parse(opts.body);
    assert.equal(body.model, 'gpt-realtime');
    assert.equal(body.voice, 'alloy');
    assert.equal(body.instructions, 'Tu es un assistant.');
    return {
      ok: true,
      status: 200,
      json: async () => ({
        id: 'sess_123',
        client_secret: { value: 'eph_abc', expires_at: 9999999999 },
      }),
    };
  };

  const handler = createSessionHandler({
    apiKey: 'sk-test',
    voice: 'alloy',
    instructions: 'Tu es un assistant.',
    fetch: fakeFetch,
  });

  const res = mockRes();
  await handler({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.id, 'sess_123');
  assert.equal(res.body.client_secret.value, 'eph_abc');
  assert.ok(JSON.stringify(res.body).indexOf('sk-test') === -1, 'la clé API ne doit pas leak');
});

test('createSessionHandler renvoie une erreur 4xx/5xx en cas d\'erreur OpenAI', async () => {
  const fakeFetch = async () => ({
    ok: false,
    status: 401,
    text: async () => '{"error":"invalid_api_key"}',
  });

  const handler = createSessionHandler({
    apiKey: 'sk-bad',
    voice: 'alloy',
    instructions: '',
    fetch: fakeFetch,
  });

  const res = mockRes();
  await handler({}, res);

  assert.equal(res.statusCode, 401);
  assert.ok(res.body.error);
});
```

- [ ] **Step 2: Faire échouer le test**

Run: `npm test`
Expected: échec avec message du type `Cannot find module '../lib/session-handler.js'`.

- [ ] **Step 3: Implémenter `lib/session-handler.js`**

```js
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
```

- [ ] **Step 4: Vérifier que les tests passent**

Run: `npm test`
Expected: `# pass 2` (les deux tests verts).

- [ ] **Step 5: Commit**

```bash
git add lib/session-handler.js tests/session-handler.test.js
git commit -m "feat: add session handler that mints OpenAI ephemeral tokens"
```

---

## Task 3: server.js — bootstrap Express minimal

**Files:**
- Create: `server.js`
- Create: `public/index.html` (placeholder pour servir quelque chose)

- [ ] **Step 1: Créer un placeholder HTML**

Créer `public/index.html` :

```html
<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8">
    <title>Oral</title>
  </head>
  <body>
    <p>Bootstrap OK</p>
  </body>
</html>
```

- [ ] **Step 2: Implémenter `server.js`**

```js
import 'dotenv/config';
import express from 'express';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSessionHandler } from './lib/session-handler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = parseInt(process.env.PORT || '3000', 10);
const VOICE = process.env.VOICE || 'alloy';
const OPEN_BROWSER = process.env.OPEN_BROWSER === 'true';
const API_KEY = process.env.OPENAI_API_KEY;

if (!API_KEY) {
  console.error('Erreur: OPENAI_API_KEY manquante dans .env');
  process.exit(1);
}

const DEFAULT_INSTRUCTIONS =
  'Tu es un assistant vocal francophone. Réponds de manière concise et naturelle, ' +
  'comme dans une vraie conversation orale. Évite les listes à puces et les structures trop formelles.';

function loadInstructions() {
  const file = process.env.SYSTEM_PROMPT_FILE;
  if (file && existsSync(file)) {
    return readFileSync(file, 'utf8').trim();
  }
  return DEFAULT_INSTRUCTIONS;
}

const app = express();

app.use(express.static(path.join(__dirname, 'public')));

app.get('/session', createSessionHandler({
  apiKey: API_KEY,
  voice: VOICE,
  instructions: loadInstructions(),
}));

const server = app.listen(PORT, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Oral lancé sur ${url}`);
  console.log(`Voix : ${VOICE}`);
  console.log('Ctrl-C pour arrêter.');
  if (OPEN_BROWSER) {
    import('node:child_process').then(({ spawn }) => {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    });
  }
});

export { server };
```

- [ ] **Step 3: Test manuel — démarrage**

```bash
echo "OPENAI_API_KEY=sk-fake-for-bootstrap-test" > .env
node server.js
```

Expected stdout :
```
Oral lancé sur http://localhost:3000
Voix : alloy
Ctrl-C pour arrêter.
```

Puis dans un autre terminal :
```bash
curl -s http://localhost:3000/ | grep "Bootstrap OK"
```
Expected: `<p>Bootstrap OK</p>`

Arrêter avec Ctrl-C (l'arrêt propre vient à la Task 4 ; ici Ctrl-C tue brutalement, c'est attendu).

- [ ] **Step 4: Supprimer le `.env` de test**

```bash
rm .env
```

(Le `.env` réel sera créé par l'utilisateur final.)

- [ ] **Step 5: Commit**

```bash
git add server.js public/index.html
git commit -m "feat: add Express server with /session endpoint and static serving"
```

---

## Task 4: Arrêt propre sur SIGINT

**Files:**
- Modify: `server.js`

- [ ] **Step 1: Ajouter le handler SIGINT à `server.js`**

Ajouter à la fin de `server.js`, après `const server = app.listen(...)` :

```js
const FORCE_CLOSE_MS = 2000;

function shutdown(signal) {
  console.log(`\n${signal} reçu, arrêt en cours...`);
  const timer = setTimeout(() => {
    console.log(`Force-close après ${FORCE_CLOSE_MS}ms.`);
    process.exit(0);
  }, FORCE_CLOSE_MS);
  timer.unref();
  server.close(() => {
    console.log('Serveur fermé proprement.');
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
```

- [ ] **Step 2: Test manuel — arrêt propre**

```bash
echo "OPENAI_API_KEY=sk-fake" > .env
node server.js
```

Dans le terminal du serveur, presser **Ctrl-C**.

Expected stdout :
```
SIGINT reçu, arrêt en cours...
Serveur fermé proprement.
```

Le shell doit reprendre la main immédiatement (pas plus de 2s).

- [ ] **Step 3: Test manuel — force-close**

Redémarrer puis dans un autre terminal :
```bash
# Garder une connexion ouverte
curl -N http://localhost:3000/ &
```

Puis Ctrl-C sur le serveur. Le timer de 2s déclenche le force-close si la connexion `curl` traîne.

```bash
rm .env
kill %1 2>/dev/null
```

- [ ] **Step 4: Commit**

```bash
git add server.js
git commit -m "feat: graceful shutdown on SIGINT/SIGTERM with 2s force-close timeout"
```

---

## Task 5: HTML + CSS de l'UI

**Files:**
- Modify: `public/index.html` (réécriture complète)
- Create: `public/style.css`

- [ ] **Step 1: Réécrire `public/index.html`**

```html
<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Oral — Voice AI</title>
    <link rel="stylesheet" href="/style.css">
  </head>
  <body>
    <main>
      <h1>Oral — Voice AI</h1>

      <button id="toggle" type="button">Start conversation</button>

      <div id="status" data-state="idle">
        <span class="dot"></span>
        <span class="label">Idle</span>
      </div>

      <div id="error" hidden></div>

      <details id="transcript-panel">
        <summary>Show transcript</summary>
        <div id="transcript"></div>
      </details>
    </main>

    <script type="module" src="/client.js"></script>
  </body>
</html>
```

- [ ] **Step 2: Créer `public/style.css`**

```css
:root {
  --bg: #0e1116;
  --fg: #e6edf3;
  --muted: #8b949e;
  --idle: #6e7681;
  --connecting: #d29922;
  --listening: #3fb950;
  --speaking: #58a6ff;
  --error: #f85149;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  font-family: system-ui, -apple-system, sans-serif;
  background: var(--bg);
  color: var(--fg);
  min-height: 100vh;
  display: flex;
  justify-content: center;
  align-items: center;
}

main {
  width: min(480px, 90vw);
  text-align: center;
  padding: 2rem;
}

h1 { font-weight: 500; margin-bottom: 2rem; }

#toggle {
  background: var(--listening);
  color: #0e1116;
  border: none;
  border-radius: 999px;
  padding: 1rem 2rem;
  font-size: 1rem;
  font-weight: 600;
  cursor: pointer;
  transition: opacity 0.15s;
}
#toggle:hover { opacity: 0.85; }
#toggle[data-active="true"] { background: var(--error); color: #fff; }

#status {
  margin-top: 1.5rem;
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--muted);
  font-size: 0.9rem;
}
#status .dot {
  width: 10px; height: 10px; border-radius: 50%;
  background: var(--idle);
}
#status[data-state="connecting"] .dot { background: var(--connecting); }
#status[data-state="listening"]  .dot { background: var(--listening); }
#status[data-state="speaking"]   .dot {
  background: var(--speaking);
  animation: pulse 1s ease-in-out infinite;
}
@keyframes pulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50%      { transform: scale(1.3); opacity: 0.6; }
}

#error {
  margin-top: 1.5rem;
  padding: 0.75rem 1rem;
  background: var(--error);
  color: #fff;
  border-radius: 6px;
  text-align: left;
  font-size: 0.9rem;
}

#transcript-panel {
  margin-top: 2rem;
  text-align: left;
  color: var(--muted);
}
#transcript-panel summary {
  cursor: pointer;
  user-select: none;
}
#transcript {
  margin-top: 0.5rem;
  padding: 0.5rem;
  background: #161b22;
  border-radius: 6px;
  min-height: 4rem;
  font-family: monospace;
  font-size: 0.85rem;
  white-space: pre-wrap;
}
```

- [ ] **Step 3: Test manuel — apparence**

```bash
echo "OPENAI_API_KEY=sk-fake" > .env
node server.js &
```

Ouvrir `http://localhost:3000` dans Chrome. Vérifier :
- Titre "Oral — Voice AI" affiché
- Bouton vert "Start conversation" centré
- État "Idle" avec point gris sous le bouton
- "Show transcript" cliquable

Puis :
```bash
kill %1
rm .env
```

- [ ] **Step 4: Commit**

```bash
git add public/index.html public/style.css
git commit -m "feat: add minimal HTML/CSS UI with status indicator"
```

---

## Task 6: Client JS — state machine sans réseau

**Files:**
- Create: `public/client.js`

Cette tâche met en place la machine d'états et le câblage du bouton/des éléments, mais **sans WebRTC** — pour valider la couche UI isolément avant d'ajouter le réseau.

- [ ] **Step 1: Créer `public/client.js`**

```js
const STATES = {
  IDLE: 'idle',
  CONNECTING: 'connecting',
  LISTENING: 'listening',
  SPEAKING: 'speaking',
};

const LABELS = {
  idle: 'Idle',
  connecting: 'Connecting...',
  listening: 'Listening',
  speaking: 'Speaking',
};

const els = {
  toggle: document.getElementById('toggle'),
  status: document.getElementById('status'),
  statusLabel: document.querySelector('#status .label'),
  error: document.getElementById('error'),
  transcript: document.getElementById('transcript'),
};

let currentState = STATES.IDLE;

function setState(state) {
  currentState = state;
  els.status.dataset.state = state;
  els.statusLabel.textContent = LABELS[state];
  const active = state !== STATES.IDLE;
  els.toggle.dataset.active = String(active);
  els.toggle.textContent = active ? 'Stop conversation' : 'Start conversation';
}

function showError(message) {
  els.error.textContent = message;
  els.error.hidden = false;
}

function clearError() {
  els.error.hidden = true;
  els.error.textContent = '';
}

function appendTranscript(line) {
  els.transcript.textContent += line + '\n';
}

// Stubs — remplacés en Task 7
async function startConversation() {
  clearError();
  setState(STATES.CONNECTING);
  // Simulation pour vérifier la machine d'état
  await new Promise(r => setTimeout(r, 500));
  setState(STATES.LISTENING);
  appendTranscript('[stub] connection établie');
}

function stopConversation() {
  setState(STATES.IDLE);
  appendTranscript('[stub] déconnecté');
}

els.toggle.addEventListener('click', () => {
  if (currentState === STATES.IDLE) {
    startConversation().catch(err => {
      showError(err.message);
      setState(STATES.IDLE);
    });
  } else {
    stopConversation();
  }
});

window.addEventListener('beforeunload', stopConversation);

// Export pour Task 7
window.__oral = { setState, showError, clearError, appendTranscript, STATES };
```

- [ ] **Step 2: Test manuel — toggle d'état**

Lancer :
```bash
echo "OPENAI_API_KEY=sk-fake" > .env
node server.js &
```

Ouvrir `http://localhost:3000`, vérifier :
- Clic sur "Start" → bouton devient rouge "Stop", état passe `Idle → Connecting... → Listening` (point jaune puis vert)
- Le panneau transcript contient `[stub] connection établie`
- Clic sur "Stop" → retour à `Idle`, point gris
- Ouverture de la console DevTools : `window.__oral.setState('speaking')` → point bleu pulsant

Puis :
```bash
kill %1
rm .env
```

- [ ] **Step 3: Commit**

```bash
git add public/client.js
git commit -m "feat: add client state machine and UI wiring (no network yet)"
```

---

## Task 7: Client JS — connexion WebRTC à OpenAI Realtime

**Files:**
- Modify: `public/client.js`

- [ ] **Step 1: Remplacer les stubs par la vraie connexion WebRTC**

Dans `public/client.js` :
- **Ajouter** les 4 variables top-level (`pc`, `micStream`, `dc`, `remoteAudioEl`) au-dessus de la déclaration `let currentState = STATES.IDLE;`
- **Ajouter** la fonction `fetchEphemeralKey` au-dessus de `startConversation`
- **Remplacer** intégralement `startConversation` et `stopConversation`
- **Ajouter** la fonction `onDataChannelMessage` à la fin (avant la ligne `window.__oral = ...`)

Le reste (la state machine `setState`, les `els`, le câblage `els.toggle.addEventListener`, le `beforeunload`) ne change pas.

Bloc complet à intégrer :

```js
let pc = null;          // RTCPeerConnection
let micStream = null;   // MediaStream du micro
let dc = null;          // DataChannel pour les events texte
let remoteAudioEl = null;

async function fetchEphemeralKey() {
  const r = await fetch('/session');
  if (!r.ok) {
    throw new Error(`Impossible d'obtenir un token (HTTP ${r.status})`);
  }
  const data = await r.json();
  if (!data.client_secret || !data.client_secret.value) {
    throw new Error('Réponse /session invalide : pas de client_secret');
  }
  return data.client_secret.value;
}

async function startConversation() {
  clearError();
  setState(STATES.CONNECTING);

  try {
    const ephemeralKey = await fetchEphemeralKey();

    pc = new RTCPeerConnection();

    remoteAudioEl = document.createElement('audio');
    remoteAudioEl.autoplay = true;
    pc.ontrack = (event) => {
      remoteAudioEl.srcObject = event.streams[0];
    };

    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of micStream.getTracks()) {
      pc.addTrack(track, micStream);
    }

    dc = pc.createDataChannel('oai-events');
    dc.addEventListener('message', onDataChannelMessage);
    dc.addEventListener('open', () => setState(STATES.LISTENING));

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    const sdpResponse = await fetch(
      'https://api.openai.com/v1/realtime?model=gpt-realtime',
      {
        method: 'POST',
        body: offer.sdp,
        headers: {
          'Authorization': `Bearer ${ephemeralKey}`,
          'Content-Type': 'application/sdp',
        },
      }
    );

    if (!sdpResponse.ok) {
      const text = await sdpResponse.text();
      throw new Error(`OpenAI Realtime a refusé l'offre (${sdpResponse.status}): ${text}`);
    }

    const answer = { type: 'answer', sdp: await sdpResponse.text() };
    await pc.setRemoteDescription(answer);

    // L'état passera à LISTENING quand le datachannel s'ouvrira.
  } catch (err) {
    stopConversation();
    throw err;
  }
}

function stopConversation() {
  if (dc) {
    try { dc.close(); } catch {}
    dc = null;
  }
  if (pc) {
    try { pc.close(); } catch {}
    pc = null;
  }
  if (micStream) {
    for (const t of micStream.getTracks()) t.stop();
    micStream = null;
  }
  if (remoteAudioEl) {
    remoteAudioEl.srcObject = null;
    remoteAudioEl = null;
  }
  setState(STATES.IDLE);
}

function onDataChannelMessage(event) {
  let msg;
  try { msg = JSON.parse(event.data); } catch { return; }

  // Indicateur "speaking" : OpenAI Realtime émet response.audio.* pendant la parole de l'IA
  if (msg.type === 'response.audio.delta' || msg.type === 'output_audio_buffer.started') {
    setState(STATES.SPEAKING);
  }
  if (msg.type === 'response.audio.done' || msg.type === 'output_audio_buffer.stopped') {
    setState(STATES.LISTENING);
  }

  // Transcription (côté IA et côté utilisateur)
  if (msg.type === 'response.audio_transcript.delta' && msg.delta) {
    appendTranscript('AI: ' + msg.delta);
  }
  if (msg.type === 'conversation.item.input_audio_transcription.completed' && msg.transcript) {
    appendTranscript('YOU: ' + msg.transcript);
  }
}
```

- [ ] **Step 2: Test manuel end-to-end**

Pré-requis : avoir une vraie clé `OPENAI_API_KEY` valide dans `.env` (l'utilisateur doit la fournir).

```bash
cp .env.example .env
# Éditer .env et renseigner la vraie clé
node server.js
```

Dans Chrome, ouvrir `http://localhost:3000` :
1. Cliquer "Start conversation"
2. Autoriser le micro (popup Chrome)
3. État passe `Connecting → Listening` (point vert)
4. Dire "Bonjour, comment vas-tu ?"
5. État passe à `Speaking` (point bleu pulsant) pendant la réponse
6. Entendre la réponse audio dans les haut-parleurs
7. Ouvrir "Show transcript" → vérifier qu'il y a du texte "YOU: ..." et "AI: ..."
8. Cliquer "Stop" → retour à `Idle`, micro libéré (LED micro Chrome s'éteint)

Si erreur 401 → vérifier la clé. Si "OpenAI Realtime a refusé l'offre" → l'API a probablement changé son endpoint/format ; consulter `https://platform.openai.com/docs/guides/realtime`.

- [ ] **Step 3: Commit**

```bash
git add public/client.js
git commit -m "feat: wire client to OpenAI Realtime via WebRTC"
```

---

## Task 8: Makefile

**Files:**
- Create: `Makefile`

- [ ] **Step 1: Créer le Makefile**

(Attention : les indentations dans un Makefile **doivent** être des tabulations, pas des espaces.)

```make
.PHONY: run install clean help

help:
	@echo "make install  - installe les dépendances npm"
	@echo "make run      - lance le service (Ctrl-C pour arrêter)"
	@echo "make clean    - supprime node_modules"

install:
	npm install

run:
	@test -f .env || (echo "Erreur: copiez .env.example vers .env et configurez OPENAI_API_KEY" && exit 1)
	node server.js

clean:
	rm -rf node_modules
```

- [ ] **Step 2: Test manuel — `make help`**

Run: `make help`
Expected :
```
make install  - installe les dépendances npm
make run      - lance le service (Ctrl-C pour arrêter)
make clean    - supprime node_modules
```

- [ ] **Step 3: Test manuel — `make run` sans `.env`**

Run (en s'assurant qu'il n'y a pas de `.env`) :
```bash
rm -f .env
make run
```
Expected: `Erreur: copiez .env.example vers .env et configurez OPENAI_API_KEY` et exit code 1.

- [ ] **Step 4: Test manuel — `make run` avec `.env`**

```bash
echo "OPENAI_API_KEY=sk-fake" > .env
make run &
sleep 1
curl -s http://localhost:3000/ | grep -q 'Oral — Voice AI' && echo "OK"
kill %1
rm .env
```
Expected: `OK` affiché.

- [ ] **Step 5: Commit**

```bash
git add Makefile
git commit -m "feat: add Makefile with run/install/clean targets"
```

---

## Task 9: README.md

**Files:**
- Create: `README.md`

- [ ] **Step 1: Créer `README.md`**

```markdown
# Oral — Voice AI

Conversation vocale bidirectionnelle avec une IA, via OpenAI Realtime API.

Tu parles dans ton micro, l'IA répond à voix haute. Latence ~300 ms. Tout tourne en local sauf l'appel à OpenAI.

## Prérequis

- Node.js ≥ 20
- Une clé API OpenAI : https://platform.openai.com/api-keys
- Un navigateur récent (Chrome, Firefox, Edge)
- Un micro

## Installation

```bash
make install
cp .env.example .env
# Éditer .env et renseigner OPENAI_API_KEY
```

## Utilisation

```bash
make run
```

Puis ouvrir `http://localhost:3000` dans le navigateur, cliquer sur **Start conversation**, autoriser le micro, et parler.

**Ctrl-C** dans le terminal arrête proprement le service.

## Configuration

Toutes les variables vont dans `.env` (voir `.env.example`).

| Variable             | Default       | Description                                              |
|----------------------|---------------|----------------------------------------------------------|
| `OPENAI_API_KEY`     | (requis)      | Clé API OpenAI                                           |
| `PORT`               | `3000`        | Port HTTP du serveur                                     |
| `VOICE`              | `alloy`       | Voix : `alloy`, `echo`, `fable`, `onyx`, `nova`, `shimmer`, `coral`, `sage`, `verse` |
| `SYSTEM_PROMPT_FILE` | (inline)      | Chemin vers un fichier texte pour personnaliser le prompt |
| `OPEN_BROWSER`       | `false`       | Auto-open du navigateur via `xdg-open` au démarrage      |

## Coût

OpenAI Realtime se facture à la minute audio. Ordre de grandeur : ~0,75 $ pour 5 min de conversation (tarifs sujets à changement — voir https://openai.com/api/pricing/).

## Sécurité

La clé API reste côté serveur. Le navigateur reçoit uniquement un **token éphémère** (~1 min de durée de vie) pour établir sa connexion WebRTC avec OpenAI. La vraie clé n'est jamais exposée.

## Troubleshooting

- **`Erreur: copiez .env.example vers .env...`** → étape 2 de l'installation oubliée.
- **Permission refusée pour le micro** → autoriser dans les paramètres Chrome (icône cadenas à gauche de l'URL).
- **`401 Unauthorized` côté serveur** → clé API invalide ou crédit OpenAI épuisé.
- **`OpenAI Realtime a refusé l'offre`** → l'API a peut-être évolué ; vérifier la doc et le nom du modèle dans `server.js`.
- **Coupures audio** → réseau instable ; WebRTC tente une reconnexion automatique.

## Vers un Chrome widget

Le code client (`public/`) utilise uniquement des API navigateur (WebRTC, getUserMedia, fetch). Pour le porter en extension Chrome (Manifest V3) :

1. Copier `public/` dans un dossier d'extension
2. Ajouter un `manifest.json` MV3 avec les permissions `activeTab`, `scripting`, et le host `https://api.openai.com/*`
3. Remplacer l'appel à `/session` par un service worker qui mint le token (héberger la clé API via Chrome Identity API ou un backend dédié)

## Tests

```bash
npm test
```

Lance les tests unitaires du handler `/session` (le client est testé manuellement via le navigateur).

## Licence

UNLICENSED — usage personnel.
```

- [ ] **Step 2: Test manuel — relecture rapide**

Ouvrir `README.md` et vérifier que les blocs `bash` rendent bien et que toutes les variables d'env de la table correspondent à celles supportées dans `server.js`.

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: add README with install, usage, configuration, troubleshooting"
```

---

## Task 10: Ajouter le spec et le plan au repo + validation finale

**Files:**
- Modify (git tracking): `docs/superpowers/specs/2026-05-17-oral-voice-ai-design.md`
- Modify (git tracking): `docs/superpowers/plans/2026-05-18-oral-voice-ai.md`

- [ ] **Step 1: Commit du spec et du plan**

```bash
git add docs/superpowers/specs/ docs/superpowers/plans/
git commit -m "docs: add design spec and implementation plan"
```

- [ ] **Step 2: Vérification finale — installation à froid**

Simuler une installation à froid (en gardant `.env` réel) :

```bash
make clean
make install
make run &
sleep 2
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/    # attend 200
kill %1
```
Expected: `200`.

- [ ] **Step 3: Vérification finale — tests unitaires**

Run: `npm test`
Expected: tous les tests passent (`# pass 2`).

- [ ] **Step 4: Vérification finale — end-to-end manuel**

Avec une clé OpenAI valide dans `.env` :
1. `make run`
2. Ouvrir `http://localhost:3000`, conversation de 30 s, vérifier que tous les états s'enchaînent correctement
3. Ctrl-C, vérifier l'arrêt propre

- [ ] **Step 5: Log final**

```bash
git log --oneline
```

Doit montrer ~10 commits dans l'ordre des tasks. Vérifier l'absence de fichiers non commités sensibles :

```bash
git status
```
Expected: `nothing to commit` (`.env` ignoré, `node_modules` ignoré).

---

## Post-implementation

Une fois toutes les tâches cochées, invoquer **superpowers:requesting-code-review** sur la totalité du diff pour validation finale.

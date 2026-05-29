# Voice Coding Assistant Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Évoluer l'IA vocale en assistant de codage : à la voix, ouvrir une session Claude Code dans un repo, résumer/relayer ses actions à l'oral, confirmer oralement les actions risquées, et fermer la session Claude Code sans arrêter l'IA vocale.

**Architecture:** Le serveur Node devient orchestrateur. Le navigateur fait STT (Web Speech API) + TTS (speechSynthesis), et échange du texte JSON avec le serveur via WebSocket. Le serveur route les intentions, pilote une session Claude Code headless via le Claude Agent SDK (`query()` avec `canUseTool`), et résume les événements à l'oral. Une seule session à la fois ; auth du SDK = login `claude` de la machine (aucune clé navigateur requise en mode codage).

**Tech Stack:** Node.js ≥ 20 (ESM), Express, `ws` (WebSocket), `@anthropic-ai/claude-agent-sdk` (v0.3.x), `node --test`.

---

## File Structure

**Créés (modules serveur, `lib/`, un fichier = une responsabilité) :**
- `lib/intentRouter.js` — classe un texte STT en `open_project` / `rescan` / `end_session` / `forward` (+ argument). Pur.
- `lib/projectRegistry.js` — scanne les racines, lit/écrit le manifest, fuzzy-match nom→projet. Dépend de `fs`.
- `lib/permissionGate.js` — classe un appel d'outil en `auto` / `risky`. Pur.
- `lib/voiceSummarizer.js` — convertit événements SDK et appels d'outils en phrases courtes parlées (sans markdown/émoji). Pur.
- `lib/asyncQueue.js` — file asynchrone itérable, pour pousser les tours utilisateur dans le SDK. Pur.
- `lib/claudeSession.js` — cycle de vie d'UNE session Claude Code (wrap `query()`), avec `queryFn` injectable pour les tests.
- `lib/connectionHandler.js` — orchestration par connexion WebSocket (route intentions, câble `canUseTool`/résumés/permissions). Dépendances injectées → testable avec un faux `session`.

**Modifiés :**
- `server.js` — ajoute un `WebSocketServer` sur `/ws` câblé à `connectionHandler`. Le POST `/session` (OpenAI Realtime) reste intact (hors scope).
- `public/client.js` — le chemin « Anthropic » (appel direct `callClaude`) est remplacé par l'échange WebSocket avec le serveur.
- `package.json` — dépendances `@anthropic-ai/claude-agent-sdk` et `ws` (déjà installées).
- `.gitignore` — ignore `projects.json` (manifest machine-spécifique, chemins absolus).

**Tests :** `tests/intentRouter.test.js`, `tests/projectRegistry.test.js`, `tests/permissionGate.test.js`, `tests/voiceSummarizer.test.js`, `tests/asyncQueue.test.js`, `tests/claudeSession.test.js`, `tests/connectionHandler.test.js`.

---

## Task 1: Dépendances & scaffolding

**Files:**
- Modify: `package.json`
- Modify: `.gitignore`

- [ ] **Step 1: Vérifier/installer les dépendances**

Run: `npm install @anthropic-ai/claude-agent-sdk ws`
Expected: installation sans erreur ; `package.json` liste les deux dans `dependencies`.

- [ ] **Step 2: Ignorer le manifest généré**

Ajouter une ligne à `.gitignore` :

```
projects.json
```

- [ ] **Step 3: Vérifier l'auth Claude Code côté serveur**

Run: `claude --version`
Expected: affiche une version (la machine est authentifiée ; le SDK réutilise cette auth). Si une CI sans login devait l'exécuter, il faudrait `ANTHROPIC_API_KEY` dans l'environnement.

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json .gitignore
git commit -m "chore: add agent SDK and ws deps, ignore generated manifest"
```

---

## Task 2: intentRouter

Classe un texte (issu du STT, en français) en une intention. Insensible à la casse et aux accents. Ordre de priorité : `end_session` > `rescan` > `open_project` > `forward`.

**Files:**
- Create: `lib/intentRouter.js`
- Test: `tests/intentRouter.test.js`

- [ ] **Step 1: Écrire le test qui échoue**

```javascript
// tests/intentRouter.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyIntent } from '../lib/intentRouter.js';

test('open_project extrait le nom du projet', () => {
  assert.deepEqual(classifyIntent('va dans le repo bourse'), { intent: 'open_project', arg: 'bourse' });
  assert.deepEqual(classifyIntent('ouvre le projet trading game'), { intent: 'open_project', arg: 'trading game' });
  assert.deepEqual(classifyIntent('place toi dans le dossier go'), { intent: 'open_project', arg: 'go' });
});

test('end_session reconnu (et prioritaire sur open)', () => {
  assert.equal(classifyIntent('termine la session').intent, 'end_session');
  assert.equal(classifyIntent('ferme la session claude').intent, 'end_session');
  assert.equal(classifyIntent('arrête claude code').intent, 'end_session');
});

test('rescan reconnu', () => {
  assert.equal(classifyIntent('rafraîchis la liste des projets').intent, 'rescan');
  assert.equal(classifyIntent('recharge la liste des projets').intent, 'rescan');
});

test('le reste est forward', () => {
  assert.deepEqual(classifyIntent('ajoute un test sur le parseur'), { intent: 'forward' });
  assert.deepEqual(classifyIntent('oui vas-y'), { intent: 'forward' });
});
```

- [ ] **Step 2: Lancer le test, vérifier l'échec**

Run: `node --test tests/intentRouter.test.js`
Expected: FAIL (`Cannot find module '../lib/intentRouter.js'`).

- [ ] **Step 3: Implémenter le module**

```javascript
// lib/intentRouter.js
function normalize(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // retire les accents
    .trim();
}

const END_SESSION = /\b(termine|ferme|fermer|arrete|arreter|quitte|stoppe|stop)\b.*\b(session|claude|code)\b/;
const RESCAN = /\b(rafraichi|rafraichis|recharge|reactualise|rescanne?|scanne?|met[s]? a jour)\b.*\b(liste|projet|projets)\b/;
const OPEN = /\b(va|aller|aller dans|ouvre|ouvrir|passe|place|deplace|deplace toi|place toi)\b.*\b(repo|projet|dossier|depot)\b\s+(.+)$/;

export function classifyIntent(rawText) {
  const text = normalize(rawText);
  if (END_SESSION.test(text)) return { intent: 'end_session' };
  if (RESCAN.test(text)) return { intent: 'rescan' };
  const open = text.match(OPEN);
  if (open) return { intent: 'open_project', arg: open[3].trim() };
  return { intent: 'forward' };
}
```

- [ ] **Step 4: Lancer le test, vérifier le succès**

Run: `node --test tests/intentRouter.test.js`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/intentRouter.js tests/intentRouter.test.js
git commit -m "feat: add intent router for voice commands"
```

---

## Task 3: asyncQueue

File asynchrone itérable : `push(v)` ajoute une valeur, `end()` clôt l'itération. Sert à alimenter le SDK en tours utilisateur au fil de l'eau.

**Files:**
- Create: `lib/asyncQueue.js`
- Test: `tests/asyncQueue.test.js`

- [ ] **Step 1: Écrire le test qui échoue**

```javascript
// tests/asyncQueue.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAsyncQueue } from '../lib/asyncQueue.js';

test('itère les valeurs poussées puis se termine sur end()', async () => {
  const q = createAsyncQueue();
  const out = [];
  const consumer = (async () => {
    for await (const v of q.iterable) out.push(v);
  })();
  q.push('a');
  q.push('b');
  q.end();
  await consumer;
  assert.deepEqual(out, ['a', 'b']);
});

test('next() en attente est résolu par un push ultérieur', async () => {
  const q = createAsyncQueue();
  const it = q.iterable[Symbol.asyncIterator]();
  const pending = it.next();
  q.push('x');
  assert.deepEqual(await pending, { value: 'x', done: false });
});
```

- [ ] **Step 2: Lancer le test, vérifier l'échec**

Run: `node --test tests/asyncQueue.test.js`
Expected: FAIL (module introuvable).

- [ ] **Step 3: Implémenter le module**

```javascript
// lib/asyncQueue.js
export function createAsyncQueue() {
  const values = [];
  let resolveNext = null;
  let ended = false;

  function push(v) {
    if (ended) return;
    if (resolveNext) {
      const r = resolveNext;
      resolveNext = null;
      r({ value: v, done: false });
    } else {
      values.push(v);
    }
  }

  function end() {
    ended = true;
    if (resolveNext) {
      const r = resolveNext;
      resolveNext = null;
      r({ value: undefined, done: true });
    }
  }

  const iterable = {
    [Symbol.asyncIterator]() {
      return {
        next() {
          if (values.length) return Promise.resolve({ value: values.shift(), done: false });
          if (ended) return Promise.resolve({ value: undefined, done: true });
          return new Promise((res) => { resolveNext = res; });
        },
        return() {
          ended = true;
          return Promise.resolve({ value: undefined, done: true });
        },
      };
    },
  };

  return { push, end, iterable };
}
```

- [ ] **Step 4: Lancer le test, vérifier le succès**

Run: `node --test tests/asyncQueue.test.js`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/asyncQueue.js tests/asyncQueue.test.js
git commit -m "feat: add async queue for streaming SDK input"
```

---

## Task 4: projectRegistry

Scanne les deux racines (dossiers uniquement, exclut fichiers et cachés), lit/écrit le manifest, et fait le fuzzy-match nom→projet (exact > préfixe > sous-chaîne > distance).

**Files:**
- Create: `lib/projectRegistry.js`
- Test: `tests/projectRegistry.test.js`

- [ ] **Step 1: Écrire le test qui échoue**

```javascript
// tests/projectRegistry.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scan, writeManifest, readManifest, match } from '../lib/projectRegistry.js';

function makeTree() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'reg-'));
  const a = path.join(base, 'github.com');
  const b = path.join(base, 'github.mpi-internal.com');
  fs.mkdirSync(path.join(a, 'bourse'), { recursive: true });
  fs.mkdirSync(path.join(a, 'trading-game'), { recursive: true });
  fs.mkdirSync(path.join(a, '.idea'), { recursive: true });
  fs.writeFileSync(path.join(a, 'livraison.xlsx'), 'x');
  fs.mkdirSync(path.join(b, 'go'), { recursive: true });
  fs.mkdirSync(path.join(b, 'go-bis'), { recursive: true });
  return { base, roots: [a, b] };
}

test('scan ne liste que les dossiers racine, ignore fichiers et cachés', () => {
  const { roots } = makeTree();
  const m = scan(roots);
  const names = m.projects.map((p) => p.name).sort();
  assert.deepEqual(names, ['bourse', 'go', 'go-bis', 'trading-game']);
  assert.ok(m.projects.every((p) => fs.existsSync(p.path)));
});

test('writeManifest/readManifest round-trip', () => {
  const { roots } = makeTree();
  const m = scan(roots);
  const file = path.join(os.tmpdir(), `man-${Math.floor(m.projects.length)}-${roots[0].length}.json`);
  writeManifest(file, m);
  const back = readManifest(file);
  assert.deepEqual(back.projects, m.projects);
});

test('match : exact gagne sur préfixe ; sous-chaîne ; null si rien', () => {
  const { roots } = makeTree();
  const { projects } = scan(roots);
  assert.equal(match('go', projects).name, 'go');           // exact bat go-bis
  assert.equal(match('bourse', projects).name, 'bourse');   // exact
  assert.equal(match('trading', projects).name, 'trading-game'); // préfixe/sous-chaîne
  assert.equal(match('zzzzzz', projects), null);            // rien de proche
});
```

- [ ] **Step 2: Lancer le test, vérifier l'échec**

Run: `node --test tests/projectRegistry.test.js`
Expected: FAIL (module introuvable).

- [ ] **Step 3: Implémenter le module**

```javascript
// lib/projectRegistry.js
import fs from 'node:fs';
import path from 'node:path';

// Racines par défaut (surchargées par l'appelant / l'env).
export const DEFAULT_ROOTS = [
  '/home/parrochia/go/src/github.com',
  '/home/parrochia/go/src/github.mpi-internal.com',
];

export function scan(roots = DEFAULT_ROOTS) {
  const projects = [];
  for (const root of roots) {
    let entries = [];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue; // racine absente : on ignore
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      if (e.name.startsWith('.')) continue;
      projects.push({ name: e.name, path: path.join(root, e.name), root: path.basename(root) });
    }
  }
  return { generatedAt: new Date().toISOString(), roots, projects };
}

export function writeManifest(file, manifest) {
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2));
}

export function readManifest(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
    }
  }
  return d[m][n];
}

function score(query, name) {
  const q = query.toLowerCase().replace(/\s+/g, '-');
  const n = name.toLowerCase();
  if (q === n) return 1000;
  if (n.startsWith(q)) return 500 - (n.length - q.length);
  if (n.includes(q)) return 300 - (n.length - q.length);
  const dist = levenshtein(q, n);
  if (dist <= Math.max(2, Math.floor(n.length / 3))) return 100 - dist;
  return -1;
}

export function match(query, projects) {
  let best = null;
  let bestScore = 0;
  for (const p of projects) {
    const s = score(query, p.name);
    if (s > bestScore) { bestScore = s; best = p; }
  }
  return best; // null si aucun score > 0
}
```

- [ ] **Step 4: Lancer le test, vérifier le succès**

Run: `node --test tests/projectRegistry.test.js`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/projectRegistry.js tests/projectRegistry.test.js
git commit -m "feat: add project registry (scan, manifest, fuzzy match)"
```

---

## Task 5: permissionGate

Classe un appel d'outil en `auto` ou `risky`. Risqué : outils shell (`Bash`), et toute écriture/édition dont le chemin sort du `cwd`. Le reste (Read, Grep, Glob, Edit/Write dans le repo) est automatique.

**Files:**
- Create: `lib/permissionGate.js`
- Test: `tests/permissionGate.test.js`

- [ ] **Step 1: Écrire le test qui échoue**

```javascript
// tests/permissionGate.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../lib/permissionGate.js';

const cwd = '/home/u/repo';

test('lecture/recherche/édition dans le repo = auto', () => {
  assert.equal(classify('Read', { file_path: '/home/u/repo/a.js' }, { cwd }), 'auto');
  assert.equal(classify('Grep', { pattern: 'x' }, { cwd }), 'auto');
  assert.equal(classify('Edit', { file_path: '/home/u/repo/sub/b.js' }, { cwd }), 'auto');
  assert.equal(classify('Write', { file_path: '/home/u/repo/c.js' }, { cwd }), 'auto');
});

test('shell = risky', () => {
  assert.equal(classify('Bash', { command: 'ls' }, { cwd }), 'risky');
});

test('écriture hors du cwd = risky', () => {
  assert.equal(classify('Write', { file_path: '/home/u/autre/x.js' }, { cwd }), 'risky');
  assert.equal(classify('Edit', { file_path: '/home/u/repo/../escape.js' }, { cwd }), 'risky');
});
```

- [ ] **Step 2: Lancer le test, vérifier l'échec**

Run: `node --test tests/permissionGate.test.js`
Expected: FAIL (module introuvable).

- [ ] **Step 3: Implémenter le module**

```javascript
// lib/permissionGate.js
import path from 'node:path';

const SHELL_TOOLS = new Set(['Bash', 'BashOutput', 'KillShell', 'KillBash']);
const PATH_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

function isInside(target, cwd) {
  const resolved = path.resolve(cwd, target);
  const rel = path.relative(cwd, resolved);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function classify(toolName, input, { cwd }) {
  if (SHELL_TOOLS.has(toolName)) return 'risky';
  if (PATH_TOOLS.has(toolName)) {
    const p = input.file_path || input.path || input.notebook_path;
    if (p && !isInside(p, cwd)) return 'risky';
  }
  return 'auto';
}
```

- [ ] **Step 4: Lancer le test, vérifier le succès**

Run: `node --test tests/permissionGate.test.js`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/permissionGate.js tests/permissionGate.test.js
git commit -m "feat: add permission gate (auto vs risky tool classification)"
```

---

## Task 6: voiceSummarizer

Convertit le texte assistant et les appels d'outils en phrases courtes à lire (sans markdown ni émoji, cohérent avec le prompt oral existant).

**Files:**
- Create: `lib/voiceSummarizer.js`
- Test: `tests/voiceSummarizer.test.js`

- [ ] **Step 1: Écrire le test qui échoue**

```javascript
// tests/voiceSummarizer.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeTool, permissionSummary, summarizeText, summarizeResult } from '../lib/voiceSummarizer.js';

test('summarizeTool décrit l\'action en une phrase', () => {
  assert.match(summarizeTool('Edit', { file_path: '/r/parseur.go' }), /modifie.*parseur\.go/i);
  assert.match(summarizeTool('Read', { file_path: '/r/main.go' }), /lis.*main\.go/i);
  assert.match(summarizeTool('Grep', { pattern: 'foo' }), /recherche/i);
});

test('permissionSummary formule une demande de confirmation', () => {
  const s = permissionSummary('Bash', { command: 'git push origin main' });
  assert.match(s, /git push origin main/);
  assert.match(s, /autorise/i);
});

test('summarizeText retire markdown et émojis', () => {
  const out = summarizeText('## Titre\n- **gras** ici 🚀');
  assert.doesNotMatch(out, /[#*]/);
  assert.doesNotMatch(out, /🚀/u);
  assert.match(out, /Titre/);
});

test('summarizeResult annonce la fin', () => {
  assert.match(summarizeResult({ type: 'result', subtype: 'success', result: 'Test ajouté.' }), /Test ajout/i);
  assert.match(summarizeResult({ type: 'result', subtype: 'error', result: '' }), /erreur/i);
});
```

- [ ] **Step 2: Lancer le test, vérifier l'échec**

Run: `node --test tests/voiceSummarizer.test.js`
Expected: FAIL (module introuvable).

- [ ] **Step 3: Implémenter le module**

```javascript
// lib/voiceSummarizer.js
import path from 'node:path';

function base(p) {
  return p ? path.basename(p) : '';
}

export function summarizeTool(toolName, input = {}) {
  switch (toolName) {
    case 'Read':       return `Je lis ${base(input.file_path)}.`;
    case 'Edit':
    case 'MultiEdit':  return `Je modifie ${base(input.file_path)}.`;
    case 'Write':      return `J'écris ${base(input.file_path)}.`;
    case 'Grep':       return `Je recherche dans le code.`;
    case 'Glob':       return `Je cherche des fichiers.`;
    case 'Bash':       return `J'exécute une commande.`;
    default:           return `J'utilise l'outil ${toolName}.`;
  }
}

export function permissionSummary(toolName, input = {}) {
  if (toolName === 'Bash') {
    return `Claude veut exécuter la commande : ${input.command}. J'autorise ?`;
  }
  const p = input.file_path || input.path;
  return `Claude veut ${summarizeTool(toolName, input).toLowerCase().replace(/\.$/, '')}${p ? ` (${p})` : ''}, hors du projet. J'autorise ?`;
}

export function summarizeText(text = '') {
  return text
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '') // émojis/symboles
    .replace(/[#*`_>~]/g, '')                               // markdown
    .replace(/\s+/g, ' ')
    .trim();
}

export function summarizeResult(msg) {
  if (msg.subtype === 'success') {
    const tail = summarizeText(msg.result || '');
    return tail ? `C'est fait. ${tail}` : `C'est fait.`;
  }
  return `La session a rencontré une erreur.`;
}
```

- [ ] **Step 4: Lancer le test, vérifier le succès**

Run: `node --test tests/voiceSummarizer.test.js`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/voiceSummarizer.js tests/voiceSummarizer.test.js
git commit -m "feat: add voice summarizer for tool/text/result events"
```

---

## Task 7: claudeSession

Cycle de vie d'UNE session Claude Code via le SDK. `queryFn` est injectable pour tester sans vrai Claude.

**Files:**
- Create: `lib/claudeSession.js`
- Test: `tests/claudeSession.test.js`

- [ ] **Step 1: Écrire le test qui échoue**

```javascript
// tests/claudeSession.test.js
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
```

- [ ] **Step 2: Lancer le test, vérifier l'échec**

Run: `node --test tests/claudeSession.test.js`
Expected: FAIL (module introuvable).

- [ ] **Step 3: Implémenter le module**

```javascript
// lib/claudeSession.js
import { query } from '@anthropic-ai/claude-agent-sdk';
import { createAsyncQueue } from './asyncQueue.js';

export function createClaudeSession({ queryFn = query } = {}) {
  let input = null;
  let abort = null;
  let running = false;

  async function start({ cwd, canUseTool, onMessage, onError }) {
    if (running) throw new Error('session already running');
    input = createAsyncQueue();
    abort = new AbortController();
    running = true;

    const q = queryFn({
      prompt: input.iterable,
      options: { cwd, canUseTool, permissionMode: 'default', abortController: abort },
    });

    (async () => {
      try {
        for await (const message of q) onMessage(message);
      } catch (err) {
        if (!abort.signal.aborted) onError(err);
      } finally {
        running = false;
      }
    })();
  }

  function send(text) {
    if (!running) throw new Error('no active session');
    input.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null });
  }

  async function stop() {
    if (!running) return;
    abort.abort();
    input.end();
    running = false;
  }

  return { start, send, stop, isRunning: () => running };
}
```

- [ ] **Step 4: Lancer le test, vérifier le succès**

Run: `node --test tests/claudeSession.test.js`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/claudeSession.js tests/claudeSession.test.js
git commit -m "feat: add Claude Code session wrapper over Agent SDK"
```

---

## Task 8: connectionHandler

Orchestration par connexion : route les intentions, démarre/arrête la session, câble `canUseTool` (auto vs confirmation vocale) et les résumés vocaux. Dépendances injectées → testable avec un faux `session` et un `send` capturé.

**Files:**
- Create: `lib/connectionHandler.js`
- Test: `tests/connectionHandler.test.js`

- [ ] **Step 1: Écrire le test qui échoue**

```javascript
// tests/connectionHandler.test.js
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
```

- [ ] **Step 2: Lancer le test, vérifier l'échec**

Run: `node --test tests/connectionHandler.test.js`
Expected: FAIL (module introuvable).

- [ ] **Step 3: Implémenter le module**

```javascript
// lib/connectionHandler.js
import { classifyIntent } from './intentRouter.js';
import { classify as classifyTool } from './permissionGate.js';
import { summarizeTool, summarizeText, summarizeResult, permissionSummary } from './voiceSummarizer.js';

export function createConnectionHandler({ session, registry, manifestPath, projectsRoots, send }) {
  let manifest = registry.readManifest(manifestPath);
  if (!manifest) {
    manifest = registry.scan(projectsRoots);
    registry.writeManifest(manifestPath, manifest);
  }
  let cwd = null;
  let pendingPermission = null;

  function rescan() {
    manifest = registry.scan(projectsRoots);
    registry.writeManifest(manifestPath, manifest);
    send({ type: 'say', text: `Liste mise à jour, ${manifest.projects.length} projets trouvés.` });
  }

  async function startSession(targetCwd) {
    cwd = targetCwd;
    await session.start({
      cwd: targetCwd,
      canUseTool: async (toolName, input) => {
        const klass = classifyTool(toolName, input, { cwd: targetCwd });
        if (klass === 'auto') {
          send({ type: 'say', text: summarizeTool(toolName, input) });
          return { behavior: 'allow' };
        }
        send({ type: 'permission_request', summary: permissionSummary(toolName, input) });
        const allow = await new Promise((res) => { pendingPermission = res; });
        pendingPermission = null;
        return allow ? { behavior: 'allow' } : { behavior: 'deny', message: 'Refusé par l’utilisateur.' };
      },
      onMessage: (msg) => {
        if (msg.type === 'assistant') {
          for (const block of msg.message.content) {
            if (block.type === 'text' && block.text.trim()) {
              send({ type: 'transcript', role: 'assistant', text: block.text });
              send({ type: 'say', text: summarizeText(block.text) });
            }
          }
        } else if (msg.type === 'result') {
          send({ type: 'say', text: summarizeResult(msg) });
          send({ type: 'state', value: 'idle' });
        }
      },
      onError: (err) => {
        send({ type: 'say', text: `La session Claude a rencontré une erreur : ${err.message}. Je l'ai fermée.` });
        send({ type: 'state', value: 'idle' });
      },
    });
  }

  async function onUtterance(text) {
    const { intent, arg } = classifyIntent(text);
    if (intent === 'rescan') return rescan();
    if (intent === 'end_session') {
      if (session.isRunning()) await session.stop();
      send({ type: 'say', text: 'Session Claude Code fermée. Je reste à l’écoute.' });
      send({ type: 'state', value: 'idle' });
      return;
    }
    if (intent === 'open_project') {
      const m = registry.match(arg, manifest.projects);
      if (!m) {
        send({ type: 'say', text: `Je ne trouve pas de projet proche de ${arg}. Dis "rafraîchis la liste" si tu viens de l'ajouter.` });
        return;
      }
      if (session.isRunning()) await session.stop();
      await startSession(m.path);
      send({ type: 'say', text: `J'ouvre ${m.name} dans ${m.root}. Que veux-tu faire ?` });
      return;
    }
    // forward
    if (!session.isRunning()) {
      send({ type: 'say', text: 'Aucun projet ouvert. Dis-moi d’abord dans quel repo aller.' });
      return;
    }
    send({ type: 'state', value: 'working' });
    send({ type: 'transcript', role: 'user', text });
    session.send(text);
  }

  function onPermissionReply(allow) {
    if (pendingPermission) pendingPermission(allow);
  }

  async function onMessage(raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'utterance') return onUtterance(msg.text);
    if (msg.type === 'permission_reply') return onPermissionReply(msg.allow);
  }

  return { onMessage, onUtterance, onPermissionReply };
}
```

- [ ] **Step 4: Lancer le test, vérifier le succès**

Run: `node --test tests/connectionHandler.test.js`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/connectionHandler.js tests/connectionHandler.test.js
git commit -m "feat: add per-connection orchestration handler"
```

---

## Task 9: Câblage WebSocket dans server.js

Ajoute un `WebSocketServer` sur `/ws` qui crée une session + un handler par connexion. Le POST `/session` (OpenAI) reste intact.

**Files:**
- Modify: `server.js`

- [ ] **Step 1: Ajouter les imports en haut de `server.js`**

Après les imports existants (`server.js:1-4`), ajouter :

```javascript
import { WebSocketServer } from 'ws';
import { createClaudeSession } from './lib/claudeSession.js';
import { createConnectionHandler } from './lib/connectionHandler.js';
import * as registry from './lib/projectRegistry.js';
```

- [ ] **Step 2: Déclarer la config racines/manifest près des autres constantes (`server.js:8-9`)**

```javascript
const PROJECTS_ROOTS = (process.env.PROJECTS_ROOTS
  ? process.env.PROJECTS_ROOTS.split(',')
  : registry.DEFAULT_ROOTS);
const MANIFEST_PATH = path.join(__dirname, 'projects.json');
```

- [ ] **Step 3: Brancher le WebSocketServer juste après `const server = app.listen(...)` (`server.js:50-60`)**

```javascript
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws) => {
  const session = createClaudeSession();
  const handler = createConnectionHandler({
    session,
    registry,
    manifestPath: MANIFEST_PATH,
    projectsRoots: PROJECTS_ROOTS,
    send: (obj) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj)); },
  });
  ws.on('message', (data) => handler.onMessage(data.toString()));
  ws.on('close', () => { if (session.isRunning()) session.stop(); });
});
```

- [ ] **Step 4: Démarrer le serveur et vérifier qu'il boote sans erreur**

Run: `node server.js` (puis Ctrl-C)
Expected: log « Oral lancé sur http://localhost:3000 », aucune exception. La connexion `/ws` est disponible.

- [ ] **Step 5: Commit**

```bash
git add server.js
git commit -m "feat: wire WebSocket coding-assistant endpoint into server"
```

---

## Task 10: Client navigateur — échange WebSocket

Réécrit le chemin « Anthropic » : au lieu d'appeler Claude en direct (`callClaude`), le client ouvre un WebSocket vers le serveur. Le STT envoie `{type:"utterance"}` (ou `{type:"permission_reply"}` quand une confirmation est attendue) ; les `{type:"say"}` / `{type:"permission_request"}` sont lus en TTS via une **file** (les résumés arrivent en flux, plusieurs messages). Le mode codage ne nécessite **plus de clé navigateur**.

> Symboles réels du fichier (vérifiés) à réutiliser : `STATES`, `currentState`, `setState`, `showError`, `clearError`, `appendTranscript(line)` (prend UNE chaîne du type `'YOU: ...'` / `'AI: ...'`), `speakText(text)` (Promise), `recognition`, `aiSpeaking`, `micStream`, `getProvider`, `getStoredKey`, `startOpenAI`, `els`.

**Files:**
- Modify: `public/client.js`

- [ ] **Step 1: Ajouter l'état WebSocket + file TTS et les helpers**

Ajouter dans `public/client.js` juste après `speakText` (vers `public/client.js:325`) :

```javascript
let ws = null;
let awaitingPermission = false;
const sayQueue = [];

function connectWs() {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(`ws://${location.host}/ws`);
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('WebSocket indisponible'));
    ws.onmessage = (ev) => handleServerMessage(JSON.parse(ev.data));
    ws.onclose = () => { ws = null; };
  });
}

function handleServerMessage(msg) {
  if (msg.type === 'say' || msg.type === 'permission_request') {
    if (msg.type === 'permission_request') awaitingPermission = true;
    enqueueSay(msg.text || msg.summary);
  } else if (msg.type === 'transcript') {
    appendTranscript((msg.role === 'user' ? 'YOU: ' : 'AI: ') + msg.text);
  } else if (msg.type === 'state') {
    if (currentState !== STATES.IDLE) {
      setState(msg.value === 'working' ? STATES.SPEAKING : STATES.LISTENING);
    }
  }
}

// File TTS : lit les messages dans l'ordre, met la reco en pause pendant la
// synthèse (évite que le micro recapture la voix de l'IA), puis la relance.
async function enqueueSay(text) {
  sayQueue.push(text);
  if (aiSpeaking) return; // un player tourne déjà
  aiSpeaking = true;
  try { if (recognition) recognition.abort(); } catch {}
  while (sayQueue.length) {
    setState(STATES.SPEAKING);
    await speakText(sayQueue.shift());
  }
  aiSpeaking = false;
  if (currentState !== STATES.IDLE) {
    setState(STATES.LISTENING);
    try { if (recognition) recognition.start(); } catch {}
  }
}
```

- [ ] **Step 2: Réécrire `startAnthropic` pour piloter le WebSocket (sans clé)**

Remplacer toute la fonction `startAnthropic` (`public/client.js:355-420` environ) par :

```javascript
async function startAnthropic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) throw new Error('Web Speech API non disponible. Utilise Chrome / Edge.');
  if (!window.speechSynthesis) throw new Error('speechSynthesis non disponible.');

  setState(STATES.CONNECTING);
  await connectWs();
  micStream = await navigator.mediaDevices.getUserMedia({ audio: true });

  recognition = new SR();
  recognition.lang = 'fr-FR';
  recognition.continuous = true;
  recognition.interimResults = false;

  recognition.onresult = (event) => {
    if (aiSpeaking) return;
    const last = event.results[event.results.length - 1];
    if (!last.isFinal) return;
    const text = (last[0].transcript || '').trim();
    if (!text) return;

    appendTranscript('YOU: ' + text);
    if (awaitingPermission) {
      awaitingPermission = false;
      const allow = /\b(oui|ok|vas[- ]?y|autorise|d'accord|valide|c'est bon)\b/i.test(text);
      ws.send(JSON.stringify({ type: 'permission_reply', allow }));
    } else {
      ws.send(JSON.stringify({ type: 'utterance', text }));
    }
  };

  recognition.onerror = (event) => {
    if (event.error === 'no-speech' || event.error === 'aborted') return;
    showError('SpeechRecognition: ' + event.error);
  };

  recognition.onend = () => {
    if (currentState !== STATES.IDLE && !aiSpeaking) {
      try { recognition.start(); } catch {}
    }
  };

  recognition.start();
  setState(STATES.LISTENING);
  enqueueSay('Assistant de codage prêt. Dans quel repo veux-tu aller ?');
}
```

- [ ] **Step 3: Fermer le WebSocket dans `stopAnthropic`**

Dans `stopAnthropic` (`public/client.js:425` environ), ajouter avant `setState(STATES.IDLE);` :

```javascript
  if (ws) { try { ws.close(); } catch {} ws = null; }
  sayQueue.length = 0;
  awaitingPermission = false;
```

- [ ] **Step 4: Retirer l'exigence de clé pour le provider Anthropic**

Remplacer `startConversation` (`public/client.js:445-456` environ) par :

```javascript
async function startConversation() {
  clearError();
  const provider = getProvider();
  if (provider === 'anthropic') return startAnthropic();
  // OpenAI : clé toujours requise
  const apiKey = getStoredKey();
  if (!apiKey) {
    openKeyPanel();
    els.keyInput.focus();
    throw new Error('Aucune clé configurée pour ce provider. Renseigne-la dans le panneau.');
  }
  if (provider === 'openai') return startOpenAI(apiKey);
  throw new Error('Provider inconnu : ' + provider);
}
```

- [ ] **Step 5: Supprimer le code mort du chemin Anthropic direct**

Supprimer les symboles devenus inutilisés : la fonction `callClaude` (`public/client.js:327-352`), la variable `anthropicHistory` (sa déclaration `let anthropicHistory` et tout usage résiduel), et les constantes `MODEL_ANTHROPIC` (`public/client.js:33`) et `INSTRUCTIONS` (`public/client.js:34-41`).

Run: `grep -nE "callClaude|anthropicHistory|MODEL_ANTHROPIC|INSTRUCTIONS" public/client.js`
Expected: aucun résultat après suppression.

- [ ] **Step 6: Vérification manuelle**

Run: `make run`, ouvrir `http://localhost:3000`, choisir le provider Anthropic, **Start conversation** (aucune clé demandée).
Expected (script de test oral) :
1. Dire « va dans le repo bourse » → l'IA répond « J'ouvre bourse… ».
2. Dire « liste les fichiers » → l'IA résume les actions (« Je cherche des fichiers », etc.).
3. Déclencher une commande shell → l'IA demande confirmation ; dire « oui » → exécution ; « non » → « Annulé. ».
4. Dire « termine la session » → « Session Claude Code fermée. Je reste à l'écoute. » et l'onglet reste vivant (on peut rouvrir un repo sans recharger).

- [ ] **Step 7: Commit**

```bash
git add public/client.js
git commit -m "feat: wire browser client to coding-assistant WebSocket"
```

---

## Task 11: Mise à jour de la doc & passe finale

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Lancer toute la suite de tests**

Run: `npm test`
Expected: tous les fichiers `tests/*.test.js` passent.

- [ ] **Step 2: Mettre à jour le README**

Ajouter une section « Mode assistant de codage » décrivant : commandes vocales (« va dans le repo X », « rafraîchis la liste des projets », « termine la session »), le modèle « auto sauf risqué », le fait que l'auth Claude Code côté serveur vient du login `claude` de la machine, et la variable `PROJECTS_ROOTS`.

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: document voice coding assistant mode"
```

---

## Notes de mise en œuvre

- **Auth SDK :** `query()` réutilise l'auth de la CLI `claude` (ou `ANTHROPIC_API_KEY` dans l'env). Aucune clé navigateur n'est nécessaire en mode codage (STT/TTS sont des API navigateur gratuites).
- **`projects.json`** est machine-spécifique (chemins absolus) et ignoré par git.
- **Une seule session** : `connectionHandler` ferme la session courante avant d'en ouvrir une nouvelle, et `end_session` la ferme sans toucher au serveur ni au WebSocket.
- **Verrouillage `cwd`** assuré par `permissionGate` : toute écriture hors du dossier projet bascule en confirmation vocale.
- **`public/client.js`** : les noms `speak`/`setState`/`appendTranscript`/`startSpeechRecognition`/`STATES`/`startAnthropic` doivent être alignés sur les symboles réels du fichier au moment de l'implémentation (le fichier existe déjà avec sa logique STT/TTS).

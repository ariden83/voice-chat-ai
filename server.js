import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createClaudeSession } from './lib/claudeSession.js';
import { createConnectionHandler } from './lib/connectionHandler.js';
import { createIntentInterpreter } from './lib/intentInterpreter.js';
import * as registry from './lib/projectRegistry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = parseInt(process.env.PORT || '3000', 10);
const OPEN_BROWSER = process.env.OPEN_BROWSER === 'true';
const PROJECTS_ROOTS = (process.env.PROJECTS_ROOTS
  ? process.env.PROJECTS_ROOTS.split(',')
  : registry.DEFAULT_ROOTS);
const MANIFEST_PATH = path.join(__dirname, 'projects.json');

const app = express();

app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - start;
    const ts = new Date().toISOString().slice(11, 23);
    console.log(`${ts} ${req.method} ${req.originalUrl} → ${res.statusCode} (${ms}ms)`);
  });
  next();
});

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.post('/session', async (req, res) => {
  const apiKey = req.get('X-OpenAI-Key');
  if (!apiKey) {
    return res.status(400).json({ error: 'Missing X-OpenAI-Key header' });
  }
  try {
    const r = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(req.body || {}),
    });
    const text = await r.text();
    res
      .status(r.status)
      .type(r.headers.get('content-type') || 'application/json')
      .send(text);
  } catch (err) {
    res.status(502).json({ error: `OpenAI request failed: ${err.message}` });
  }
});

const server = app.listen(PORT, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Oral lancé sur ${url}`);
  console.log('Configure ta clé OpenAI dans le panneau bas-droit du navigateur.');
  console.log('Ctrl-C pour arrêter.');
  if (OPEN_BROWSER) {
    import('node:child_process').then(({ spawn }) => {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    });
  }
});

// Interprète d'intention (fallback LLM pour les commandes vocales mal transcrites).
// Activé uniquement si une clé est fournie ; sinon on reste sur la regex seule.
const interpret = process.env.ANTHROPIC_API_KEY ? createIntentInterpreter() : undefined;
if (!interpret) {
  console.log('ANTHROPIC_API_KEY absente : interprétation LLM des commandes vocales désactivée (regex seule).');
}

const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws) => {
  const session = createClaudeSession();
  const handler = createConnectionHandler({
    session,
    registry,
    manifestPath: MANIFEST_PATH,
    projectsRoots: PROJECTS_ROOTS,
    interpret,
    send: (obj) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj)); },
  });
  ws.on('message', (data) => handler.onMessage(data.toString()));
  ws.on('close', () => handler.onClose());
});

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

export { server };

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

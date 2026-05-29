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
  assert.equal(match('go', projects).name, 'go');
  assert.equal(match('bourse', projects).name, 'bourse');
  assert.equal(match('trading', projects).name, 'trading-game');
  assert.equal(match('zzzzzz', projects), null);
});

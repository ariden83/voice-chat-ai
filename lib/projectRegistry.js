import fs from 'node:fs';
import path from 'node:path';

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
      continue;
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
  return best;
}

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

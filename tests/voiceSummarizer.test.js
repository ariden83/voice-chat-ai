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

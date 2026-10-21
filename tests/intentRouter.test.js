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

test('list_projects reconnu sur formulation interrogative ou « disponible »', () => {
  assert.equal(classifyIntent('quels sont les repos disponibles').intent, 'list_projects');
  assert.equal(classifyIntent('quels projets').intent, 'list_projects');
  assert.equal(classifyIntent('liste les projets disponibles').intent, 'list_projects');
  assert.equal(classifyIntent('quels dossiers').intent, 'list_projects');
  // STT déforme « repos » : on doit quand même reconnaître via « quels … disponibles »
  assert.equal(classifyIntent('quels sont les Ripaux disponibles').intent, 'list_projects');
  assert.equal(classifyIntent('quels sont les répo disponibles').intent, 'list_projects');
});

test('list_projects ne capte pas une requête de codage ni un rescan', () => {
  assert.equal(classifyIntent('rafraîchis la liste des projets').intent, 'rescan');
  assert.deepEqual(classifyIntent('ajoute la liste des projets dans le readme'), { intent: 'forward' });
});

test('le reste est forward', () => {
  assert.deepEqual(classifyIntent('ajoute un test sur le parseur'), { intent: 'forward' });
  assert.deepEqual(classifyIntent('oui vas-y'), { intent: 'forward' });
});

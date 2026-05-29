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

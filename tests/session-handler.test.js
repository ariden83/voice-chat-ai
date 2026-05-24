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

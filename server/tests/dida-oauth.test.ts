import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';

// Fixed values for this test; config reads the environment once, at import.
Object.assign(process.env, {
  DIDA_STORE: 'database',
  DIDA_TOKEN_SECRET: 'test-secret-0123456789abcdef0123456789abcdef',
  DIDA_CLIENT_ID: 'cems',
  DIDA_CLIENT_SECRET: 'client-secret',
  DIDA_REDIRECT_URI: 'https://api.example.test/api/dida/oauth/callback',
  CLOUDBASE_PUBLISHABLE_KEY: 'publishable',
});
const { default: express } = await import('express');
const oauth = await import('../src/dida/oauth.js');
const { didaRouter } = await import('../src/dida/routes.js');

const memory = (): import('../src/dida/oauth.js').DidaStore => ({ async load() { return {}; }, async save() { throw new Error('must not save'); } });

test('the provider uses the client Dida registered and its single redirect URI', () => {
  const provider = oauth.didaOAuthProvider('hotel', {}, memory());
  assert.deepEqual(provider.clientInformation(), { client_id: 'cems', client_secret: 'client-secret' });
  assert.equal(String(provider.redirectUrl), 'https://api.example.test/api/dida/oauth/callback');
  assert.deepEqual(provider.clientMetadata.redirect_uris, ['https://api.example.test/api/dida/oauth/callback']);
  assert.equal(oauth.didaOAuthProvider('flight', {}, memory()).clientMetadata.scope, 'flight:search:read');
});

test('a callback state must be sealed for OAuth with the server secret', async () => {
  const secret = process.env.DIDA_TOKEN_SECRET!;
  for (const state of ['garbage', 'v1.a.b.c', oauth.sealDidaSession({ tokens: { access_token: 'x', token_type: 'bearer' } }, secret)]) {
    await assert.rejects(oauth.finishDidaAuthorization(state, 'code', memory(), secret), oauth.DidaAuthorizationRequired);
  }
});

test('sealed sessions open only with the same secret', () => {
  const session = { tokens: { access_token: 'a', token_type: 'bearer', refresh_token: 'r' } };
  const sealed = oauth.sealDidaSession(session, 'one');
  assert.deepEqual(oauth.openDidaSession(sealed, 'one'), session);
  assert.throws(() => oauth.openDidaSession(sealed, 'two'));
});

test('authorization start needs the admin key and the callback rejects incomplete or forged results', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/dida', didaRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/dida';
  try {
    for (const key of [undefined, 'wrong']) {
      const res = await fetch(base + '/oauth/start', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { 'X-Dida-Admin-Key': key } : {}) }, body: '{"kind":"hotel"}',
      });
      assert.equal(res.status, 403);
    }
    const unknownKind = await fetch(base + '/oauth/start', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Dida-Admin-Key': process.env.DIDA_TOKEN_SECRET! }, body: '{"kind":"order"}',
    });
    assert.equal(unknownKind.status, 400);
    const missing = await fetch(base + '/oauth/callback?state=x');
    assert.equal(missing.status, 400);
    const denied = await fetch(base + '/oauth/callback?error=access_denied&state=x&code=y');
    assert.equal(denied.status, 400);
    const forged = await fetch(base + '/oauth/callback?code=y&state=v1.a.b.c');
    assert.equal(forged.status, 400);
    assert.equal(forged.headers.get('cache-control'), 'no-store');
    assert.doesNotMatch(await forged.text(), /token|secret/i);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

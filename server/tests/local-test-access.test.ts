import test from 'node:test';
import assert from 'node:assert/strict';
import { permitsTravelIdentity, isLoopbackHost, parseLocalTestAccounts, parseLocalTestUids } from '../shared/localTest.js';
import { config } from '../src/config.js';
import { identity } from '../src/travel/gateway.js';
import type { Request } from 'express';

test('test identity requires its exact allowlist and two live expiries, even after linking Google', () => {
  const now = Date.parse('2026-10-21T10:00:00Z');
  const future = '2026-10-21T11:00:00Z', past = '2026-10-21T09:00:00Z';
  const local = { enabled: true, uid: 'test-user', expiresAt: future };
  const user = { uid: 'test-user', google: false, test: true, testExpiresAt: future };
  assert.equal(permitsTravelIdentity(user, local, now), true);
  for (const policy of [{ ...local, enabled: false }, { ...local, uid: 'other' }, { ...local, expiresAt: past }, { ...local, expiresAt: '' }]) {
    assert.equal(permitsTravelIdentity({ ...user, google: true }, policy, now), false);
  }
  for (const identity of [{ ...user, testExpiresAt: past }, { ...user, testExpiresAt: null }, { ...user, uid: '' }]) assert.equal(permitsTravelIdentity(identity, local, now), false);
  assert.equal(permitsTravelIdentity({ uid: 'google-user', google: true }, { ...local, enabled: false }, now), true);
  assert.equal(permitsTravelIdentity({ uid: 'password-user', google: false }, local, now), false);
});
test('only literal loopback hosts enable local testing', () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]', '::1']) assert.equal(isLoopbackHost(host), true);
  for (const host of ['localhost.example.com', '127.0.0.1.example.com', '0.0.0.0', '', 'example.com']) assert.equal(isLoopbackHost(host), false);
});

test('team access is an exact allowlist and cannot grant reviewer access or bypass either expiry', () => {
  const now = Date.parse('2026-10-23T10:00:00Z'), future = '2026-10-23T11:00:00Z', past = '2026-10-23T09:00:00Z';
  const local = { enabled: true, uid: 'legacy-user', uids: ['alice', 'bob', 'chloe'], expiresAt: future };
  const user = { uid: 'alice', test: true, google: false, reviewer: false, testExpiresAt: future };
  for (const uid of local.uids) assert.equal(permitsTravelIdentity({ ...user, uid }, local, now), true);
  for (const uid of ['legacy-user', 'alice-extra', 'ALICE', 'unlisted']) assert.equal(permitsTravelIdentity({ ...user, uid }, local, now), false);
  for (const policy of [{ ...local, uids: [] }, { ...local, enabled: false }, { ...local, expiresAt: past }]) assert.equal(permitsTravelIdentity(user, policy, now), false);
  for (const candidate of [{ ...user, reviewer: true }, { ...user, testExpiresAt: past }, { ...user, testExpiresAt: null }]) assert.equal(permitsTravelIdentity(candidate, local, now), false);
});

test('public account configuration drops all credentials and malformed lists fail closed', () => {
  const accounts = parseLocalTestAccounts([{ uid: 'alice', username: 'test-alice', nickname: 'Alice', password: 'synthetic-secret', created: 'today' }]);
  assert.deepEqual(accounts, [{ uid: 'alice', username: 'test-alice', nickname: 'Alice' }]);
  assert.equal(JSON.stringify(accounts).includes('synthetic-secret'), false);
  assert.deepEqual(parseLocalTestAccounts('[{"uid":"legacy","username":"test-legacy"}]'), [{ uid: 'legacy', username: 'test-legacy', nickname: 'test-legacy' }]);
  for (const input of ['broken', '{}', '[{}]', '[{"uid":"alice","username":""}]', [{ uid: 'alice', username: 'one' }, { uid: 'alice', username: 'two' }]]) assert.deepEqual(parseLocalTestAccounts(input), []);
  assert.deepEqual(parseLocalTestUids('["alice","bob","chloe"]'), ['alice', 'bob', 'chloe']);
  for (const input of ['broken', '{}', '["alice",2]', '[""]']) assert.deepEqual(parseLocalTestUids(input), []);
});

test('the backend rejects test tokens outside loopback, outside its allowlist, or after the cloud window closes', async () => {
  const originalFetch = globalThis.fetch, originalConfig = { ...config.localTest };
  const future = new Date(Date.now() + 3600000).toISOString();
  let cloudExpiry = future;
  globalThis.fetch = async () => new Response(JSON.stringify({ uid: 'local-test', google: false, test: true, testExpiresAt: cloudExpiry, reviewer: false }));
  Object.assign(config.localTest, { enabled: true, uid: 'local-test', expiresAt: future });
  const request = (address: string, origin = 'http://localhost:5173') => ({ headers: { authorization: 'Bearer synthetic-user-token', origin }, socket: { remoteAddress: address } }) as Request;
  try {
    assert.equal((await identity(request('127.0.0.1'))).user.uid, 'local-test');
    await assert.rejects(identity(request('192.0.2.1')), { status: 403 });
    await assert.rejects(identity(request('127.0.0.1', 'https://remote.example')), { status: 403 });
    Object.assign(config.localTest, { uid: 'different-user' });
    await assert.rejects(identity(request('127.0.0.1')), { status: 403 });
    Object.assign(config.localTest, { uid: 'local-test' }); cloudExpiry = new Date(0).toISOString();
    await assert.rejects(identity(request('127.0.0.1')), { status: 403 });
    cloudExpiry = future; Object.assign(config.localTest, { enabled: false });
    await assert.rejects(identity(request('127.0.0.1')), { status: 403 });
  } finally { globalThis.fetch = originalFetch; Object.assign(config.localTest, originalConfig); }
});

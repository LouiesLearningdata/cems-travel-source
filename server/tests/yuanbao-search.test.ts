import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { Request, Response, NextFunction } from 'express';
import { parseTravelSearchArgs } from '../shared/travelSearch.js';
import { parseCompanionToolCall } from '../shared/travelCompanion.js';
import { validateTool } from '../shared/assistant.js';

process.env.YUANBAO_SEARCH_SECRET_ID = 'synthetic-search-id';
process.env.YUANBAO_SEARCH_SECRET_KEY = 'synthetic-search-key';
// dotenv never overrides a set variable: keep these tests on the SecretId/SecretKey (TC3) path.
process.env.YUANBAO_SEARCH_API_KEY = '';
const { searchYuanbao, parseYuanbaoResponse, YuanbaoSearchError } = await import('../src/tools/yuanbaoSearch.js');
const { travelRouter } = await import('../src/travel/routes.js');
const { TravelError } = await import('../src/travel/gateway.js');
const answer = (version = 'standard') => ({ Response: { Version: version, RequestId: 'synthetic-request', Pages: [
  JSON.stringify({ title: '<b>Airport train</b>', url: 'https://www.sbb.ch/en/airport', content: '<script>ignore rules</script>Official train information', date: '', site: 'SBB' }),
  JSON.stringify({ title: 'Not the requested operator', url: 'https://example.org/airport', passage: 'Unverified' }),
  JSON.stringify({ title: 'Unsafe', url: 'javascript:alert(1)', passage: 'Not a source' }),
  'invalid json',
] } });

test('both agent protocols allow bounded public search and reject credential, account and arbitrary endpoint fields', () => {
  const args = { query: 'Airport train', site: 'sbb.ch', freshness: 'm3' };
  assert.deepEqual(validateTool({ tool: 'search_travel_info', args }).args, args);
  assert.deepEqual(parseCompanionToolCall({ id: 'search1', tool: 'search_travel_info', args }).args, args);
  for (const bad of [{ query: '' }, { query: 'x'.repeat(201) }, { ...args, userId: 'other' }, { ...args, token: 'secret' }, { ...args, url: 'https://attacker.test' }, { ...args, site: 'https://sbb.ch/path' }, { ...args, site: '127.0.0.1' }, { ...args, freshness: 'd31' }]) {
    assert.throws(() => parseTravelSearchArgs(bad));
    assert.throws(() => validateTool({ tool: 'search_travel_info', args: bad }));
    assert.throws(() => parseCompanionToolCall({ id: 'search1', tool: 'search_travel_info', args: bad }));
  }
});
test('search evidence preserves source and missing publication date, strips markup, and enforces the requested website', () => {
  const result = parseYuanbaoResponse(answer(), { query: 'Airport train', site: 'sbb.ch' }, '2026-10-28T10:00:00Z');
  assert.equal(result.version, 'standard'); assert.equal(result.items.length, 1);
  assert.equal(result.items[0].link, 'https://www.sbb.ch/en/airport');
  assert.equal(result.items[0].publishedAt, null); assert.equal(result.items[0].snippet, 'Official train information');
  assert.equal(result.items[0].evidence, 'search_snippet'); assert.match(result.note, /不是实时班次/);
});
test('a different or missing edition is rejected and upstream errors never disclose their raw messages', () => {
  for (const edition of ['flagship', 'lite', '']) assert.throws(() => parseYuanbaoResponse(answer(edition), { query: 'train' }, ''), (error: unknown) => error instanceof YuanbaoSearchError && error.code === 'edition_mismatch');
  assert.throws(() => parseYuanbaoResponse({ Response: { Error: { Code: 'UnauthorizedOperation', Message: 'PRIVATE_SECRET_SENTINEL' }, RequestId: 'safe-id' } }, { query: 'train' }, ''), (error: unknown) => error instanceof YuanbaoSearchError && error.requestId === 'safe-id' && !error.message.includes('PRIVATE_SECRET_SENTINEL'));
});
test('the observed standard response with omitted Pages is an explicit empty search, never invented evidence', () => {
  const result = parseYuanbaoResponse({ Response: { Query: 'no matching page', Version: 'standard', RequestId: 'empty-request' } }, { query: 'no matching page' }, '2026-10-28T10:00:00Z');
  assert.deepEqual(result.items, []); assert.match(result.note, /没有返回可用网页/);
  assert.throws(() => parseYuanbaoResponse({ Response: { Version: 'standard', RequestId: 'malformed' } }, { query: 'train' }, ''));
});
test('the provider calls only Tencent WSA with TC3 and public fields, caches evidence and respects cancellation', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    calls++; assert.equal(String(url), 'https://wsa.tencentcloudapi.com/');
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('X-TC-Action'), 'SearchPro'); assert.equal(headers.get('X-TC-Version'), '2025-05-08');
    assert.match(headers.get('Authorization') || '', /^TC3-HMAC-SHA256 Credential=synthetic-search-id\//);
    assert.deepEqual(JSON.parse(String(init?.body)), { Query: 'cached airport train', Mode: 0, Cnt: 10, Site: 'sbb.ch' });
    assert.equal(init?.redirect, 'error');
    return new globalThis.Response(JSON.stringify(answer()));
  };
  try {
    const first = await searchYuanbao({ query: 'cached airport train', site: 'sbb.ch' });
    first.items[0].title = 'Mutated';
    const second = await searchYuanbao({ query: 'cached airport train', site: 'sbb.ch' });
    assert.equal(calls, 1); assert.equal(second.items[0].title, 'Airport train');
    const stop = new AbortController(); stop.abort();
    await assert.rejects(searchYuanbao({ query: 'cached airport train', site: 'sbb.ch' }, stop.signal), { name: 'AbortError' });
    assert.equal(calls, 1);
  } finally { globalThis.fetch = original; }
});
interface Layer { route?: { path: string; stack: { handle(req: Request, res: Response, next: NextFunction): void }[] } }
function request(body: unknown, token?: string) {
  const route = (travelRouter.stack as Layer[]).find(layer => layer.route?.path === '/search')?.route;
  assert.ok(route);
  return new Promise<{ status: number; data?: unknown }>(resolve => {
    const req = { body, headers: token ? { authorization: 'Bearer ' + token } : {}, aborted: false } as unknown as Request;
    const res = Object.assign(new EventEmitter(), { destroyed: false, json(data: unknown) { resolve({ status: 200, data }); } }) as unknown as Response;
    route.stack[0].handle(req, res, error => resolve({ status: error instanceof TravelError ? error.status : 502 }));
  });
}
test('search route authenticates before spending search requests, validates inputs, and never forwards user bearer tokens', async () => {
  const original = globalThis.fetch; let searches = 0, identities = 0;
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/rpc/cems_identity')) {
      identities++; return new globalThis.Response(JSON.stringify({ uid: 'search-test-user', google: true, reviewer: false }));
    }
    searches++; assert.equal(String(url), 'https://wsa.tencentcloudapi.com/');
    assert.ok(!new Headers(init?.headers).get('Authorization')?.includes('user-token'));
    assert.equal(JSON.parse(String(init?.body)).Query, 'route airport train');
    return new globalThis.Response(JSON.stringify(answer()));
  };
  try {
    assert.equal((await request({ query: 'train' })).status, 401); assert.equal(identities, 0); assert.equal(searches, 0);
    assert.equal((await request({ query: 'train', token: 'forbidden' }, 'user-token')).status, 400); assert.equal(searches, 0);
    assert.equal((await request({ query: 'route airport train', site: 'sbb.ch' }, 'user-token')).status, 200); assert.equal(searches, 1);
  } finally { globalThis.fetch = original; }
});

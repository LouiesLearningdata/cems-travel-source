import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
let itineraryRouter: typeof import('../src/routes/itinerary.js')['itineraryRouter'];
let getJob: typeof import('../src/utils/outlineJobStore.js')['getJob'];
let cancelOutlineJob: typeof import('../src/agent/outlineJobRunner.js')['cancelOutlineJob'];

type JobResponse = { id?: string; status?: string; outline?: unknown; ownerUid?: string; error?: { code: string } } | null;
interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle(req: ExpressRequest, res: ExpressResponse): Promise<void> }[] };
}

// Exercise the actual async route handlers without opening a listening socket.
// A future middleware split must update this harness rather than silently skip authorization.
async function request(method: string, path: string, options: { token?: string; id?: string; proposalId?: number; body?: unknown } = {}) {
  const route = (itineraryRouter.stack as RouteLayer[]).find(layer => layer.route?.path === path && layer.route.methods[method])?.route;
  assert.ok(route);
  assert.equal(route.stack.length, 1);
  let status = 200;
  let body: JobResponse = null;
  const headers = new Map<string, string>();
  const req = {
    headers: options.token ? { authorization: 'Bearer ' + options.token } : {},
    params: { id: options.id }, query: { proposalId: options.proposalId }, body: options.body,
  } as unknown as ExpressRequest;
  const res = {
    setHeader(name: string, value: string) { headers.set(name, value); },
    status(value: number) { status = value; return this; },
    json(value: JobResponse) { body = value; },
  } as unknown as ExpressResponse;
  await route.stack[0].handle(req, res);
  assert.equal(headers.get('Cache-Control'), 'private, no-store');
  return { status, body: body as JobResponse };
}

test('outline jobs require Google identity, task ownership and current proposal access', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'outline-jobs-auth-'));
  const previousFile = process.env.OUTLINE_JOBS_FILE;
  const previousKey = process.env.LKEAP_API_KEY;
  const previousFetch = globalThis.fetch;
  const storeFile = join(directory, 'jobs.json');
  process.env.OUTLINE_JOBS_FILE = storeFile;
  process.env.LKEAP_API_KEY = 'synthetic-test-key';
  itineraryRouter = (await import('../src/routes/itinerary.js')).itineraryRouter;
  getJob = (await import('../src/utils/outlineJobStore.js')).getJob;
  cancelOutlineJob = (await import('../src/agent/outlineJobRunner.js')).cancelOutlineJob;
  const outline = { title: 'Synthetic private route', destination: 'Synthetic', days: [{ date: '2026-01-01', places: [] }] };
  const fixture = (id: string, ownerUid: string | undefined, proposalId: number | null, createdAt: string, status = 'done') => ({
    id, ...(ownerUid === undefined ? {} : { ownerUid }), proposalId, status, stage: status,
    message: 'synthetic', outline, error: null, createdAt, updatedAt: new Date().toISOString(),
  });
  await writeFile(storeFile, JSON.stringify([
    fixture('alice-task', 'alice', 7, '2026-01-01T00:00:00Z'),
    fixture('bob-task', 'bob', 7, '2026-01-02T00:00:00Z'),
    fixture('legacy-task', undefined, 7, '2026-01-03T00:00:00Z'),
    fixture('alice-running', 'alice', 7, '2025-12-01T00:00:00Z', 'running'),
    fixture('bob-running', 'bob', 7, '2025-12-01T00:00:00Z', 'running'),
    fixture('alice-private', 'alice', null, '2026-01-01T00:00:00Z'),
  ]));

  let proposalRequests = 0;
  let modelRequests = 0;
  let allowProposal = true;
  let holdModel = false;
  let heldRequests = 0;
  let modelAborts = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const bearer = new Headers(init?.headers).get('Authorization');
    if (url.pathname.endsWith('/rpc/cems_identity')) {
      if (bearer === 'Bearer invalid') return new Response('{}', { status: 401 });
      const uid = bearer === 'Bearer bob' ? 'bob' : 'alice';
      return new Response(JSON.stringify({ uid, google: bearer !== 'Bearer non-google', reviewer: false }));
    }
    if (url.pathname.endsWith('/travel_proposal')) {
      assert.ok(bearer === 'Bearer alice' || bearer === 'Bearer bob', 'Proposal checks must use the caller session');
      assert.equal(url.searchParams.get('select'), 'id');
      proposalRequests++;
      return new Response(JSON.stringify(allowProposal && url.searchParams.get('id') === 'eq.7' ? [{ id: 7 }] : []));
    }
    if (url.hostname === 'geocoding-api.open-meteo.com') return new Response('{"results":[]}');
    if (url.pathname.endsWith('/chat/completions')) {
      modelRequests++;
      if (holdModel) {
        heldRequests++;
        return new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          assert.ok(signal);
          const abort = () => { modelAborts++; reject(signal.reason); };
          if (signal.aborted) abort();
          else signal.addEventListener('abort', abort, { once: true });
        });
      }
      const chunk = { choices: [{ index: 0, delta: { content: JSON.stringify(outline) }, finish_reason: 'stop' }] };
      return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream' } });
    }
    throw new Error('Unexpected external request in offline job test');
  };
  const endpoints = [
    ['post', '/jobs'], ['get', '/jobs'], ['get', '/jobs/:id'], ['post', '/jobs/:id/cancel'],
  ] as const;
  const validBody = { destination: 'Synthetic', startDate: '2026-01-01', endDate: '2026-01-01', proposalId: 7 };

  try {
    await t.test('all four endpoints authenticate before parsing, reading tasks or starting models', async () => {
      for (const [method, path] of endpoints) {
        for (const [token, expected] of [[undefined, 401], ['invalid', 401], ['non-google', 403]] as const) {
          assert.equal((await request(method, path, { token, id: 'alice-task', proposalId: 7, body: {} })).status, expected);
        }
      }
      assert.equal(proposalRequests, 0);
      assert.equal(modelRequests, 0);
    });

    await t.test('other owners, missing tasks and legacy unowned records have identical responses', async () => {
      for (const [method, path] of [['get', '/jobs/:id'], ['post', '/jobs/:id/cancel']] as const) {
        const absent = await request(method, path, { token: 'alice', id: 'missing-task' });
        assert.equal(absent.status, 404);
        for (const id of ['bob-task', 'legacy-task', 'bob-running']) {
          assert.deepEqual(await request(method, path, { token: 'alice', id }), absent);
        }
        assert.deepEqual(await request(method, path, { token: 'bob', id: 'alice-task' }), absent);
      }
      assert.equal(await cancelOutlineJob('bob-running', 'alice'), null, 'Runner also enforces ownership');
    });

    await t.test('own reads and proposal recovery do not expose another owner or the internal owner field', async () => {
      const own = await request('get', '/jobs/:id', { token: 'alice', id: 'alice-task' });
      assert.equal(own.status, 200);
      assert.deepEqual(own.body?.outline, outline);
      assert.ok(!Object.hasOwn(own.body!, 'ownerUid'));
      const latest = await request('get', '/jobs', { token: 'alice', proposalId: 7 });
      assert.equal(latest.body?.id, 'alice-task', 'Newer foreign and legacy jobs must not hide the owner task');
      assert.equal((await request('get', '/jobs', { token: 'bob', proposalId: 7 })).body?.id, 'bob-task');
      assert.equal((await request('get', '/jobs/:id', { token: 'alice', id: 'alice-private' })).status, 200);
      assert.equal((await request('get', '/jobs/:id', { token: 'bob', id: 'alice-private' })).status, 404);
    });

    await t.test('proposal access is rechecked for create, read, recovery and cancellation', async () => {
      allowProposal = false;
      const before = proposalRequests;
      assert.equal((await request('post', '/jobs', { token: 'alice', body: validBody })).status, 404);
      assert.equal((await request('get', '/jobs/:id', { token: 'alice', id: 'alice-task' })).status, 404);
      assert.equal((await request('get', '/jobs', { token: 'alice', proposalId: 7 })).status, 404);
      const previousStatus = (await getJob('alice-running'))?.status;
      assert.equal((await request('post', '/jobs/:id/cancel', { token: 'alice', id: 'alice-running' })).status, 404);
      assert.equal((await getJob('alice-running'))?.status, previousStatus);
      assert.equal(proposalRequests - before, 4);
      assert.equal(modelRequests, 0);
      allowProposal = true;
    });

    await t.test('creation binds the authenticated owner and supports private unlinked jobs', async () => {
      for (const proposalId of [7, null]) {
        const result = await request('post', '/jobs', { token: 'alice', body: { ...validBody, proposalId, ownerUid: 'bob' } });
        assert.equal(result.status, 200);
        assert.ok(result.body?.id);
        assert.ok(!Object.hasOwn(result.body, 'ownerUid'));
        assert.equal((await getJob(result.body.id))?.ownerUid, 'alice');
        const deadline = Date.now() + 2000;
        while ((await getJob(result.body.id))?.status === 'running' && Date.now() < deadline) {
          await new Promise(resolve => setTimeout(resolve, 5));
        }
        assert.equal((await getJob(result.body.id))?.status, 'done');
        assert.equal((await request('get', '/jobs/:id', { token: 'bob', id: result.body.id })).status, 404);
        const cancelled = await request('post', '/jobs/:id/cancel', { token: 'alice', id: result.body.id });
        assert.equal(cancelled.status, 200);
        assert.equal(cancelled.body?.status, 'done');
      }
      assert.equal(modelRequests, 2, 'Only authorized synthetic creation may invoke the mocked model');
    });

    await t.test('only the current owner may cancel an active mocked provider request', async () => {
      holdModel = true;
      const created = await request('post', '/jobs', { token: 'alice', body: validBody });
      assert.ok(created.body?.id);
      const deadline = Date.now() + 2000;
      while (!heldRequests && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
      assert.equal(heldRequests, 1);
      assert.equal((await request('post', '/jobs/:id/cancel', { token: 'bob', id: created.body.id })).status, 404);
      assert.equal(modelAborts, 0);
      assert.equal((await getJob(created.body.id))?.status, 'running');
      const result = await request('post', '/jobs/:id/cancel', { token: 'alice', id: created.body.id });
      assert.equal(result.status, 200);
      assert.equal(result.body?.status, 'cancelled');
      assert.equal(modelAborts, 1);
    });
  } finally {
    // Let the isolated store finish its scheduled flush before removing its directory.
    await new Promise(resolve => setTimeout(resolve, 1100));
    globalThis.fetch = previousFetch;
    if (previousFile === undefined) delete process.env.OUTLINE_JOBS_FILE;
    else process.env.OUTLINE_JOBS_FILE = previousFile;
    if (previousKey === undefined) delete process.env.LKEAP_API_KEY;
    else process.env.LKEAP_API_KEY = previousKey;
    await rm(directory, { recursive: true, force: true });
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { ReadableStream } from 'node:stream/web';
import { complete, streamComplete, LlmError, type LlmStreamEvent } from '../src/llm.js';

const context = { messages: [{ role: 'user' as const, content: 'synthetic request', timestamp: 0 }] };

function modelResponse(text: string, finishReason: 'stop' | 'length' | null): Response {
  const chunks = [
    { choices: [{ index: 0, delta: { content: text }, finish_reason: null }] },
    ...(finishReason ? [{ choices: [{ index: 0, delta: {}, finish_reason: finishReason }] }] : []),
  ];
  return new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', {
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

async function withModelFetch(run: () => Promise<void>, fetchModel: typeof fetch): Promise<void> {
  const realFetch = globalThis.fetch;
  const realKey = process.env.LKEAP_API_KEY;
  process.env.LKEAP_API_KEY = 'synthetic-test-key';
  globalThis.fetch = fetchModel;
  try { await run(); }
  finally {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.LKEAP_API_KEY;
    else process.env.LKEAP_API_KEY = realKey;
  }
}

test('Pi streaming errors and incomplete responses never emit a successful done event', async () => {
  for (const scenario of ['provider-error', 'missing-finish', 'length'] as const) {
    await withModelFetch(async () => {
      const events: LlmStreamEvent[] = [];
      await assert.rejects(async () => {
        for await (const event of streamComplete(context)) events.push(event);
      }, (error: unknown) => error instanceof LlmError && error.code === (scenario === 'length' ? 'llm_bad_response' : 'llm_unavailable'));
      assert.ok(!events.some(event => event.type === 'done'), scenario);
    }, async () => scenario === 'provider-error'
      ? new Response(JSON.stringify({ error: { message: 'synthetic rejection' } }), { status: 400, headers: { 'Content-Type': 'application/json' } })
      : modelResponse('{"partial":true}', scenario === 'length' ? 'length' : null));
  }
});

test('Pi complete rejects token truncation instead of returning partial text', async () => {
  let requests = 0;
  await withModelFetch(async () => {
    await assert.rejects(complete(context), (error: unknown) => error instanceof LlmError && error.code === 'llm_bad_response');
    assert.equal(requests, 1, 'Truncation must not replay the same request automatically');
  }, async () => { requests++; return modelResponse('{"partial":true}', 'length'); });
});

test('Pi complete and stream apply the model output token budget', async () => {
  const budgets: unknown[] = [];
  await withModelFetch(async () => {
    assert.equal((await complete(context)).text, 'synthetic response');
    const events: LlmStreamEvent[] = [];
    for await (const event of streamComplete(context)) events.push(event);
    assert.deepEqual(events.at(-1), { type: 'done', text: 'synthetic response' });
    assert.deepEqual(budgets, [16384, 16384]);
  }, async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { max_tokens?: number };
    budgets.push(body.max_tokens);
    return modelResponse('synthetic response', 'stop');
  });
});

test('Pi preserves cancellation and distinguishes request deadlines', async () => {
  const abort = new AbortController();
  abort.abort(new Error('synthetic cancellation'));
  await withModelFetch(async () => {
    await assert.rejects(complete(context, { signal: abort.signal }), { name: 'AbortError' });
    await assert.rejects(async () => {
      for await (const _event of streamComplete(context, { signal: abort.signal })) { /* Consume */ }
    }, { name: 'AbortError' });
  }, async () => { throw new Error('Already cancelled requests must not reach fetch'); });

  await withModelFetch(async () => {
    const keepsTestAlive = setTimeout(() => {}, 1000);
    try {
      await assert.rejects(complete(context, { timeoutMs: 10 }), (error: unknown) => error instanceof LlmError && error.code === 'llm_timeout');
      await assert.rejects(async () => {
        for await (const _event of streamComplete(context, { timeoutMs: 10 })) { /* Consume */ }
      }, (error: unknown) => error instanceof LlmError && error.code === 'llm_timeout');
    } finally { clearTimeout(keepsTestAlive); }
  }, async (_input, init) => new Promise<Response>((_resolve, reject) => {
    const signal = init?.signal;
    assert.ok(signal);
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
});

test('closing a Pi stream consumer aborts the provider after partial output', async () => {
  let providerAborted = false;
  await withModelFetch(async () => {
    for await (const event of streamComplete(context)) {
      assert.equal(event.type, 'text_delta');
      break;
    }
    assert.equal(providerAborted, true);
  }, async (_input, init) => {
    const signal = init?.signal;
    assert.ok(signal);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const partial = { choices: [{ index: 0, delta: { content: 'partial' }, finish_reason: null }] };
        controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(partial)}\n\n`));
        signal.addEventListener('abort', () => {
          providerAborted = true;
          controller.error(Object.assign(new Error('Synthetic cancellation'), { name: 'AbortError' }));
        }, { once: true });
      },
    });
    return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
  });
});

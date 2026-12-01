import test from 'node:test';
import assert from 'node:assert/strict';
import { runMainAgent } from '../src/agent/mainAgent.js';
import { chatWithAssistant } from '../src/agent/assistantAgent.js';
import { chatTravelCompanion } from '../src/agent/travelCompanion.js';
import { agentModelRouting } from '../src/llm.js';
import { config } from '../src/config.js';
import { newTrip, type TripRecord } from '../shared/travel.js';

function response(value: unknown): Response {
  const chunks = [
    { choices: [{ index: 0, delta: { content: JSON.stringify(value) }, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
  ];
  return new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
}
interface Call { url: string; model: string; authorization: string | null; messages: { content: string }[] }
async function modelSequence(values: unknown[], run: (calls: Call[]) => Promise<void>) {
  const previousFetch = globalThis.fetch, previousKey = process.env.LKEAP_API_KEY;
  const calls: Call[] = [];
  process.env.LKEAP_API_KEY = 'synthetic-model-routing-key';
  globalThis.fetch = async (input, init) => {
    const body = JSON.parse(String(init?.body)) as { model: string; messages: Call['messages'] };
    calls.push({ url: String(input), ...body, authorization: new Headers(init?.headers).get('Authorization') });
    assert.ok(calls.length <= values.length, 'Unexpected model request');
    return response(values[calls.length - 1]);
  };
  try { await run(calls); }
  finally { globalThis.fetch = previousFetch; if (previousKey === undefined) delete process.env.LKEAP_API_KEY; else process.env.LKEAP_API_KEY = previousKey; }
}
const context = { systemPrompt: 'Return JSON only.', messages: [{ role: 'user' as const, timestamp: 0, content: 'Compare supplied facts: https://example.org/evidence' }] };
const specialist = { status: 'needs_data', summary: 'No live prices were supplied.', alternatives: ['Compare dates after obtaining quotes.'], memberImpacts: [], evidenceRefs: ['https://example.org/evidence'], missingData: ['Per-person fares'], checksNeeded: ['Budget and timetable validation'] };
const answer = { reply: 'Please provide the missing prices.', tool_calls: [], actions: [] };

test('formal assistant and companion use the main model even when a fast model is configured', async () => {
  await modelSequence([answer, { reply: 'No changes.', tool_calls: [], changes: null }], async calls => {
    await chatWithAssistant({ message: 'Hello', locale: 'en-US', pageContext: { route: '/home' }, history: [] });
    const trip: TripRecord = { id: '11111111-1111-4111-8111-111111111111', owner_id: 'me', group_id: null, version: 1, created_at: '', updated_at: '', data: newTrip('swiss', '2026-11-15', '2026-11-17') };
    await chatTravelCompanion(trip, null, { message: 'Hello', locale: 'en-US', history: [], observations: [], location: null });
    assert.deepEqual(calls.map(call => call.model), [config.llm.model, config.llm.model]);
  });
});

test('research and decision delegation use the same endpoint and key, then return to the main model', async () => {
  for (const agent of ['research', 'decision']) {
    await modelSequence([{ delegate: { agent, task: 'Compare only the supplied evidence.' } }, specialist, answer], async calls => {
      const result = await runMainAgent(context);
      assert.deepEqual(JSON.parse(result.text), answer);
      assert.deepEqual(calls.map(call => call.model), [config.llm.model, config.llm.subagentModel, config.llm.model]);
      assert.equal(new Set(calls.map(call => call.url)).size, 1);
      assert.equal(new Set(calls.map(call => call.authorization)).size, 1);
      assert.match(calls[2]!.messages.map(message => message.content).join('\n'), /specialist_result/);
      assert.match(calls[2]!.messages.map(message => message.content).join('\n'), /needs_data/);
    });
  }
});

test('children cannot invoke writes, recursively delegate or invent evidence sources', async () => {
  for (const invalid of [
    { ...specialist, actions: [{ type: 'save' }] },
    { delegate: { agent: 'decision', task: 'Recurse' } },
    { ...specialist, evidenceRefs: ['https://invented.invalid/fare'] },
  ]) {
    await modelSequence([{ delegate: { agent: 'decision', task: 'Compare' } }, invalid], async calls => {
      await assert.rejects(runMainAgent(context), { code: 'llm_bad_response' });
      assert.equal(calls.length, 2);
    });
  }
  await modelSequence([{ delegate: { agent: 'research', task: 'Research' }, actions: [] }], async calls => {
    await assert.rejects(runMainAgent(context), { code: 'llm_bad_response' });
    assert.equal(calls.length, 1);
  });
  await modelSequence([{ delegate: { agent: 'research', task: 'Research' } }, specialist, { delegate: { agent: 'decision', task: 'Again' } }], async calls => {
    await assert.rejects(runMainAgent(context), { code: 'llm_bad_response' });
    assert.equal(calls.length, 3);
  });
});

test('cancellation between parent and child prevents any child API call', async () => {
  const controller = new AbortController();
  await modelSequence([{ delegate: { agent: 'research', task: 'Research' } }], async calls => {
    const provider = globalThis.fetch;
    globalThis.fetch = async (input, init) => { const result = await provider(input, init); controller.abort(); return result; };
    await assert.rejects(runMainAgent(context, { signal: controller.signal }), { name: 'AbortError' });
    assert.equal(calls.length, 1);
  });
});

test('format repair cannot allocate a second child within the same assistant request', async () => {
  await modelSequence([
    { delegate: { agent: 'research', task: 'Compare' } },
    { ...specialist, evidenceRefs: [] },
    { reply: 42, actions: [], tool_calls: [] },
    { delegate: { agent: 'decision', task: 'Run another task' } },
  ], async calls => {
    await assert.rejects(chatWithAssistant({ message: 'Compare', pageContext: { route: '/home' }, history: [] }), { code: 'llm_bad_response' });
    assert.deepEqual(calls.map(call => call.model), [config.llm.model, config.llm.subagentModel, config.llm.model, config.llm.model]);
  });
});

test('diagnostics report the active model routing without disclosing credentials', () => {
  assert.deepEqual(agentModelRouting(), { provider: 'lkeap', main: config.llm.model, subagent: config.llm.subagentModel, fast: config.llm.fastModel, sharedProvider: true });
  assert.ok(!JSON.stringify(agentModelRouting()).includes(config.llm.apiKey || 'synthetic-model-routing-key'));
});

test('malformed research child JSON returns to parent review instead of failing the whole assistant reply', async () => {
  await modelSequence([{ delegate:{ agent:'research', task:'Find one-day tour sources' } }, '{broken child JSON}', answer], async calls => {
    const result=await chatWithAssistant({message:'搜索 GetYourGuide 一日游，安排旅行时间点',pageContext:{route:'/home'},history:[]});
    assert.deepEqual(result,answer);assert.equal(calls.length,3);
    assert.match(calls[2]!.messages.map(m=>m.content).join('\n'),/needs_data/);
    assert.ok(!calls[2]!.messages.map(m=>m.content).join('\n').includes('broken child JSON'));
  });
});

test('companion receives existing budget, currency, group size and departure for a single cost-aware recommendation',async()=>{
 const value={reply:'Recommend independent travel; exact prices still need checking.',tool_calls:[],changes:null};
 await modelSequence([value],async calls=>{
  const trip:TripRecord={id:'11111111-1111-4111-8111-111111111111',owner_id:'me',group_id:null,version:1,created_at:'',updated_at:'',data:{...newTrip('swiss','2026-11-20','2026-11-21'),budget:70,currency:'CHF',travelerCount:2,departure:'Zurich'}};
  const result=await chatTravelCompanion(trip,null,{message:'参考团的路线，给一个省钱的推荐，不改行程',history:[],observations:[]});
  assert.equal(result.adjustment,null);assert.deepEqual(result.tool_calls,[]);const request=JSON.parse(calls[0]!.messages.at(-1)!.content);assert.equal(request.saved_trip.budget,70);assert.equal(request.saved_trip.currency,'CHF');assert.equal(request.saved_trip.travelerCount,2);assert.equal(request.saved_trip.departure,'Zurich');
 });
});


test('independent professional work orders run on DeepSeek and return together to Hy4 for review',async()=>{
 await modelSequence([{delegates:[{agent:'transport',task:'Compare supplied connections'},{agent:'tickets',task:'Compare supplied costs'},{agent:'stays',task:'Compare supplied areas'}]},specialist,specialist,specialist,answer],async calls=>{
  const result=await runMainAgent(context);assert.match(result.text,/Please provide/);assert.deepEqual(calls.map(c=>c.model),[config.llm.model,config.llm.subagentModel,config.llm.subagentModel,config.llm.subagentModel,config.llm.model]);assert.ok(calls.at(-1)!.messages.some(m=>m.content.includes('specialist_results')))
 })
})

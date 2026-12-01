import test from 'node:test';
import assert from 'node:assert/strict';
import { retainBookingSources } from '../src/agent/bookingSources.js';
import { chatWithAssistant } from '../src/agent/assistantAgent.js';
import { chatTravelCompanion } from '../src/agent/travelCompanion.js';
import { newTrip, type TripRecord } from '../shared/travel.js';

const link = 'https://m.ctrip.com/flight?ddate=2026-11-15&dfltno=AF1204';
const supplier = `AF1204，2026-11-15，07:15至09:20，携程返回1013元。退改未提供。[携程](${link})`;
const data = { primarySource:'ctrip-wendao', bookingCheck:{ status:'completed', text:supplier } };
const observations = [{ tool:'search_travel_info' as const, args:{ query:'巴黎罗马航班' }, ok:true, data }];

test('an altered booking URL falls back to the actual supplier answer with its exact parameters', () => {
  const answer = retainBookingSources(`请预订 ${link.replace('2026-11-15', '2026-11-16')}`, observations, 'zh-CN', 8000);
  assert.ok(answer.includes(supplier)); assert.ok(!answer.includes('2026-11-16'));
  assert.ok(answer.includes(link));
});
test('missing supplier citations are restored and unrelated or incomplete observations cannot replace a reply', () => {
  assert.ok(retainBookingSources('Ctrip returned 1013 CNY.', observations, 'en-US', 8000).includes(link));
  assert.equal(retainBookingSources('正常回答', [{ ...observations[0], ok:false }], 'zh-CN', 8000), '正常回答');
  assert.equal(retainBookingSources('正常回答', [{ ...observations[0], data:{ ...data, bookingCheck:{ status:'unavailable' } } }], 'zh-CN', 8000), '正常回答');
  const long = retainBookingSources('内容'.repeat(7000), observations, 'zh-CN', 8000);
  assert.ok(long.length <= 8000); assert.ok(long.includes(link));
});
test('both global prompt modes and the companion retain supplier links when the model fabricates a query URL', async () => {
  const original = globalThis.fetch, key = process.env.LKEAP_API_KEY;
  process.env.LKEAP_API_KEY = 'synthetic-booking-source-key';
  const wrongReply = `携程查询入口 ${link.replace('&dfltno=AF1204', '')}`;
  const response = (body: unknown) => new Response(`data: ${JSON.stringify({ choices:[{ index:0, delta:{ content:JSON.stringify(body) }, finish_reason:'stop' }] })}\n\ndata: [DONE]\n\n`, { headers:{ 'Content-Type':'text/event-stream' } });
  try {
    globalThis.fetch = async () => response({ reply:wrongReply, tool_calls:[], actions:[] });
    for (const pageContext of [{ route:'/home' }, { route:'/trip', proposalId:1 }]) {
      const result = await chatWithAssistant({ message:'整理航班', pageContext, history:[], tool_results:observations });
      assert.ok(result.reply.includes(supplier)); assert.deepEqual(result.actions, []); assert.deepEqual(result.tool_calls, []);
    }
    globalThis.fetch = async () => response({ reply:wrongReply, tool_calls:[], changes:null });
    const trip:TripRecord = { id:'11111111-1111-4111-8111-111111111111', owner_id:'synthetic-user', group_id:null, version:1, created_at:'', updated_at:'', data:newTrip('swiss','2026-11-15','2026-11-17') };
    const result = await chatTravelCompanion(trip, null, { message:'整理航班', history:[], observations:[{ ...observations[0], id:'research1' }] });
    assert.ok(result.reply.includes(supplier)); assert.equal(result.adjustment, null);
  } finally {
    globalThis.fetch = original;
    if (key === undefined) delete process.env.LKEAP_API_KEY; else process.env.LKEAP_API_KEY = key;
  }
});

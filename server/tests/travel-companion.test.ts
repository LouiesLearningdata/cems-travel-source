import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { Request, Response, NextFunction } from 'express';
import { newTrip, dateVersion, type PlanItem, type TripRecord, type WeatherReview } from '../shared/travel.js';
import { buildCompanionAdjustment, parseCompanionPayload, parseCompanionResult, parseCompanionToolCall, type CompanionObservation } from '../shared/travelCompanion.js';
import { travelRouter } from '../src/travel/routes.js';
import { TravelError } from '../src/travel/gateway.js';
import { chatWithAssistant } from '../src/agent/assistantAgent.js';
import { chatTravelCompanion } from '../src/agent/travelCompanion.js';

const tripId = '12345678-1234-4234-8234-123456789abc';
const source = { name:'Synthetic source', url:'https://example.test/place', checkedAt:'2026-10-20T10:00:00Z', kind:'provider' as const };
function item(id: string, start: string, locked = false): PlanItem {
  return { id, placeId:id, name:id, date:'2026-10-23', start, durationMinutes:60, latitude:47, longitude:8, locked, note:'Keep note', reason:'Original reason', source, transport:{ mode:'待核实', minutes:null, basis:'Unknown', checkedAt:source.checkedAt } };
}
function fixture(): TripRecord {
  const data = newTrip('swiss', '2026-10-23', '2026-10-25');
  data.itinerary = [item('locked', '09:00', true), item('move', '11:00')];
  data.stays = [{ id:'hotel', name:'Booked hotel', address:'Known address', base:'Zurich', latitude:47, longitude:8, checkIn:'2026-10-23', checkOut:'2026-10-25', confirmed:true }];
  return { id:tripId, owner_id:'me', group_id:null, version:4, data, created_at:'', updated_at:'' };
}
const selected: CompanionObservation = { id:'find1', tool:'resolve_destination', args:{ query:'museum' }, ok:true, data:{ candidates:[{ id:'real-place', name:'真实地图地点', latitude:47.1, longitude:8.1, address:'Street', sourceUrl:'https://maps.google.com/?cid=1' }], selectedId:'real-place' } };

test('the companion payload bounds location, history, observations and every tool argument', () => {
  assert.deepEqual(parseCompanionPayload({ message:'Go there', location:{ latitude:0, longitude:0 } }).location, { latitude:0, longitude:0 });
  for (const payload of [
    { message:'', history:[] }, { message:'x'.repeat(4001) }, { message:'Hello', tripId:'another' },
    { message:'Hello', location:{ latitude:null, longitude:8 } }, { message:'Hello', location:{ latitude:91, longitude:8 } },
    { message:'Hello', history:Array.from({ length:9 }, () => ({ role:'user', content:'x' })) },
    { message:'Hello', observations:[{ id:'x', tool:'delete_trip', args:{}, ok:true }] },
    { message:'Hello', observations:[{ id:'x', tool:'get_weather', args:{ userId:'other' }, ok:true }] },
    { message:'Hello', observations:[selected, selected] },
    { message:'Hello', observations:[{ ...selected, data:'x'.repeat(81000) }] },
  ]) assert.throws(() => parseCompanionPayload(payload));
});

test('weather tools preserve an optional exact date and reject ambiguous or impossible dates', () => {
  const call = { id:'weather-date', tool:'get_weather', args:{ date:'2026-10-24' } };
  assert.deepEqual(parseCompanionToolCall(call), call);
  assert.deepEqual(parseCompanionToolCall({ ...call, args:{} }).args, {});
  assert.deepEqual(parseCompanionToolCall({ ...call, args:{ date:'2028-02-29' } }).args, { date:'2028-02-29' });
  assert.deepEqual(parseCompanionPayload({ message:'Check tomorrow', observations:[{ ...call, ok:true, data:{ date:'2026-10-24', readings:[] } }] }).observations[0].args, call.args);
  for (const date of ['tomorrow', '2026-2-03', '2026-02-30', '2027-02-29', '2026-10-24T00:00:00Z', '', null, 20261024]) {
    assert.throws(() => parseCompanionToolCall({ ...call, args:{ date } }));
    assert.throws(() => parseCompanionResult({ reply:'Looking up weather', tool_calls:[{ ...call, args:{ date } }], adjustment:null }));
  }
  assert.throws(() => parseCompanionToolCall({ ...call, args:{ date:'2026-10-24', latitude:47 } }));
});

test('adjustment previews preserve immutable source data, locked stops, bookings and current version', () => {
  const trip = fixture(), before = structuredClone(trip);
  const result = buildCompanionAdjustment({ reason:'Less walking', removeIds:[], moves:[{ id:'move', date:'2026-10-24', start:'10:00', durationMinutes:30 }], additions:[] }, trip, []);
  assert.ok(result); assert.equal(result.baseVersion, 4);
  assert.deepEqual(result.items[0], trip.data.itinerary[0]); assert.equal(result.items[1].date, '2026-10-24');
  assert.equal(result.items[1].durationMinutes, 30);
  assert.deepEqual(trip, before);
  assert.deepEqual(parseCompanionResult({ reply:'请预览', tool_calls:[], adjustment:result }, trip).adjustment, result);
});

test('invalid adjustments cannot move or remove locked stops, overlap visits, invent ids or escape trip dates', () => {
  const trip = fixture();
  for (const changes of [
    { removeIds:['locked'] }, { moves:[{ id:'locked', date:'2026-10-24', start:'09:00' }] },
    { moves:[{ id:'locked', date:'2026-10-23', start:'09:00', durationMinutes:30 }] },
    { moves:[{ id:'move', date:'2026-10-24', start:'10:00', durationMinutes:0 }] },
    { moves:[{ id:'move', date:'2026-10-23', start:'09:30' }] },
    { moves:[{ id:'foreign', date:'2026-10-24', start:'10:00' }] },
    { moves:[{ id:'move', date:'2026-11-01', start:'10:00' }] },
    { moves:[{ id:'move', date:'2026-02-30', start:'10:00' }] },
    { removeIds:['move'], moves:[{ id:'move', date:'2026-10-24', start:'10:00' }] },
  ]) assert.throws(() => buildCompanionAdjustment({ reason:'Change', ...changes }, trip, []));
});

test('a newly proposed stop uses only a selected real result and cannot take model coordinates or identity fields', () => {
  const trip = fixture(), change = { reason:'Add the chosen museum', additions:[{ targetId:'real-place', date:'2026-10-24', start:'13:00', durationMinutes:60, reason:'User chose this place' }] };
  assert.throws(() => buildCompanionAdjustment(change, trip, []), /先查询/);
  assert.throws(() => buildCompanionAdjustment(change, trip, [{ ...selected, data:{ candidates:[{ id:'real-place', name:'真实地图地点', latitude:47.1, longitude:8.1 }] } }]), /先查询/);
  assert.throws(() => buildCompanionAdjustment({ ...change, additions:[{ ...change.additions[0], latitude:0 }] }, trip, [selected]));
  const result = buildCompanionAdjustment(change, trip, [selected]); assert.ok(result);
  const added = result.items.at(-1)!;
  assert.equal(added.name, '真实地图地点'); assert.equal(added.latitude, 47.1); assert.equal(added.longitude, 8.1);
  assert.equal(added.transport.minutes, null); assert.equal(added.locked, false);
  assert.equal(result.items.length, 3); assert.deepEqual(trip.data.stays, fixture().data.stays);
  assert.throws(() => parseCompanionResult({ reply:'Apply', tool_calls:[], adjustment:result }, { ...trip, version:5 }), /已更新/);
});

interface RouteLayer { route?: { path:string; methods:Record<string, boolean>; stack:{ handle(req:Request, res:Response, next:NextFunction): void }[] } }
async function routeRequest(body: unknown, token?: string) {
  const route = (travelRouter.stack as RouteLayer[]).find(layer => layer.route?.path === '/trips/:id/companion' && layer.route.methods.post)?.route;
  assert.ok(route); assert.equal(route.stack.length, 1);
  return new Promise<{ status:number; data:unknown; error?:unknown }>(resolve => {
    const req = { headers:token ? { authorization:'Bearer ' + token } : {}, params:{ id:tripId }, body, aborted:false } as unknown as Request;
    let status = 200;
    const res = Object.assign(new EventEmitter(), { destroyed:false, status(value:number) { status = value; return this; }, json(data:unknown) { resolve({ status, data }); } }) as unknown as Response;
    route.stack[0].handle(req, res, error => resolve({ status:error instanceof TravelError ? error.status : 502, data:null, error }));
  });
}
function modelResponse(value: unknown) {
  const chunk = { choices:[{ index:0, delta:{ content:JSON.stringify(value) }, finish_reason:'stop' }] };
  return new globalThis.Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { headers:{ 'Content-Type':'text/event-stream' } });
}
test('the schedule and companion entry points preserve an authorized peer adaptation through a model round', async () => {
  const originalFetch = globalThis.fetch, originalKey = process.env.LKEAP_API_KEY;
  process.env.LKEAP_API_KEY = 'synthetic-peer-test';
  const id = '62a76929-6225-4d14-b691-bcfd11b1b670';
  const path = '/#/route-map/' + id;
  const route = {id, path, author:'Local student', month:'2026-10', title:'Swiss weekend', tips:'Stay by the lake'};
  const lookup = {id:'peer-route-link', tool:'search_peer_routes' as const, args:{query:id}, ok:true, data:{routes:[route]}};
  const basis = [{id, kept:'Keep the lake walk.', adapted:'Skip the summit to reach the return train.'}];
  const planning = {kind:'create', patch:{destination:'swiss',startDate:'2026-12-05',endDate:'2026-12-06'}};
  const payload = {locale:'en-US' as const, message:'Use this classmate’s route to build a daily itinerary: '+path,
    history:[], pageContext:{route:'/semester',scheduleRequest:true}};
  let modelCalls = 0;
  globalThis.fetch = async (_input, init) => {
    const body = String(init?.body);
    assert.ok(body.includes('peer_route_basis'));
    modelCalls++;
    if (modelCalls === 1) return modelResponse({reply:'',actions:[],tool_calls:[{tool:'search_peer_routes',args:{query:'',country:'CH'}}]});
    assert.ok(body.includes('Swiss weekend'));
    return modelResponse(modelCalls === 2
      ? {reply:'',actions:[],tool_calls:[],planning,peer_route_basis:basis}
      : {reply:'Walk by the lake this morning.',tool_calls:[],changes:null,peer_route_basis:basis});
  };
  try {
    const direct = await chatWithAssistant(payload);
    assert.deepEqual(direct.tool_calls,[{tool:lookup.tool,args:lookup.args}]);
    assert.equal(modelCalls,0);
    const discovery = await chatWithAssistant({...payload, message:'用学长的瑞士路线做成两天的日程'});
    assert.deepEqual(discovery.tool_calls,[{tool:'search_peer_routes',args:{query:'',country:'CH'}}]);
    const draft = await chatWithAssistant({...payload, tool_results:[lookup]});
    assert.equal(draft.planning?.kind,'create');
    const companion = await chatTravelCompanion(fixture(), null, {locale:'en-US',message:payload.message,history:[],observations:[lookup]});
    assert.equal(companion.adjustment,null);
    for (const reply of [draft.reply,companion.reply]) {
      for (const piece of [path,'Local student','2026-10','Keep the lake walk','reach the return train']) assert.ok(reply.includes(piece));
    }
    assert.equal(modelCalls,3);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.LKEAP_API_KEY; else process.env.LKEAP_API_KEY = originalKey;
  }
});
test('the real Pi companion repairs one unsafe proposal without echoing its malformed output into instructions', async () => {
  const beforeFetch = globalThis.fetch, beforeKey = process.env.LKEAP_API_KEY;
  process.env.LKEAP_API_KEY = 'synthetic-test-key';
  let calls = 0;
  const requests: string[] = [];
  globalThis.fetch = async (_input, init) => {
    calls++; requests.push(String(init?.body));
    return modelResponse(calls === 1
      ? { reply:'UNSAFE_OUTPUT_SENTINEL', tool_calls:[], changes:{ reason:'Change', removeIds:['locked'], moves:[], additions:[] } }
      : { reply:'已锁定的项目会保留，请选择其他调整。', tool_calls:[], changes:null });
  };
  try {
    const result = await chatTravelCompanion(fixture(), null, parseCompanionPayload({ message:'下雨了，帮我调整。' }));
    assert.equal(calls, 2); assert.equal(result.adjustment, null);
    assert.ok(!requests[1].includes('UNSAFE_OUTPUT_SENTINEL'));
    assert.ok(JSON.parse(requests[1]).messages.some((message: { content:string }) => message.content.includes('格式校验未通过')));
  } finally { globalThis.fetch = beforeFetch; if (beforeKey === undefined) delete process.env.LKEAP_API_KEY; else process.env.LKEAP_API_KEY = beforeKey; }
});

test('stopping the companion aborts the real Pi request and does not start a formatting retry', async () => {
  const beforeFetch = globalThis.fetch, beforeKey = process.env.LKEAP_API_KEY;
  process.env.LKEAP_API_KEY = 'synthetic-test-key';
  const controller = new AbortController();
  let calls = 0, reached: () => void = () => {};
  const providerReached = new Promise<void>(resolve => { reached = resolve; });
  globalThis.fetch = async (_input, init) => new Promise<globalThis.Response>((_resolve, reject) => {
    calls++; const signal = init?.signal; assert.ok(signal);
    signal.addEventListener('abort', () => reject(signal.reason), { once:true }); reached();
  });
  try {
    const request = chatTravelCompanion(fixture(), null, parseCompanionPayload({ message:'查天气' }), controller.signal);
    await providerReached; controller.abort();
    await assert.rejects(request, { name:'AbortError' }); assert.equal(calls, 1);
  } finally { globalThis.fetch = beforeFetch; if (beforeKey === undefined) delete process.env.LKEAP_API_KEY; else process.env.LKEAP_API_KEY = beforeKey; }
});
test('the real companion route authenticates, applies current trip RLS and reads the latest separate weather snapshot without writing', async () => {
  const beforeFetch = globalThis.fetch, beforeKey = process.env.LKEAP_API_KEY;
  process.env.LKEAP_API_KEY = 'synthetic-test-key';
  let modelCalls = 0, allowTrip = true;
  const requests: { path:string; method:string; token:string | null }[] = [], contexts: string[] = [];
  const trip = fixture();
  const weather: WeatherReview = { id:'current-weather', node:'manual', checkedAt:'2026-10-20T12:00:00Z', dateVersion:dateVersion(trip.data), days:[], status:'failed', warnings:['No forecast available'] };
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input)), token = new Headers(init?.headers).get('Authorization');
    requests.push({ path:url.pathname, method:init?.method || 'GET', token });
    if (url.pathname.endsWith('/rpc/cems_identity')) return globalThis.Response.json({ uid:'me', google:token !== 'Bearer non-google' });
    if (url.pathname.endsWith('/cems_trip')) { assert.equal(token, 'Bearer valid'); return globalThis.Response.json(allowTrip ? [trip] : []); }
    if (url.pathname.endsWith('/cems_pass_wallet')) {
      assert.equal(token,'Bearer valid');assert.equal(url.searchParams.get('owner_id'),'eq.me');
      return globalThis.Response.json([{product:'half',starts:'2026-10-01T00:00',ends:'2026-10-31T23:59',days_left:null}]);
    }
    if (url.pathname.endsWith('/cems_weather_review')) {
      assert.equal(token, 'Bearer valid'); assert.equal(url.searchParams.get('trip_id'), 'eq.' + tripId);
      assert.equal(url.searchParams.get('data->>dateVersion'), 'eq.' + dateVersion(trip.data));
      return globalThis.Response.json([{ data:weather }]);
    }
    if (url.pathname.endsWith('/chat/completions')) {
      modelCalls++; contexts.push(String(init?.body));
      return modelResponse({ reply:'天气数据暂不可用，请先核对。', tool_calls:[{ id:'weather1', tool:'get_weather', args:{ date:'2026-10-24' } }], changes:null });
    }
    throw new Error('Unexpected network request');
  };
  try {
    assert.equal((await routeRequest({})).status, 401); assert.equal(modelCalls, 0);
    assert.equal((await routeRequest({}, 'non-google')).status, 403); assert.equal(modelCalls, 0);
    assert.equal((await routeRequest({ message:'x'.repeat(4001) }, 'valid')).status, 400); assert.equal(modelCalls, 0);
    allowTrip = false; assert.equal((await routeRequest({ message:'Weather?' }, 'valid')).status, 404); assert.equal(modelCalls, 0); allowTrip = true;
    const response = await routeRequest({ message:'Is it raining?', history:[] }, 'valid');
    assert.equal(response.status, 200); assert.equal(modelCalls, 1);
    assert.deepEqual(parseCompanionResult(response.data, trip).tool_calls[0], { id:'weather1', tool:'get_weather', args:{ date:'2026-10-24' } });
    const content = JSON.parse(contexts[0]).messages.map((item: { content:string }) => item.content).join('');
    assert.ok(content.includes('Swiss Half Fare Card')); assert.ok(content.includes('current-weather')); assert.ok(content.includes('No forecast available'));
    assert.ok(!content.includes('Bearer valid')); assert.ok(!content.includes('synthetic-test-key'));
    assert.ok(requests.filter(request => request.path.includes('/rdb/rest/')).every(request => request.method === 'GET' || request.path.endsWith('/rpc/cems_identity')));
  } finally { globalThis.fetch = beforeFetch; if (beforeKey === undefined) delete process.env.LKEAP_API_KEY; else process.env.LKEAP_API_KEY = beforeKey; }
});

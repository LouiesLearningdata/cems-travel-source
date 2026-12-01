import test from 'node:test'
import assert from 'node:assert/strict'
import { newTrip } from '../../server/shared/travel.ts'
import { runCompanionTurn } from '../src/utils/travelCompanion.ts'

function fixture() {
  const data = newTrip('swiss', '2026-10-23', '2026-10-25')
  const source = { name:'Actual map source', url:'https://example.test/place', checkedAt:'2026-10-20T10:00:00Z', kind:'provider' }
  const stop = (id, start, locked = false) => ({ id, placeId:id, name:id, date:'2026-10-23', start, durationMinutes:60, latitude:47, longitude:8, locked, note:'Keep note', reason:'Original reason', source:{ ...source }, transport:{ mode:'待核实', minutes:null, basis:'Unknown', checkedAt:source.checkedAt } })
  data.itinerary = [stop('locked', '09:00', true), stop('movable', '11:00')]
  data.stays = [{ id:'booked', name:'Booked hotel', address:'Known street', base:'Zurich', latitude:47, longitude:8, checkIn:'2026-10-23', checkOut:'2026-10-25', confirmed:true }]
  return { id:'12345678-1234-4234-8234-123456789abc', owner_id:'me', group_id:null, version:4, data, created_at:'', updated_at:'' }
}
const initial = () => ({ message:'帮我查一下，并给我一份调整建议', history:[{ role:'user', content:'我想少走路' }, { role:'assistant', content:'可以先核实地点和天气。' }], observations:[], location:{ latitude:47.1, longitude:8.1 } })
const weatherCall = (id, date) => ({ id, tool:'get_weather', args:date ? { date } : {} })
const destinationCall = id => ({ id, tool:'resolve_destination', args:{ query:'Real museum' } })
const response = (tool_calls = [], adjustment = null) => ({ reply:tool_calls.length ? '正在核实地点与天气。' : '请核对下方建议。', tool_calls, adjustment })
function adjustment(trip) {
  const items = structuredClone(trip.data.itinerary)
  items[1] = { ...items[1], date:'2026-10-24', start:'10:00', durationMinutes:45 }
  return { items, reason:'减少今天的步行', baseVersion:trip.version, warnings:['交通与营业时间仍待核对。'] }
}
const noTools = async () => assert.fail('invalid or final responses must not execute a tool')

test('real companion rounds preserve structured observations, selected place identity and original input', async () => {
  const trip = fixture(), input = initial()
  const savedWeather = { ...weatherCall('initial-weather'), ok:true, data:{ date:'2026-10-23', readings:[{ place:'Locked stop', kind:'forecast', tempMax:12, precipitation:4 }], note:'Real weather observation' } }
  input.observations.push(savedWeather)
  const before = structuredClone({ trip, input }), payloads = [], executions = [], progress = []
  const selected = { candidates:[{ id:'google:real-place', name:'Real museum', latitude:47.2, longitude:8.2, sourceUrl:'https://www.google.com/maps/search/?api=1&query_place_id=real-place' }], selectedId:'google:real-place' }
  const controller = new AbortController()
  const result = await runCompanionTurn(input, trip, {
    request:async (payload, signal) => {
      assert.equal(signal.aborted,false)
      payloads.push(structuredClone(payload))
      if (payloads.length === 1) return response([destinationCall('place1')])
      if (payloads.length === 2) return response([weatherCall('weather2', '2026-10-24')])
      return response([], adjustment(trip))
    },
    execute:async (call, signal) => {
      assert.equal(signal.aborted,false); executions.push(call.tool)
      return { ...call, ok:true, data:call.tool === 'resolve_destination' ? selected : { date:'2026-10-24', readings:[{ place:'Real museum', kind:'climate', tempMax:10 }], note:'Historical reference only' } }
    },
    onProgress:value => progress.push(value),
  }, controller.signal)
  assert.equal(payloads.length, 3)
  assert.deepEqual(executions, ['resolve_destination', 'get_weather'])
  assert.deepEqual(payloads[0].observations, [savedWeather])
  assert.deepEqual(payloads[1].observations, [savedWeather, { ...destinationCall('place1'), ok:true, data:selected }])
  assert.deepEqual(payloads[2].observations.slice(0, 2), payloads[1].observations)
  assert.deepEqual(payloads[2].observations[2].args, { date:'2026-10-24' })
  assert.equal(payloads[2].observations[2].data.readings[0].kind, 'climate')
  assert.ok(payloads.every(payload => payload.message === input.message && JSON.stringify(payload.history) === JSON.stringify(input.history) && JSON.stringify(payload.location) === JSON.stringify(input.location)))
  assert.ok(progress.some(value => value.includes('天气')))
  assert.deepEqual(result.adjustment, adjustment(trip))
  assert.deepEqual({ trip, input }, before)
})

test('a thrown tool error reaches the next real round as bounded failure, never fabricated success', async () => {
  const payloads = [], call = destinationCall('failed-place'), message = 'provider unavailable '.repeat(40)
  const result = await runCompanionTurn(initial(), fixture(), {
    request:async payload => { payloads.push(structuredClone(payload)); return payloads.length === 1 ? response([call]) : { reply:'未能核实该地点，请补充地点名称。', tool_calls:[], adjustment:null } },
    execute:async () => { throw new Error(message) },
  }, new AbortController().signal)
  assert.equal(payloads.length, 2)
  assert.deepEqual(payloads[1].observations, [{ ...call, ok:false, error:message.slice(0, 500) }])
  assert.equal(Object.hasOwn(payloads[1].observations[0], 'data'), false)
  assert.equal(result.adjustment, null)
})

test('an explicit failed observation remains failed and retains its reason on the next round', async () => {
  const call = destinationCall('unverified-place'), failure = { ...call, ok:false, error:'Coordinates are unverified; ask the user to confirm in Google.' }
  let requests = 0
  await runCompanionTurn(initial(), fixture(), {
    request:async payload => {
      if (++requests === 1) return response([call])
      assert.deepEqual(payload.observations, [failure]); assert.equal(payload.observations[0].ok, false)
      return response()
    },
    execute:async () => failure,
  }, new AbortController().signal)
  assert.equal(requests, 2)
})

test('cancelling while a model response arrives prevents a valid adjustment from being returned', async () => {
  const trip = fixture(), controller = new AbortController(), before = structuredClone(trip)
  let requests = 0
  await assert.rejects(runCompanionTurn(initial(), trip, {
    request:async (_payload, signal) => { requests++; assert.equal(signal.aborted,false); controller.abort(); return response([], adjustment(trip)) },
    execute:noTools,
  }, controller.signal), { name:'AbortError' })
  assert.equal(requests, 1); assert.deepEqual(trip, before)
})

test('cancelling a tool stops the remaining tools and all subsequent model rounds', async () => {
  const controller = new AbortController(), executed = []
  let requests = 0
  await assert.rejects(runCompanionTurn(initial(), fixture(), {
    request:async () => { requests++; return response([weatherCall('weather1'), destinationCall('place1')]) },
    execute:async call => { executed.push(call.id); controller.abort(); return { ...call, ok:true, data:{} } },
  }, controller.signal), { name:'AbortError' })
  assert.equal(requests, 1); assert.deepEqual(executed, ['weather1'])
})

test('an already cancelled turn makes no model or tool requests', async () => {
  const controller = new AbortController(); controller.abort()
  await assert.rejects(runCompanionTurn(initial(), fixture(), { request:noTools, execute:noTools }, controller.signal), { name:'AbortError' })
})

test('repeated equivalent weather lookups are reused and return a partial answer without changing the trip',async()=>{
 let requests=0,executions=0
 const result=await runCompanionTurn(initial(),fixture(),{request:async()=>response([weatherCall('weather'+ ++requests)]),execute:async call=>{executions++;return{...call,ok:true,data:{readings:[]}}}},new AbortController().signal)
 assert.equal(executions,1);assert.ok(requests>=2);assert.equal(result.adjustment,null);assert.match(result.reply,/保留/)
})

test('the fourth model round can return a validated final adjustment', async () => {
  const trip = fixture()
  let requests = 0, executions = 0
  const result = await runCompanionTurn(initial(), trip, {
    request:async () => ++requests < 4 ? response([weatherCall('weather' + requests,'2026-10-'+String(22+requests))]) : response([], adjustment(trip)),
    execute:async call => { executions++; return { ...call, ok:true, data:{ readings:[] } } },
  }, new AbortController().signal)
  assert.equal(requests, 4); assert.equal(executions, 3); assert.equal(result.adjustment.baseVersion, trip.version)
})

test('a reused tool ID cannot identify a different query, and duplicate calls in one response are invalid',async()=>{
 for(const scenario of ['initial','previous','same-response']){
  const input=initial(),call=weatherCall('same-id','2026-10-23');if(scenario==='initial')input.observations.push({...call,ok:true,data:{}})
  let requests=0
  await assert.rejects(runCompanionTurn(input,fixture(),{request:async()=>{requests++;return response(scenario==='same-response'?[call,call]:[scenario==='previous'&&requests===1?call:weatherCall('same-id','2026-10-24')])},execute:async c=>({...c,ok:true,data:{}})},new AbortController().signal))
 }
})

test('observation limits and mismatched tool results fail before another model request', async () => {
  const input = initial()
  input.observations = Array.from({ length:7 }, (_, index) => ({ ...weatherCall('observed' + index), ok:true, data:{} }))
  let turns=0;const completed=await runCompanionTurn(input,fixture(),{request:async()=>++turns===1?response([weatherCall('next1','2026-10-24'),weatherCall('next2','2026-10-25')]):response(),execute:async c=>({...c,ok:true,data:{}})},new AbortController().signal);assert.equal(completed.adjustment,null)
  for (const mismatch of [{ id:'wrong-id' }, { tool:'resolve_destination' }, { args:{ date:'2026-10-24' } }]) {
    let requests = 0
    await assert.rejects(runCompanionTurn(initial(), fixture(), {
      request:async () => { requests++; return response([weatherCall('weather1')]) },
      execute:async call => ({ ...call, ...mismatch, ok:true, data:{} }),
    }, new AbortController().signal), /不匹配/)
    assert.equal(requests, 1)
  }
})

test('invalid real model results are rejected before tools or adjustment publication', async () => {
  const trip = fixture(), valid = adjustment(trip)
  for (const invalid of [
    null,
    { ...response(), reply:5 },
    { ...response(), arbitraryWrite:{ owner_id:'other' } },
    response([{ id:'x', tool:'save_trip', args:{} }]),
    response([{ id:'x', tool:'get_weather', args:{ tripId:'other' } }]),
    response([weatherCall('x')], valid),
    response([], { ...valid, items:[{ ...valid.items[0], start:'25:00' }, valid.items[1]] }),
  ]) await assert.rejects(runCompanionTurn(initial(), trip, { request:async () => invalid, execute:noTools }, new AbortController().signal))
})

test('real response parsing protects locked stops, current version and trip dates', async () => {
  const trip = fixture(), before = structuredClone(trip), valid = adjustment(trip)
  const changedLock = patch => ({ ...valid, items:valid.items.map(item => item.id === 'locked' ? { ...item, ...patch } : item) })
  const invalid = [
    [{ ...valid, baseVersion:trip.version - 1 }, /已更新/],
    [{ ...valid, items:valid.items.filter(item => item.id !== 'locked') }, /锁定/],
    [changedLock({ date:'2026-10-24' }), /锁定/],
    [changedLock({ durationMinutes:30 }), /锁定/],
    [{ ...valid, items:valid.items.map(item => item.id === 'movable' ? { ...item, date:'2026-11-01' } : item) }, /日期/],
    [{ ...valid, items:valid.items.map(item => item.id === 'movable' ? { ...item, date:'2026-10-23', start:'09:30' } : item) }, /重叠/],
  ]
  for (const [proposal, error] of invalid) await assert.rejects(runCompanionTurn(initial(), trip, { request:async () => response([], proposal), execute:noTools }, new AbortController().signal), error)
  assert.deepEqual(trip, before)
})

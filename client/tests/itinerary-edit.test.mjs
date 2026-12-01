import test from 'node:test'
import assert from 'node:assert/strict'
import { validateAction, parseAssistantResult } from '../../server/shared/assistant.ts'
import { planItineraryEdit, rowPatch, insertRow } from '../src/utils/itineraryEdit.ts'

const trip = { start_date:'2026-11-05', end_date:'2026-11-09' }
const rows = [
  { id:1, itinerary_date:'2026-11-05', category:'attraction', content:'Old Town', sort_order:0, detail:{ visit_duration:'2 小时', lat:1, lon:2, image_url:'x', transport_to_next:{ mode:'walk' } } },
  { id:2, itinerary_date:'2026-11-05', category:'food', content:'Market', sort_order:1, detail:null },
  { id:3, itinerary_date:'2026-11-06', category:'attraction', content:'Museum', sort_order:0, detail:{ tips:'Book ahead' } },
  { id:4, itinerary_date:'2026-11-09', category:'note', content:'Depart', sort_order:0, detail:null },
]

test('a batch itinerary edit is validated as one action with many steps', () => {
  const action = { type:'edit_itinerary', proposalId:7, patch:{ trip_dates:{ start_date:'2026-11-05', end_date:'2026-11-11' }, ops:[
    { op:'add', date:'2026-11-10', content:'Snorkelling', category:'attraction', visit_duration:'3 小时', position:1 },
    { op:'update', itemId:3, itinerary_date:'2026-11-07', tips:'' },
    { op:'delete', itemId:2 },
  ] } }
  assert.deepEqual(validateAction(action, 7), action)
  const many = { type:'edit_itinerary', proposalId:7, patch:{ ops:Array.from({ length:40 }, (_, i) => ({ op:'add', date:'2026-11-05', content:'Stop ' + i })) } }
  assert.equal(parseAssistantResult({ reply:'ok', tool_calls:[], actions:[many] }, 7).actions[0].patch.ops.length, 40)
  for (const invalid of [
    { ...action, proposalId:8 },
    { ...action, patch:{} },
    { ...action, patch:{ ops:[] } },
    { ...action, patch:{ ops:[{ op:'add', date:'2026-11-05', content:'  ' }] } },
    { ...action, patch:{ ops:[{ op:'add', date:'2026-13-05', content:'x' }] } },
    { ...action, patch:{ ops:[{ op:'update', itemId:3 }] } },
    { ...action, patch:{ ops:[{ op:'update', itemId:3, category:'party' }] } },
    { ...action, patch:{ ops:[{ op:'delete', itemId:2 }, { op:'delete', itemId:2 }] } },
    { ...action, patch:{ ops:[{ op:'drop_table' }] } },
    { ...action, patch:{ trip_dates:{ start_date:'2026-11-09', end_date:'2026-11-05' } } },
    { ...action, patch:{ ops:Array.from({ length:81 }, () => ({ op:'add', date:'2026-11-05', content:'x' })) } },
    { ...action, patch:{ ...action.patch, proposal_id:9 } },
  ]) assert.throws(() => validateAction(invalid, 7))
})

test('deleting, adding, moving and reordering produce one reviewable plan with compact sort orders', () => {
  const plan = planItineraryEdit(rows, trip, { ops:[
    { op:'delete', itemId:2 },
    { op:'add', date:'2026-11-05', content:'Harbour walk', position:1 },
    { op:'update', itemId:3, itinerary_date:'2026-11-05', position:2 },
    { op:'update', itemId:4, content:'Airport transfer', category:'transport', tips:'Check the bus' },
  ] })
  assert.deepEqual(plan.deletes.map(row => row.id), [2])
  assert.deepEqual(plan.inserts.map(stop => [stop.content, stop.itinerary_date, stop.sort_order]), [['Harbour walk', '2026-11-05', 0]])
  const after = Object.fromEntries(plan.updates.map(update => [update.before.id, update.after]))
  assert.equal(after[3].itinerary_date, '2026-11-05'); assert.equal(after[3].sort_order, 1)
  assert.equal(after[1].sort_order, 2)
  assert.equal(after[4].content, 'Airport transfer'); assert.equal(after[4].category, 'transport')
  assert.ok(plan.lines.some(line => line.label === '删除' && line.before.includes('Market')))
  assert.ok(plan.lines.some(line => line.label === '新增' && line.after.includes('Harbour walk')))
  assert.equal(plan.datesChanged, false)
})

test('stops outside the trip dates need the trip extended in the same batch', () => {
  const add = { op:'add', date:'2026-11-10', content:'Snorkelling' }
  assert.throws(() => planItineraryEdit(rows, trip, { ops:[add] }), /不在旅行日期/)
  const plan = planItineraryEdit(rows, trip, { trip_dates:{ start_date:'2026-11-05', end_date:'2026-11-11' }, ops:[add] })
  assert.equal(plan.datesChanged, true)
  assert.equal(plan.lines[0].label, '旅行日期')
  assert.throws(() => planItineraryEdit(rows, trip, { trip_dates:{ start_date:'2026-11-05', end_date:'2026-11-08' } }), /Depart/)
  assert.equal(planItineraryEdit(rows, trip, { trip_dates:{ start_date:'2026-11-05', end_date:'2026-11-08' }, ops:[{ op:'delete', itemId:4 }] }).deletes.length, 1)
})

test('unknown or already deleted stops are rejected before anything is saved', () => {
  assert.throws(() => planItineraryEdit(rows, trip, { ops:[{ op:'delete', itemId:99 }] }), /不存在/)
  assert.throws(() => planItineraryEdit(rows, trip, { ops:[{ op:'update', itemId:99, content:'x' }] }), /不存在/)
  assert.throws(() => planItineraryEdit(rows, trip, { ops:[{ op:'delete', itemId:3 }, { op:'update', itemId:3, content:'x' }] }), /已在本次修改中删除/)
})

test('a renamed stop drops its old map point and route, while kept notes survive', () => {
  const plan = planItineraryEdit(rows, trip, { ops:[{ op:'update', itemId:1, content:'New Town' }] })
  const { before, after, fields } = plan.updates.find(update => update.before.id === 1)
  const patch = rowPatch(before, after, fields)
  assert.equal(patch.content, 'New Town')
  assert.deepEqual(patch.detail, { visit_duration:'2 小时' })
  const notes = planItineraryEdit(rows, trip, { ops:[{ op:'update', itemId:3, tips:'' }] }).updates[0]
  assert.equal(rowPatch(notes.before, notes.after, notes.fields).detail, null)
  assert.deepEqual(insertRow(7, { id:-1, itinerary_date:'2026-11-06', category:'food', content:'Lunch', sort_order:1, visit_duration:'1 小时', tips:null }), { proposal_id:7, itinerary_date:'2026-11-06', category:'food', content:'Lunch', sort_order:1, detail:{ visit_duration:'1 小时' } })
})

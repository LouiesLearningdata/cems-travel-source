import test from 'node:test'
import assert from 'node:assert/strict'
import { validateAction } from '../../server/shared/assistant.ts'
import { normalizeStay, stayLabel, stayLocated } from '../src/utils/lodging.ts'

test('the assistant can add a stay by address alone, or change one stay by its number', () => {
  const add = { type:'update_lodging', proposalId:5, patch:{ address:'Gymnasiumstraße 85, 1190 Wien, 奥地利', check_in:'2026-11-20', check_out:'2026-11-23' } }
  assert.deepEqual(validateAction(add, 5), add)
  const edit = { type:'update_lodging', proposalId:5, patch:{ index:1, notes:'Ring the bell twice' } }
  assert.deepEqual(validateAction(edit, 5), edit)
  for (const invalid of [
    { ...add, proposalId:6 },
    { ...add, patch:{ name:'Only a name' } },
    { ...add, patch:{ address:'   ' } },
    { ...add, patch:{ address:'x'.repeat(301) } },
    { ...add, patch:{ ...add.patch, check_in:'2026-11-23', check_out:'2026-11-20' } },
    { ...add, patch:{ ...add.patch, lat:48.2 } },
    { ...edit, patch:{ index:0, notes:'x' } },
  ]) assert.throws(() => validateAction(invalid, 5))
})

test('stays keep a free-form address and only paired, valid coordinates', () => {
  const stay = normalizeStay({ address:'Gymnasiumstraße 85, 1190 Wien', lat:48.2335, lon:16.3389, kind:'friend' })
  assert.equal(stay.name, '')
  assert.equal(stayLabel(stay), 'Gymnasiumstraße 85')
  assert.ok(stayLocated(stay))
  assert.equal('kind' in stay, false)
  assert.equal(stayLocated(normalizeStay({ address:'x', lat:48.2 })), false)
  assert.equal(stayLocated(normalizeStay({ address:'x', lat:200, lon:16 })), false)
  assert.equal(stayLabel(normalizeStay({ name:'Hotel Central', address:'Somewhere 1' })), 'Hotel Central')
  // Old saved rows without coordinates still load.
  assert.deepEqual(normalizeStay({ name:'Hotel', address:'Paris', check_in:'2026-01-01', check_out:'2026-01-02', members:[], notes:'' }), { name:'Hotel', address:'Paris', check_in:'2026-01-01', check_out:'2026-01-02', members:[], notes:'', lat:null, lon:null })
})

test('the assistant can ask for a revised AI draft with a plain instruction only', () => {
  const action = { type:'revise_draft', proposalId:5, patch:{ instruction:'Make day 2 lighter and move Schönbrunn to the afternoon' } }
  assert.deepEqual(validateAction(action, 5), action)
  for (const invalid of [
    { ...action, proposalId:6 },
    { ...action, patch:{ instruction:'  ' } },
    { ...action, patch:{ instruction:'x'.repeat(501) } },
    { ...action, patch:{ instruction:'ok', outline:{} } },
  ]) assert.throws(() => validateAction(invalid, 5))
})

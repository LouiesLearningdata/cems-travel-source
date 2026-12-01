import test from 'node:test'
import assert from 'node:assert/strict'
import {SEASONAL_ADVICE,seasonalAdviceFor,seasonalBriefs,tripMonths} from '../shared/seasonalAdvice.js'

const ids=(rows:{id:string}[])=>rows.map(r=>r.id)

test('trip months come from explicit months or every month a date range touches',()=>{
  assert.deepEqual(tripMonths({months:[11,11,12]}),[11,12])
  assert.deepEqual(tripMonths({startDate:'2026-11-28',endDate:'2027-01-03'}),[11,12,1])
  assert.deepEqual(tripMonths({startDate:'2027-02-10'}),[2])
  assert.deepEqual(tripMonths({}),[])
  assert.deepEqual(tripMonths({startDate:'2027-02-10',endDate:'2027-01-01'}),[])
})

test('the user’s examples fire: Iceland in Jan–Feb and Swiss lifts in November',()=>{
  assert.deepEqual(ids(seasonalAdviceFor(['冰岛'],[1,2])),['iceland-winter-storms'])
  assert.deepEqual(ids(seasonalAdviceFor(['Reykjavik'],[2])),['iceland-winter-storms'])
  assert.deepEqual(ids(seasonalAdviceFor(['Lucerne',"Rigi"],[11])),['swiss-lift-revision'])
  assert.equal(seasonalAdviceFor(['Lucerne'],[11])[0]!.kind,'avoid')
})

test('advice stays quiet outside its months and regions',()=>{
  assert.deepEqual(seasonalAdviceFor(['Iceland'],[7]),[])
  assert.deepEqual(seasonalAdviceFor(['Zurich'],[11]),[],'a Swiss city alone is not a mountain trip')
  assert.deepEqual(seasonalAdviceFor(['Paris'],[1,2,11,12]),[])
  assert.deepEqual(ids(seasonalAdviceFor(['Brixen','Seceda'],[])),['dolomites-shoulder'],'no months lists every entry for planning')
  assert.deepEqual(ids(seasonalAdviceFor(['Tromsø'],[1])),['tromso-aurora'])
})

test('every entry is sourced, dated and bilingual, and briefs keep the action',()=>{
  for(const entry of SEASONAL_ADVICE){
    assert.ok(entry.sources.length&&entry.sources.every(s=>s.url.startsWith('https://')),entry.id)
    assert.match(entry.verifiedAt,/^\d{4}-\d{2}-\d{2}$/)
    for(const text of [entry.region,entry.title,entry.detail,entry.action])assert.ok(text.zh&&text.en,entry.id)
    assert.ok(entry.months.every(m=>m>=1&&m<=12))
  }
  const [brief]=seasonalBriefs(seasonalAdviceFor(['Iceland'],[1]),'en')
  assert.match(brief!.action,/buffer day/)
})

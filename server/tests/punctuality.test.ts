import test from 'node:test'
import assert from 'node:assert/strict'
import {MODE_RULE,PUNCTUALITY,arrivalSlack,busPunctualityFor,punctualityFor} from '../shared/punctuality.js'

const ids=(rows:{id:string}[])=>rows.map(r=>r.id)

test('rail legs pick operators by country, least punctual first',()=>{
  assert.deepEqual(ids(punctualityFor({mode:'train',from:'St. Gallen',to:'Berlin'})),['db','sbb'])
  assert.deepEqual(ids(punctualityFor({mode:'train',from:'Zurich',to:'Lucerne'})),['sbb'])
  assert.deepEqual(ids(punctualityFor({mode:'train',from:'Madrid',to:'Barcelona'})),['renfe'])
  assert.deepEqual(punctualityFor({mode:'flight',from:'Zurich',to:'Berlin'}),[])
})

test('bus legs pick regions, and Iceland is flagged for frequency, not punctuality',()=>{
  assert.deepEqual(ids(punctualityFor({mode:'bus',from:'Ortisei',to:'Alpe di Siusi'})),['dolomites-bus'])
  const [iceland]=busPunctualityFor(['Reykjavik','Vík'])
  assert.equal(iceland!.id,'iceland-bus')
  assert.equal(iceland!.criticalMinutes,1440,'a once-a-day bus needs a buffer day')
  assert.match(iceland!.stat.zh,/没查到准点率/)
})

test('the arrival window grows for less punctual operators',()=>{
  assert.equal(arrivalSlack({mode:'train',from:'Zurich',to:'Bern'}),0)
  assert.equal(arrivalSlack({mode:'train',from:'Vienna',to:'Salzburg'}),15)
  assert.equal(arrivalSlack({mode:'train',from:'St. Gallen',to:'Munich'}),30)
  assert.equal(arrivalSlack({mode:'flight',from:'Zurich',to:'Munich'}),0)
})

test('DB needs more than a 15-minute change and every entry is sourced',()=>{
  const db=PUNCTUALITY.find(e=>e.id==='db')!
  assert.ok(db.transferMinutes>15)
  assert.match(db.stat.zh,/60\.1%/)
  for(const e of PUNCTUALITY){
    assert.ok(e.sources.length&&e.sources.every(s=>s.url.startsWith('https://')),e.id)
    assert.ok(e.criticalMinutes>=e.transferMinutes,e.id)
    for(const text of [e.name,e.stat,e.advice])assert.ok(text.zh&&text.en,e.id)
  }
  assert.match(MODE_RULE.zh,/优先坐火车/)
})

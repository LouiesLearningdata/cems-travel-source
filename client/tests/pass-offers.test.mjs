import test from 'node:test'
import assert from 'node:assert/strict'
import {passSources,passObservation,collectPassOffers} from '../netlify/lib/pass-offers.mjs'
const promo=year=>'<h2>Winter Sale '+year+' terms and conditions</h2><p>25% off the regular price of all Interrail Global Passes, excluding Plus Passes.</p><h4>Promo period</h4><p>24 November '+year+' to 15 December '+year+', 09:59 CET.</p><h4>Travel restrictions</h4><p>Our standard Pass Conditions of Use apply.</p>'
test('campaign is dated, ignores last year and closes precisely at the CET deadline',()=>{
 const page=promo(2026)+promo(2025)
 const active=passObservation(passSources[0],page,new Date('2026-12-15T08:58:59Z'))
 assert.equal(active.p_promo,'25% off · Standard Global Pass');assert.equal(active.p_months,11)
 assert.equal(passObservation(passSources[0],page,new Date('2026-12-15T08:59:00Z')).p_promo,null)
 assert.equal(passObservation(passSources[0],page,new Date('2026-11-20T15:00:00Z')).p_promo,null)
 assert.throws(()=>passObservation(passSources[0],'<h1>Sale 50% off</h1>'))
})
test('an unreadable source cannot fabricate a discount or prevent independent checks',async()=>{
 const recorded=[]
 const failures=await collectPassOffers(async o=>{recorded.push(o)},async(url)=>url===passSources[0].url?new Response(promo(2026)):new Response('',{status:403}),new Date('2026-11-25T11:00:00Z'))
 assert.equal(recorded.length,1);assert.equal(failures.length,6)
 const paris=passSources.find(s=>s.product==='paris')
 assert.throws(()=>passObservation(paris,JSON.stringify({results:[{price:'16,20€',product_name:'Forfait Navigo Solidarité'}]})))
})

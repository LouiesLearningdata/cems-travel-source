import test from 'node:test'
import assert from 'node:assert/strict'
import {TICKET_APPS,cityAppsFor,placeRegion,railAppsFor,ticketAppBriefs,ticketAppsForTicket,ticketAppsForTrip} from '../shared/ticketApps.js'

const ids=(rows:{app:{id:string};role:string}[])=>rows.map(row=>row.app.id+':'+row.role)

test('places resolve to France, Germany, Paris and Berlin in English, local and Chinese names',()=>{
  assert.deepEqual(placeRegion('Paris, France'),{country:'FR',city:'paris'})
  assert.deepEqual(placeRegion('巴黎'),{country:'FR',city:'paris'})
  assert.deepEqual(placeRegion('Lyon Part-Dieu'),{country:'FR',city:null})
  assert.deepEqual(placeRegion('Berlin Hbf'),{country:'DE',city:'berlin'})
  assert.deepEqual(placeRegion('München'),{country:'DE',city:null})
  assert.deepEqual(placeRegion('St. Gallen'),{country:'CH',city:null})
  assert.deepEqual(placeRegion('Vienna, Austria'),{country:'AT',city:'vienna'})
  assert.deepEqual(placeRegion('Wien Hauptbahnhof'),{country:'AT',city:'vienna'})
  assert.deepEqual(placeRegion('巴塞罗那'),{country:'ES',city:'barcelona'})
  assert.deepEqual(placeRegion('Reykjavik'),{country:null,city:null})
})

test('a domestic train goes to the home operator, a France–Germany train compares both',()=>{
  assert.deepEqual(ids(railAppsFor('Paris','Lyon')),['sncf-connect:buy'])
  assert.deepEqual(ids(railAppsFor('Berlin','Munich')),['db-navigator:buy'])
  assert.deepEqual(ids(railAppsFor('Paris','Frankfurt')),['sncf-connect:compare','db-navigator:compare'])
  assert.deepEqual(ids(railAppsFor('St. Gallen','Berlin')),['sbb:compare','db-navigator:compare'])
  assert.deepEqual(ids(railAppsFor('St. Gallen','Vienna, Austria')),['sbb:compare','oebb:compare'])
  assert.deepEqual(ids(railAppsFor('Zurich','Lucerne')),['sbb:buy'])
  assert.deepEqual(ids(railAppsFor('Madrid','Barcelona')),['renfe:buy'])
  assert.deepEqual(railAppsFor('Reykjavik','Vik'),[])
})

test('a ticket shows rail apps for trains and the arrival city app only on the outbound leg',()=>{
  assert.deepEqual(ids(ticketAppsForTicket({mode:'train',direction:'outbound',from:'St. Gallen',to:'Paris, France'})),['sbb:compare','sncf-connect:compare','idfm:city'])
  assert.deepEqual(ids(ticketAppsForTicket({mode:'train',direction:'return',from:'Paris, France',to:'St. Gallen'})),['sncf-connect:compare','sbb:compare'])
  assert.deepEqual(ids(ticketAppsForTicket({mode:'flight',direction:'outbound',from:'Vienna',to:'Barcelona, Spain'})),['tmb:city'])
  assert.deepEqual(ids(ticketAppsForTicket({mode:'flight',direction:'outbound',from:'Zurich',to:'Berlin'})),['bvg:city'])
  assert.deepEqual(ticketAppsForTicket({mode:'flight',direction:'outbound',from:'Zurich',to:'Reykjavik'}),[])
})

test('a trip lists rail and city apps once, even without a departure city',()=>{
  assert.deepEqual(ids(ticketAppsForTrip('St. Gallen','Paris',['Versailles','Louvre'])),['sbb:compare','sncf-connect:compare','idfm:city'])
  assert.deepEqual(ids(ticketAppsForTrip('','Berlin')),['db-navigator:buy','bvg:city'])
  assert.deepEqual(ids(cityAppsFor(['Paris','Berlin','Paris'])),['idfm:city','bvg:city'])
})

test('every catalog entry is sourced, dated, bilingual and links only to official HTTPS pages',()=>{
  for(const app of Object.values(TICKET_APPS)){
    assert.ok(app.sources.length>0,app.id)
    assert.match(app.verifiedAt,/^\d{4}-\d{2}-\d{2}$/)
    for(const url of [app.web,app.ios,app.android,...app.sources.map(s=>s.url)])assert.match(url,/^https:\/\/(?:www\.|apps\.apple\.com|play\.google\.com)/,url)
    for(const text of [app.covers,app.account.fields,app.account.guest,...app.savings])assert.ok(text.zh&&text.en,app.id)
  }
  assert.ok(TICKET_APPS.idfm.account.pitfall,'the phone-country limit must be surfaced')
  assert.equal(TICKET_APPS['sncf-connect'].payment.verdict,'app-needed')
  assert.equal(TICKET_APPS['db-navigator'].payment.verdict,'app-needed')
  assert.equal(TICKET_APPS.idfm.payment.verdict,'tap-partly')
  assert.match(TICKET_APPS.idfm.savings.map(s=>s.zh).join(),/比直接刷银行卡便宜/)
  for(const app of Object.values(TICKET_APPS))assert.ok(app.payment.text.zh&&app.payment.text.en,app.id)
  assert.ok(TICKET_APPS.bvg.account.pitfall,'app-only signup must be surfaced')
  assert.ok(TICKET_APPS.wienmobil.account.pitfall,'photo ID for personal tickets must be surfaced')
  assert.equal(Object.keys(TICKET_APPS).length,9)
})

test('agent briefs are single-language and keep the pitfall',()=>{
  const [brief]=ticketAppBriefs(cityAppsFor(['Paris']),'en')
  assert.equal(brief!.name,'Île-de-France Mobilités')
  assert.match(brief!.pitfall,/mobile numbers/)
  assert.equal(brief!.payment,'tap-partly')
  assert.match(brief!.tap,/contactless/)
  assert.doesNotMatch(brief!.signup,/[㐀-鿿]/)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {newTrip,proposePlan} from '../shared/travel.js'
import {proposeConversationPlan} from '../shared/assistantPlanning.js'
import {releasedPlace} from '../shared/catalog.js'
import {discoverTripPlaces,placeFromGoogle,googlePlaceId} from '../src/travel/discovery.js'
const trip=()=>({...newTrip('custom','2026-11-20','2026-11-22'),timeZone:'Europe/Berlin',customDestination:{city:'Cologne',country:'DE',timeZone:'Europe/Berlin',latitude:50.94,longitude:6.96}})
const point={placeId:'ChIJ_fixture_cathedral',name:'Cologne Cathedral',lat:50.941,lon:6.958,address:'Cologne, Germany',primaryType:'church'}
test('Google discovery supports custom cities with real provider IDs and explicit unknown prices and visit estimates',async()=>{
 const places=await discoverTripPlaces(trip(),'cathedral',undefined,{search:async query=>{assert.equal(query,'Cologne cathedral');return[point]},detail:async()=>null});assert.equal(places[0]!.id,'google:'+point.placeId);assert.equal(places[0]!.coordinateStatus,'verified');assert.equal(places[0]!.price,'待核实');assert.match(places[0]!.durationBasis,/预留/);assert.deepEqual(places[0]!.seasons,[])
})
test('saved selections are re-resolved by place identity and cannot borrow another result’s coordinates',async()=>{
 const data=trip();data.selected['google:'+point.placeId]='must';const calls:string[]=[]
 const places=await discoverTripPlaces(data,'',undefined,{search:async query=>{calls.push(query);return[{...point,placeId:'OtherGooglePlace',lat:0,lon:0}]},detail:async id=>({...point,placeId:id,lat:undefined,lon:undefined})});const selected=places.find(p=>p.id==='google:'+point.placeId)!;assert.equal(selected.latitude,null);assert.equal(selected.coordinateStatus,'missing');assert.equal(selected.source.kind,'provider');assert.equal(calls.length,2)
})
test('an unavailable must-visit ID cannot silently become a generated place and skipped IDs are not requested',async()=>{
 const data=trip();data.selected['google:MissingPlace']='must';data.selected['google:SkippedPlace']='skip';const ids:string[]=[];await assert.rejects(discoverTripPlaces(data,'',undefined,{search:async()=>[],detail:async id=>{ids.push(id);return null}}),/未能重新核实/);assert.deepEqual(ids,['MissingPlace']);assert.equal(googlePlaceId('javascript:alert(1)'),false)
})
test('the Google place adapter does not invent coordinates when details have none',()=>{const p=placeFromGoogle({placeId:point.placeId,name:point.name},trip());assert.equal(p.longitude,null);assert.equal(p.coordinateStatus,'missing');assert.match(p.source.url,/query_place_id=/)})

test('Google discoveries keep natural sites, city parks and historic sites in the three place categories',()=>{
 const cases=[['national_park','nature'],['hiking_area','nature'],['city_park','mixed'],['park','mixed'],['historical_landmark','culture'],['church','culture'],['art_museum','culture']] as const
 for(const [primaryType,category] of cases)assert.equal(placeFromGoogle({...point,primaryType},trip()).category,category,primaryType)
})

test('published places use their type and setting to distinguish natural sites from city sights',()=>{
 const cases=[['峡谷步道',['自然景观'],'nature'],['湖畔城市公园',['湖泊'],'mixed'],['老城教堂',['古迹'],'culture']] as const
 for(const [name,tags,category] of cases){
  const place=releasedPlace({id:'fixture',published_at:'2026-11-18',data:{name,tags:[...tags],destination:'swiss',latitude:47,longitude:8,description:'Fixture',sourceUrl:'https://example.com',photoUrl:'',photoLicense:'',experience:''}})
  assert.equal(place.category,category,name)
 }
})

test('discovery can return real candidates while leaving unavailable selections removable; planning remains strict',async()=>{
 const data=trip();data.selected['google:MissingPlace']='must';const ports={search:async()=>[point],detail:async()=>null};
 const available=await discoverTripPlaces(data,'',undefined,ports,false);assert.equal(available.length,1);assert.equal(available[0].name,'Cologne Cathedral');await assert.rejects(discoverTripPlaces(data,'',undefined,ports),/未能重新核实/);
})

test('verified Google selections reach both planners as tentative stops with unknown season, while known seasonal limits remain enforced',()=>{
 const data=trip(),place=placeFromGoogle(point,data);data.selected[place.id]='must';const choice={placeId:place.id,date:data.startDate};
 for(const plan of [proposePlan(data,[place],'now'),proposeConversationPlan(data,[place],[choice],'now')]){assert.equal(plan.items.length,1);assert.equal(plan.items[0].latitude,point.lat);assert.equal(plan.items[0].transport.minutes,null);assert.ok(plan.warnings.some(w=>w.includes('季节')))}
 const seasonal={...place,seasons:[7,8]};assert.equal(proposePlan(data,[seasonal],'now').items.length,0);assert.throws(()=>proposeConversationPlan(data,[seasonal],[choice],'now'),/季节/);
})

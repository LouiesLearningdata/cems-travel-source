import test from 'node:test';import assert from 'node:assert/strict';
import {researchDayTours} from '../src/agent/dayTourResearch.js';
import {parseDayTourArgs,tourDuration,tourPlatform} from '../shared/dayTours.js';
import {retainDayTourSources} from '../src/agent/dayTourSources.js';
import {buildCompanionAdjustment,parseCompanionToolCall} from '../shared/travelCompanion.js';
import {newTrip,type TripRecord} from '../shared/travel.js';
import type {TravelSearchResult} from '../shared/travelSearch.js';
const urls=['https://www.getyourguide.com/zurich-l55/jungfraujoch-day-trip-t12345/','https://www.klook.com/activity/12345-jungfraujoch-day-tour/'];
const query={departure:'Zurich',destination:'Jungfraujoch',startDate:'2026-11-20',endDate:'2026-11-21'};
function search(site:string):TravelSearchResult{return{provider:'yuanbao',version:'standard',query:'public query',requestId:'test',fetchedAt:'2026-11-13T12:00:00Z',note:'snippets',items:[{title:'Jungfraujoch day trip from Zurich',link:urls[site==='getyourguide.com'?0:1]!,site,snippet:'Duration: 11.5 hours. Round-trip transportation by coach. Select a date to see prices.',publishedAt:null,source:'yuanbao',evidence:'search_snippet'}]}}
const weather=async()=>({place:'Jungfraujoch',latitude:46,longitude:8,source:'forecast' as const,days:[{date:'2026-11-20',tempMax:2,tempMin:-5,precipitation:4,weatherCode:71}],note:'Test real-weather port'});
async function research(fail=false){return researchDayTours(query,undefined,{search:async a=>search(a.query.startsWith('GetYourGuide')?'getyourguide.com':'klook.com'),weather,analyze:async context=>{assert.ok(!JSON.stringify(context).includes('account-token'));if(fail)throw Error('PRIVATE PROVIDER ERROR');return JSON.stringify({summary:'Both candidates mention coach transport; departure time and availability remain unknown.',rankedUrls:urls})}})}
test('day-tour arguments and product URLs exclude account data, lookalikes and catalogue pages',()=>{
 assert.deepEqual(parseDayTourArgs(query),query);for(const value of [{...query,uid:'other'},{...query,destination:'bearer token'},{...query,endDate:undefined},{...query,endDate:'2026-12-31'}])assert.throws(()=>parseDayTourArgs(value));
 for(const url of ['https://getyourguide.com.attacker.test/a-t123/','https://klook.com@attacker.test/activity/123/','https://www.getyourguide.com/zurich-l55/','https://www.klook.com/search/','http://www.klook.com/activity/1/'])assert.equal(tourPlatform(url),null);
 assert.equal(tourPlatform(urls[0]!),'GetYourGuide');assert.equal(tourPlatform(urls[1]!),'Klook');
 assert.equal(tourDuration('Duration: 11.5 hours').minutes,690);assert.equal(tourDuration('全程 11 小时 30 分钟').minutes,690);assert.equal(tourDuration('Transfer takes 2 hours. Free time 3 hours.').minutes,null);assert.equal(tourDuration('Duration 4 - 12 hours').minutes,null);assert.equal(tourDuration('活动时长:5小时 30分钟 - 10小时').minutes,null);
})
test('research child executes domain-limited searches, retains grounded durations and actual weather, and ranks only real URLs',async()=>{
 const calls:string[]=[];const r=await researchDayTours(query,undefined,{search:async a=>{calls.push(a.query.startsWith('GetYourGuide')?'getyourguide.com':'klook.com');return search(a.query.startsWith('GetYourGuide')?'getyourguide.com':'klook.com')},weather,analyze:async c=>{assert.match(c.systemPrompt!,/只读|不写数据库/);return JSON.stringify({summary:'Coach candidates; prices and departures unverified.',rankedUrls:[urls[1],urls[0]]})}});
 assert.equal(calls.length,4);assert.ok(calls.includes('getyourguide.com'));assert.ok(calls.includes('klook.com'));assert.equal(r.status,'ready');assert.equal(r.candidates[0]!.platform,'Klook');assert.equal(r.candidates[0]!.durationMinutes,690);assert.equal(r.weather.source,'forecast');assert.equal(r.weather.days[0]!.precipitation,4);assert.ok(r.note.includes('库存'));assert.ok(JSON.stringify(r).length<18000);
})
test('partial searches, malformed child output and unsupported references preserve evidence without claiming verification',async()=>{
 for(const analyze of [async()=>'{broken',async()=>JSON.stringify({summary:'Fake',rankedUrls:['https://invented.invalid/a']})]){const r=await researchDayTours(query,undefined,{search:async a=>{if(a.query.startsWith('Klook'))throw Error('PRIVATE SEARCH ERROR');return search(a.query.startsWith('GetYourGuide')?'getyourguide.com':'klook.com')},weather:async()=>{throw Error('PRIVATE WEATHER ERROR')},analyze});assert.equal(r.status,'partial');assert.equal(r.candidates.length,1);assert.equal(r.analysis.status,'unavailable');assert.equal(r.weather.source,'unavailable');assert.ok(!JSON.stringify(r).includes('PRIVATE'));}
 const r=await research(true);assert.equal(r.candidates.length,2);assert.equal(r.analysis.status,'unavailable');
})
test('cancellation after search prevents child analysis and cancellation in child prevents late result publication',async()=>{
 const c=new AbortController();let analyzed=0;await assert.rejects(researchDayTours(query,c.signal,{search:async a=>{c.abort();return search(a.query.startsWith('GetYourGuide')?'getyourguide.com':'klook.com')},weather,analyze:async()=>{analyzed++;return''}}),{name:'AbortError'});assert.equal(analyzed,0);
 const d=new AbortController();await assert.rejects(researchDayTours(query,d.signal,{search:async a=>search(a.query.startsWith('GetYourGuide')?'getyourguide.com':'klook.com'),weather,analyze:async()=>{d.abort();return'{}'}}),{name:'AbortError'});
})
test('tour source links survive the final answer and invented platform links are not clickable booking links',async()=>{
 const r=await research(),reply=retainDayTourSources('Try '+urls[1]+' and https://www.getyourguide.com/fake-t99999/',[{tool:'search_day_tours',ok:true,data:r}],'en-US',8000);assert.ok(reply.includes(urls[1]!));assert.ok(!reply.includes(urls[0]!));assert.ok(!reply.includes('https://www.getyourguide.com/fake'));assert.ok(reply.includes('690 min'));
})
test('whole-tour time block is a confirmable adjustment with source duration, rejects unknown products, overlap and locked removal',async()=>{
 const r=await research(),trip:TripRecord={id:'11111111-1111-4111-8111-111111111111',owner_id:'a',group_id:null,version:3,data:newTrip('swiss','2026-11-20','2026-11-21'),created_at:'',updated_at:''};const observation={id:'research',tool:'search_day_tours' as const,args:query,ok:true,data:r};const changes={reason:'A coach tour avoids self-driving.',tourAdditions:[{tourId:r.candidates[0]!.id,date:'2026-11-20',start:'08:00',reason:'Provisional time; confirm departure and transfer.'}]};
 const result=buildCompanionAdjustment(changes,trip,[observation])!;assert.equal(result.items[0]!.durationMinutes,690);assert.equal(result.items[0]!.source.url,r.candidates[0]!.url);assert.equal(result.items[0]!.latitude,null);assert.equal(trip.data.itinerary.length,0);assert.ok(result.warnings.some(w=>w.includes('30分钟')));assert.equal(result.baseVersion,3);
 assert.throws(()=>buildCompanionAdjustment({...changes,tourAdditions:[{...changes.tourAdditions[0],tourId:'unknown'}]},trip,[observation]));assert.throws(()=>buildCompanionAdjustment(changes,trip,[{...observation,data:{...r,candidates:r.candidates.map(c=>({...c,durationMinutes:null}))}}]));
 trip.data.itinerary=[{...result.items[0]!,id:'close',start:'07:00',durationMinutes:60}];assert.throws(()=>buildCompanionAdjustment(changes,trip,[observation]),/30分钟/);
 trip.data.itinerary=[{...result.items[0]!,id:'locked',locked:true}];assert.throws(()=>buildCompanionAdjustment(changes,trip,[observation]),/重叠/);assert.throws(()=>buildCompanionAdjustment({...changes,removeIds:['locked']},trip,[observation]),/锁定/);
 assert.equal(parseCompanionToolCall({id:'t1',tool:'search_day_tours',args:query}).tool,'search_day_tours');
})

test('a child can exclude irrelevant mountain tours and unreviewed candidates cannot become schedule blocks',async()=>{const result=await researchDayTours(query,undefined,{search:async a=>search(a.query.startsWith('GetYourGuide')?'getyourguide.com':'klook.com'),weather,analyze:async()=>JSON.stringify({summary:'No matching product',rankedUrls:[]})});assert.equal(result.status,'unavailable');assert.equal(result.candidates.length,0)});

import test from 'node:test';import assert from 'node:assert/strict';
import {groundedAccess,preferredTravelMode,transportResearchQuery,knownTransportOperator} from '../src/agent/travelStrategy.js';
import {researchDayTours} from '../src/agent/dayTourResearch.js';
import {retainDayTourSources} from '../src/agent/dayTourSources.js';
import type {IndependentSource} from '../shared/dayTours.js';
const evidence=(link:string):IndependentSource=>({title:'Synthetic operator route evidence',link,site:'operator',snippet:'Synthetic line-specific transport evidence, not a real timetable.',publishedAt:null,source:'yuanbao',evidence:'search_snippet',topic:'transport',fetchedAt:'2026-11-13T10:00:00Z'});
test('mode follows grounded route access rather than Paris, Germany, Switzerland, or island stereotypes',()=>{
 for(const [url,access,expected] of [['https://www.ratp.fr/itineraires','easy','independent'],['https://www.titsa.com/index.php/en/','easy','independent'],['https://www.titsa.com/index.php/en/','difficult','guided'],['https://www.bahn.de/service/','difficult','guided'],['https://www.sbb.ch/en/','easy','independent']] as const){const a=groundedAccess({access,evidenceUrls:[url],reason:'Synthetic route-specific reason'},[evidence(url)]);assert.equal(preferredTravelMode(a,true),expected)}
 assert.equal(preferredTravelMode({access:'difficult',evidenceUrls:[],reason:'No actual tour'},false),'undecided');
})
test('a tour advertisement, forged operator domain or nonexistent evidence cannot prove transit difficulty',()=>{
 for(const url of ['https://www.getyourguide.com/a-t123/','https://sbb.ch.attacker.test/','https://sbb.ch@attacker.test/','javascript:alert(1)']){assert.equal(knownTransportOperator(url),false);assert.equal(groundedAccess({access:'difficult',evidenceUrls:[url],reason:'Claim'},[evidence(url)]).access,'unknown')}
 assert.equal(groundedAccess({access:'easy',evidenceUrls:['https://www.sbb.ch/missing'],reason:'Claim'},[evidence('https://www.sbb.ch/en/')]).access,'unknown');
 assert.ok(transportResearchQuery('Santa Cruz Tenerife','Teide').includes('TITSA'));assert.ok(transportResearchQuery('Paris','Louvre').includes('RATP'));
})
test('transport evidence remains usable without tours; no personal budget enters the search contract',async()=>{
 const url='https://www.ratp.fr/itineraires',queries:unknown[]=[];const result=await researchDayTours({departure:'Paris',destination:'Louvre'},undefined,{
  search:async args=>{queries.push(args);return{provider:'yuanbao',version:'standard',query:args.query,requestId:'test',fetchedAt:'2026-11-13T10:00:00Z',note:'synthetic',items:args.query.startsWith('RATP')?[evidence(url)]:[]}},
  weather:async()=>{throw Error('No date was requested')},analyze:async()=>JSON.stringify({summary:'Use independent travel; final fares not established.',rankedUrls:[],access:{access:'easy',evidenceUrls:[url],reason:'Synthetic line-specific operator evidence'}}),
 });
 assert.equal(result.candidates.length,0);assert.equal(result.status,'ready');assert.equal(result.independent?.preferredMode,'independent');assert.equal(result.weather.source,'unavailable');assert.equal(queries.length,4);assert.ok(queries.every(q=>Object.keys(q as object).join(',')==='query'));
 const reply=retainDayTourSources('Recommend a self-guided route.',[{tool:'search_day_tours',ok:true,data:result}],'en-US',8000);assert.ok(reply.includes(url));assert.ok(!reply.includes('getyourguide.com'));assert.ok(!reply.includes('klook.com'));
});

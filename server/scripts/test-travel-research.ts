/** Exercises the production discovery -> preferred Ctrip response path with synthetic public conditions. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { researchTravel } from '../src/tools/travelResearch.js';
import { chatWithAssistant } from '../src/agent/assistantAgent.js';
import { chatTravelCompanion } from '../src/agent/travelCompanion.js';
import { config } from '../src/config.js';
import type { AssistantPayload, ToolResult } from '../shared/assistant.js';
import { newTrip, type TripRecord } from '../shared/travel.js';
import type { CompanionObservation } from '../shared/travelCompanion.js';
import type { TravelSearchArgs, TravelSearchResult } from '../shared/travelSearch.js';

const queries = [
  { query:'2026-11-15 上海虹桥SHA到北京首都PEK 单程1成人经济舱 航班及票价', site:'flights.ctrip.com' },
  { query:'上海外滩英迪格酒店 中山东二路585号 2026-11-15入住11-17退房 2成人1间房 房价', site:'hotels.ctrip.com' },
];
const results:{args:TravelSearchArgs;result:TravelSearchResult;latencyMs:number}[]=[];
const directFlight=process.argv.includes('--direct-flight');
const replay=process.argv.includes('--replay');
if(replay && !directFlight)throw new Error('--replay requires --direct-flight');
const selected=directFlight ? [{query:'2026-11-15 AF1204 巴黎戴高乐CDG到罗马菲乌米奇诺FCO 单程1成人经济舱 航班及票价',site:'airfrance.com'}] : process.argv.includes('--hotel-only') ? queries.slice(1) : queries;
if(replay) {
  const recorded=JSON.parse(await readFile('../outputs/yuanbao-search/crosscheck/integrated-direct-flight.json','utf8')) as {results:typeof results};
  results.push(...recorded.results);
}
for(const args of replay ? [] : selected) {
  const start=Date.now(), result=await researchTravel(args);
  results.push({args,result,latencyMs:Date.now()-start});
  console.log(JSON.stringify({query:args.query,primarySource:result.primarySource,checkStatus:result.bookingCheck?.status,latencyMs:Date.now()-start,answer:result.bookingCheck?.text?.slice(0,1500)}));
}
const sample=results.at(-1)!;
const observations:ToolResult[]=[{tool:'search_travel_info',args:{...sample.args},ok:true,data:sample.result}];
const message=sample.args.query+'。已经提供了工具查询结果，请直接整理，给出来源，不再搜索，不创建或调整旅行。';
const payload:AssistantPayload={message,locale:'zh-CN',pageContext:{route:'/home',currentDate:new Date().toISOString().slice(0,10)},history:[],tool_results:observations};
const agent=await chatWithAssistant(payload);
const citedSupplier=sample.result.bookingCheck?.sourceUrls.some(link=>agent.reply.includes(link)) || false;
const primaryUsed=sample.result.primarySource==='ctrip-wendao' && sample.result.bookingCheck?.status==='completed' && !agent.tool_calls.length && !agent.actions.length && !agent.planning && citedSupplier && /携程|问道/.test(agent.reply);
console.log(JSON.stringify({agentPrimaryResultCompleted:primaryUsed,reply:agent.reply}));
const trip:TripRecord={id:'12345678-1234-4234-8234-123456789abc',owner_id:'synthetic-user',group_id:null,version:1,created_at:'',updated_at:'',data:newTrip('swiss','2026-11-15','2026-11-17')};
const companionObservations:CompanionObservation[]=[{id:'supplier-research',tool:'search_travel_info',args:sample.args,ok:true,data:sample.result}];
const companion=await chatTravelCompanion(trip,null,{message,history:[],observations:companionObservations,location:null,locale:'zh-CN'});
const companionPrimaryUsed=!companion.tool_calls.length && !companion.adjustment && /携程|问道/.test(companion.reply) && Boolean(sample.result.bookingCheck?.sourceUrls.some(link=>companion.reply.includes(link)));
console.log(JSON.stringify({companionPrimaryResultCompleted:companionPrimaryUsed,reply:companion.reply}));
await mkdir('../outputs/yuanbao-search/crosscheck',{recursive:true});
let serialized=JSON.stringify({checkedAt:new Date().toISOString(),replayedSupplierRecord:replay,results,agent:{primaryUsed,result:agent},companion:{primaryUsed:companionPrimaryUsed,result:companion},scope:'Production helpers with synthetic public queries; no database records, bookings, payment or deployment.'},null,2)+'\n';
for(const secret of [config.wendao.apiKey,config.yuanbao.secretId,config.yuanbao.secretKey,config.yuanbao.token,config.llm.apiKey])if(secret.length>8)serialized=serialized.split(secret).join('[REDACTED]');
await writeFile('../outputs/yuanbao-search/crosscheck/'+(replay ? 'integrated-direct-flight-replay.json' : directFlight ? 'integrated-direct-flight.json' : process.argv.includes('--hotel-only') ? 'integrated-hotel-live.json' : 'integrated-live.json'),serialized);
if(!primaryUsed || !companionPrimaryUsed || results.some(r=>r.result.bookingCheck?.status!=='completed') || (directFlight && sample.result.bookingCheck?.candidateUrls.length))process.exitCode=1;

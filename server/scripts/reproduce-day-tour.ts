import { chatWithAssistant } from '../src/agent/assistantAgent.js';
import {researchDayTours} from '../src/agent/dayTourResearch.js';
import { researchTravel } from '../src/tools/travelResearch.js';
import type { ToolResult } from '../shared/assistant.js';
const message='搜索 GetYourGuide 或 Klook 上面的一日游玩法，我不能自驾，从苏黎世出发去瑞士热门景点，结合天气安排对应的旅行时间点。';
const tool_results:ToolResult[]=[{tool:'get_current_trip',ok:true,args:{},data:{trip:{id:25,destination:'瑞士',start_date:'2026-11-20',end_date:'2026-11-22'},plan:{goals:'公共交通与一日游，不自驾'},my_meeting_info:null,saved_outline:null}}];
const started=Date.now();
try{for(let round=0;round<5;round++){
 const result=await chatWithAssistant({message,pageContext:{route:'/trip/25/live',proposalId:25,proposalDestination:'瑞士',currentDate:'2026-11-13'},history:[],tool_results});
 console.log(JSON.stringify({round,elapsedMs:Date.now()-started,tools:result.tool_calls.map(t=>t.tool),reply:result.reply,actions:result.actions.length}));
 if(!result.tool_calls.length)break;
 for(const call of result.tool_calls){if(call.tool==='search_day_tours'){const data=await researchDayTours(call.args as unknown as import('../shared/dayTours.js').DayTourArgs);tool_results.push({tool:call.tool,args:call.args,ok:true,data});}else if(call.tool==='get_itinerary'){tool_results.push({tool:call.tool,args:call.args,ok:true,data:{items:[],note:'Synthetic trip has no existing scheduled items'}});}else if(call.tool==='search_travel_info'){try{const data=await researchTravel(call.args as {query:string;site?:string});tool_results.push({tool:call.tool,args:call.args,ok:true,data});}catch{tool_results.push({tool:call.tool,args:call.args,ok:false,error:'Search unavailable'});}}else tool_results.push({tool:call.tool,args:call.args,ok:false,error:'No additional private data available in synthetic reproduction'});}
}}catch(e){console.log(JSON.stringify({failed:true,elapsedMs:Date.now()-started,code:(e as{code?:string}).code||'unknown',name:e instanceof Error?e.name:'unknown'}));process.exitCode=1;}

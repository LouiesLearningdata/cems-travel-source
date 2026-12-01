/** Manual PI smoke check: synthetic data only; no account identifiers or credentials in output. */
import { chatWithAssistant } from '../src/agent/assistantAgent.js';
try {
  const result = await chatWithAssistant({
    message:'看看这趟旅行还缺哪些信息',
    pageContext:{route:'/group/7/trip/3?tab=plan',proposalId:3,groupId:7,proposalDestination:'意大利'},history:[],
    tool_results:[{tool:'get_current_trip',ok:true,data:{trip:{id:3,destination:'意大利',start_date:'2026-10-23',end_date:'2026-10-27'},plan:{goals:'轻松游玩'},my_meeting_info:null,saved_outline:null}}],
  });
  console.log(JSON.stringify(result));
} catch (error) { console.error(error instanceof Error ? error.message : 'PI check failed'); process.exitCode = 1; }

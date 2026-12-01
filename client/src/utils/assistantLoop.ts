import type {AssistantPayload,AssistantResult,ToolCall,ToolResult} from '../../../server/shared/assistant'
import {runAgentTask,taskEvidenceSummary,type TaskObservation} from '../../../server/shared/agentTask'
export function requiresAssistantSignIn(error:unknown):boolean {
 return error instanceof Error && 'code' in error && error.code==='assistant_login_required'
}
function observationsForModel(observations:TaskObservation<ToolCall>[]):ToolResult[]{
 const results=observations.map(({call,ok,data,error})=>{const serialized=JSON.stringify(data??null);return{tool:call.tool,args:call.args,ok,...(ok?{data:serialized.length<=18000?data:{truncated:true,note:'资料过长，以下为部分内容，不推断缺失数据。',preview:serialized.slice(0,18000)}}:{error})}})
 while(JSON.stringify(results).length>70000)results.shift()
 return results
}
/** All entry points share budgets, evidence retention, cancellation and final-answer reservation. */
export async function runAssistantLoop(payload:AssistantPayload,model:(payload:AssistantPayload,signal:AbortSignal)=>Promise<AssistantResult>,execute:(call:ToolCall,signal:AbortSignal)=>Promise<unknown>,signal:AbortSignal):Promise<AssistantResult>{
 const english=payload.locale==='en-US'
 const schedule=payload.pageContext.scheduleRequest===true
 const closing=schedule
  ? (english?'Use the available observations to return the structured itinerary draft or one missing detail. Finish without any more tools.':'请用已有资料返回结构化日程草案，或只问一个真正缺少的条件。收尾时不再调用工具。')
  : (english?'Finish this stage using the available observations. Do not call more tools. Give the verified findings, sources and one necessary follow-up question. Unknown prices, frequencies and weather must stay unknown. Do not claim anything was saved.':'请用已有观察完成本阶段答复，不再调用工具。给出已核实结论、来源和至多一个必要追问。价格、班次、天气未知就保留未知，不声称已保存。')
 return runAgentTask<ToolCall,AssistantResult>({
  request:(observations,finalize,requestSignal)=>model({...payload,...(finalize?{message:payload.message+'\n\n'+closing}:{}),tool_results:observationsForModel(observations)},requestSignal),
  calls:result=>result.tool_calls,key:call=>JSON.stringify([call.tool,call.args]),execute,
  recoverable:error=>!requiresAssistantSignIn(error),
  partial:observations=>{
   if(schedule)return{reply:english?'The daily draft could not be generated. Try again.':'日程草案未生成。可以重试。',actions:[],tool_calls:[]}
   const summary=taskEvidenceSummary(observations),success=observations.filter(o=>o.ok).length
   return{reply:(english?`I retained ${success} completed lookups. This stage is incomplete; the remaining prices, timings or connections need verification.`:`已保留 ${success} 项已完成查询。本阶段仍有信息待核实，尚未确认的费用、时刻或接驳不会写成已知。`)+(summary?'\n\n'+summary:''),actions:[],tool_calls:[]}
  },
 },signal)
}

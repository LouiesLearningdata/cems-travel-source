import {CompanionValidationError,parseCompanionResult,type CompanionObservation,type CompanionPayload,type CompanionResult,type CompanionToolCall} from '../../../server/shared/travelCompanion'
import {runAgentTask,taskEvidenceSummary,type TaskObservation} from '../../../server/shared/agentTask'
import type {TripRecord} from '../../../server/shared/travel'
export interface CompanionTurnDependencies {
 request:(payload:CompanionPayload,signal:AbortSignal)=>Promise<unknown>;
 execute:(call:CompanionToolCall,signal:AbortSignal)=>Promise<CompanionObservation>;
 onProgress?:(text:string)=>void;
}
export async function runCompanionTurn(initial:CompanionPayload,trip:TripRecord,dependencies:CompanionTurnDependencies,signal:AbortSignal):Promise<CompanionResult>{
 const ids=new Map(initial.observations.map(call=>[call.id,JSON.stringify([call.tool,call.args])]))
 const observationsFor=(observations:TaskObservation<CompanionToolCall>[]):CompanionObservation[]=>[...initial.observations,...observations.map(({call,ok,data,error})=>({...call,ok,...(ok?{data}:{error})}))]
 return runAgentTask<CompanionToolCall,CompanionResult>({
  request:async(observations,finalize,requestSignal)=>{
    const raw=await dependencies.request({...initial,...(finalize?{message:initial.message+'\n请用已有资料完成本阶段答复，不再请求工具；说明已核实内容和待核实项，不声称已保存。'}:{}),observations:observationsFor(observations)},requestSignal)
    let result:CompanionResult
    try{result=parseCompanionResult(raw,trip)}catch(error){throw new CompanionValidationError(error instanceof Error?error.message:'回复协议不正确')}
    for(const call of result.tool_calls){const key=JSON.stringify([call.tool,call.args]);if(ids.has(call.id)&&ids.get(call.id)!==key)throw new CompanionValidationError('工具结果编号被重复用于不同查询');ids.set(call.id,key)}
    return result
  },
  calls:result=>result.tool_calls,key:call=>JSON.stringify([call.tool,call.args]),
  execute:async(call,toolSignal)=>{dependencies.onProgress?.(call.tool==='search_day_tours'?'正在比较一日游、自由行与天气…':call.tool==='get_weather'?'正在查询行程天气…':'正在查询旅行资料…');const result=await dependencies.execute(call,toolSignal);if(result.id!==call.id||result.tool!==call.tool||JSON.stringify(result.args)!==JSON.stringify(call.args))throw new CompanionValidationError('查询结果不匹配');if(!result.ok)throw Error(result.error||'本次查询未完成');return result.data},
  partial:observations=>({reply:'本阶段已保留查询结果，部分接驳或价格仍需核实。正式行程尚未改动。'+(taskEvidenceSummary(observations)?'\n\n'+taskEvidenceSummary(observations):''),tool_calls:[],adjustment:null}),
  recoverable:error=>!(error instanceof CompanionValidationError),
  progress:event=>dependencies.onProgress?.(event.phase==='finalizing'?'正在整理已核实结果与下一步…':'正在结合你的旅行安排…'),
 },signal)
}

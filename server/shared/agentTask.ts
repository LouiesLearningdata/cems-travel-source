/** One execution policy for every conversational entry point. No writes occur here. */
export interface TaskObservation<C> {call:C;ok:boolean;data?:unknown;error?:string}
export interface AgentTaskPolicy {durationMs:number;finalAnswerMs:number;maxTools:number;maxRepeatedRequests:number}
export const defaultAgentTaskPolicy:AgentTaskPolicy={durationMs:240000,finalAnswerMs:30000,maxTools:20,maxRepeatedRequests:2}
export interface AgentTaskPorts<C,R> {
  request:(observations:TaskObservation<C>[],finalize:boolean,signal:AbortSignal)=>Promise<R>;
  calls:(result:R)=>C[];
  key:(call:C)=>string;
  execute:(call:C,signal:AbortSignal)=>Promise<unknown>;
  partial:(observations:TaskObservation<C>[],reason:'budget'|'repeat'|'model_unavailable')=>R;
  progress?:(event:{phase:'research'|'finalizing';completed:number;pending:number})=>void;
  /** Version/account/trip guards are rechecked after every asynchronous boundary. */
  check?:()=>void;
  now?:()=>number;
  recoverable?:(error:unknown)=>boolean;
}
export async function runAgentTask<C,R>(ports:AgentTaskPorts<C,R>,signal:AbortSignal,overrides:Partial<AgentTaskPolicy>={}):Promise<R> {
  const policy={...defaultAgentTaskPolicy,...overrides},now=ports.now??Date.now,started=now()
  const observations:TaskObservation<C>[]=[],requests=new Map<string,number>()
  let tools=0,reason:'budget'|'repeat'|'model_unavailable'='budget',repeated=0
  const check=()=>{signal.throwIfAborted();ports.check?.()}
  const within=async<T>(operation:(active:AbortSignal)=>Promise<T>,duration:number):Promise<T>=>{
    check();const controller=new AbortController(),cancel=()=>controller.abort(signal.reason)
    signal.addEventListener('abort',cancel,{once:true})
    const timer=setTimeout(()=>{const error=new Error('本阶段查询超时');error.name='TimeoutError';controller.abort(error)},Math.max(1,Math.ceil(duration)))
    try{return await operation(controller.signal)}finally{clearTimeout(timer);signal.removeEventListener('abort',cancel)}
  }
  while(now()-started<policy.durationMs-policy.finalAnswerMs && tools<policy.maxTools) {
    check();ports.progress?.({phase:'research',completed:observations.length,pending:0})
    let result:R
    try {result=await within(active=>ports.request([...observations],false,active),policy.durationMs-policy.finalAnswerMs-(now()-started))}
    catch(error){check();if(ports.recoverable&&!ports.recoverable(error))throw error;reason='model_unavailable';break}
    check()
    const calls=ports.calls(result)
    if(!calls.length)return result
    let progressed=false
    for(const call of calls) {
      check()
      const key=ports.key(call),count=requests.get(key)??0
      if(count){repeated++;if(repeated>=policy.maxRepeatedRequests){reason='repeat';break}continue}
      if(tools>=policy.maxTools||now()-started>=policy.durationMs-policy.finalAnswerMs)break
      requests.set(key,count+1);tools++;progressed=true
      ports.progress?.({phase:'research',completed:observations.length,pending:calls.length})
      let observation:TaskObservation<C>
      try {const data=await within(active=>ports.execute(call,active),policy.durationMs-policy.finalAnswerMs-(now()-started));check();observation={call,ok:true,data}}
      catch(error){check();if(ports.recoverable&&!ports.recoverable(error))throw error;observation={call,ok:false,error:error instanceof Error?error.message.slice(0,500):'查询未完成'}}
      observations.push(observation)
    }
    if(reason==='repeat')break
    if(!progressed){reason='repeat';break}
  }
  check();ports.progress?.({phase:'finalizing',completed:observations.length,pending:0})
  try {
    const result=await within(active=>ports.request([...observations],true,active),Math.min(policy.finalAnswerMs,policy.durationMs-(now()-started)))
    check();if(!ports.calls(result).length)return result
  }catch(error){check();if(ports.recoverable&&!ports.recoverable(error))throw error}
  check();return ports.partial([...observations],reason)
}
/** Public, bounded evidence for a useful fallback; never dump raw tool objects. */
export function taskEvidenceSummary(observations:{ok:boolean;data?:unknown}[]):string {
  const facts:string[]=[]
  const visit=(value:unknown,depth:number)=>{
    if(depth>3||facts.length>=6||!value||typeof value!=='object')return
    if(Array.isArray(value)){for(const item of value.slice(0,5))visit(item,depth+1);return}
    const row=value as Record<string,unknown>
    const name=typeof row.title==='string'?row.title:typeof row.name==='string'?row.name:''
    const summary=typeof row.summary==='string'?row.summary:typeof row.snippet==='string'?row.snippet:''
    const url=typeof row.url==='string'?row.url:typeof row.link==='string'?row.link:''
    if(name||summary){const source=/^https:\/\//.test(url)?` (${url.slice(0,700)})`:'';const fact=[name,summary].filter(Boolean).join('：').slice(0,400)+source;if(!facts.includes(fact))facts.push(fact)}
    for(const key of ['items','candidates','analysis','routes','sources','data'])visit(row[key],depth+1)
  }
  for(const observation of observations)if(observation.ok)visit(observation.data,0)
  return facts.map(fact=>'• '+fact).join('\n')
}

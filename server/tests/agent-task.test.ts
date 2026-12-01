import test from 'node:test'
import assert from 'node:assert/strict'
import {runAgentTask,taskEvidenceSummary,type TaskObservation} from '../shared/agentTask.js'
type Call={tool:string;args:{query:string}}
type Result={reply:string;calls:Call[];partial?:boolean}
const call=(query:string):Call=>({tool:'search',args:{query}})
test('a coherent task can finish after more than the previous five model rounds',async()=>{
 let turns=0,executed=0
 const result=await runAgentTask<Call,Result>({request:async(observations)=>{turns++;return{reply:'',calls:observations.length<7?[call(String(observations.length))]:[]}},calls:r=>r.calls,key:c=>JSON.stringify(c),execute:async()=>{executed++;return{title:'Official source'}},partial:()=>({reply:'partial',calls:[],partial:true})},new AbortController().signal)
 assert.equal(turns,8);assert.equal(executed,7);assert.equal(result.partial,undefined)
})
test('repeated requests reuse observations and end with an evidence-aware final answer',async()=>{
 let executions=0,finals=0
 const result=await runAgentTask<Call,Result>({request:async(observations,finalize)=>{if(finalize){finals++;assert.equal(observations.length,1);return{reply:'Existing source supports this result',calls:[]}}return{reply:'',calls:[call('same')]}},calls:r=>r.calls,key:c=>JSON.stringify(c),execute:async()=>{executions++;return{title:'Official'}},partial:()=>({reply:'partial',calls:[]})},new AbortController().signal)
 assert.equal(executions,1);assert.equal(finals,1);assert.match(result.reply,/Existing source/)
})
test('resource limits reserve a final answer and never discard successful observations',async()=>{
 let finalEvidence:TaskObservation<Call>[]=[]
 const result=await runAgentTask<Call,Result>({request:async(observations,finalize)=>{if(finalize)finalEvidence=observations;return{reply:'',calls:[call(String(observations.length))]}},calls:r=>r.calls,key:c=>JSON.stringify(c),execute:async c=>({title:c.args.query,url:'https://example.org/source'}),partial:observations=>({reply:taskEvidenceSummary(observations),calls:[],partial:true})},new AbortController().signal,{maxTools:2})
 assert.equal(finalEvidence.length,2);assert.equal(result.partial,true);assert.match(result.reply,/https:\/\/example.org\/source/)
})
test('cancellation prevents subsequent tools, finalization and late publication',async()=>{
 const controller=new AbortController();let executes=0,requests=0
 await assert.rejects(runAgentTask<Call,Result>({request:async()=>{requests++;return{reply:'',calls:[call('one'),call('two')]}},calls:r=>r.calls,key:c=>JSON.stringify(c),execute:async()=>{executes++;controller.abort();return{}},partial:()=>({reply:'',calls:[]})},controller.signal),{name:'AbortError'})
 assert.equal(executes,1);assert.equal(requests,1)
})
test('account or version guards run after asynchronous reads and block their results',async()=>{
 let changed=false
 await assert.rejects(runAgentTask<Call,Result>({request:async()=>({reply:'',calls:[call('one')]}),calls:r=>r.calls,key:c=>JSON.stringify(c),execute:async()=>{changed=true;return{}},check:()=>{if(changed)throw Error('VERSION_CHANGED')},partial:()=>({reply:'',calls:[]})},new AbortController().signal),/VERSION_CHANGED/)
})
test('unavailable models retain bounded public evidence and never dump private tool data',async()=>{
 let requests=0
 const result=await runAgentTask<Call,Result>({request:async()=>{if(++requests>1)throw Error('unavailable');return{reply:'',calls:[call('one')]}},calls:r=>r.calls,key:c=>JSON.stringify(c),execute:async()=>({items:[{title:'Source',url:'https://example.org',notes:'PRIVATE',token:'SECRET'}]}),partial:o=>({reply:taskEvidenceSummary(o),calls:[]})},new AbortController().signal)
 assert.match(result.reply,/Source/);assert.ok(!result.reply.includes('PRIVATE'));assert.ok(!result.reply.includes('SECRET'))
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {planTeachingCase} from '../src/onboarding/caseAgent.js'
import {config} from '../src/config.js'
import {caseTravelDays} from '../shared/onboardingCase.js'
test('self-contained teaching case repairs a failed schedule on Hy4 without a delegation round',async()=>{
 const previous=globalThis.fetch,key=process.env.LKEAP_API_KEY,calls:{model:string;messages:{content:string}[]}[]=[]
 const choices=['ch-zurich-old-town-walk','ch-swiss-museum-of-transport','ch-rigi','ch-lauterbrunnen-valley-walk','ch-bern-old-town-walk'].map((placeId,i)=>({placeId,date:caseTravelDays[i],start:'09:00'}))
 const answer={summary:'参考已有地点的轻松候选，具体交通待核实。',choices,warnings:[]},values=[{...answer,choices:choices.slice(0,4)},answer]
 process.env.LKEAP_API_KEY='synthetic-local-test-key'
 globalThis.fetch=async(_input,init)=>{const body=JSON.parse(String(init?.body));calls.push(body);assert.ok(calls.length<=values.length);return new Response('data: '+JSON.stringify({choices:[{index:0,delta:{content:JSON.stringify(values[calls.length-1])},finish_reason:null}]})+'\n\ndata: '+JSON.stringify({choices:[{index:0,delta:{},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}})}
 try{const result=await planTeachingCase({scenario:'initial',current:[]});assert.equal(result.items.length,5);assert.deepEqual(calls.map(c=>c.model),[config.llm.model,config.llm.model]);assert.ok(calls.at(-1)!.messages.some(m=>m.content.includes('不再派单')))}finally{globalThis.fetch=previous;if(key===undefined)delete process.env.LKEAP_API_KEY;else process.env.LKEAP_API_KEY=key}
})

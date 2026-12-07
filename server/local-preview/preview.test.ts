import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {startPreviewData} from './server.js'
import {newSemester} from '../shared/semester.js'
import {randomUUID} from 'node:crypto'
import {previewUid} from './database.js'
test('isolated password preview enforces login and local origin, uses real semester SQL, preserves saves and rejects forged ownership',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'cems-local-preview-')),expires=new Date(Date.now()+3600000).toISOString();let server=await startPreviewData(folder,expires,0)
 try{
  let base='http://127.0.0.1:'+server.port
  const call=(path:string,body:unknown={},token='',origin?:string)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(origin?{Origin:origin}:{})},body:JSON.stringify(body)})
  assert.equal((await call('/rpc/cems_identity')).status,401)
  assert.equal((await call('/auth/login',{username:'local-test',password:'bad'})).status,401)
  assert.equal((await call('/auth/login',{username:'local-test',password:'password'},'','https://foreign.example')).status,403)
  const login=await(await call('/auth/login',{username:'local-test',password:'password'})).json() as {access_token:string};let token=login.access_token;assert.ok(token)
  const trace={traceId:randomUUID(),at:new Date().toISOString(),event:'tool.result',details:{tool:'get_weather',data:{temperature:8,apiKey:'synthetic-key'}}}
  assert.equal((await call('/local-companion-trace',trace)).status,401)
  assert.equal((await call('/local-companion-trace',trace,token)).status,204)
  const savedTrace=JSON.parse(await readFile(join(folder,'companion-traces',trace.traceId+'.jsonl'),'utf8'))
  assert.deepEqual(savedTrace.details.data,{temperature:8,apiKey:'[redacted]'})
  const identity=await(await call('/rpc/cems_identity',{},token)).json() as {data:{uid:string;test:boolean;reviewer:boolean;google:boolean}};assert.equal(identity.data.uid,previewUid);assert.equal(identity.data.test,true);assert.equal(identity.data.reviewer,false);assert.equal(identity.data.google,false)
  const list=await(await call('/query',{table:'cems_semester',steps:[{method:'select',args:['id,data,version']}]},token)).json() as {data:{id:string;data:Record<string,unknown>;version:number}[]};assert.equal(list.data.length,0);const fixture={...newSemester('Europe/Zurich'),title:'本地测试学期',schoolName:'测试院校',city:'St. Gallen',countryCode:'CH'};const created=await(await call('/rpc/cems_save_semester',{p_id:randomUUID(),p_version:0,p_data:fixture,p_submit:false,p_calendar_version:0},token)).json() as {data:{id:string;data:Record<string,unknown>;version:number}};const saved=created.data;saved.data.budgetMinor=150050
  const update={p_id:saved.id,p_version:saved.version,p_data:saved.data,p_submit:false,p_calendar_version:0}
  assert.equal((await call('/rpc/cems_save_semester',update,token)).status,200)
  assert.equal((await call('/rpc/cems_save_semester',update,token)).status,400)
  assert.equal((await call('/rpc/cems_save_semester',{...update,p_data:{...saved.data,owner_id:'other'}},token)).status,400)
  assert.equal((await call('/query',{table:'auth.users',steps:[]},token)).status,400)
  assert.equal((await call('/query',{table:'cems_semester;DROP TABLE profiles',steps:[]},token)).status,400)
  await server.close();server=await startPreviewData(folder,expires,0);base='http://127.0.0.1:'+server.port
  assert.equal((await call('/rpc/cems_identity',{},token)).status,401,'Restart invalidates old sessions')
  token=(await(await call('/auth/login',{username:'local-test',password:'password'})).json() as {access_token:string}).access_token
  const restored=await(await call('/rpc/cems_semester_context',{p_id:saved.id},token)).json() as {data:{data:{budgetMinor:number}}};assert.equal(restored.data.data.budgetMinor,150050)
 }finally{await server.close();await rm(folder,{recursive:true,force:true})}
})

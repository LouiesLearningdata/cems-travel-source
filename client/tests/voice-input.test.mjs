import test from 'node:test'
import assert from 'node:assert/strict'
import { createVoiceSession } from '../src/utils/voiceSession.ts'
import { readFile } from 'node:fs/promises'
import { Script, createContext } from 'node:vm'

const signed = { url:'wss://asr.cloud.tencent.com/asr/v2/synthetic?signature=synthetic', maxSeconds:60 }
async function flush() { for (let index=0; index<12; index++) await Promise.resolve() }
function deferred() { let resolve,reject; const promise=new Promise((yes,no)=>{resolve=yes;reject=no}); return {promise,resolve,reject} }
function rig(overrides={}) {
 const states=[],results=[],errors=[],resources={contexts:[],streams:[],sockets:[],nodes:[],starts:0,ends:0,signals:[]}
 const platform={
  async requestSession(lang,signal){assert.equal(lang,'zh-CN');resources.signals.push(signal);return signed},
  createContext(){const c={resumed:0,closed:0,destination:{},async resume(){c.resumed++},async close(){c.closed++},audioWorklet:{async addModule(url){assert.equal(url,'/speech-pcm.js')}},createMediaStreamSource(stream){assert.ok(resources.streams.includes(stream));return {connect(){},disconnect(){}}}};resources.contexts.push(c);return c},
  async acquireMicrophone(){const track={stopped:0,stop(){track.stopped++}},stream={getTracks:()=>[track],track};resources.streams.push(stream);return stream},
  createSocket(url){assert.equal(url,signed.url);const s={readyState:1,bufferedAmount:0,sent:[],closed:0,onmessage:null,onclose:null,onerror:null,onopen:null,send(data){s.sent.push(data)},close(){s.closed++;s.readyState=3},message(data){s.onmessage?.({data:typeof data==='string'?data:JSON.stringify(data)})}};resources.sockets.push(s);return s},
  createWorklet(){const n={disconnected:0,port:{onmessage:null,posted:[],postMessage(data){n.port.posted.push(data)}},connect(){},disconnect(){n.disconnected++},message(data){n.port.onmessage?.({data})}};resources.nodes.push(n);return n},
  workletUrl:'/speech-pcm.js',...overrides,
 }
 const session=createVoiceSession({onState:phase=>states.push(phase),onStart:()=>resources.starts++,onResult:(text,final)=>results.push({text,final}),onEnd:()=>resources.ends++,onError:message=>errors.push(message)},platform)
 async function listen(){const starting=session.start();await flush();const socket=resources.sockets.at(-1);assert.ok(socket);socket.message({code:0});await starting;assert.equal(states.at(-1),'listening');return socket}
 return {session,platform,states,results,errors,resources,listen}
}
function sentence(index,text,type=1){return {code:0,result:{index,slice_type:type,voice_text_str:text}}}
function v2Sentence(id,text,type=0){return {sentence_id:id,sentence_type:type,sentence:text,speaker_id:-1}}

test('large model 2.0 merges sentence-list updates without duplicating cumulative or late interim results',async()=>{
 const r=rig()
 try{
  const socket=await r.listen()
  socket.message({code:0,sentences:{sentence_list:[v2Sentence(0,'带我去')]}})
  socket.message({code:0,sentences:{voice_text_str:'带我去车站，然后回酒店',sentence_list:[v2Sentence(0,'带我去车站，',1),v2Sentence(1,'然后回酒店')]}})
  socket.message({code:0,sentences:{sentence_list:[v2Sentence(0,'过时结果'),v2Sentence(1,'然后回酒店。',1)]}})
  socket.message({code:0,sentences:{sentence_list:[v2Sentence(1,'然后回酒店。',1)]}})
  socket.message({code:0,final:1})
  assert.deepEqual(r.results,[{text:'带我去',final:false},{text:'带我去车站，然后回酒店',final:false},{text:'带我去车站，然后回酒店。',final:false},{text:'带我去车站，然后回酒店。',final:true}])
  assert.equal(r.errors.length,0);assert.equal(r.resources.ends,1);assert.equal(r.resources.streams[0].track.stopped,1)
 }finally{r.session.dispose()}
})

test('large model 2.0 accepts the documented single-sentence structure and full-text snapshots',async()=>{
 const r=rig()
 try{
  const socket=await r.listen()
  socket.message({code:0,sentences:v2Sentence(0,'去苏黎世车站',1)})
  socket.message({code:0,sentences:{voice_text_str:'去苏黎世车站。'}})
  socket.message({code:0,final:1,sentences:{voice_text_str:'去苏黎世火车站。'}})
  assert.deepEqual(r.results.at(-1),{text:'去苏黎世火车站。',final:true})
  assert.equal(r.results.filter(x=>x.final).length,1);assert.equal(r.errors.length,0)
 }finally{r.session.dispose()}
})

test('malformed large-model responses stop capture and return to editable text',async()=>{
 for(const sentences of [
  {sentence_list:[v2Sentence(-1,'无效编号')]},
  {sentence_list:[v2Sentence(0,'x'.repeat(12001))]},
  {sentence_list:[{...v2Sentence(0,'无效状态'),sentence_type:2}]},
  {sentence_list:'invalid'},
  {sentence_list:[v2Sentence(0,'有效')],voice_text_str:42},
 ]){
  const r=rig()
  try{
   const socket=await r.listen();socket.message({code:0,sentences})
   assert.equal(r.errors.length,1);assert.equal(r.results.length,0);assert.equal(r.states.at(-1),'idle')
   assert.equal(socket.closed,1);assert.equal(r.resources.streams[0].track.stopped,1)
  }finally{r.session.dispose()}
 }
})

test('unavailable large-model quota is explained without retrying another billable engine',async()=>{
 const r=rig()
 try{
  const socket=await r.listen();socket.message({code:4004,message:'signature=must-not-leak'})
  assert.match(r.errors[0],/4004/);assert.match(r.errors[0],/资源包/);assert.ok(!r.errors[0].includes('must-not-leak'))
  assert.match(r.errors[0],/不一定/);assert.ok(!r.errors[0].includes('没有可用额度'))
  assert.equal(r.resources.sockets.length,1);assert.equal(r.states.at(-1),'idle');assert.equal(r.resources.streams[0].track.stopped,1)
 }finally{r.session.dispose()}
})

test('ASR concurrency uses 4006 and never misclassifies quota code 4004 as a connection limit',async()=>{
 const r=rig()
 try{
  const starting=r.session.start();await flush();const socket=r.resources.sockets[0]
  socket.message({code:4006,message:'private-provider-details'});await starting
  assert.match(r.errors[0],/4006/);assert.match(r.errors[0],/连接数/)
  assert.ok(!r.errors[0].includes('private-provider-details'))
  assert.equal(r.resources.nodes.length,0);assert.equal(r.resources.streams[0].track.stopped,1)
  assert.equal(socket.closed,1);assert.equal(r.states.at(-1),'idle')
 }finally{r.session.dispose()}
})

test('the real ASR session streams PCM, merges interim sentences, flushes once and emits one final result',async()=>{
 const r=rig()
 try{
  const socket=await r.listen(),node=r.resources.nodes[0],buffer=new ArrayBuffer(6400)
  node.message({buffer});assert.equal(socket.sent[0],buffer)
  socket.message(sentence(0,'我想去'));socket.message(sentence(0,'我想去车站',2));socket.message(sentence(0,'过时的临时结果',1));socket.message(sentence(1,'然后回酒店',2))
  assert.deepEqual(r.results.map(x=>x.text),['我想去','我想去车站','我想去车站然后回酒店'])
  r.session.stop();r.session.stop();assert.equal(r.states.at(-1),'finalizing');assert.deepEqual(node.port.posted,['flush'])
  const tail=new ArrayBuffer(40);node.message({buffer:tail,flush:true});node.message({flush:true})
  assert.equal(socket.sent.filter(x=>typeof x==='string').length,1);assert.equal(socket.sent.at(-1),JSON.stringify({type:'end'}))
  assert.equal(r.resources.streams[0].track.stopped,1);assert.equal(r.resources.contexts[0].closed,1)
  socket.message({code:0,final:1});socket.message({code:0,final:1})
  assert.deepEqual(r.results.at(-1),{text:'我想去车站然后回酒店',final:true});assert.equal(r.results.filter(x=>x.final).length,1)
  assert.equal(r.resources.ends,1);assert.equal(r.states.at(-1),'idle');assert.equal(r.errors.length,0)
 }finally{r.session.dispose()}
})

test('cancelling the provider handshake settles start and cannot emit stale text into a new session',async()=>{
 const r=rig()
 try{
  const first=r.session.start();await flush();const old=r.resources.sockets[0],late=old.onmessage
  r.session.cancel();await first
  assert.equal(old.closed,1);assert.equal(r.resources.streams[0].track.stopped,1);assert.equal(r.errors.length,0)
  const socket=await r.listen();late({data:JSON.stringify(sentence(0,'旧会话文字',2))})
  assert.equal(r.results.length,0);assert.equal(socket.closed,0);assert.equal(r.states.at(-1),'listening')
 }finally{r.session.dispose()}
})

test('a microphone acquired after cancellation is stopped without disturbing the next session',async()=>{
 const pending=deferred(),r=rig();const acquire=r.platform.acquireMicrophone
 r.platform.acquireMicrophone=()=>pending.promise
 try{
  const first=r.session.start();await flush();r.session.cancel()
  r.platform.acquireMicrophone=acquire;const socket=await r.listen()
  const track={stopped:0,stop(){track.stopped++}};pending.resolve({getTracks:()=>[track]});await first
  assert.equal(track.stopped,1);assert.equal(socket.closed,0);assert.equal(r.states.at(-1),'listening')
 }finally{r.session.dispose()}
})

test('cancelling session setup aborts the signing request; disposal prevents restart',async()=>{
 const pending=deferred(),r=rig({requestSession:async(lang,signal)=>{r.resources.signals.push(signal);return pending.promise}})
 const first=r.session.start();await flush();r.session.cancel();assert.equal(r.resources.signals[0].aborted,true)
 pending.resolve(signed);await first
 assert.equal(r.resources.sockets.length,0);r.session.dispose();await r.session.start();assert.equal(r.resources.contexts.length,1)
})

test('permission and configuration failures release resources and preserve text-input recovery',async()=>{
 for(const [overrides,expected] of [
  [{acquireMicrophone:async()=>{throw Object.assign(new Error('denied'),{name:'NotAllowedError'})}},/麦克风未获允许/],
  [{requestSession:async()=>{throw new Error('腾讯语音服务尚未配置，仍可直接键入文字')}},/尚未配置/],
 ]){
  const r=rig(overrides);await r.session.start();assert.match(r.errors[0],expected);assert.equal(r.states.at(-1),'idle');assert.equal(r.resources.contexts[0].closed,1);assert.equal(r.resources.ends,1)
 }
})

test('provider failures and unexpected closure finish once without reflecting signed credentials',async()=>{
 const r=rig()
 try{
  const socket=await r.listen();socket.message({code:4008,message:'signature=must-not-leak'})
  assert.equal(r.errors.length,1);assert.match(r.errors[0],/4008/);assert.ok(!r.errors[0].includes('must-not-leak'));assert.equal(r.resources.ends,1)
  const next=await r.listen();next.onclose();assert.equal(r.resources.ends,2);assert.equal(r.states.at(-1),'idle')
 }finally{r.session.dispose()}
})

test('an unexpected signed endpoint is rejected before acquiring microphone or opening a socket',async()=>{
 const r=rig({requestSession:async()=>({...signed,url:'wss://outside.example/collect?signature=private'})})
 await r.session.start()
 assert.equal(r.resources.streams.length,0);assert.equal(r.resources.sockets.length,0)
 assert.equal(r.errors.length,1);assert.ok(!r.errors[0].includes('private'));assert.equal(r.resources.ends,1)
})

test('a provider final packet before recording settles setup without attaching a new audio source',async()=>{
 const r=rig(),starting=r.session.start();await flush()
 r.resources.sockets[0].message({code:0,final:1});await starting
 assert.equal(r.resources.nodes.length,0);assert.equal(r.resources.starts,0);assert.equal(r.resources.ends,1)
 assert.match(r.errors[0],/未识别到文字/)
})

test('PCM and end-message send failures release the microphone and return to editable text',async()=>{
 for(const end of [false,true]){
  const r=rig()
  try{
   const socket=await r.listen(),node=r.resources.nodes[0]
   socket.send=()=>{throw new Error('socket transport failed')}
   if(end){r.session.stop();node.message({flush:true})}else node.message({buffer:new ArrayBuffer(6400)})
   assert.equal(r.errors.length,1);assert.equal(r.states.at(-1),'idle');assert.equal(r.resources.streams[0].track.stopped,1)
   assert.equal(r.resources.contexts[0].closed,1);assert.equal(r.resources.ends,1)
  }finally{r.session.dispose()}
 }
})

test('the deployed worklet produces real-time 16 kHz little-endian PCM packets and flushes its tail',async()=>{
 const source=await readFile(new URL('../public/speech-pcm.js',import.meta.url),'utf8')
 const captures=[];let Processor
 const context=createContext({AudioWorkletProcessor:class{constructor(){this.port={postMessage(value){captures.push(value)},onmessage:null}}},sampleRate:48000,registerProcessor(name,value){assert.equal(name,'cems-pcm');Processor=value}})
 new Script(source).runInContext(context);const processor=new Processor()
 const audio=new Float32Array(128).fill(.5)
 for(let i=0;i<75;i++)processor.process([[audio]])
 assert.equal(captures.length,1);assert.equal(captures[0].buffer.byteLength,6400)
 assert.equal(new DataView(captures[0].buffer).getInt16(0,true),16384)
 processor.process([[audio]]);processor.port.onmessage({data:'flush'})
 assert.equal(captures.at(-1).flush,true);assert.ok(captures.at(-1).buffer.byteLength>0)
})

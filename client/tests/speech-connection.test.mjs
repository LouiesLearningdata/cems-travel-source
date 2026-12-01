import test from 'node:test'
import assert from 'node:assert/strict'
import {checkSpeechConnection} from '../src/utils/speechConnection.ts'

const session={url:'wss://asr.cloud.tencent.com/asr/v2/YOUR_TENCENT_ASR_APP_ID?engine_model_type=16k_zh_en_2.0&voice_id=diagnostic&signature=private',maxSeconds:60}
async function flush(){for(let i=0;i<8;i++)await Promise.resolve()}
function rig(overrides={}){
 const sockets=[],controller=new AbortController()
 const platform={async requestSession(signal){assert.equal(signal,controller.signal);return session},createSocket(url){assert.equal(url,session.url);const socket={readyState:1,closed:0,onmessage:null,onclose:null,onerror:null,close(){socket.closed++;socket.readyState=3},message(row){socket.onmessage?.({data:JSON.stringify(row)})}};sockets.push(socket);return socket},...overrides}
 const result=checkSpeechConnection(platform,controller.signal)
 return {controller,sockets,result}
}
test('the diagnostic checks the real handshake without microphone or audio upload',async()=>{
 const r=rig();await flush();const socket=r.sockets[0];socket.message({code:0,message:'signature=private'});const report=await r.result
 assert.equal(report.ok,true);assert.equal(report.code,0);assert.equal(report.engine,'16k_zh_en_2.0');assert.equal(report.voiceId,'diagnostic')
 assert.equal(socket.closed,1);assert.ok(!JSON.stringify(report).includes('private'));assert.match(report.message,/单独测试/)
})
test('quota and concurrency retain distinct provider codes without reflecting credentials',async()=>{
 for(const [code,text] of [[4004,/额度校验/],[4006,/连接数/]]){
  const r=rig();await flush();r.sockets[0].message({code,message:'secret=private'});const report=await r.result
  assert.equal(report.ok,false);assert.equal(report.code,code);assert.match(report.message,text);assert.ok(!JSON.stringify(report).includes('private'));assert.equal(r.sockets[0].closed,1)
 }
})
test('cancelling a pending handshake closes it once and prevents late results',async()=>{
 const r=rig();await flush();const socket=r.sockets[0],late=socket.onmessage;r.controller.abort();await assert.rejects(r.result,{name:'AbortError'})
 late({data:JSON.stringify({code:0})});assert.equal(socket.closed,1);assert.equal(socket.onmessage,null)
})
test('untrusted and expired endpoints never open a socket',async()=>{
 for(const invalid of [{...session,url:'wss://outside.example/collect?secret=private'},{...session,url:'invalid URL?signature=private'},{...session,expiresAt:1}]){
  const r=rig({async requestSession(){return invalid}});await assert.rejects(r.result,/配置无效/);assert.equal(r.sockets.length,0)
 }
})
test('signing and malformed provider errors are safely bounded',async()=>{
 const r=rig({async requestSession(){throw Error('token=private')}});await assert.rejects(r.result,error=>!error.message.includes('private'))
 const next=rig();await flush();next.sockets[0].message({code:'private'});await assert.rejects(next.result,/无法读取/);assert.equal(next.sockets[0].closed,1)
})

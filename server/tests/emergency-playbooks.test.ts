import test from 'node:test'
import assert from 'node:assert/strict'
import {EMERGENCY_PLAYBOOKS,detectEmergencies,emergencyBriefs} from '../shared/emergencyPlaybooks.js'

const ids=(message:string)=>detectEmergencies(message).map(p=>p.id)

test('traveller messages in Chinese and English map to the right scenario',()=>{
  assert.deepEqual(ids('我的航班延误了3个小时怎么办'),['flight-delay'])
  assert.deepEqual(ids('My flight to Reykjavik is delayed'),['flight-delay'])
  assert.deepEqual(ids('航班被取消了'),['flight-cancelled'])
  assert.deepEqual(ids('飞机超售了，我被拒登机'),['denied-boarding'])
  assert.deepEqual(ids('ICE 晚点 70 分钟，赶不上转车'),['rail-disruption'])
  assert.deepEqual(ids('明天的少女峰一日游取消了'),['tour-cancelled'])
})

test('ordinary questions trigger nothing',()=>{
  for(const message of ['明天去哪里吃饭','下一站怎么走？','帮我查往返火车票价','What time does the museum open?'])assert.deepEqual(ids(message),[],message)
})

test('the most specific scenario comes first',()=>{
  assert.equal(ids('flight overbooked and now delayed')[0],'denied-boarding')
})

test('every playbook has steps, rights, help, scope and official sources in both languages',()=>{
  for(const p of EMERGENCY_PLAYBOOKS){
    assert.ok(p.now.length&&p.rights.length&&p.agentCan.length,p.id)
    for(const text of [p.title,p.scope,...p.now,...p.rights,...p.agentCan])assert.ok(text.zh&&text.en,p.id)
    assert.ok(p.sources.every(s=>/^https:\/\/(?:europa\.eu|eur-lex\.europa\.eu)\//.test(s.url)),p.id)
  }
  const [air]=emergencyBriefs(detectEmergencies('航班延误'))
  assert.ok(air!.rights.some(r=>r.includes('600 €')))
  assert.ok(air!.rights.some(r=>r.includes('特殊情况')),'extraordinary circumstances must be stated')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {parseKnowledgeArgs,queryKnowledge} from '../shared/knowledgeQuery.js'
import {validateTool} from '../shared/assistant.js'
import {parseCompanionToolCall} from '../shared/travelCompanion.js'

const ask=(args:unknown,lang:'zh'|'en'='zh')=>queryKnowledge(parseKnowledgeArgs(args),lang)

test('a plain-chat question “Switzerland in November?” now reaches the seasonal knowledge',()=>{
  const result=ask({topics:['seasonal'],places:['Rigi','Lucerne'],months:[11]})
  assert.equal(result.seasonal?.[0]?.kind,'avoid')
  assert.deepEqual(result.notCovered,[])
})

test('a transport leg returns ticket apps, punctuality buffers and the train-over-bus rule',()=>{
  const result=ask({topics:['transport'],from:'St. Gallen',to:'Berlin',mode:'train'})
  assert.deepEqual(result.transport!.ticketApps.map(a=>a.name),['SBB Mobile','DB Navigator','BVG Tickets'])
  assert.equal(result.transport!.punctuality[0]!.name,'德国 DB 长途')
  assert.equal(result.transport!.punctuality[0]!.transferMinutes,20)
  assert.match(result.transport!.rule,/火车/)
})

test('Dolomites buses and Iceland come back with their buffers when only places are given',()=>{
  const dolomites=ask({places:['Ortisei','Seceda']})
  assert.ok(dolomites.transport!.punctuality.some(p=>p.name==='多洛米蒂山区大巴'))
  const iceland=ask({topics:['transport'],places:['Reykjavik']},'en')
  assert.equal(iceland.transport!.punctuality[0]!.criticalMinutes,1440)
})

test('emergencies resolve from a scenario id or the traveller’s own words; campus by school name',()=>{
  assert.equal(ask({scenario:'denied-boarding'}).emergency![0]!.id,'denied-boarding')
  assert.equal(ask({situation:'我的航班被取消了'}).emergency![0]!.id,'flight-cancelled')
  assert.ok(ask({school:'University of St.Gallen'}).campus!.length>=3)
})

test('gaps are reported instead of guessed',()=>{
  const result=ask({topics:['transport','seasonal','campus'],places:['Tallinn'],months:[7],school:'Tallinn University'})
  assert.deepEqual(result.notCovered,['transport','seasonal','campus'])
  assert.match(result.note,/search_travel_info/)
})

test('arguments are strict and the tool is accepted by both agents',()=>{
  assert.throws(()=>parseKnowledgeArgs({places:['Paris'],uid:'x'}))
  assert.throws(()=>parseKnowledgeArgs({topics:['weather']}))
  assert.throws(()=>parseKnowledgeArgs({months:[13]}))
  assert.throws(()=>parseKnowledgeArgs({startDate:'2026-12-10',endDate:'2026-12-01'}))
  assert.equal(validateTool({tool:'query_knowledge',args:{places:['Paris']}}).tool,'query_knowledge')
  assert.equal(parseCompanionToolCall({id:'k1',tool:'query_knowledge',args:{situation:'train delayed'}}).tool,'query_knowledge')
})

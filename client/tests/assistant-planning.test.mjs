import test from 'node:test'
import assert from 'node:assert/strict'
import { parsePlanningDraft, parsePlanningIntent, parsePlanningSchedule, proposeConversationPlan } from '../../server/shared/assistantPlanning.ts'
import { parseAssistantResult } from '../../server/shared/assistant.ts'
import { clone, newTrip, proposePlan } from '../../server/shared/travel.ts'
import { catalogFor } from '../../server/shared/catalog.ts'
import { runPlanningIntent, savePlanningCandidate, planningTrip } from '../src/utils/assistantPlanning.ts'

const id='11111111-1111-4111-8111-111111111111', other='22222222-2222-4222-8222-222222222222'
const context=()=>({route:'/destinations/swiss',destinationId:'swiss'})
const brief=()=>({destination:'swiss',startDate:'2026-11-01',endDate:'2026-11-03',travelerCount:2,pace:'relaxed',regions:['卢塞恩'],needs:'喜欢湖景，少爬山'})
const session=()=>({id:'33333333-3333-4333-8333-333333333333',draft:{destination:'swiss'}})
function rig(initial) {
 let row=initial?clone(initial):undefined, blocked=false, aborted=false
 const calls={saves:[],creates:0,opened:[],published:[]}
 const ports={uid:'me',check(){if(aborted)throw new DOMException('stopped','AbortError')},persist(){},
  async get(key){assert.equal(key,row?.id);return clone(row)},async list(){return row?[clone(row)]:[]},async canEdit(){return !blocked},
  async save(data,previous){if(previous)assert.equal(previous.version,row.version);else calls.creates++;calls.saves.push(clone(data));row={id,owner_id:'me',group_id:null,version:previous?previous.version+1:1,data:clone(data),created_at:'now',updated_at:'now'};return clone(row)},
  async generate(key,schedule){assert.equal(key,row.id);const plan=schedule?proposeConversationPlan(row.data,catalogFor(row.data.destination),schedule,'2026-10-21T12:00:00Z'):proposePlan(row.data,catalogFor(row.data.destination),'2026-10-21T12:00:00Z');return {...plan,baseVersion:row.version,reason:'按真实地点和旅行条件编排'}},
  async created(trip){calls.opened.push(trip.id)},saved(trip){calls.published.push(clone(trip))},
 }
 return {ports,calls,row:()=>clone(row),block(){blocked=true},abort(){aborted=true}}
}
test('the conversation collects real missing conditions without creating an incomplete or invented trip',async()=>{
 const r=rig(),s=session()
 await runPlanningIntent({kind:'collect',patch:{travelerCount:2,needs:'看湖'}},context(),s,r.ports)
 assert.equal(s.draft.travelerCount,2);assert.equal(s.draft.needs,'看湖');assert.equal(r.calls.creates,0)
 await assert.rejects(runPlanningIntent({kind:'create',patch:{}},context(),s,r.ports),/出发日期/)
 assert.equal(r.calls.saves.length,0)
})
test('a dated schedule from the semester page becomes a saved candidate before traveller count is confirmed',async()=>{
 const r=rig(),s=session(),scope={route:'/semester',semesterId:other}
 const places=catalogFor('vienna').slice(0,3)
 assert.equal(places.length,3)
 const schedule=places.map((place,i)=>({placeId:place.id,date:`2026-11-${21+i}`}))
 const trip=await runPlanningIntent({kind:'create',patch:{destination:'vienna',startDate:'2026-11-21',endDate:'2026-11-23',departure:'St. Gallen'},schedule},scope,s,r.ports)
 assert.equal(trip.data.memberCountConfirmed,false)
 assert.deepEqual(trip.data.candidate.map(item=>item.date),schedule.map(item=>item.date))
 assert.equal(trip.data.itinerary.length,0)
 assert.deepEqual(r.calls.opened,[id])
})
test('chat creates one real trip, designs a candidate, keeps the official itinerary untouched until confirmation',async()=>{
 const r=rig(),s=session()
 const trip=await runPlanningIntent({kind:'create',patch:brief()},context(),s,r.ports)
 assert.equal(r.calls.creates,1);assert.deepEqual(r.calls.opened,[id]);assert.equal(trip.data.travelerCount,2)
 assert.equal(trip.data.memberCountConfirmed,true);assert.equal(trip.data.pace,'relaxed')
 assert.equal(trip.data.itinerary.length,0);assert.ok(trip.data.candidate.length>0)
 assert.ok(trip.data.candidate.every(item=>catalogFor('swiss').some(p=>p.id===item.placeId)))
 assert.equal(s.createdTripId,id)
 const saved=await savePlanningCandidate(id,trip.version,r.ports)
 assert.ok(saved.data.itinerary.length>0);assert.equal(saved.data.candidate,null)
})
test('a retry after candidate generation failure recovers the original trip instead of creating twice',async()=>{
 const r=rig(),s=session(),original=r.ports.generate
 r.ports.generate=async()=>{throw Error('synthetic outage')}
 await assert.rejects(runPlanningIntent({kind:'create',patch:brief()},context(),s,r.ports),/旅行已创建/)
 assert.equal(r.calls.creates,1);assert.equal(s.createdTripId,id)
 r.ports.generate=original
 const recovered=await runPlanningIntent({kind:'create',patch:brief()},context(),s,r.ports)
 assert.equal(recovered.id,id);assert.equal(r.calls.creates,1)
})
test('an uncertain creation never silently repeats the insert',async()=>{
 const r=rig(),s={...session(),attempted:true,draft:brief()}
 await assert.rejects(runPlanningIntent({kind:'create',patch:{}},context(),s,r.ports),/不会再次创建/)
 assert.equal(r.calls.creates,0)
})
test('redesign updates stated preferences, refuses stale versions and readonly identities',async()=>{
 const r=rig(),s=session(),trip=await runPlanningIntent({kind:'create',patch:brief()},context(),s,r.ports)
 const scope={route:'/travel/'+id,tripId:id}
 await assert.rejects(runPlanningIntent({kind:'design',tripId:id,baseVersion:1,patch:{pace:'active'}},scope,s,r.ports),/已更新/)
 r.block()
 await assert.rejects(runPlanningIntent({kind:'design',tripId:id,baseVersion:trip.version,patch:{pace:'active'}},scope,s,r.ports),/查看权限/)
 assert.equal(r.row().data.pace,'relaxed')
})
test('cancelling during generation never writes its late candidate',async()=>{
 const r=rig(),s=session();let resolve
 r.ports.generate=()=>new Promise(yes=>{resolve=yes})
 const pending=runPlanningIntent({kind:'create',patch:brief()},context(),s,r.ports)
 for(let n=0;n<15;n++)await Promise.resolve()
 r.abort();resolve({items:[],baseVersion:1,warnings:[],reason:'late'})
 await assert.rejects(pending,{name:'AbortError'});assert.equal(r.calls.saves.length,1);assert.equal(r.row().data.candidate,null)
})
test('protocol and data reject arbitrary destinations, cross-trip writes, guessed coordinates, invalid dates and mixed commands',()=>{
 for(const patch of [{role:'admin'},{owner_id:'other'},{latitude:12},{destination:'paris'},{startDate:'2026-02-30'},{travelerCount:0},{travelerCount:101},{startDate:'2026-11-03',endDate:'2026-11-01'}])assert.throws(()=>parsePlanningDraft(patch))
 assert.throws(()=>parsePlanningIntent({kind:'design',tripId:other,baseVersion:1,patch:{}},{tripId:id}))
 assert.throws(()=>parsePlanningIntent({kind:'create',patch:brief()},{tripId:id}))
 assert.throws(()=>parsePlanningIntent({kind:'create',patch:brief()},{proposalId:3}))
 assert.throws(()=>parseAssistantResult({reply:'x',actions:[],tool_calls:[{tool:'get_current_trip',args:{}}],planning:{kind:'create',patch:brief()}},context()))
 assert.throws(()=>planningTrip({...brief(),placeIds:['unknown']}))
 const old=newTrip('swiss','2026-11-01','2026-11-03');old.selected[catalogFor('swiss')[0].id]='must'
 const next=planningTrip({placeIds:[catalogFor('swiss')[0].id]},old)
 assert.equal(next.selected[catalogFor('swiss')[0].id],'must')
})
test('confirmation refuses a candidate version that has been superseded',async()=>{
 const r=rig(),s=session(),trip=await runPlanningIntent({kind:'create',patch:brief()},context(),s,r.ports)
 await assert.rejects(savePlanningCandidate(id,trip.version-1,r.ports),/已更新/)
 assert.equal(r.row().data.itinerary.length,0)
})
test('provider name-shaped calls are normalized without allowing extra fields or new capabilities',()=>{
 const response={reply:'读取地点',actions:[],tool_calls:[{name:'get_planning_options',args:{}}]}
 assert.deepEqual(parseAssistantResult(response,context()).tool_calls,[{tool:'get_planning_options',args:{}}])
 for(const invalid of [{name:'execute_script',args:{}},{name:'get_planning_options',args:{uid:'other'}},{name:'get_planning_options',args:{},owner:'other'}])assert.throws(()=>parseAssistantResult({...response,tool_calls:[invalid]},context()))
})

test('a conversational design can place exactly one real activity on each requested day',async()=>{
 const r=rig(),s=session(),places=catalogFor('swiss').filter(p=>p.base.includes('卢塞恩')).slice(0,3)
 assert.equal(places.length,3)
 const schedule=places.map((place,n)=>({placeId:place.id,date:'2026-11-0'+(n+1)}))
 const trip=await runPlanningIntent({kind:'create',patch:brief(),schedule},context(),s,r.ports)
 assert.equal(trip.data.candidate.length,3)
 assert.deepEqual(trip.data.candidate.map(item=>item.date),['2026-11-01','2026-11-02','2026-11-03'])
 assert.ok(trip.data.candidate.every(item=>item.start==='09:00'&&item.source.url&&item.transport.minutes===null))
})
test('conversation schedules reject forged facts, overlaps, unselected locations and date escapes',()=>{
 const p=catalogFor('swiss').filter(p=>p.base.includes('卢塞恩')).slice(0,3),trip=newTrip('swiss','2026-11-01','2026-11-03')
 trip.selected=Object.fromEntries(p.map(place=>[place.id,'want']))
 const choice={placeId:p[0].id,date:'2026-11-01',start:'09:00'}
 for(const bad of [{...choice,latitude:1},{...choice,durationMinutes:1},{...choice,source:{url:'https://forged.example'}},{...choice,date:'2026-02-30'},{...choice,start:'25:00'}])assert.throws(()=>parsePlanningSchedule([bad]))
 for(const bad of [[{...choice,placeId:'unknown'}],[{...choice,date:'2026-11-04'}],[choice,choice],[choice,{placeId:p[1].id,date:choice.date,start:'09:30'}]])assert.throws(()=>proposeConversationPlan(trip,catalogFor('swiss'),bad,'now'))
})
test('conversation choices preserve locked items and refuse changes that violate confirmed lodging',()=>{
 const pool=catalogFor('swiss'),p=pool.find(place=>place.base.includes('卢塞恩'))
 const trip=newTrip('swiss','2026-11-01','2026-11-03');trip.selected[p.id]='must'
 const first=proposeConversationPlan(trip,pool,[{placeId:p.id,date:'2026-11-01'}],'now').items[0]
 trip.itinerary=[{...first,locked:true}]
 assert.throws(()=>proposeConversationPlan(trip,pool,[{placeId:p.id,date:'2026-11-02'}],'now'),/锁定/)
 const other=pool.find(place=>place.id!==p.id&&place.base.includes('卢塞恩'));trip.selected[other.id]='want'
 const kept=proposeConversationPlan(trip,pool,[{placeId:other.id,date:'2026-11-02'}],'now')
 assert.deepEqual(kept.items.find(item=>item.id===first.id),trip.itinerary[0])
 const booked=newTrip('swiss','2026-11-01','2026-11-03');booked.selected[p.id]='want';booked.stays=[{confirmed:true,checkIn:'2026-11-01',checkOut:'2026-11-03',latitude:0,longitude:0}]
 assert.throws(()=>proposeConversationPlan(booked,pool,[{placeId:p.id,date:'2026-11-01'}],'now'),/住宿/)
})

test('a custom-city conversation creates correct city and timezone data and keeps real Google IDs for later server verification',()=>{
 const customDestination={city:'Cologne',country:'DE',timeZone:'Europe/Berlin',latitude:null,longitude:null};
 const trip=planningTrip({destination:'custom',customDestination,startDate:'2026-11-20',endDate:'2026-11-22',travelerCount:1,placeIds:['google:ChIJ_fixture_cathedral']});
 assert.equal(trip.title,'Cologne');assert.equal(trip.timeZone,'Europe/Berlin');assert.equal(trip.selected['google:ChIJ_fixture_cathedral'],'want');assert.equal(trip.itinerary.length,0);
 assert.throws(()=>planningTrip({destination:'custom',startDate:'2026-11-20',endDate:'2026-11-22',travelerCount:1}),/目的地/);
})

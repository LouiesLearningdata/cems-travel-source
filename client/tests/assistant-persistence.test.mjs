import { writeJourneyNotes, readJourneyNotes, emptyJourney } from '../src/utils/plannerFlow.ts'
import { newTrip } from '../../server/shared/travel.ts'
import {newSemester} from '../../server/shared/semester.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../server/node_modules/esbuild/lib/main.js'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const folder = await mkdtemp(join(tmpdir(),'cems-assistant-test-'))
const output = join(folder,'tools.mjs')
const stateModule = `export const state={uid:'me',rows:{},draft:null,synced:[],writes:0,beforeUpdate:null,deny:false,workspaceTrips:[]};`
const dbModule = `import {state} from 'test:state';
export const db={from(table){let filters=[],operation='read',patch;let single=false;const q={
 select(){return q},eq(key,value){filters.push([key,value]);return q},is(key,value){filters.push([key,value]);return q},limit(){return q},order(){return q},
 single(){single=true;return q},update(value){operation='update';patch=value;return q},insert(value){operation='insert';patch=value;return q},
 then(resolve,reject){return Promise.resolve().then(()=>{
 if(operation!=='read'){state.writes++;state.beforeUpdate?.();if(state.deny)return{data:null,error:new Error('RLS denied')}}
 let rows=state.rows[table]||[];
 const selected=rows.filter(row=>filters.every(([k,v])=>JSON.stringify(row[k])===JSON.stringify(typeof row[k]==='object'&&typeof v==='string'?JSON.parse(v):v)));
 if(operation==='update')for(const row of selected)Object.assign(row,structuredClone(patch));
 if(operation==='insert'){const row={id:900,...structuredClone(patch)};rows.push(row);return{data:[row],error:null}}
 return{data:structuredClone(single?selected[0]:selected),error:null}
 }).then(resolve,reject)} };return q}}
`
const mocks = {
  'test:state':stateModule,
  '@/stories/service':`import {state} from 'test:state';export async function searchPeerRoutes(query,country){state.peerReads??=[];state.peerReads.push({query,country});return {routes:[],note:'No authorized matching stories'}}`,
  './cloudbase':dbModule,
  './sessionHeaders':`export async function sessionHeaders(){throw new Error('Unexpected supplier call in a persistence test')}`,
  '@/onboarding/service':`export const onboardingEnabled=false;export const localPreview=false;export const travellerContext=async()=>undefined`,
 '@/semester/service':`import {state} from 'test:state';export const getSemester=async id=>{if(state.semester?.id!==id)throw Error('Denied');state.semesterRead?.();return structuredClone(state.semester)};`,
  '@/stores/auth':`import {state} from 'test:state'; export function useAuthStore(){return {get uid(){return state.uid}}}`,
  '@/stores/group':`export function useGroupStore(){return {}}`,
  '@/stores/agent':`export function useAgentStore(){return {assistantRevision:{}}}`,
  '@/stores/schedule':`export function useScheduleStore(){return {}}`,
  '@/travel/service':`import {state} from 'test:state';export async function getTrip(id){const row=state.workspaceTrips.find(t=>t.id===id);if(!row)throw new Error('没有查看权限');return structuredClone(row)};export async function listTrips(){return structuredClone(state.workspaceTrips)};export async function api(){throw new Error('Unexpected external API call in isolated persistence tests')}`,
  '@/data/planner-routes':`export const italyAreas=[{name:'多洛米蒂'}];export const isItaly=()=>true`,
  './assistantBridge':`import {state} from 'test:state';export function assistantPage(){return {draft:()=>state.draft,settle:async()=>{},sync:(action,row)=>state.synced.push({action,row})}}`,
}
await build({ stdin:{contents:`export * from ${JSON.stringify(fileURLToPath(new URL('../src/utils/assistantTools.ts',import.meta.url)))};export * from ${JSON.stringify(fileURLToPath(new URL('../src/utils/assistantWorkspace.ts',import.meta.url)))};export * from ${JSON.stringify(fileURLToPath(new URL('../src/utils/assistantSemester.ts',import.meta.url)))};export {state} from 'test:state'`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',outfile:output,plugins:[{name:'controlled-cloudbase',setup(builder){
 builder.onResolve({filter:/.*/},args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:'mock'}:undefined)
 builder.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:mocks[args.path],loader:'js'}))
}}] })
const {state,prepareAssistantChange,applyAssistantChange,readAssistantTool,registerAssistantWorkspace,assistantWorkspace,assistantSection,registerAssistantSemester}=await import(pathToFileURL(output).href)
const context={route:'/group/7/trip/3',proposalId:3,groupId:7}
function reset(){Object.assign(state,{uid:'me',draft:null,synced:[],writes:0,beforeUpdate:null,deny:false,rows:{
 travel_proposal:[{id:3,group_id:7,start_date:'2026-10-23',end_date:'2026-10-27'}],
 trip_plan_input:[{id:10,proposal_id:3,goals:'Old',style:{key:'relaxed',planner:{routeId:'keep',memberCount:3}},guide:{title:'Keep'},lodging:[{name:'Keep hotel'}],update_time:'2026-10-15T10:00:00Z'}],
 trip_member_info:[{id:11,proposal_id:3,user_id:'me',arrival_time:'',arrival_method:'other',arrival_place:'',departure_time:'',departure_method:'other',departure_place:'',notes:'Old',interests:[]},{id:12,proposal_id:3,user_id:'someone-else',notes:'Private'}],
 travel_itinerary:[{id:13,proposal_id:3,content:'Old place',itinerary_date:'2026-10-23',sort_order:1,detail:{lat:1,lon:2,image_url:'old',description:'old'}}],
}})}
const edit={type:'update_plan',proposalId:3,patch:{goals:'New',constraints:'No driving'}}
test('the actual write path updates only reviewed fields, synchronizes the page, and rejects replay',async()=>{
 reset();const review=await prepareAssistantChange(edit,context)
 await applyAssistantChange(review,context,new AbortController().signal)
 const row=state.rows.trip_plan_input[0]
 assert.equal(row.goals,'New');assert.equal(row.style.planner.routeId,'keep');assert.equal(row.style.key,'relaxed');assert.equal(row.lodging[0].name,'Keep hotel');assert.equal(row.guide.title,'Keep')
 assert.equal(review.state,'applied');assert.equal(state.synced.length,1)
 await assert.rejects(applyAssistantChange(review,context,new AbortController().signal),/已处理/)
})
test('a first assistant write synchronizes the database identity for later form saves',async()=>{
 reset();state.rows.trip_plan_input=[]
 const review=await prepareAssistantChange({type:'update_plan',proposalId:3,patch:{goals:'First answer'}},context)
 await applyAssistantChange(review,context,new AbortController().signal)
 assert.equal(state.synced[0].row.id,900)
 assert.equal(state.synced[0].row.goals,'First answer')
})
test('stale data and changed unsaved drafts are rejected before a write',async()=>{
 for(const mutate of [()=>{state.rows.trip_plan_input[0].goals='Another editor'},()=>{state.draft={goals:'Unsaved'}}]){
  reset();const review=await prepareAssistantChange(edit,context);mutate()
  await assert.rejects(applyAssistantChange(review,context,new AbortController().signal),/信息已发生变化/)
  assert.equal(state.writes,0)
 }
})
test('an edit racing after the preflight read cannot pass the conditional database update',async()=>{
 reset();const review=await prepareAssistantChange(edit,context)
 state.beforeUpdate=()=>{state.rows.trip_plan_input[0].goals='Concurrent edit'}
 await assert.rejects(applyAssistantChange(review,context,new AbortController().signal),/已被更新/)
 assert.equal(state.rows.trip_plan_input[0].goals,'Concurrent edit');assert.notEqual(review.state,'applied')
})
test('cancellation, another trip and another account do not write',async()=>{
 reset();const review=await prepareAssistantChange(edit,context),cancel=new AbortController();cancel.abort()
 await assert.rejects(applyAssistantChange(review,context,cancel.signal),{name:'AbortError'})
 await assert.rejects(applyAssistantChange(review,{...context,proposalId:9},new AbortController().signal))
 state.uid='other';await assert.rejects(applyAssistantChange(review,context,new AbortController().signal),/账号已变化/)
 assert.equal(state.writes,0)
})
test('meeting edits bind to the current account and RLS rejection never reports success',async()=>{
 reset();const review=await prepareAssistantChange({type:'update_my_info',proposalId:3,patch:{notes:'My new note'}},context)
 await applyAssistantChange(review,context,new AbortController().signal)
 assert.equal(state.rows.trip_member_info[0].notes,'My new note');assert.equal(state.rows.trip_member_info[1].notes,'Private')
 reset();const denied=await prepareAssistantChange(edit,context);state.deny=true
 await assert.rejects(applyAssistantChange(denied,context,new AbortController().signal),/保存未完成/)
 assert.notEqual(denied.state,'applied');assert.equal(state.synced.length,0)
})
test('itinerary dates stay within the trip and a new place cannot inherit old coordinates or imagery',async()=>{
 reset();await assert.rejects(prepareAssistantChange({type:'update_itinerary',proposalId:3,itemId:13,patch:{itinerary_date:'2026-11-01'}},context),/日期必须/)
 const review=await prepareAssistantChange({type:'update_itinerary',proposalId:3,itemId:13,patch:{content:'New place'}},context)
 await applyAssistantChange(review,context,new AbortController().signal)
 assert.equal(state.rows.travel_itinerary[0].content,'New place');assert.deepEqual(state.rows.travel_itinerary[0].detail,{})
})
test('assistant writes keep the reviewed personal travel metadata while replacing free notes',async()=>{
 reset()
 const journey={...emptyJourney(true),origin:'圣加仑大学'}
 state.rows.trip_member_info[0].notes=writeJourneyNotes('Old',journey,true)
 const review=await prepareAssistantChange({type:'update_my_info',proposalId:3,patch:{notes:'New note'}},context)
 assert.equal(review.changes[0].before,'Old')
 await applyAssistantChange(review,context,new AbortController().signal)
 assert.deepEqual(readJourneyNotes(state.rows.trip_member_info[0].notes,true),{notes:'New note',journey})
 assert.equal(state.rows.trip_member_info[1].notes,'Private')
})
test('renaming cannot overwrite itinerary details changed after the preflight read',async()=>{
 reset();state.rows.travel_itinerary[0].detail.progress='pending'
 const review=await prepareAssistantChange({type:'update_itinerary',proposalId:3,itemId:13,patch:{content:'New place'}},context)
 state.beforeUpdate=()=>{state.rows.travel_itinerary[0].detail.progress='visited'}
 await assert.rejects(applyAssistantChange(review,context,new AbortController().signal),/已被更新/)
 assert.equal(state.rows.travel_itinerary[0].detail.progress,'visited')
 assert.equal(state.rows.travel_itinerary[0].content,'Old place')
})
const workspaceId='12345678-1234-4234-8234-123456789abc'
const workspaceContext={route:'/travel/'+workspaceId,tripId:workspaceId}
function workspaceFixture(){
 const data=newTrip('swiss','2026-10-23','2026-10-25');data.needs='已保存的需求'
 data.itinerary=[{id:'formal',name:'正式地点',date:'2026-10-23'}]
 data.candidate=[{id:'candidate',name:'待确认地点',date:'2026-10-24'}];data.candidateReason='待确认方案'
 return {id:workspaceId,owner_id:'me',version:2,data}
}
test('the current UUID workspace reads saved travel data and only formal itinerary items',async()=>{
 reset();state.workspaceTrips=[workspaceFixture()]
 const current=await readAssistantTool({tool:'get_current_trip',args:{}},workspaceContext)
 assert.equal(current.trip.id,workspaceId);assert.equal(current.trip.destination,'瑞士');assert.equal(current.trip.needs,'已保存的需求')
 assert.equal(current.candidate.pending,true);assert.equal(current.page_form_values,null)
 const itinerary=await readAssistantTool({tool:'get_itinerary',args:{}},workspaceContext)
 assert.deepEqual(itinerary.items.map(item=>item.name),['正式地点'])
 const trips=await readAssistantTool({tool:'get_my_trips',args:{}},workspaceContext)
 assert.equal(trips.trips[0].id,workspaceId)
 await assert.rejects(readAssistantTool({tool:'get_current_trip',args:{}},{...workspaceContext,tripId:'missing'}),/没有查看权限/)
 await assert.rejects(prepareAssistantChange(edit,workspaceContext),/打开一趟旅行/)
 assert.equal(state.writes,0)
})
test('workspace form observations stay separate from saved data and bind to account and trip',async()=>{
 reset();const saved=workspaceFixture(),draft=structuredClone(saved.data);draft.needs='尚未保存的需求';state.workspaceTrips=[saved]
 const unregister=registerAssistantWorkspace(()=>({uid:'me',saved,draft,dirty:true}))
 try {
  const result=await readAssistantTool({tool:'get_current_trip',args:{}},workspaceContext)
  assert.equal(result.trip.needs,'已保存的需求');assert.equal(result.page_form_values.needs,'尚未保存的需求');assert.equal(result.page_form_values.unsaved,true)
  assert.equal(assistantWorkspace(workspaceId,'other'),undefined);assert.equal(assistantWorkspace('other','me'),undefined)
  assert.equal(state.writes,0)
 } finally {unregister()}
 assert.equal(assistantWorkspace(workspaceId,'me'),undefined)
})
test('assistant navigation targets actual workspace tabs and preserves the legacy planner contract',()=>{
 assert.deepEqual(assistantSection(workspaceContext,{tab:'itinerary'}),{tab:'plan'})
 assert.deepEqual(assistantSection(workspaceContext,{tab:'booking'}),{tab:'stays'})
 assert.deepEqual(assistantSection(workspaceContext,{tab:'plan',step:'region'}),{tab:'places'})
 assert.deepEqual(assistantSection(context,{tab:'plan',step:'meet'}),{tab:'plan',plannerStep:'meet'})
 assert.throws(()=>assistantSection(workspaceContext,{tab:'https://external.example'}))
 assert.throws(()=>assistantSection(context,{tab:'members'}))
})
test.after(async()=>{await rm(folder,{recursive:true,force:true})})

test('peer-route tool executes only a bounded query for a signed-in caller and rejects foreign identity arguments',async()=>{reset();state.peerReads=[];const result=await readAssistantTool({tool:'search_peer_routes',args:{query:'',country:'CH'}},context);assert.deepEqual(result.routes,[]);assert.deepEqual(state.peerReads,[{query:'',country:'CH'}]);await assert.rejects(readAssistantTool({tool:'search_peer_routes',args:{query:'',uid:'other'}},context));state.uid='';await assert.rejects(readAssistantTool({tool:'search_peer_routes',args:{query:'',country:'CH'}},context));assert.equal(state.peerReads.length,1)})

test('semester research uses the ranked current page, preserves saved versus draft values, and excludes private notes',async()=>{
 reset();const data=newSemester('Europe/Zurich');Object.assign(data,{title:'Exchange',city:'St. Gallen',schoolName:'HSG',campus:'Private campus',budgetMinor:90000,reserveMinor:10000,notes:'Private note'});
 data.protectedPeriods=[{id:'protected',kind:'exam',startDate:'2026-12-01',endDate:'2026-12-02',label:'Private exam name'}];
 data.wishes=[{id:'w2',destination:'Paris',experience:'Museums',priority:'want',topRank:2,rank:2,estimateMinor:null},{id:'w1',destination:'Cologne',experience:'Architecture',priority:'must',topRank:1,rank:1,estimateMinor:20000}];
 const id=workspaceId,saved={id,owner_id:'me',version:3,data};state.semester=structuredClone(saved);const draft=structuredClone(data);draft.budgetMinor=75000;
 const stop=registerAssistantSemester(()=>({uid:'me',id,saved,draft,dirty:true,wishId:'w1'}));
 try{const result=await readAssistantTool({tool:'get_current_trip',args:{}},{route:'/semester',semesterId:id,wishId:'w1',recommendationOnly:true});
 assert.equal(result.saved.budget,900);assert.equal(result.saved.availableTravelBudget,800);assert.equal(result.page_form_values.budget,750);assert.equal(result.page_form_values.availableTravelBudget,650);assert.equal(result.page_form_values.reserveIncludedInBudget,true);assert.equal(result.page_form_values.wishes[0].destination,'Cologne');assert.equal(result.unsaved,true);assert.equal(result.readOnly,true);assert.ok(!JSON.stringify(result).includes('Private'));assert.equal(state.writes,0);
 state.semesterRead=()=>{state.uid='other'};await assert.rejects(readAssistantTool({tool:'get_current_trip',args:{}},{route:'/semester',semesterId:id}),/变化/);
 }finally{stop();delete state.semesterRead;delete state.semester}
})

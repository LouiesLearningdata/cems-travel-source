import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../server/node_modules/esbuild/lib/main.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { newTrip } from '../../server/shared/travel.ts'

const root=fileURLToPath(new URL('..',import.meta.url)),folder=await mkdtemp(join(tmpdir(),'cems-overview-')),output=join(folder,'overview.mjs')
const database=`export const state={tables:{},failure:null,calls:[]};export const auth={},storage={};export const db={from(table){const filters=[];let columns='*';const query={select(value){columns=value;return query},eq(column,value){filters.push({kind:'eq',column,value});return query},in(column,value){filters.push({kind:'in',column,value});return query},order(){return query},then(ok,bad){state.calls.push({table,columns,filters});const failure=state.failure&&state.failure.table===table&&(!state.failure.kind||filters.some(f=>f.kind===state.failure.kind));let data=structuredClone(state.tables[table]||[]);for(const f of filters)data=data.filter(row=>f.kind==='eq'?row[f.column]===f.value:f.value.includes(row[f.column]));return Promise.resolve(failure?{data:null,error:{message:'Unavailable'}}:{data,error:null}).then(ok,bad)}};return query}};`
await build({stdin:{contents:`export {loadTravelOverview,tripStage} from '@/travel/overview';export {state} from '@/utils/cloudbase';`,resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'esm',outfile:output,plugins:[{name:'overview-test',setup(builder){
  builder.onResolve({filter:/.*/},args=>{
    if(args.path==='@/utils/cloudbase'||(args.path==='./cloudbase'&&args.importer.endsWith('sessionHeaders.ts')))return{path:'database',namespace:'mock'}
    if(args.path==='@/i18n')return{path:'i18n',namespace:'mock'}
    if(args.path.startsWith('@/'))return{path:resolve(root,'src',args.path.slice(2)+'.ts')}
  })
  builder.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:args.path==='database'?database:`export const locale={value:'en-US'},t=value=>value;`,loader:'js'}))
}}]})
const {loadTravelOverview,tripStage,state}=await import(pathToFileURL(output).href)
function fixture(){
  const proposal=(id,group_id,proposer_id,destination)=>({id,group_id,proposer_id,destination,start_date:'2099-11-05',end_date:'2099-11-09',status:'pending',create_time:'2026-10-28T12:00:00Z'})
  state.failure=null;state.calls=[];state.tables={
    cems_trip:[{id:'11',owner_id:'me',group_id:null,data:{...newTrip('swiss','2099-11-05','2099-11-09'),title:'New private trip'}}],
    group_member:[{group_id:7,user_id:'me'},{group_id:7,user_id:'two'},{group_id:8,user_id:'me'},{group_id:8,user_id:'two'},{group_id:8,user_id:'three'},{group_id:9,user_id:'me'},{group_id:99,user_id:'outsider'}],
    group_info:[{id:7,group_name:'Europe team',owner_id:'me'},{id:8,group_name:'Another team',owner_id:'two'},{id:9,group_name:'Group with no plans',owner_id:'me'},{id:99,group_name:'Unrelated group',owner_id:'outsider'}],
    travel_proposal:[proposal(11,7,'me','Iceland'),proposal(12,8,'two','Finland'),proposal(13,null,'two','Invited personal trip'),proposal(14,99,'outsider','Unrelated proposal')],
    travel_response:[{proposal_id:13,user_id:'me',response:'accepted'}],
    travel_itinerary:[{proposal_id:11,content:'Hallgrímskirkja',category:'attraction'},{proposal_id:11,content:'Reykjavik bakery',category:'food'},{proposal_id:12}],
  }
}

test('the real overview reader combines every member group, existing proposals and new workspaces without copying records',async()=>{
  fixture();const original=structuredClone(state.tables),value=await loadTravelOverview('me')
  assert.deepEqual(value.groups.map(g=>[g.id,g.memberCount]),[[7,2],[8,3],[9,1]])
  assert.equal(value.trips.length,4);assert.equal(value.trips.find(t=>t.key==='proposal:11').itemCount,2)
  assert.deepEqual(value.trips.find(t=>t.key==='proposal:11').coverCandidates,['Hallgrímskirkja','Iceland']);
  assert.equal(value.trips.find(t=>t.key==='proposal:11').href,'/group/7/trip/11?tab=plan')
  assert.equal(value.trips.find(t=>t.key==='workspace:11').href,'/travel/11')
  assert.equal(value.trips.find(t=>t.key==='proposal:12').participation,'pending')
  assert.equal(value.trips.find(t=>t.key==='proposal:13').participation,'accepted')
  assert.equal(value.trips.find(t=>t.key==='proposal:13').href,'/trip/13?tab=plan')
  assert.ok(!value.trips.some(t=>t.id===14));assert.deepEqual(value.errors,[]);assert.deepEqual(state.tables,original)
})

test('a new-workspace service failure still returns the existing groups and Iceland proposal',async()=>{
  fixture();state.failure={table:'cems_trip'};const value=await loadTravelOverview('me')
  assert.equal(value.groups.length,3);assert.ok(value.trips.some(t=>t.title==='Iceland'));assert.deepEqual(value.errors,['workspaces'])
})

test('a proposal failure keeps group cards and available new workspaces while marking the list incomplete',async()=>{
  fixture();state.failure={table:'travel_proposal'};const value=await loadTravelOverview('me')
  assert.equal(value.groups.length,3);assert.equal(value.trips.length,1);assert.ok(value.errors.includes('group-plans'))
})

test('unknown responses and stop counts are not presented as pending invitations or empty itineraries',async()=>{
  fixture();state.failure={table:'travel_response'};let value=await loadTravelOverview('me')
  assert.equal(value.trips.find(t=>t.id===12).participation,'unknown')
  fixture();state.failure={table:'travel_itinerary'};value=await loadTravelOverview('me')
  assert.equal(value.trips.find(t=>t.key==='proposal:11').itemCount,null);assert.ok(value.errors.includes('itinerary'))
})

test('member-count errors do not remove groups or pretend that a group has no members',async()=>{
  fixture();state.failure={table:'group_member',kind:'in'};const value=await loadTravelOverview('me')
  assert.equal(value.groups.length,3);assert.ok(value.groups.every(g=>g.memberCount===null));assert.ok(value.errors.includes('members'))
})

test('listing another account does not reuse the previous account snapshot or query unrelated proposals',async()=>{
  fixture();await loadTravelOverview('me');const value=await loadTravelOverview('outsider')
  assert.deepEqual(value.groups.map(g=>g.id),[99]);assert.deepEqual(value.trips.filter(t=>t.source==='proposal').map(t=>t.id),[14])
})

test('trip stages use the destination date and preserve cancellations',()=>{
  const trip={startDate:'2026-11-05',endDate:'2026-11-09',timeZone:'Atlantic/Reykjavik',status:'pending'}
  assert.equal(tripStage(trip,new Date('2026-11-04T23:30:00Z')),'upcoming')
  assert.equal(tripStage(trip,new Date('2026-11-05T00:00:00Z')),'during')
  assert.equal(tripStage(trip,new Date('2026-11-10T00:00:00Z')),'past')
  assert.equal(tripStage({...trip,status:'cancelled'},new Date('2026-11-05T00:00:00Z')),'cancelled')
})

test.after(()=>rm(folder,{recursive:true,force:true}))

import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../server/node_modules/esbuild/lib/main.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { canEditProposalInfo, proposalInfoFromInput, proposalInfoSnapshot } from '../src/travel/proposalInfo.ts'

test('edit permission includes only the trip initiator and the owner of its actual group', () => {
  const trip={proposer_id:'initiator',group_id:7},owner={id:7,owner_id:'captain'}
  assert.equal(canEditProposalInfo('initiator',trip),true)
  assert.equal(canEditProposalInfo('captain',trip,owner),true)
  assert.equal(canEditProposalInfo('member',trip,owner),false)
  assert.equal(canEditProposalInfo('captain',trip,{id:8,owner_id:'captain'}),false)
  assert.equal(canEditProposalInfo('captain',{...trip,group_id:null},owner),false)
  assert.equal(canEditProposalInfo('',trip,owner),false)
})
test('editable fields enforce database limits and preserve the original snapshot for conflict detection', () => {
  const row={destination:' Original ',note:' notes ',estimated_cost:'100.20'}
  assert.deepEqual(proposalInfoSnapshot(row),{destination:' Original ',note:' notes ',estimated_cost:100.2})
  assert.deepEqual(proposalInfoFromInput({destination:' New name ',note:' A shared plan ',estimatedCost:'29.99'}),{destination:'New name',note:'A shared plan',estimated_cost:29.99})
  const valid={destination:'New',note:'',estimatedCost:'0'}
  for(const destination of ['', ' ', 'x'.repeat(101)])assert.throws(()=>proposalInfoFromInput({...valid,destination}),/destination/)
  assert.throws(()=>proposalInfoFromInput({...valid,note:'x'.repeat(301)}),/note/)
  for(const estimatedCost of ['','-1','1.001','1e3','Infinity','100000000'])assert.throws(()=>proposalInfoFromInput({...valid,estimatedCost}),/cost/)
})

const root=fileURLToPath(new URL('..',import.meta.url)),folder=await mkdtemp(join(tmpdir(),'cems-proposal-info-')),output=join(folder,'store.mjs')
const mocks={
  'test:state':`export const state={auth:{uid:'initiator'},calls:[],cleared:[],reply:null,fail:null,pending:null};`,
  '@/utils/cloudbase':`import {state} from 'test:state';export const db={async rpc(name,args){state.calls.push({name,args});if(state.pending)return state.pending;if(state.fail)return{data:null,error:state.fail};return{data:state.reply,error:null}}};`,
  '@/stores/auth':`import {state} from 'test:state';export const useAuthStore=()=>state.auth;`,
  '@/utils/cache':`import {state} from 'test:state';export const clearCache=key=>state.cleared.push(key),readCache=()=>null,writeCache=()=>{};`,
  '@/utils/mapGeo':`export const locatePlace=async()=>null;`,
  '@/constants':`export const MINUTES_PER_DAY=1440;`,
}
await build({stdin:{contents:`export {useGroupStore} from '@/stores/group';export {state} from 'test:state';export {createPinia,setActivePinia} from 'pinia';`,resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'esm',outfile:output,plugins:[{name:'proposal-info-store',setup(b){
  b.onResolve({filter:/.*/},a=>{if(a.path==='./auth'&&a.importer.endsWith('/stores/group.ts'))return{path:'@/stores/auth',namespace:'mock'};if(Object.hasOwn(mocks,a.path))return{path:a.path,namespace:'mock'};if(a.path.startsWith('@/'))return{path:resolve(root,'src',a.path.slice(2)+'.ts')}})
  b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}))
}}]})
const {useGroupStore,state,createPinia,setActivePinia}=await import(pathToFileURL(output).href)
function fixture(){setActivePinia(createPinia());Object.assign(state,{auth:{uid:'initiator'},calls:[],cleared:[],reply:null,fail:null,pending:null});const store=useGroupStore();store.proposals=[{id:4,group_id:7,proposer_id:'initiator',destination:'Original',note:'Original note',estimated_cost:200,start_date:'2026-10-08',end_date:'2026-10-12',status:'confirmed'}];return store}
const input={destination:'Updated name',note:'Updated note',estimatedCost:'300.50'}
test('actual store saves via the controlled RPC, updates the visible trip and leaves itinerary data intact',async()=>{
  const store=fixture(),before=proposalInfoSnapshot(store.proposals[0]);store.itinerary=[{id:91,proposal_id:4,content:'Existing lake stop'}]
  state.reply={...store.proposals[0],...proposalInfoFromInput(input)}
  await store.updateProposalInfo(4,before,input)
  assert.deepEqual(state.calls[0],{name:'cems_update_proposal_info',args:{p_proposal_id:4,p_expected:before,p_info:{destination:'Updated name',note:'Updated note',estimated_cost:300.5}}})
  assert.equal(store.proposals[0].destination,'Updated name');assert.equal(store.proposals[0].start_date,'2026-10-08');assert.equal(store.itinerary[0].content,'Existing lake stop');assert.deepEqual(state.cleared,['home:initiator'])
})
test('RPC rejection never publishes a local success or overwrites the old information',async()=>{
  const store=fixture();state.fail=new Error('proposal_info_forbidden')
  await assert.rejects(store.updateProposalInfo(4,proposalInfoSnapshot(store.proposals[0]),input),/forbidden/)
  assert.equal(store.proposals[0].destination,'Original');assert.deepEqual(state.cleared,[])
  state.fail=null;await assert.rejects(store.updateProposalInfo(4,proposalInfoSnapshot(store.proposals[0]),{...input,estimatedCost:'-1'}),/cost/);assert.equal(state.calls.length,1)
})
test('late save and permission responses cannot affect a different signed-in account',async()=>{
  const store=fixture();let complete;state.pending=new Promise(r=>{complete=r})
  const save=store.updateProposalInfo(4,proposalInfoSnapshot(store.proposals[0]),input);state.auth.uid='next-account';complete({data:{...store.proposals[0],...proposalInfoFromInput(input)},error:null});await save
  assert.equal(store.proposals[0].destination,'Original');assert.deepEqual(state.cleared,[])
  state.auth.uid='initiator';state.pending=new Promise(r=>{complete=r});const permission=store.canEditProposalInfo(4);state.auth.uid='next-account';complete({data:true,error:null});assert.equal(await permission,false)
})
test.after(async()=>{await rm(folder,{recursive:true,force:true})})

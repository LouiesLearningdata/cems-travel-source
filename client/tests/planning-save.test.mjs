import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from '../../server/node_modules/esbuild/lib/main.js'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
const repoRoot=fileURLToPath(new URL('../..',import.meta.url))
import {plannerQuestions,readPlannerChoice,writePlannerChoice,plannerFreeNotes,replacePlannerFreeNotes} from '../src/utils/plannerChoices.ts'
const folder=await mkdtemp(join(tmpdir(),'cems-plan-save-')),output=join(folder,'store.mjs')
const mocks={
 'test:state':`export const state={uid:'me',rows:[],before:null,deny:false};`,
 'pinia':`export function defineStore(name,definition){const result={...definition.state()};for(const [key,fn] of Object.entries(definition.actions))result[key]=fn.bind(result);return()=>result}`,
 '@/utils/cloudbase':`import {state} from 'test:state';export const db={from(){let op='read',patch,filters=[];const q={select(){return q},eq(k,v){filters.push([k,v]);return q},is(k,v){filters.push([k,v]);return q},update(p){op='update';patch=p;return q},insert(p){op='insert';patch=p;return q},upsert(p){op='upsert';patch=p;return q},then(resolve,reject){return Promise.resolve().then(()=>{if(state.deny)return{error:Error('RLS denied')};state.before?.();const rows=state.rows.filter(row=>filters.every(([k,v])=>v===null?row[k]==null:JSON.stringify(row[k])===JSON.stringify(typeof row[k]==='object'&&typeof v==='string'?JSON.parse(v):v)));if(op==='update')for(const row of rows)Object.assign(row,structuredClone(patch));if(op==='insert'){if(state.rows.some(r=>r.proposal_id===patch.proposal_id))return{error:Error('duplicate')};const row={id:22,...structuredClone(patch)};state.rows.push(row);rows.push(row)}return{data:structuredClone(rows),error:null}}).then(resolve,reject)}};return q}}`,
 './auth':`import {state} from 'test:state';export const useAuthStore=()=>({uid:state.uid});`,
 './group':`export const useGroupStore=()=>({});`,
}
await build({stdin:{contents:`export {useAgentStore} from './client/src/stores/agent.ts';export {state} from 'test:state';`,resolveDir:repoRoot},bundle:true,platform:'node',format:'esm',outfile:output,plugins:[{name:'mock',setup(b){b.onResolve({filter:/.*/},a=>{if(mocks[a.path])return{path:a.path,namespace:'mock'};if(a.path.startsWith('@/'))return{path:resolve(repoRoot,'client/src',a.path.slice(2)+'.ts')}});b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}))}}]})
const {useAgentStore,state}=await import(pathToFileURL(output).href)
const fixture=()=>({id:1,proposal_id:3,goals:'Original',guide:{title:'Original guide'},style:{future:'Keep',planner:{future:'Keep',constraints:'Original'}},selected_pois:['Keep place'],lodging:[{name:'Keep hotel'}],member_count:null,recommendation:{spots:['Keep']},update_time:'before'})
function reset(){Object.assign(state,{uid:'me',rows:[fixture()],before:null,deny:false})}
test('planning save compares the persisted snapshot and returns the actual saved row',async()=>{reset();const before=structuredClone(state.rows[0]);const row=await useAgentStore().savePlanInput(3,'New',before.guide,{style:before.style,memberCount:4},before);assert.equal(row.goals,'New');assert.equal(row.member_count,4);assert.equal(row.guide.title,'Original guide');assert.deepEqual(row.lodging,before.lodging);assert.deepEqual(row.selected_pois,before.selected_pois)})
test('a concurrent JSON change without a timestamp change cannot be overwritten',async()=>{reset();const before=structuredClone(state.rows[0]);state.before=()=>{state.rows[0].style.planner.constraints='Other member edit'};await assert.rejects(useAgentStore().savePlanInput(3,'New',null,{style:before.style},before),/其他成员更新/);assert.equal(state.rows[0].goals,'Original');assert.equal(state.rows[0].style.planner.constraints,'Other member edit')})
test('a new planning row never replaces one created by another member and denied writes never report success',async()=>{reset();await assert.rejects(useAgentStore().savePlanInput(3,'New',null,{},null),/保存未完成/);state.deny=true;await assert.rejects(useAgentStore().savePlanInput(3,'New',null,{},fixture()),/保存未完成/);assert.equal(state.rows[0].goals,'Original');state.uid='';await assert.rejects(useAgentStore().savePlanInput(3,'New',null),/登录/)})
test('choices replace only their own answer and keep existing free text and other answers',()=>{let text='旧约束：不登高';text=writePlannerChoice(text,'预算','节省优先');text=writePlannerChoice(text,'接驳','公共交通优先');text=writePlannerChoice(text,'预算','舒适优先');assert.equal(readPlannerChoice(text,'预算'),'舒适优先');assert.equal(readPlannerChoice(text,'接驳'),'公共交通优先');assert.equal(plannerFreeNotes(text),'旧约束：不登高');text=replacePlannerFreeNotes(text,'想看日落');assert.equal(plannerFreeNotes(text),'想看日落');assert.equal(readPlannerChoice(text,'预算'),'舒适优先');assert.throws(()=>writePlannerChoice('旧'.repeat(200),'步行','少走路'),/原有内容已保留/);assert.equal(plannerQuestions.length,4)})
test.after(()=>rm(folder,{recursive:true,force:true}))

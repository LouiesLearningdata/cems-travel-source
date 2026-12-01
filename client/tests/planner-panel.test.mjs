import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../server/node_modules/esbuild/lib/main.js'
import { parse, compileScript } from '../node_modules/@vue/compiler-sfc/dist/compiler-sfc.cjs.js'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readJourneyNotes } from '../src/utils/plannerFlow.ts'

const root = fileURLToPath(new URL('..',import.meta.url))
const folder = await mkdtemp(join(tmpdir(),'cems-planner-panel-'))
const output = join(folder,'panel.mjs')
const stateCode = `export const state={bridge:null,members:[],saved:[],plans:[],requests:[],recommendations:[],weatherRequests:[],errors:[],failSave:false};`
const mocks = {
 'test:state':stateCode,
 'vue-router':`export const useRoute=()=>({query:{}});`,
 'element-plus':`import {state} from 'test:state';export const ElMessage={success(){},warning(){},info(){},error(text){state.errors.push(text)}}`,
 '@/stores/trip':`export const useTripStore=()=>({});`,
 '@/stores/auth':`export const useAuthStore=()=>({uid:'me'});`,
 '@/stores/group':`export const useGroupStore=()=>({members:[{uid:'me',nickname:'旅人'}],proposals:[{id:21,destination:'圣加仑',start_date:'2026-10-17',end_date:'2026-10-17'}]});`,
 '@/stores/agent':`import {state} from 'test:state';export const useAgentStore=()=>({
 loadMemberInfos:async()=>structuredClone(state.members),
 loadPlanInput:async()=>({goals:'轻松',style:{planner:{customArea:'圣加仑附近，一日游，主要是徒步'}},guide:{title:'圣加仑',spots:[{name:'图书馆',reason:'藏书'}],foods:[],route_hints:['步行'],tips:[],notes:''},selected_pois:['已有地点']}),
 loadOutline:async()=>null,
 savePlanInput:async(...args)=>{state.plans.push(JSON.parse(JSON.stringify(args)))},
 saveMyMemberInfo:async(payload)=>{if(state.failSave)throw Error('保存网络错误');state.saved.push(structuredClone(payload));state.members=[{...structuredClone(payload),user_id:'me'}]}
 });`,
 '@/utils/assistantBridge':`import {state} from 'test:state';export function registerAssistantPage(id,page){state.bridge=page;return()=>{state.bridge=null}}`,
 '@/utils/agentApi':`import {state} from 'test:state';
 export class AgentApiError extends Error{}
 export const askStyle=async()=>({prompt:'',followups:[]}),parseGuide=async()=>({success:false}),parseBookingVoucher=async()=>({}),fetchWeather=async(...args)=>{state.weatherRequests.push(args);return{days:[],note:'未找到地点「'+args[0]+'」，无法查询天气'}},getOutlineJob=async()=>null,findLatestOutlineJob=async()=>null,cancelOutlineJob=async()=>null,adjustOutline=async()=>({});
 export const startOutlineJob=async(payload)=>{state.requests.push(JSON.parse(JSON.stringify(payload)));throw Error('test stops before polling')};
 export const recommendRegionStream=async(payload,handlers)=>{state.recommendations.push(structuredClone(payload));handlers.onDone({destination:'圣加仑',spots:[],foods:[],activities:[],festivals:[],warnings:[]})};`,
}
await build({entryPoints:[join(root,'src/components/trip/TripPlannerPanel.vue')],bundle:true,platform:'node',format:'esm',outfile:output,plugins:[{name:'planner-test',setup(builder){
 builder.onResolve({filter:/.*/},args=>{
  if(Object.hasOwn(mocks,args.path))return{path:args.path,namespace:'mock'}
  if(args.path==='vue')return{path:join(root,'node_modules/vue/dist/vue.runtime.esm-bundler.js')}
  if(args.path.endsWith('.vue')&&!args.path.endsWith('TripPlannerPanel.vue'))return{path:args.path,namespace:'child'}
  if(args.path.startsWith('@/'))return{path:resolve(root,'src',args.path.slice(2)+'.ts')}
 })
 builder.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:mocks[args.path],loader:'js'}))
 builder.onLoad({filter:/.*/,namespace:'child'},()=>({contents:'export default {render(){return null}}',loader:'js'}))
 builder.onLoad({filter:/TripPlannerPanel\.vue$/},async args=>{
  const {descriptor}=parse(await readFile(args.path,'utf8'))
  const script=compileScript(descriptor,{id:'planner-test',inlineTemplate:true})
  return{contents:script.content+'\nexport {state} from "test:state";export {createRenderer,nextTick} from "vue";',loader:'ts',resolveDir:dirname(args.path)}
 })
}}]})
const {default:Panel,state,createRenderer,nextTick}=await import(pathToFileURL(output).href)
globalThis.Document = class Document {}
globalThis.ShadowRoot = class ShadowRoot {}
globalThis.document = { activeElement:null }
function node(type,text=''){return{type,text,props:{},children:[],parent:null,style:{},getRootNode(){return globalThis.document},addEventListener(){},removeEventListener(){},setAttribute(){},removeAttribute(){},get tagName(){return type.toUpperCase()},get options(){return this.children.filter(n=>n.type==='option')}}}
const renderer=createRenderer({
 createElement:type=>node(type),createText:text=>node('#text',text),createComment:()=>node('#comment'),
 setText:(n,text)=>{n.text=text},setElementText:(n,text)=>{n.text=text;n.children=[]},parentNode:n=>n.parent,nextSibling:n=>n.parent?.children[n.parent.children.indexOf(n)+1]||null,
 insert(n,parent,anchor){if(n.parent)n.parent.children.splice(n.parent.children.indexOf(n),1);n.parent=parent;const i=anchor?parent.children.indexOf(anchor):-1;if(i<0)parent.children.push(n);else parent.children.splice(i,0,n)},
 remove(n){if(n.parent)n.parent.children.splice(n.parent.children.indexOf(n),1)},patchProp(n,key,old,value){n.props[key]=value},
})
const text=n=>n.text+n.children.map(text).join('')
const all=(n,p)=>[...(p(n)?[n]:[]),...n.children.flatMap(c=>all(c,p))]
async function flush(){for(let i=0;i<12;i++){await Promise.resolve();await nextTick()}}
function start(members=[]){Object.assign(state,{members,saved:[],plans:[],requests:[],recommendations:[],weatherRequests:[],errors:[],failSave:false});const host=node('root'),app=renderer.createApp(Panel,{proposalId:21});app.component('RouterLink',{render(){return null}});app.mount(host);return{app,host}}
async function click(host,label){const button=all(host,n=>n.type==='button'&&text(n).includes(label))[0];assert.ok(button,`button ${label}`);await button.props.onClick();await flush()}
function field(host,id,value){const input=all(host,n=>n.props.id===id)[0];assert.ok(input,id);input._assign?.(value);const model=input.props['onUpdate:modelValue'];assert.ok(model);model(value)}

test('actual planner initializes, prepares guide recommendations before choices, saves origin and submits readable generation constraints',async()=>{
 const {app,host}=start()
 try{
  await flush();assert.equal(state.recommendations.length,0)
  await click(host,'选择景点');await click(host,'旅行攻略');assert.equal(state.recommendations.length,1)
  await click(host,'地点选择');assert.equal(state.recommendations.length,1);assert.ok(state.recommendations[0].goals.includes('图书馆'))
  await click(host,'图书馆');assert.deepEqual(state.plans.at(-1)[3].selectedPois,['已有地点','图书馆'])
  await click(host,'交通与住宿');assert.equal(state.bridge.draft().journey.endMode,'same')
  field(host,'planner-origin','圣加仑大学')
  await click(host,'住宿信息');assert.equal(state.saved.length,1)
  const saved=state.saved[0];assert.equal(saved.arrival_place,'');assert.equal(saved.arrival_time,'');assert.equal(readJourneyNotes(saved.notes,true).journey.origin,'圣加仑大学')
  await click(host,'检查并生成');
  assert.equal(state.weatherRequests.length,0,'Opening generation must not query a free-text destination weather banner')
  await click(host,'生成行程')
  const request=state.requests[0];assert.ok(request)
  assert.equal(request.destination,'圣加仑','Generation destination must be an actual place, not the preference sentence')
  assert.ok(request.goals.includes('圣加仑附近，一日游，主要是徒步'))
  assert.ok(request.members[0].notes.includes('当天返回圣加仑大学'));assert.ok(!request.members[0].notes.includes('[travel:'));assert.deepEqual(request.selectedPois,['已有地点','图书馆'])
 }finally{app.unmount()}
})
test('actual planner holds navigation on failed save and restores an origin-only saved member on remount',async()=>{
 const {app,host}=start()
 try{
  await flush();await click(host,'交通与住宿');field(host,'planner-origin','学校');state.failSave=true
  await click(host,'住宿信息')
  assert.equal(state.saved.length,0);assert.ok(state.errors.includes('保存网络错误'))
  const heading=all(host,n=>n.type==='h2')[0];assert.equal(text(heading),'交通与住宿')
  state.failSave=false;await click(host,'住宿信息');assert.equal(state.saved.length,1)
 }finally{app.unmount()}
 const saved=structuredClone(state.members)
 const second=start(saved)
 try{await flush();assert.equal(state.bridge.draft().journey.origin,'学校');assert.equal(state.bridge.draft().journey.endMode,'same')}finally{second.app.unmount()}
})
test.after(async()=>{await rm(folder,{recursive:true,force:true})})

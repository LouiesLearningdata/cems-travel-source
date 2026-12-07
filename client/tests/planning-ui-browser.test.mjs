// Actual auth page and email forms, isolated service ports, no cloud account or seed data.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,mkdtemp,rm,mkdir} from 'node:fs/promises'
import {join,dirname,resolve,extname} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {build} from '../node_modules/esbuild/lib/main.js'
import {parse,compileScript,compileStyle} from '../node_modules/@vue/compiler-sfc/dist/compiler-sfc.cjs.js'
const{chromium}=await import(process.env.CEMS_PLAYWRIGHT_PATH||'playwright')
const root=fileURLToPath(new URL('..',import.meta.url)),folder=await mkdtemp(join(tmpdir(),'cems-planning-ui-')),screenshots=resolve(root,'../.build/planning-ui/screenshots')
const mocks={
 'test:state':`import {reactive} from 'vue';const saved=JSON.parse(localStorage.getItem('fixture-plan')||'null');export const state=reactive({uid:'me',modelCalls:0,fail:false,writes:0,formalWrites:0,plan:saved||{id:1,proposal_id:21,goals:'保留原有旅行目标',guide:{title:'原有攻略',spots:[],foods:[],tips:[],route_hints:[],notes:''},style:{key:'relaxed',future:'保留扩展字段',planner:{customArea:'拉古纳',futurePlanner:'保留路线扩展'}},selected_pois:['泰德火山'],lodging:[{name:'原有酒店',address:'原有地址',members:[],notes:'原有住宿备注',check_in:'2026-11-20',check_out:'2026-11-23'}],update_time:'before'},proposal:{id:21,group_id:7,destination:'特内里费',start_date:'2026-11-20',end_date:'2026-11-23',status:'draft',proposer_uid:'me'},infos:[]});window.__planning=state;export function save(){localStorage.setItem('fixture-plan',JSON.stringify(state.plan))}`,
 'vue-router':`import {reactive} from 'vue';const route=reactive({path:'/group/7/trip/21',params:{id:'7',proposalId:'21'},query:{tab:'plan'}});export const useRoute=()=>route;export const useRouter=()=>({replace:async({query})=>{route.query=query},push:async({query})=>{if(query)route.query=query}});`,
 '@/semester/service':`export const getSemester=async()=>{throw Error('Unexpected semester read')};`,
 '@/stores/auth':`import {state} from 'test:state';export const useAuthStore=()=>({get uid(){return state.uid},isAuthed:true,nickname:'同学'});`,
 '@/stores/group':`import {state} from 'test:state';import {reactive} from 'vue';const members=[{uid:'me',nickname:'同学'}];const group=reactive({proposals:[state.proposal],members,itinerary:[],loadMembers:async()=>members,loadProposalContext:async()=>members,canEditProposalInfo:async()=>true,updateItineraryOrder:async()=>{},backfillItineraryCoords:async()=>0,confirmProposal:async()=>{},generateProposalInviteCode:async()=>''});export const useGroupStore=()=>group;`,
 '@/stores/agent':`import {reactive} from 'vue';import {state,save} from 'test:state';const clone=v=>JSON.parse(JSON.stringify(v));const store=reactive({assistantRevision:{proposalId:0,at:0},assistantOpen:false,loadPlanInput:async()=>clone(state.plan),loadMemberInfos:async()=>clone(state.infos),saveMyMemberInfo:async value=>{state.infos=[{...clone(value),user_id:state.uid}]},loadOutline:async()=>null,savePlanInput:async(id,goals,guide,extra,expected)=>{if(state.fail)throw Error('测试网络断开');if(JSON.stringify(expected)!==JSON.stringify(state.plan))throw Error('规划已被其他成员更新');state.writes++;state.plan={...state.plan,goals,guide,...extra,selected_pois:extra.selectedPois,update_time:String(state.writes)};delete state.plan.selectedPois;delete state.plan.memberCount;save();return clone(state.plan)},saveOutline:async()=>{},applyOutlineToItinerary:async()=>{state.formalWrites++}});export const useAgentStore=()=>store;`,
 '@/stores/trip':`import {reactive} from 'vue';const trip=reactive({bookings:[{id:8,title:'原有机票',type:'flight',proposal_id:21,user_id:'me',start_time:'2026-11-20T08:00',location:'机场',detail:{},cost:80,currency:'EUR'}],expenses:[],timeline:[],summary:{totalCny:0,byCategory:{}},loadBookings:async()=>{},loadExpenses:async()=>{},loadTimeline:async()=>{}});export const useTripStore=()=>trip;`,
 '@/utils/cloudbase':`import {state,save} from 'test:state';export const auth={getSession:async()=>({data:{session:{user:{id:state.uid}}},error:null}),getAccessToken:async()=>({accessToken:'fixture-token'})};export const db={from(table){let filters=[],op='read',patch,single=false;const q={select(){return q},eq(k,v){filters.push([k,v]);return q},is(k,v){filters.push([k,v]);return q},limit(){return q},order(){return q},single(){single=true;return q},update(p){op='update';patch=p;return q},insert(p){op='insert';patch=p;return q},then(resolve,reject){return Promise.resolve().then(()=>{if(state.fail)throw Error('测试网络断开');const rows=table==='travel_proposal'?[state.proposal]:table==='trip_plan_input'?[state.plan]:[];const selected=rows.filter(row=>filters.every(([key,value])=>JSON.stringify(row[key])===JSON.stringify(typeof row[key]==='object'&&typeof value==='string'?JSON.parse(value):value)));if(op!=='read'){state.writes++;if(table==='trip_plan_input')for(const row of selected)Object.assign(row,patch);else state.formalWrites++;save()}return{data:JSON.parse(JSON.stringify(single?selected[0]:selected)),error:null}}).then(resolve,reject)}};return q}};`,
 '@/utils/agentApi':`import {state} from 'test:state';export class AgentApiError extends Error{};export const isAgentConfigured=()=>true;export async function chatWithAssistantStream(payload,handlers){state.modelCalls++;if(!payload.tool_results?.length)handlers.onDone({reply:'读取已有条件',actions:[],tool_calls:[{tool:'get_current_trip',args:{}}]});else {const previous=payload.tool_results.find(r=>r.tool==='get_current_trip').data.plan.style.planner.constraints||'';handlers.onDone({reply:'已按你说的公共交通优先写入规划条件。',tool_calls:[],actions:[{type:'update_plan',proposalId:21,patch:{constraints:(previous+' [接驳=公共交通优先]').trim()}}]})}};export const askStyle=async()=>({prompt:'',followups:[]}),recommendRegionStream=async(p,h)=>h.onDone({destination:'特内里费',spots:[],foods:[],activities:[],festivals:[],warnings:[]}),parseGuide=async()=>({}),parseBookingVoucher=async()=>({}),startOutlineJob=async()=>({}),getOutlineJob=async()=>null,findLatestOutlineJob=async()=>null,cancelOutlineJob=async()=>{},adjustOutline=async()=>({}),searchBooking=async()=>[];`,
 '@/travel/service':`export const api=async()=>{throw Error('No new trip API expected')},canEditTrip=()=>false,getTrip=async()=>null,listTrips=async()=>[],saveTrip=async()=>{throw Error('No formal writes expected')},guidePhotoUrl=photo=>photo.url,proposalStopGuides=async()=>({guides:{}}),dayBrief=async()=>{throw Error('Day brief unavailable in this scenario')};`,
 '@/stories/service':`export const searchPeerRoutes=async()=>[];`,
 '@/stores/schedule':`export const useScheduleStore=()=>({load:async()=>{},items:[]});`,
 '@/utils/geoLocation':`export const locateOnce=async()=>{throw Error('Location should not be requested')};`,
 '@/utils/places':`export const searchPlace=async()=>null,searchNearby=async()=>[];`,
}
await build({stdin:{contents:`import {createApp} from 'vue';import Workbench from '@/components/trip/TripWorkbench.vue';import ElementPlus from 'element-plus';import 'element-plus/dist/index.css';import {setLocale} from '@/i18n';import '@/styles/main.css';setLocale('zh-CN');window.__setLocale=setLocale;createApp(Workbench,{proposalId:21,groupId:7}).use(ElementPlus).mount('#app');`,resolveDir:root,sourcefile:'route-stories-browser.ts',loader:'ts'},bundle:true,format:'esm',platform:'browser',outfile:join(folder,'fixture.js'),loader:{'.png':'dataurl'},define:{'import.meta.env':JSON.stringify({BASE_URL:'/',DEV:false}),__VUE_OPTIONS_API__:'true',__VUE_PROD_DEVTOOLS__:'false',__VUE_PROD_HYDRATION_MISMATCH_DETAILS__:'false'},plugins:[{name:'story-fixture',setup(builder){
 builder.onResolve({filter:/.*/},args=>{
  if(args.path.startsWith('.')){const target=resolve(args.resolveDir,args.path).replace(/\.ts$/,'');const mock=Object.keys(mocks).find(key=>key.startsWith('@/')&&resolve(root,'src',key.slice(2))===target);if(mock)return{path:mock,namespace:'fixture'}}
  if(args.path==='./service'&&args.importer.endsWith('/team/useScopedTask.ts'))return{path:'@/team/service',namespace:'fixture'}
  if(/(VoiceButton|TripMapView|TripTimeline|ProposalInfoEditor|LedgerExpenseTab|MeetingTimeline|PlannerRoutePicker|OutlineView|RecommendationCard)\.vue$/.test(args.path))return{path:args.path,namespace:'voice'}
  if(Object.hasOwn(mocks,args.path))return{path:args.path,namespace:'fixture'}
  if(args.path==='element-plus')return{path:join(root,'node_modules/element-plus/es/index.mjs')}
  if(args.path==='element-plus/dist/index.css')return{path:join(root,'node_modules/element-plus/dist/index.css')}
  if(args.path==='@element-plus/icons-vue')return{path:join(root,'node_modules/@element-plus/icons-vue/dist/index.js')}
  if(args.path==='vue')return{path:join(root,'node_modules/vue/dist/vue.runtime.esm-bundler.js')}
  if(args.path==='leaflet/dist/leaflet.css')return{path:join(root,'node_modules/leaflet/dist/leaflet.css')}
  if(args.path.startsWith('@/'))return{path:resolve(root,'src',args.path.slice(2)+(extname(args.path)?'':args.path==='@/i18n'?'/index.ts':'.ts'))}
 })
 builder.onLoad({filter:/.*/,namespace:'voice'},()=>({contents:`export default {render(){return null}}`,loader:'js'}))
 builder.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:mocks[args.path],loader:'ts',resolveDir:join(root,'src/stories')}))
 builder.onLoad({filter:/\.css$/},async args=>({contents:`const style=document.createElement('style');style.textContent=${JSON.stringify(await readFile(args.path,'utf8'))};document.head.append(style);`,loader:'js'}))
 builder.onLoad({filter:/\.vue$/},async args=>{const{descriptor}=parse(await readFile(args.path,'utf8'));const scope='data-v-email-'+Buffer.from(args.path).toString('hex').slice(-24);const script=compileScript(descriptor,{id:scope,inlineTemplate:true}).content.replace('export default','const __storyComponent =');return{contents:script+'\n__storyComponent.__scopeId='+JSON.stringify(scope)+';export default __storyComponent;'+descriptor.styles.map(style=>`\n{const style=document.createElement('style');style.textContent=${JSON.stringify(compileStyle({source:style.content,filename:args.path,id:scope,scoped:!!style.scoped}).code)};document.head.append(style)}`).join(''),loader:'ts',resolveDir:dirname(args.path)}})
}}]})

test('desktop and mobile planning save choices, synchronize real assistant actions and keep historical data',async()=>{
 const server=createServer(async(req,res)=>{if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script type="module" src="/fixture.js"></script>')}else if(req.url==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(await readFile(join(folder,'fixture.js')))}else{res.statusCode=404;res.end()}})
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const browser=await chromium.launch({headless:true,...(process.env.CEMS_CHROMIUM_PATH?{executablePath:process.env.CEMS_CHROMIUM_PATH}:{})}).catch(error=>{server.close();throw error}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message))
 try {
  await page.goto('http://127.0.0.1:'+server.address().port);await page.locator('.workbench').waitFor({timeout:10000})
  await page.getByRole('button',{name:'节省优先',exact:true}).click()
  await page.waitForFunction(()=>window.__planning.plan.style.planner.constraints==='[预算=节省优先]')
  assert.equal(await page.locator('.tp-step').count(),5)
  assert.equal(await page.locator('.wb-planning-assistant').isVisible(),true)
  await page.locator('#assistant-message').fill('接驳选择公共交通优先，帮我记下来');await page.locator('#assistant-message').dispatchEvent('keydown',{key:'Enter',code:'Enter',isComposing:true});assert.equal(await page.evaluate(()=>window.__planning.modelCalls),0)
  await page.getByRole('button',{name:'发送消息',exact:true}).click()
  await page.waitForFunction(()=>window.__planning.plan.style.planner.constraints?.includes('[接驳=公共交通优先]'))
  await page.locator('.tp-step').filter({hasText:'旅行偏好'}).click()
  assert.equal(await page.getByRole('button',{name:'公共交通优先',exact:true}).getAttribute('aria-pressed'),'true')
  await page.reload();await page.locator('.tp-step').filter({hasText:'旅行偏好'}).click()
  assert.equal(await page.getByRole('button',{name:'公共交通优先',exact:true}).getAttribute('aria-pressed'),'true')
  const saved=await page.evaluate(()=>window.__planning.plan)
  assert.equal(saved.guide.title,'原有攻略');assert.deepEqual(saved.selected_pois,['泰德火山']);assert.equal(saved.lodging[0].name,'原有酒店');assert.equal(saved.style.future,'保留扩展字段');assert.equal(saved.style.planner.futurePlanner,'保留路线扩展');assert.equal(saved.goals,'保留原有旅行目标')
  await mkdir(screenshots,{recursive:true});await page.screenshot({path:join(screenshots,'planning-desktop.png'),fullPage:true})
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  assert.equal(await page.locator('.wb-planning-assistant').isVisible(),false)
  const scroll=await page.evaluate(()=>scrollY);await page.getByRole('button',{name:'问助手',exact:true}).click();await page.getByRole('dialog',{name:'旅行规划助手',exact:true}).waitFor()
  assert.equal(await page.locator('#assistant-message').evaluate(el=>el===document.activeElement),true)
  await page.screenshot({path:join(screenshots,'planning-mobile-chat.png')})
  await page.keyboard.press('Escape');assert.equal(await page.locator('.wb-planning-assistant').isVisible(),false)
  assert.equal(await page.getByRole('button',{name:'问助手',exact:true}).evaluate(el=>el===document.activeElement),true)
  await page.screenshot({path:join(screenshots,'planning-mobile.png'),fullPage:true})
  await page.locator('.tp-step').filter({hasText:'基本条件'}).click();await page.evaluate(()=>window.__planning.fail=true)
  await page.getByRole('button',{name:'舒适优先',exact:true}).click();await page.getByRole('button',{name:'重试保存',exact:true}).waitFor()
  assert.equal(await page.getByRole('button',{name:'舒适优先',exact:true}).getAttribute('aria-pressed'),'true')
  await page.evaluate(()=>window.__planning.fail=false);await page.getByRole('button',{name:'重试保存',exact:true}).click();await page.waitForFunction(()=>window.__planning.plan.style.planner.constraints?.includes('[预算=舒适优先]'))
  await page.getByRole('button',{name:'行程与地图',exact:true}).click();await page.locator('.wb-booking-records>summary').click()
  await page.getByText('原有机票',{exact:true}).waitFor()
  assert.equal(await page.evaluate(()=>window.__planning.formalWrites),0)
  await page.getByRole('button',{name:'AI 规划',exact:true}).click();await page.evaluate(()=>window.__setLocale('en-US'));await page.getByRole('button',{name:'Ask assistant',exact:true}).waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  assert.deepEqual(errors,[])
 } catch(error) {console.error('PAGE ERRORS',errors);console.error((await page.locator('body').innerText()).slice(0,2000));throw error} finally {await browser.close();await new Promise(resolve=>server.close(resolve));await rm(folder,{recursive:true,force:true})}
})

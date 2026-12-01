import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from '../../server/node_modules/esbuild/lib/main.js'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
const folder=await mkdtemp(join(tmpdir(),'cems-intrip-agent-')),output=join(folder,'agent.mjs')
await build({stdin:{contents:`export * from ${JSON.stringify(fileURLToPath(new URL('../src/utils/intripAgent.ts',import.meta.url)))};export {state} from 'test:state'`,resolveDir:process.cwd()},define:{'import.meta.env.VITE_API_URL':'"https://agent.test"'},bundle:true,platform:'node',format:'esm',outfile:output,plugins:[{name:'intrip-tools',setup(builder){
 const mocks={
 './sessionHeaders':`export const sessionHeaders=async()=>({Authorization:'Bearer isolated-fixture'});`,
 './travelSearch':`export async function searchDayTours(){return {kind:'day_tours',candidates:[]}}`,
 'test:state':`export const state={search:0,route:0,nearby:0};`,
 '@/utils/places':`import {state} from 'test:state';export async function searchPlace(){state.search++;return{source:'google',items:[{name:'图书馆',placeId:'real-place',lat:47.42,lon:9.37}]}};export async function searchNearby(){state.nearby++;return{source:'google',items:[]}};export async function fetchPoiDetail(){return null}`,
 '@/utils/geoLocation':`export const distanceMeters=()=>100;`,
 '@/utils/route':`import {state} from 'test:state';export async function planTripOptions(){state.route++;return[{id:'walk',label:'步行',distanceMeters:900,durationSeconds:600,costText:'',lines:[],summary:'',source:'google'}]}`,
 }
 builder.onResolve({filter:/.*/},args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:'mock'}:undefined)
 builder.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:mocks[args.path],loader:'js'}))
}}]})
const {runInTripAgent,state}=await import(pathToFileURL(output).href),oldFetch=globalThis.fetch
const context={destination:'圣加仑',date:'2026-10-17',dayIndex:1,here:{lat:47.41,lon:9.36},todayPlan:[],progress:{done:0,total:0}}
test('real client tool loop carries current position and history, queries Google tools, and only focuses a verified place',async()=>{
 const requests=[];Object.assign(state,{search:0,route:0,nearby:0})
 const responses=[{reply:'',actions:[],tool_calls:[{tool:'maps_search_place',args:{text:'图书馆'}}]},{reply:'',actions:[],tool_calls:[{tool:'maps_directions',args:{to:{name:'图书馆',lat:47.42,lon:9.37}}}]},{reply:'步行约十分钟。',tool_calls:[],actions:[{type:'focus_place',name:'图书馆',lat:47.42,lon:9.37},{type:'add_to_today',name:'假的地点',lat:0,lon:0}]}]
 globalThis.fetch=async(url,init)=>{requests.push(JSON.parse(init.body));return Response.json(responses.shift())}
 try{const result=await runInTripAgent('下一站怎么去？',context,[{role:'user',content:'我想去图书馆'}]);assert.equal(state.search,1);assert.equal(state.route,1);assert.deepEqual(requests[0].context.here,context.here);assert.equal(requests[0].history.length,1);assert.equal(requests[1].tool_results[0].data[0].placeId,'real-place');assert.equal(result.actions.length,1);assert.equal(result.actions[0].name,'图书馆');assert.equal(result.toolLog.length,2)}finally{globalThis.fetch=oldFetch}
})
test('without a supplied location, nearby queries cannot call Maps or invent a position',async()=>{
 let round=0;state.nearby=0;const requests=[]
 globalThis.fetch=async(url,init)=>{requests.push(JSON.parse(init.body));return Response.json(round++?{reply:'请先开启定位或选择参考点。',tool_calls:[],actions:[]}:{reply:'',actions:[],tool_calls:[{tool:'maps_nearby',args:{kind:'food'}}]})}
 try{const result=await runInTripAgent('附近吃什么？',{...context,here:null});assert.equal(state.nearby,0);assert.equal(requests[0].context.here,null);assert.equal(requests[1].tool_results[0].ok,false);assert.equal(result.toolLog[0].ok,false)}finally{globalThis.fetch=oldFetch}
})
test('stopping a request prevents later map tools and actions',async()=>{
 const stop=new AbortController();state.search=0
 globalThis.fetch=async()=>{stop.abort();return Response.json({reply:'',actions:[],tool_calls:[{tool:'maps_search_place',args:{text:'图书馆'}}]})}
 try{await assert.rejects(runInTripAgent('查地图',context,[],stop.signal),{name:'AbortError'});assert.equal(state.search,0)}finally{globalThis.fetch=oldFetch}
})
test('the final model round retains the place observation alongside route results',async()=>{
 const requests=[]
 const responses=[{reply:'',actions:[],tool_calls:[{tool:'maps_search_place',args:{text:'图书馆'}}]},{reply:'',actions:[],tool_calls:[{tool:'maps_directions',args:{to:{name:'图书馆',lat:47.42,lon:9.37}}}]},{reply:'步行约十分钟。',tool_calls:[],actions:[]}]
 globalThis.fetch=async(url,init)=>{requests.push(JSON.parse(init.body));return Response.json(responses.shift())}
 try{
  await runInTripAgent('图书馆怎么走？',context)
  assert.deepEqual(requests[2].tool_results.map(result=>result.tool),['maps_search_place','maps_directions'])
  assert.deepEqual(requests[2].tool_results[0].args,{text:'图书馆'})
  assert.equal(requests[2].tool_results[0].data[0].placeId,'real-place')
 }finally{globalThis.fetch=oldFetch}
})
test('repeated queries retain evidence without applying intermediate itinerary actions',async()=>{
 state.search=0;let rounds=0
 globalThis.fetch=async()=>{rounds++;return Response.json({reply:'正在查询',tool_calls:[{tool:'maps_search_place',args:{text:'图书馆'}}],actions:[{type:'add_to_today',name:'图书馆',lat:47.42,lon:9.37}]})}
 try{
  const result=await runInTripAgent('确认营业时间后加入今天',context)
  assert.equal(rounds,3);assert.equal(state.search,1);assert.deepEqual(result.actions,[]);assert.match(result.reply,/保留/)
 }finally{globalThis.fetch=oldFetch}
})
test('the live agent proposes grounded edits only on editable days and protects completed stops', async () => {
 const todayPlan = [
  { id: 21, name: '艺术史博物馆', status: 'pending', visited: false },
  { id: 22, name: '美景宫', status: 'pending', visited: false },
  { id: 23, name: '大教堂', status: 'visited', visited: true },
 ]
 const plan = { editable: true, startDate: '2026-10-16', endDate: '2026-10-19', localTime: '16:20' }
 const proposed = [
  { type: 'replace_stop', itemId: 21, name: '图书馆', lat: 47.42, lon: 9.37 },
  { type: 'make_next', itemId: 22 },
  { type: 'move_stop', itemId: 22, date: '2026-10-18' },
  { type: 'move_stop', itemId: 22, date: '2026-10-20' },
  { type: 'set_visit_status', itemId: 23, status: 'skipped' },
  { type: 'set_visit_status', itemId: 23, status: 'pending' },
  { type: 'make_next', itemId: 999 },
  { type: 'add_to_today', name: '虚构地点', lat: 47, lon: 9 },
 ]
 let received
 globalThis.fetch = async (_url, init) => {
  const request = JSON.parse(init.body)
  received = request.context
  return Response.json({ reply: '请核对调整。', tool_calls: request.tool_results.length ? [] : [{ tool: 'maps_search_place', args: { text: '图书馆' } }], actions: proposed })
 }
 try {
  const result = await runInTripAgent('调整今天的路线', { ...context, plan, todayPlan })
  assert.equal(received.plan.localTime, '16:20')
  assert.deepEqual(result.actions, [
   { ...proposed[0], placeId: 'real-place' }, proposed[1], proposed[2], proposed[5],
  ])
  const preview = await runInTripAgent('调整今天的路线', { ...context, plan: { ...plan, editable: false }, todayPlan })
  assert.deepEqual(preview.actions, [])
 } finally { globalThis.fetch = oldFetch }
})

test.after(async()=>{await rm(folder,{recursive:true,force:true})})

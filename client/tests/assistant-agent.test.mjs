import test from 'node:test'
import assert from 'node:assert/strict'
import { validateAction, validateTool, parseAssistantResult, mergePlanPatch, validDate } from '../../server/shared/assistant.ts'
import { runAssistantLoop } from '../src/utils/assistantLoop.ts'
import { renderAssistantMarkdown } from '../src/utils/markdown.ts'

test('changes are confined to the current trip and known fields, never another member or permission', () => {
  const action = {type:'update_my_info',proposalId:3,patch:{notes:'No early starts'}}
  assert.deepEqual(validateAction(action,3),action)
  for (const invalid of [
    {...action,proposalId:7}, {...action,patch:{user_id:'other'}}, {...action,patch:{role:'admin'}},
    {...action,patch:{}}, {...action,patch:{notes:'x'.repeat(501)}}, {...action,patch:{arrival_place:'x'.repeat(101)}},
    {...action,type:'delete'}, {...action,to:'https://outside.example'},
  ]) assert.throws(() => validateAction(invalid,3))
  assert.throws(() => validateAction(action))
  assert.throws(() => validateAction({type:'update_plan',proposalId:3,patch:{memberCount:0}},3))
  assert.throws(() => validateAction({type:'update_plan',proposalId:3,patch:{memberCount:100}},3))
})
test('invalid dates, external navigation and arbitrary selectors cannot be tools', () => {
  assert.equal(validDate('2026-02-30'),false)
  assert.equal(validDate('2028-02-29'),true)
  for (const call of [
    {tool:'navigate',args:{to:'//evil.example'}}, {tool:'show_trip_section',args:{tab:'plan',step:'unknown'}},
    {tool:'show_trip_section',args:{tab:'plan',selector:'body'}}, {tool:'get_current_trip',args:{proposal_id:7}},
  ]) assert.throws(() => validateTool(call))
  assert.equal(validateTool({tool:'show_trip_section',args:{tab:'plan',step:'meet'}}).args.step,'meet')
})
test('search_travel_info accepts a bounded query only; no trip, account or extra parameters ride along', () => {
  assert.equal(validateTool({tool:'search_travel_info',args:{query:'Kotor bus timetable'}}).args.query,'Kotor bus timetable')
  for (const invalid of [
    {tool:'search_travel_info',args:{}}, {tool:'search_travel_info',args:{query:'   '}}, {tool:'search_travel_info',args:{query:'x'.repeat(201)}},
    {tool:'search_travel_info',args:{query:'timetable',proposalId:7}}, {tool:'search_travel_info',args:{query:'timetable',num:10}},
  ]) assert.throws(() => validateTool(invalid))
})
test('search_library and get_my_trips take only their declared arguments', () => {
  assert.equal(validateTool({tool:'search_library',args:{query:'冰川'}}).args.query,'冰川')
  assert.equal(validateTool({tool:'search_library',args:{query:'湖','region':'瑞士'}}).args.region,'瑞士')
  for (const invalid of [
    {tool:'search_library',args:{}}, {tool:'search_library',args:{query:'  '}}, {tool:'search_library',args:{query:'x'.repeat(101)}},
    {tool:'search_library',args:{query:'ok',region:'x'.repeat(51)}}, {tool:'search_library',args:{query:'ok',proposalId:7}},
    {tool:'get_my_trips',args:{proposalId:7}},
  ]) assert.throws(() => validateTool(invalid))
  assert.deepEqual(validateTool({tool:'get_my_trips',args:{}}).args,{})
})
test('a partial planning edit preserves style, route, guide, lodging, recommendations and unknown future fields', () => {
  const before = {goals:'Old',style:{key:'relaxed',future:true,planner:{routeId:'route-1',areas:['Rome'],memberCount:3}},guide:{title:'Keep'},lodging:[{name:'Keep hotel'}],recommendation:{spots:['Keep']}}
  const snapshot = JSON.stringify(before)
  const after = mergePlanPatch(before,{goals:'New',constraints:'No driving'})
  assert.equal(after.goals,'New')
  assert.deepEqual(after.style,{key:'relaxed',future:true,planner:{routeId:'route-1',areas:['Rome'],memberCount:3,constraints:'No driving'}})
  for (const key of ['guide','lodging','recommendation']) assert.deepEqual(after[key],before[key])
  assert.equal(JSON.stringify(before),snapshot)
})
test('the model sees real tool observations on the next round, without executing writes from an intermediate round', async () => {
  const payload = {message:'Check this trip',pageContext:{route:'/trip/3',proposalId:3},history:[]}
  const observed = [], calls = []
  const result = await runAssistantLoop(payload, async p => {
    observed.push(structuredClone(p.tool_results))
    return observed.length === 1 ? {reply:'Reading',tool_calls:[{tool:'get_current_trip',args:{}}],actions:[{type:'update_plan',proposalId:3,patch:{goals:'Premature'}}]} : {reply:'Trip 3 has 5 days',tool_calls:[],actions:[]}
  }, async call => {calls.push(call.tool);return {proposalId:3,days:5}},new AbortController().signal)
  assert.equal(result.reply,'Trip 3 has 5 days')
  assert.deepEqual(calls,['get_current_trip'])
  assert.deepEqual(observed[1],[{tool:'get_current_trip',args:{},ok:true,data:{proposalId:3,days:5}}])
})
test('stopping during a read prevents the next tool and all subsequent model rounds', async () => {
  const controller = new AbortController(), calls = []
  await assert.rejects(runAssistantLoop({message:'Test',pageContext:{route:'/trip/3',proposalId:3},history:[]}, async () => ({reply:'',actions:[],tool_calls:[{tool:'get_current_trip',args:{}},{tool:'get_itinerary',args:{}}]}), async call => {calls.push(call.tool);controller.abort();return {}},controller.signal), {name:'AbortError'})
  assert.deepEqual(calls,['get_current_trip'])
})
test('repeated model requests return an honest partial answer and malformed changes do not pass', async () => {
  let turns = 0
  const result=await runAssistantLoop({message:'Test',pageContext:{route:'/trip/3',proposalId:3},history:[]},async () => {turns++;return {reply:'',actions:[],tool_calls:[{tool:'get_current_trip',args:{}}]}},async () => ({}),new AbortController().signal)
  assert.equal(turns,3);assert.match(result.reply,/已保留/);assert.deepEqual(result.actions,[])
  assert.throws(() => parseAssistantResult({reply:'Saved',actions:[{type:'update_plan',proposalId:99,patch:{goals:'X'}}],tool_calls:[]},3))
})
test('different queries to the same tool remain available with their arguments on the next round', async () => {
  const observed = []
  const calls = [
    {tool:'search_travel_info',args:{query:'Rome airport train'}},
    {tool:'search_travel_info',args:{query:'Rome airport bus'}},
  ]
  await runAssistantLoop({message:'Compare the train and bus',pageContext:{route:'/trip/3',proposalId:3},history:[]},async payload => {
    observed.push(structuredClone(payload.tool_results))
    return observed.length === 1 ? {reply:'Comparing',actions:[],tool_calls:calls} : {reply:'Comparison ready',actions:[],tool_calls:[]}
  },async call => ({query:call.args.query}),new AbortController().signal)
  assert.deepEqual(observed[1],calls.map(call => ({...call,ok:true,data:{query:call.args.query}})))
})
test('a repeated tool and argument combination reuses the verified observations', async () => {
  const observed = []
  const train = {tool:'search_travel_info',args:{query:'train'}}, bus = {tool:'search_travel_info',args:{query:'bus'}}
  let version = 0
  await runAssistantLoop({message:'Compare options',pageContext:{route:'/trip/3',proposalId:3},history:[]},async payload => {
    observed.push(structuredClone(payload.tool_results))
    return {reply:'Ready',actions:[],tool_calls:observed.length === 1 ? [train,bus] : observed.length === 2 ? [train] : []}
  },async call => ({query:call.args.query,version:++version}),new AbortController().signal)
  assert.deepEqual(observed[2],[{...train,ok:true,data:{query:'train',version:1}},{...bus,ok:true,data:{query:'bus',version:2}}]);assert.equal(version,2)
})
test('model replies cannot execute HTML or leak private tool data through an automatic image load',()=>{
  const html=renderAssistantMarkdown('<script>alert(1)</script>\n![preview](https://outside.example/track?private=trip-data)')
  assert.ok(!html.includes('<script>'));assert.ok(!html.includes('<img'))
  assert.ok(renderAssistantMarkdown('[view](https://example.com)').includes('noopener noreferrer'))
})


test('a recommendation-only research turn cannot create a trip or write planning fields',()=>{
 const context={route:'/semester',semesterId:'12345678-1234-4234-8234-123456789abc',recommendationOnly:true}
 assert.throws(()=>parseAssistantResult({reply:'Saved',actions:[{type:'update_plan',proposalId:3,patch:{goals:'Unasked'}}],tool_calls:[]},context),/只提供推荐/)
 assert.throws(()=>parseAssistantResult({reply:'Created',actions:[],tool_calls:[],planning:{kind:'create',patch:{destination:'swiss'}}},context),/只提供推荐/)
 assert.equal(parseAssistantResult({reply:'Here is a recommendation',actions:[],tool_calls:[]},context).reply,'Here is a recommendation')
})

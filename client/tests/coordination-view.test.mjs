import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../server/node_modules/esbuild/lib/main.js'
import { parse, compileScript } from '../node_modules/@vue/compiler-sfc/dist/compiler-sfc.cjs.js'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { newTrip } from '../../server/shared/travel.ts'
import { tallyDecision } from '../../server/shared/coordination.ts'

const root=fileURLToPath(new URL('..',import.meta.url)),folder=await mkdtemp(join(tmpdir(),'cems-team-views-')),output=join(folder,'views.mjs')
const mocks={
  'test:state':`import {reactive} from 'vue';export const state={auth:reactive({uid:'captain',nickname:'Captain A'}),route:reactive({params:{id:'trip-a'},query:{}}),context:null,trip:null,discovery:null,readContext:null,command:null,discoveryCommand:null,commands:[],saves:[],requests:[],plan:null};`,
  'element-plus':`import {h} from 'vue';export const ElDialog={props:['modelValue','title'],render(){return this.modelValue?h('section',{role:'dialog'},[h('h2',this.title),...(this.$slots.default?.()||[]),...(this.$slots.footer?.()||[])]):null}},ElMessage={success(){},error(){},warning(){}},ElMessageBox={confirm:async()=>'confirm'};`,
  'vue-router':`import {state} from 'test:state';export const useRoute=()=>state.route,useRouter=()=>({push:async()=>{},replace:async()=>{}});`,
  '@/stores/auth':`import {state} from 'test:state';export const useAuthStore=()=>state.auth;`,
  '@/utils/markdown':`export const renderAssistantMarkdown=value=>value;`,
  '@/team/service':`import {state} from 'test:state';export const context=async id=>state.readContext?state.readContext(id):structuredClone(state.context);export async function command(id,version,name,payload){payload=JSON.parse(JSON.stringify(payload));state.commands.push({id,version,name,payload});return state.command(id,version,name,payload)};export const availability=async()=>[];export const loadTravelHistory=async()=>state.travelHistory||{questionnaire:null,history:[],planned:[]};export async function requestReport(id,version,signal){state.requests.push({kind:'report',id,version});if(state.reportRequest)await state.reportRequest(signal);state.context.report='An initial report based on both members.';state.context.reportStale=false};export async function requestPlan(id,version){state.requests.push({kind:'plan',id,version});state.trip.data.candidate=structuredClone(state.plan);state.trip.data.candidateReason='Weather evidence was considered.';state.trip.version++};export const discovery=async()=>state.discovery(),discoveryCommand=async(name,payload)=>state.discoveryCommand(name,payload);export const home=async()=>state.teamHome||({groups:[],trips:[],errors:[]}),createCoordinatedTrip=async()=>({id:'new'});export const teamError=cause=>cause instanceof Error?cause.message:String(cause);`,
  '@/travel/service':`import {state} from 'test:state';export const listTrips=async()=>{state.listTripsCount=(state.listTripsCount||0)+1;return structuredClone(state.homeTrips||[])},getIdentity=async()=>({uid:state.auth.uid,google:true,reviewer:false}),deleteTrip=async trip=>{state.deletedTrips=[...(state.deletedTrips||[]),trip.key]};export const getTrip=async()=>{state.tripReadCount=(state.tripReadCount||0)+1;return structuredClone(state.trip)},canEditTrip=async()=>true,rpc=async()=>({code:'test-invite'});export async function saveTrip(data,record){state.saves.push({data:JSON.parse(JSON.stringify(data)),record:JSON.parse(JSON.stringify(record))});state.trip={...record,version:record.version+1,data:JSON.parse(JSON.stringify(data))};state.context.formalReady=true;state.context.canDepart=true;return structuredClone(state.trip)}`,
  '@/travel/overview':`export const tripStage=trip=>trip.endDate<'2026-10-28'?'past':'upcoming';import {state} from 'test:state';import {listTrips} from '@/travel/service';export async function loadTravelOverview(uid){if(state.overviewRead)return state.overviewRead(uid);const trips=await listTrips();return {groups:state.overviewGroups||[],errors:[],trips:[...trips.map(trip=>({key:'workspace:'+trip.id,id:trip.id,source:'workspace',groupId:trip.group_id,title:trip.data.title,startDate:trip.data.startDate,endDate:trip.data.endDate,timeZone:trip.data.timeZone,itemCount:trip.data.itinerary.length,travelerCount:trip.data.travelerCount,status:'planning',participation:trip.owner_id===uid?'organizer':'member',cover:'/brand/swiss.jpg',href:'/travel/'+trip.id,coordinationHref:'/travel/'+trip.id+'/coordinate'})),...(state.proposalTrips||[])]}};`,
  '@/utils/tripCover':`export const resolveTripCover=async names=>({url:'https://upload.wikimedia.org/wikipedia/commons/a/ab/test.jpg',page:'https://en.wikipedia.org/wiki/'+encodeURIComponent(names[0]),title:names[0],srcset:''});`,
  '@/components/common/TravelIcon.vue':`export default {render(){return null}}`,
  // The getting-started checklist loads semesters and connected apps itself; these view tests do not cover it.
  '@/onboarding/StartChecklist.vue':`export default {render(){return null}}`,
  // The pass reminder strip reads the wallet database itself; covered by pass-offers and transport-passes tests.
  '@/profile/PassWallet.vue':`export default {render(){return null}}`,
}
await build({stdin:{contents:`export {default as TravelHome} from '@/views/TravelHomeView.vue';export {default as CoordinationHome} from '@/views/CoordinationHomeView.vue';export {default as Coordination} from '@/views/CoordinationView.vue';export {default as Encounters} from '@/views/EncountersView.vue';export {state} from 'test:state';export {createRenderer,nextTick,h} from 'vue';export {setLocale} from '@/i18n';`,resolveDir:root,sourcefile:'team-view-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',outfile:output,plugins:[{name:'team-view-test',setup(builder){
  builder.onResolve({filter:/.*/},args=>{
    if(args.path==='./service'&&args.importer.includes('/team/'))return {path:'@/team/service',namespace:'mock'}
    if(Object.hasOwn(mocks,args.path))return {path:args.path,namespace:'mock'}
    if(args.path==='vue')return {path:join(root,'node_modules/vue/dist/vue.runtime.esm-bundler.js')}
    if(args.path.endsWith('.css'))return {path:args.path,namespace:'empty'}
    if(args.path==='@/i18n')return {path:join(root,'src/i18n/index.ts')}
    if(args.path.startsWith('@/'))return {path:resolve(root,'src',args.path.slice(2)+(args.path.endsWith('.vue')?'':'.ts'))}
  })
  builder.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:mocks[args.path],loader:'js'}))
  builder.onLoad({filter:/.*/,namespace:'empty'},()=>({contents:'',loader:'js'}))
  builder.onLoad({filter:/\.vue$/},async args=>{const {descriptor}=parse(await readFile(args.path,'utf8'));return {contents:compileScript(descriptor,{id:'coordination-view-test',inlineTemplate:true}).content,loader:'ts',resolveDir:dirname(args.path)}})
}}]})
const {TravelHome,CoordinationHome,Coordination,Encounters,state,createRenderer,nextTick,h,setLocale}=await import(pathToFileURL(output).href)
globalThis.Document=class Document{};globalThis.ShadowRoot=class ShadowRoot{}
globalThis.document={activeElement:null,documentElement:{lang:'en-US'}}
const cardStorage=new Map();globalThis.window={location:{href:'http://localhost/#/coordination'},localStorage:{setItem(key,value){cardStorage.set(key,value)},getItem(key){return cardStorage.get(key)||null}}}
setLocale('en-US')
function node(type,text=''){return {type,text,props:{},children:[],parent:null,style:{},getRootNode(){return document},addEventListener(){},removeEventListener(){},setAttribute(){},removeAttribute(){},get tagName(){return type.toUpperCase()},get options(){return this.children.filter(child=>child.type==='option')}}}
const renderer=createRenderer({createElement:type=>node(type),createText:text=>node('#text',text),createComment:()=>node('#comment'),setText:(item,text)=>{item.text=text},setElementText:(item,text)=>{item.text=text;item.children=[]},parentNode:item=>item.parent,nextSibling:item=>item.parent?.children[item.parent.children.indexOf(item)+1]||null,insert(item,parent,anchor){if(item.parent)item.parent.children.splice(item.parent.children.indexOf(item),1);item.parent=parent;const index=anchor?parent.children.indexOf(anchor):-1;if(index<0)parent.children.push(item);else parent.children.splice(index,0,item)},remove(item){if(item.parent)item.parent.children.splice(item.parent.children.indexOf(item),1)},patchProp(item,key,old,value){item.props[key]=value}})
const text=item=>item.text+(item.props.innerHTML||'')+item.children.map(text).join(''),all=(item,match)=>[...(match(item)?[item]:[]),...item.children.flatMap(child=>all(child,match))]
const find=(host,match)=>{const item=all(host,match)[0];assert.ok(item,'expected rendered control');return item}
const tripTitles=(host,title)=>all(host,n=>n.type==='strong'&&n.parent?.props.class==='row-text'&&text(n)===title)
const click=(host,label)=>find(host,item=>item.type==='button'&&text(item)===label).props.onClick({stopPropagation(){},preventDefault(){}})
const clickId=(host,id)=>find(host,item=>item.type==='button'&&item.props['data-testid']===id).props.onClick()
function field(host,label,value){const group=find(host,item=>item.type==='label'&&text(item).startsWith(label));const input=find(group,item=>['input','textarea','select'].includes(item.type));assert.ok(input.props['onUpdate:modelValue'],label+' must be a bound input');input.props['onUpdate:modelValue'](value)}
function submit(host,contains){return find(host,item=>item.type==='form'&&text(item).includes(contains)).props.onSubmit({preventDefault(){},stopPropagation(){}})}
async function flush(){for(let n=0;n<18;n++){await Promise.resolve();await nextTick()}}
function mount(component){const host=node('root'),app=renderer.createApp(component);app.component('RouterLink',{inheritAttrs:false,props:['to'],render(){return h('a',{...this.$attrs,href:typeof this.to==='string'?this.to:this.to?.path},this.$slots.default?.())}});app.mount(host);return {app,host}}
const questionnaire=()=>({pace:'balanced',budgetPerPerson:null,currency:'CHF',earliestStart:'09:00',latestEnd:'19:00',diet:[],interests:['lakes'],hardConstraints:[],note:''})
function fixture(){
  const person=(uid,name,participation)=>({uid,displayName:name,avatarUrl:'',role:uid==='captain'?'captain':'viewer',participation,questionnaire:questionnaire(),history:[],availability:{from:'2026-11-06T00:00:00Z',to:'2026-11-09T00:00:00Z',timeZone:'Europe/Zurich',confirmed:true}})
  return {tripId:'trip-a',version:1,captainUid:'captain',groupId:null,viewerUid:'captain',participants:[person('captain','Captain A','interested'),person('peer','Traveler A','confirmed')],wishes:[{id:'old-town',uid:'peer',cityName:'Lucerne',countryCode:'CH',placeName:'Old town',rank:1,must:false,note:'',source:'manual'}],options:[],ballots:[],decision:{status:'collecting',deadline:null,optionId:null,tiedOptionIds:[],tally:[],reason:''},departure:'planning',confirmedCount:1,minimumParticipants:2,canDepart:false,formalReady:false,joinRequests:[],report:'',reportUpdatedAt:null,reportStale:false}
}
function startCoordination(){
  setLocale('en-US');state.auth.uid='captain';state.auth.nickname='Captain A';state.route.params.id='trip-a';state.context=fixture();state.trip={id:'trip-a',owner_id:'captain',group_id:null,version:1,created_at:'',updated_at:'',data:{...newTrip('swiss','2026-11-06','2026-11-08'),title:'Our Lucerne weekend'}};state.commands=[];state.saves=[];state.requests=[];state.readContext=null;state.reportRequest=null
  state.plan=[{id:'item-1',placeId:null,name:'Old town',date:'2026-11-06',start:'10:00',durationMinutes:60,latitude:null,longitude:null,locked:false,note:'',reason:'An outdoor-friendly period.',source:{name:'Demonstration input',url:'',kind:'traveler',checkedAt:'2026-10-23'},transport:{mode:'Unverified',minutes:null,basis:'Check transport before travel.',checkedAt:'2026-10-23'}}]
  state.command=async(id,version,name,payload)=>{
    assert.equal(version,state.context.version,'commands must use the coordination version')
    const ctx=state.context,me=ctx.participants.find(p=>p.uid===state.auth.uid)
    if(name==='save_questionnaire'){me.questionnaire=structuredClone(payload.questionnaire);ctx.report=''}
    if(name==='save_availability')me.availability=structuredClone(payload.availability)
    if(name==='save_history')me.history=structuredClone(payload.history)
    if(name==='save_wish')ctx.wishes.push({...structuredClone(payload.wish),uid:state.auth.uid})
    if(name==='save_option')ctx.options.push(structuredClone(payload.option))
    if(name==='confirm_participation'){me.participation=payload.confirmed?'confirmed':'withdrawn';ctx.confirmedCount=ctx.participants.filter(p=>p.participation==='confirmed').length}
    if(name==='open_vote'){ctx.decision.status='voting';ctx.decision.deadline=payload.deadline;ctx.ballots=[{uid:'peer',optionId:ctx.options[1].id}]}
    if(name==='cast_vote')ctx.ballots.push({uid:state.auth.uid,optionId:payload.optionId})
    if(name==='close_vote')Object.assign(ctx.decision,tallyDecision(ctx.options,ctx.participants,ctx.ballots))
    if(name==='resolve_tie')Object.assign(ctx.decision,{status:'decided',optionId:payload.optionId,reason:payload.reason})
    if(name==='depart')ctx.departure='departed'
    ctx.version++;return structuredClone(ctx)
  }
  return mount(Coordination)
}

test('home cards label group trips without presenting estimated travelers as confirmations and retain private trip counts',async()=>{
  const record=(id,title,groupId,count)=>({id,owner_id:'captain',group_id:groupId,version:1,created_at:'',updated_at:'',data:{...newTrip('swiss','2026-11-06','2026-11-08'),title,travelerCount:count}})
  state.homeTrips=[record('group-trip','Team weekend',42,1),record('private-trip','My own plan',null,4)];state.listTripsCount=0
  setLocale('en-US');const {app,host}=mount(TravelHome)
  const meta=title=>text(find(find(host,item=>item.type==='article'&&tripTitles(item,title).length),item=>item.type==='small')).replace(/\s+/g,' ')
  try{
    await flush();assert.ok(meta('Team weekend').includes('Team trip'));assert.ok(!meta('Team weekend').includes('traveler'));assert.ok(meta('My own plan').includes('Personal trip'));assert.ok(!meta('My own plan').includes('traveler'))
    setLocale('zh-CN');await flush();assert.ok(meta('Team weekend').includes('团队旅行'));assert.ok(!meta('Team weekend').includes('1 人'));assert.ok(meta('My own plan').includes('个人旅行'));assert.ok(!meta('My own plan').includes('4 人'))
    assert.equal(state.listTripsCount,1);assert.equal(state.homeTrips[0].data.travelerCount,1)
  }finally{app.unmount();setLocale('en-US');state.homeTrips=null}
})

test('My trips includes plans from every group and keeps group filters tied to the actual workspace',async()=>{
  state.homeTrips=[];state.overviewGroups=[{id:7,group_name:'Europe team'},{id:8,group_name:'Nordic team'}];
  state.proposalTrips=[{key:'proposal:11',id:11,source:'proposal',groupId:7,title:'Iceland',startDate:'2099-11-05',endDate:'2099-11-09',timeZone:'Atlantic/Reykjavik',itemCount:6,status:'pending',participation:'organizer',href:'/group/7/trip/11?tab=plan',coordinationHref:'/group/7/trip/11?tab=plan'},
    {key:'proposal:12',id:12,source:'proposal',groupId:8,title:'Norway',startDate:'2099-11-12',endDate:'2099-11-16',timeZone:'Europe/Oslo',itemCount:4,status:'pending',participation:'pending',href:'/group/8/trip/12?tab=plan',coordinationHref:'/group/8/trip/12?tab=plan'}];
  const {app,host}=mount(TravelHome);try{await flush();assert.ok(text(host).includes('Iceland'));assert.ok(text(host).includes('Norway'));assert.ok(text(host).includes('Europe team'));assert.ok(text(host).includes('Nordic team'));
    field(host,'Filter by group',8);await flush();assert.equal(tripTitles(host,'Norway').length,1);assert.equal(tripTitles(host,'Iceland').length,0);
    const links=all(host,item=>item.type==='a');assert.ok(links.some(item=>item.props.href==='/group/8/trip/12?tab=plan'));
  }finally{app.unmount();state.homeTrips=null;state.overviewGroups=null;state.proposalTrips=null}
})

test('Team coordination displays existing groups even when no new workspace trips exist',async()=>{
  state.teamHome={groups:[{id:7,group_name:'Europe team',owner_id:'captain',memberCount:5},{id:8,group_name:'Nordic team',owner_id:'other',memberCount:3}],trips:[],errors:[]};
  const {app,host}=mount(CoordinationHome);try{await flush();assert.ok(text(host).includes('Europe team'));assert.ok(text(host).includes('Nordic team'));assert.ok(text(host).includes('5 members'));const links=all(host,item=>item.type==='a');assert.ok(links.some(item=>item.props.href==='/group/7'));assert.ok(links.some(item=>item.props.href==='/group/8'))}finally{app.unmount();state.teamHome=null}
})

const homeTrip=(id,groupId)=>({key:'workspace:'+id,id,source:'workspace',groupId,title:id,startDate:'2099-11-06',endDate:'2099-11-08',timeZone:'Europe/Zurich',itemCount:0,status:'planning',participation:'member',href:'/travel/'+id,coordinationHref:'/travel/'+id+'/coordinate'})
test('a delayed My trips response cannot replace the next account and the group filter resets',async()=>{
  let release;state.auth.uid='captain';state.overviewRead=uid=>uid==='captain'?new Promise(resolve=>{release=resolve}):Promise.resolve({groups:[{id:99,group_name:'Second account group'}],trips:[homeTrip('second-trip',99)],errors:[]});
  const {app,host}=mount(TravelHome);try{await flush();state.auth.uid='second';await flush();assert.ok(text(host).includes('Second account group'));release({groups:[{id:7,group_name:'Previous private group'}],trips:[homeTrip('previous-trip',7)],errors:[]});await flush();assert.ok(!text(host).includes('Previous private group'));assert.ok(text(host).includes('Second account group'))}finally{app.unmount();state.overviewRead=null;state.auth.uid='captain'}
})

test('a member can only hide a trip card; hiding survives remount and the card can be shown again',async()=>{
  cardStorage.clear();state.homeTrips=[{id:'card-trip',owner_id:'peer',group_id:7,data:{...newTrip('swiss','2099-11-06','2099-11-08'),title:'Card journey'}}];let mounted=mount(TravelHome)
  try{await flush();const menu=()=>find(mounted.host,n=>n.type==='button'&&n.props['aria-label']==='Trip options: Card journey').props.onClick({stopPropagation(){}});menu();await flush();assert.ok(text(mounted.host).includes('Choose cover'));assert.ok(!text(mounted.host).includes('Delete trip'));click(mounted.host,'Hide from my list');await flush();assert.equal(tripTitles(mounted.host,'Card journey').length,0);assert.ok(text(mounted.host).includes('Undo'));assert.equal(state.homeTrips.length,1);assert.equal(state.homeTrips[0].group_id,7)
    mounted.app.unmount();mounted=mount(TravelHome);await flush();assert.equal(tripTitles(mounted.host,'Card journey').length,0);click(mounted.host,'1 hidden trip · View');await flush();click(mounted.host,'Show again');await flush();assert.equal(tripTitles(mounted.host,'Card journey').length,1)
  }finally{mounted.app.unmount();cardStorage.clear();state.homeTrips=null}
})

test('the trip creator can permanently delete a trip from its card after confirming',async()=>{
  cardStorage.clear();state.deletedTrips=[];state.homeTrips=[{id:'own-trip',owner_id:state.auth.uid,group_id:null,data:{...newTrip('swiss','2099-11-06','2099-11-08'),title:'Own journey'}}];const mounted=mount(TravelHome)
  try{await flush();find(mounted.host,n=>n.type==='button'&&n.props['aria-label']==='Trip options: Own journey').props.onClick({stopPropagation(){}});await flush();assert.ok(!text(mounted.host).includes('Hide from my list'));click(mounted.host,'Delete trip');await flush();await flush()
    assert.deepEqual(state.deletedTrips,['workspace:own-trip']);assert.equal(tripTitles(mounted.host,'Own journey').length,0);assert.ok(text(mounted.host).includes('Trip deleted: Own journey'))
  }finally{mounted.app.unmount()}
})

test('choosing a cover persists only after apply and keeps both card links pointing to the trip',async()=>{
  cardStorage.clear();state.homeTrips=[{id:'cover-trip',owner_id:'captain',group_id:null,data:{...newTrip('swiss','2099-11-06','2099-11-08'),title:'Cover journey'}}];const {app,host}=mount(TravelHome)
  try{await flush();find(host,n=>n.type==='button'&&n.props['aria-label']==='Trip options: Cover journey').props.onClick({stopPropagation(){}});await flush();await click(host,'Choose cover');await flush();assert.ok(text(host).includes('Automatic cover'));assert.equal(cardStorage.size,0);const photo=find(host,n=>n.type==='button'&&Object.hasOwn(n.props,'aria-pressed')&&text(n)==='Cover journey');photo.props.onClick();await flush();click(host,'Use this cover');await flush();const saved=JSON.parse(cardStorage.get('cems:trip-cards:v1:captain'));assert.equal(saved['workspace:cover-trip'].cover.title,'Cover journey');const cardLinks=all(find(host,n=>n.type==='article'),n=>n.type==='a');assert.ok(cardLinks.length>=1);assert.ok(cardLinks.every(n=>n.props.href==='/travel/cover-trip'));assert.equal(state.homeTrips[0].data.title,'Cover journey')
  }finally{app.unmount();cardStorage.clear();state.homeTrips=null}
})

test('the actual coordination views complete inputs, overlap, tied voting, candidate preview and explicit confirmation in English',async()=>{
  const realNow=Date.now,realInterval=globalThis.setInterval,realClear=globalThis.clearInterval,intervals=new Map();let clock=Date.parse('2026-10-23T10:00:00Z'),handle=0
  Date.now=()=>clock;globalThis.setInterval=callback=>{intervals.set(++handle,callback);return handle};globalThis.clearInterval=id=>intervals.delete(id)
  const {app,host}=startCoordination()
  try{
    await flush();assert.ok(text(host).includes('Our Lucerne weekend'));assert.ok(text(host).includes('Captain A'))
    click(host,'My inputs');await flush();field(host,'Stamina, routine and anything else','Prefer a short walk after lunch.');setLocale('zh-CN');await flush();assert.ok(text(host).includes('体力、作息与其他想法'));const noteField=find(find(host,item=>item.type==='label'&&text(item).startsWith('体力、作息与其他想法')),item=>item.type==='textarea');assert.equal(noteField.value,'Prefer a short walk after lunch.');setLocale('en-US');await flush();await submit(host,'Save my questionnaire');await flush();assert.equal(state.commands.at(-1).name,'save_questionnaire');assert.equal(state.context.participants[0].questionnaire.note,'Prefer a short walk after lunch.')
    click(host,'Wishes & overlap');await flush();field(host,'City','Lucerne');field(host,'Country','CH');field(host,'Place name','Old town');await submit(host,'Add another European stop');await flush();assert.ok(text(host).includes('2 / 2'));assert.ok(text(host).includes('Captain A · #1'))
    click(host,'Overview & report');await flush();await clickId(host,'confirm-participation');await flush();assert.equal(state.context.confirmedCount,2)
    await clickId(host,'generate-report');await flush();assert.ok(text(host).includes('An initial report based on both members.'))
    click(host,'Decision & plan');await flush();field(host,'Option title','Lake and city');await submit(host,'Build an option');await flush();field(host,'Option title','Museum and lake');await submit(host,'Build an option');await flush();assert.equal(state.context.options.length,2)
    field(host,'Set the voting deadline','2026-10-23T13:00');await submit(host,'Set the voting deadline');await flush();assert.equal(state.context.decision.status,'voting')
    const voteButtons=all(host,item=>item.type==='button'&&text(item)==='Vote for this option');assert.equal(voteButtons.length,2);await voteButtons[0].props.onClick();await flush()
    clock=Date.parse('2026-10-24T10:00:00Z');for(const callback of intervals.values())callback();await flush();await click(host,'Close and count votes');await flush();assert.equal(state.context.decision.status,'tied')
    field(host,'Captain’s tie-break',state.context.options[0].id);field(host,'Explain the trade-off','Keeps the shared stops and the return window.');await submit(host,'Captain’s tie-break');await flush();assert.equal(state.context.decision.status,'decided')
    await clickId(host,'generate-plan');await flush();assert.equal(state.trip.data.itinerary.length,0);assert.ok(text(host).includes('This is a candidate. The official itinerary has not changed.'));assert.ok(text(host).includes('Check transport before travel.'))
    await clickId(host,'apply-plan');await flush();assert.equal(state.saves.length,1);assert.equal(state.trip.data.itinerary.length,1);assert.equal(state.trip.data.candidate,null)
    await clickId(host,'depart');await flush();assert.equal(state.context.departure,'departed');assert.ok(text(host).includes('Departed'))
  }finally{app.unmount();setLocale('en-US');Date.now=realNow;globalThis.setInterval=realInterval;globalThis.clearInterval=realClear}
})

test('a previous trip or account response cannot replace the active coordination page',async()=>{
  const {app,host}=startCoordination();let release;const pending=new Promise(resolve=>{release=resolve})
  try{
    await flush();state.readContext=id=>id==='trip-b'?pending:Promise.resolve(structuredClone({...state.context,tripId:id,viewerUid:state.auth.uid}))
    state.route.params.id='trip-b';await flush();state.auth.uid='new-account';state.trip={...state.trip,id:'trip-c',data:{...state.trip.data,title:'New account trip'}};state.route.params.id='trip-c';await flush();assert.ok(text(host).includes('New account trip'))
    release({...fixture(),tripId:'trip-b'});await flush();assert.ok(text(host).includes('New account trip'));assert.ok(!text(host).includes('Our Lucerne weekend'))
  }finally{app.unmount()}
})

test('changing language clears an acknowledged notice while preserving the input draft and decision',async()=>{
  const {app,host}=startCoordination()
  try{
    await flush();click(host,'My inputs');await flush();field(host,'Stamina, routine and anything else','Keep this unsaved personal draft.')
    await submit(host,'Confirm this availability');await flush()
    assert.ok(text(host).includes('This update has been saved.'))
    const decision=structuredClone(state.context.decision),commands=state.commands.length
    setLocale('zh-CN');await flush()
    assert.ok(!text(host).includes('This update has been saved.'))
    assert.equal(all(host,item=>item.type==='p'&&item.props.class==='team-notice').length,0)
    const draft=find(find(host,item=>item.type==='label'&&text(item).startsWith('体力、作息与其他想法')),item=>item.type==='textarea')
    assert.equal(draft.value,'Keep this unsaved personal draft.')
    assert.deepEqual(state.context.decision,decision);assert.equal(state.commands.length,commands)
  }finally{app.unmount();setLocale('en-US')}
})

test('changing language during report generation keeps the request alive and accepts its result',async()=>{
  const {app,host}=startCoordination();let release,requestSignal
  state.reportRequest=signal=>{requestSignal=signal;return new Promise(resolve=>{release=resolve})}
  try{
    await flush();await clickId(host,'generate-report');await flush()
    const decision=structuredClone(state.context.decision)
    assert.equal(find(host,item=>item.props['data-testid']==='generate-report').props['aria-busy'],'true')
    setLocale('zh-CN');await flush()
    assert.equal(requestSignal.aborted,false)
    assert.equal(find(host,item=>item.props['data-testid']==='generate-report').props['aria-busy'],'true')
    assert.ok(text(host).includes('正在处理，请稍候…'))
    release();await flush()
    assert.equal(state.requests.length,1);assert.equal(state.context.report,'An initial report based on both members.')
    assert.ok(text(host).includes('初步报告已更新。请核对建议依据。'))
    assert.equal(find(host,item=>item.props['data-testid']==='generate-report').props['aria-busy'],'false')
    assert.deepEqual(state.context.decision,decision)
  }finally{release?.();app.unmount();setLocale('en-US');state.reportRequest=null}
})

test('importing earlier context preserves current answers and keeps a past plan unconfirmed until reviewed',async()=>{
  const {app,host}=startCoordination()
  state.travelHistory={questionnaire:{...questionnaire(),note:'An older preference'},history:[],planned:[{tripId:'old-paris',title:'A saved Paris plan',endDate:'2026-09-20',places:['Saved-only Paris stop']}]}
  try{
    await flush();click(host,'My inputs');await flush();field(host,'Stamina, routine and anything else','My current answer takes priority.');await clickId(host,'import-history');await flush()
    assert.ok(text(host).includes('Past plan — not confirmed visited: A saved Paris plan'));assert.ok(text(host).includes('Planned or saved only — not counted as visited'))
    const candidate=find(host,item=>item.type==='label'&&text(item).includes('Saved-only Paris stop'))
    const checkbox=find(candidate,item=>item.type==='input'&&item.props.type==='checkbox');checkbox.props['onUpdate:modelValue']([checkbox.props.value]);await flush();await click(host,'Add selected entries for review');await flush()
    field(host,'City','Paris');await submit(host,'Save travel context');await flush();const imported=state.commands.at(-1).payload.history[0];assert.equal(imported.placeName,'Saved-only Paris stop');assert.equal(imported.confirmedVisited,false)
    await submit(host,'Save my questionnaire');await flush();assert.equal(state.context.participants[0].questionnaire.note,'My current answer takes priority.')
  }finally{app.unmount();state.travelHistory=null}
})

test('catalog choices use a per-member UUID while overlap uses the stable place identity across languages',async()=>{
  const {app,host}=startCoordination()
  try{
    await flush();click(host,'Wishes & overlap');await flush();await click(host,'Add to my list');await flush()
    const wish=state.commands.at(-1).payload.wish;assert.match(wish.id,/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);assert.equal(wish.source,'catalog');assert.ok(wish.catalogId);assert.notEqual(wish.id,wish.catalogId)
    state.context.wishes.push({...wish,id:crypto.randomUUID(),uid:'peer',placeName:'同一个地点的中文名称',cityName:'中文城市名'})
    await click(host,'Reload');await flush();assert.ok(all(host,item=>item.type==='tr').some(row=>text(row).includes('2 / 2')))
  }finally{app.unmount()}
})

test('a pending applicant sees only their application and does not fetch the private trip',async()=>{
  const {app,host}=startCoordination()
  try{
    await flush();const reads=state.tripReadCount
    state.context={...fixture(),viewerUid:'applicant',participants:[],wishes:[],options:[],ballots:[],report:'',joinRequests:[{uid:'applicant',displayName:'Applicant',note:'May I join?',status:'pending',requestedAt:'2026-10-23T10:00:00Z'}]}
    state.auth.uid='applicant';await flush()
    assert.equal(state.tripReadCount,reads);assert.ok(text(host).includes('Waiting for the captain'));assert.ok(!text(host).includes('Our Lucerne weekend'));assert.ok(!text(host).includes('Captain A'))
  }finally{app.unmount()}
})

test('unknown timetable coverage stays explicit while the member can personally confirm participation',async()=>{
  const {app,host}=startCoordination()
  try{
    await flush();state.context.participants[0].availability=null;await click(host,'Reload');await flush()
    assert.ok(text(host).includes('Your timetable coverage is unknown and is not marked as verified free.'))
    const button=find(host,item=>item.props['data-testid']==='confirm-participation');assert.notEqual(button.props.disabled,true)
    await button.props.onClick();await flush();assert.equal(state.context.participants[0].participation,'confirmed');assert.equal(state.context.participants[0].availability,null);assert.ok(text(host).includes('not marked as verified free'))
  }finally{app.unmount()}
})

test('the actual encounter screen reveals contacts only after mutual acceptance and removes them after cancellation',async()=>{
  state.auth.uid='captain';state.auth.nickname='Captain A'
  const windows=[{id:'window-a',uid:'captain',displayName:'Captain A',avatarUrl:'',cityName:'Lucerne',countryCode:'CH',startAt:'2026-11-07T14:00:00Z',endAt:'2026-11-07T16:00:00Z',timeZone:'Europe/Zurich',active:true,version:1,details:{itinerary:'At the station',contact:'captain-contact'}},{id:'window-b',uid:'peer',displayName:'Traveler B',avatarUrl:'',cityName:'Lucerne',countryCode:'CH',startAt:'2026-11-07T15:00:00Z',endAt:'2026-11-07T17:00:00Z',timeZone:'Europe/Zurich',active:true,version:1,details:{itinerary:'Near the old town',contact:'peer-private-contact'}}],encounters=[]
  const visible=window=>{const result=structuredClone(window);if(window.uid!==state.auth.uid)delete result.details;return result}
  state.discovery=()=>({viewerUid:state.auth.uid,windows:windows.map(visible),encounters:encounters.map(encounter=>({...encounter,from:visible(windows[0]),to:visible(windows[1]),...(encounter.status==='accepted'?{details:{from:windows[0].details,to:windows[1].details}}:{})}))})
  state.discoveryCommand=async(name,payload)=>{if(name==='request_encounter')encounters.push({id:'meeting',fromWindowId:payload.fromWindowId,toWindowId:payload.toWindowId,requesterUid:state.auth.uid,status:'pending',message:payload.message,activity:payload.activity,overlapStart:'2026-11-07T15:00:00Z',overlapEnd:'2026-11-07T16:00:00Z'});if(name==='respond_encounter')encounters[0].status=payload.response==='accept'?'accepted':payload.response==='cancel'?'cancelled':'declined';return state.discovery()}
  const {app,host}=mount(Encounters)
  try{
    await flush();assert.ok(text(host).includes('Traveler B'));assert.ok(!text(host).includes('peer-private-contact'))
    await click(host,'Send invitation');await flush();assert.ok(text(host).includes('Awaiting response'));assert.ok(!text(host).includes('peer-private-contact'));assert.equal(all(host,item=>item.props['data-testid']==='mutual-details').length,0)
    state.auth.uid='peer';await flush();assert.ok(text(host).includes('Accept meeting'));await clickId(host,'accept-encounter');await flush();assert.equal(all(host,item=>item.props['data-testid']==='mutual-details').length,1);assert.ok(text(host).includes('peer-private-contact'));assert.ok(text(host).includes('captain-contact'))
    await click(host,'Cancel meeting');await flush();assert.equal(all(host,item=>item.props['data-testid']==='mutual-details').length,0);assert.ok(!text(host).includes('captain-contact'))
  }finally{app.unmount()}
})

test.after(async()=>{await rm(folder,{recursive:true,force:true})})

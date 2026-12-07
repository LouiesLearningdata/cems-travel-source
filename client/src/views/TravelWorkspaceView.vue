<script setup lang="ts">
import { travellerContext } from '@/onboarding/service'
import { t, locale, formatDate, formatDateRange } from '@/i18n'
import { computed,nextTick,onMounted,onUnmounted,ref,watch } from 'vue'
import { useRoute,useRouter,onBeforeRouteLeave,onBeforeRouteUpdate } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { applyCandidate,clone,dateVersion,datesBetween,destinationInfo,localDate,plannedPlaceIds,validateItinerary,type Place,type PlanItem,type TripData,type TripRecord,type WeatherReview } from '../../../server/shared/travel'
import type { CompanionAdjustment } from '../../../server/shared/travelCompanion'
import type { JourneyDraft,JourneyResearch,JourneyTurn } from '../../../server/shared/journey'
import type { TransportTicket } from '../../../server/shared/transportTickets'
import { wantsOnlyRecommendations } from '../../../server/shared/assistantPlanning'
import { api,getTrip,saveTrip,canEditTrip,members,publishedPlaces,rpc,type Member } from '@/travel/service'
import PlaceExplorer from '@/travel/PlaceExplorer.vue'
import LodgingPanel from '@/travel/LodgingPanel.vue'
import PlanPanel from '@/travel/PlanPanel.vue'
import ExpensePanel from '@/travel/ExpensePanel.vue'
import MemoriesPanel from '@/travel/MemoriesPanel.vue'
import WeatherPanel from '@/travel/WeatherPanel.vue'
import TravelPlacesMap from '@/travel/TravelPlacesMap.vue'
import TravelIcon from '@/components/common/TravelIcon.vue'
import PageGuide from '@/onboarding/PageGuide.vue'
import { useStartGuide } from '@/onboarding/startGuide'
import DirectionsLink from '@/components/common/DirectionsLink.vue'
import TravelCompanion from '@/travel/TravelCompanion.vue'
import WeatherAlertCard from '@/travel/WeatherAlertCard.vue'
import ClassmatesNearbyCard from '@/travel/ClassmatesNearbyCard.vue'
import GroupGearCard from '@/travel/GroupGearCard.vue'
import { appNow } from '@/utils/clock'
import { catalogFor,releasedPlace } from '../../../server/shared/catalog'
import { placeCategories } from '@/travel/placeCategories'
import { readCache,writeCache } from '@/utils/cache'
import { registerAssistantWorkspace,assistantTripSaved,publishAssistantTrip } from '@/utils/assistantWorkspace'
import { buildItinerary,compareTransport,confirmItinerary,directPlanningEdit,journeyContext,requestedPlanningPage,reviseJourney,type PlanningDestination,type PlanningReply,type PlanningRequest } from '@/travel/workspacePlanning'
import '@/travel/travel.css'
const route=useRoute(),router=useRouter(),auth=useAuthStore(),record=ref<TripRecord|null>(null),draft=ref<TripData|null>(null),editable=ref(false),team=ref<Member[]>([]),loading=ref(true),saving=ref(false),error=ref(''),saved=ref(''),inviteUrl=ref(''),saveConflict=ref(false)
/** First trip mode: only the plan and the assistant until the first itinerary is saved. */
const startGuide=useStartGuide(),firstRun=computed(()=>startGuide.state.value.firstRun),fitOffer=computed(()=>startGuide.state.value.fitOffer)
watch(()=>record.value?.data.itinerary.length||0,count=>{if(count&&firstRun.value){startGuide.setFirstRun(false);startGuide.setFitOffer(true)}})
function leaveFirstRun(){startGuide.setFirstRun(false)}
const optionalLink=(step:'timetable'|'group')=>({path:'/onboarding',query:{step,return:route.fullPath}})
const tabs=[['overview','旅行概览','Overview'],['plan','行程','Itinerary']] as const
const extraTabs=[['memories','旅行记忆','Trip memories'],['members','同行人','Travellers']] as const
const itinerarySections=[['plan','每日行程','Daily itinerary'],['places','景点','Places'],['stays','住宿','Stay'],['expenses','费用','Expenses']] as const
function isItinerarySection(value:unknown){return itinerarySections.some(([key])=>key===value)}
const more=ref<HTMLDetailsElement>()
const settings=ref<HTMLDetailsElement>()
const assistant=ref<InstanceType<typeof TravelCompanion>>()
const conversationBusy=ref(false)
const suggestedPlaces=ref<Place[]>([])
const guide=ref<{id:number;destination:PlanningDestination;label:string;arrived:boolean}|null>(null)
let guideId=0,guideTimer:ReturnType<typeof setTimeout>|undefined
let guidedElement:HTMLElement|undefined
function clearGuide(){clearTimeout(guideTimer);guidedElement?.classList.remove('assistant-focus-target');guidedElement=undefined;guide.value=null}
onUnmounted(clearGuide)
const calendarNow=ref(appNow())
const dates=computed(()=>draft.value?datesBetween(draft.value.startDate,draft.value.endDate):[])
const currentTripDay=computed(()=>{
  if(!record.value?.data.timeZone)return ''
  const date=localDate(calendarNow.value,record.value.data.timeZone)
  return datesBetween(record.value.data.startDate,record.value.data.endDate).includes(date)?date:''
})
const tab=computed(()=>{
  const choice=route.query.tab
  if(choice==='today'||isItinerarySection(choice))return 'plan'
  if([...tabs,...extraTabs].some(([key])=>key===choice))return String(choice)
  return currentTripDay.value?'plan':'overview'
})
const section=computed(()=>{
  if(tab.value!=='plan')return ''
  if(isItinerarySection(route.query.section))return String(route.query.section)
  if(isItinerarySection(route.query.tab))return String(route.query.tab)
  return 'plan'
})
const activeDay=computed(()=>{
  const day=route.query.day
  if(day==='all')return ''
  if(typeof day==='string'&&dates.value.includes(day))return day
  return tab.value==='plan'?currentTripDay.value:''
})
const routeCategory=computed(()=>{
  const category=route.query.category
  return category==='nature'||category==='mixed'||category==='culture'?category:undefined
})
watch(()=>route.fullPath,()=>{calendarNow.value=appNow();if(guide.value?.arrived)clearGuide()})
let calendarTimer:ReturnType<typeof setInterval>|undefined
onMounted(()=>{calendarTimer=setInterval(()=>{calendarNow.value=appNow()},60_000)})
onUnmounted(()=>clearInterval(calendarTimer))
const dirty=computed(()=>!!record.value&&!!draft.value&&JSON.stringify(record.value.data)!==JSON.stringify(draft.value))
let loadedUid = ''
const unregisterAssistant = registerAssistantWorkspace(() => record.value && draft.value && loadedUid===auth.uid && record.value.id === route.params.id ? { uid:loadedUid, saved:record.value, draft:draft.value, dirty:dirty.value } : undefined)
onUnmounted(unregisterAssistant)
const registered=computed(()=>new Set([record.value?.owner_id,...team.value.map(m=>m.uid)].filter(Boolean)).size)
const countPending=computed(()=>!!draft.value&&!draft.value.memberCountConfirmed&&
  (registered.value!==draft.value.travelerCount||!!draft.value.assistantCreationId&&draft.value.travelerCount===1&&registered.value===1))
const scheduledPlaces=computed(()=>draft.value?plannedPlaceIds(draft.value):new Set<string>())
const resolvedPlaces=ref<Place[]>([])
const placeCounts=computed(()=>{
  const counts={nature:0,mixed:0,culture:0}
  if(!draft.value)return counts
  const known=new Map([...catalogFor(draft.value.destination),...resolvedPlaces.value].map(place=>[place.id,place]))
  for(const id of scheduledPlaces.value){
    const category=known.get(id)?.category
    if(category)counts[category]++
  }
  return counts
})
const uncategorized=computed(()=>{
  const itinerary=draft.value?.itinerary.length?draft.value.itinerary:draft.value?.candidate
  return scheduledPlaces.value.size-Object.values(placeCounts.value).reduce((sum,count)=>sum+count,0)+(itinerary?.filter(item=>!item.placeId).length??0)
})
const mainStatus=computed(()=>{
  if(draft.value?.candidate)return t('草案待确认','Draft to review')
  if(draft.value?.itinerary.length)return t('行程已确认','Itinerary confirmed')
  return t('行程待生成','Itinerary needed')
})
const placeScope=computed(()=>draft.value?.itinerary.length?t('正式行程','Confirmed itinerary'):
  draft.value?.candidate?t('日程草案','Schedule draft'):t('已选景点','Selected places'))
const stayPending=computed(()=>!!draft.value&&dates.value.length>1&&!dates.value.slice(0,-1).every(date=>
  draft.value?.stays.some(stay=>stay.confirmed&&stay.checkIn<=date&&stay.checkOut>date)))
watch(()=>[record.value?.id,draft.value?.destination,[...scheduledPlaces.value].sort().join('|'),tab.value] as const,([id,destination,signature,currentTab],_,onCleanup)=>{
  resolvedPlaces.value=[]
  if(!id||currentTab!=='overview'||!signature)return
  const unknown=[...scheduledPlaces.value].filter(placeId=>!catalogFor(destination||'').some(place=>place.id===placeId))
  if(!unknown.length)return
  const controller=new AbortController()
  onCleanup(()=>controller.abort())
  const releases=unknown.some(placeId=>!placeId.startsWith('google:'))
    ? publishedPlaces().then(rows=>rows.filter(row=>row.data.destination===destination).map(releasedPlace)) : Promise.resolve([])
  const discovered=unknown.some(placeId=>placeId.startsWith('google:'))
    ? api<{places:Place[]}>('/trips/'+id+'/discover',{query:'',locale:locale.value},{signal:controller.signal,timeoutMs:10000}).then(result=>result.places) : Promise.resolve([])
  void Promise.allSettled([releases,discovered]).then(results=>{
    if(!controller.signal.aborted)resolvedPlaces.value=results.flatMap(result=>result.status==='fulfilled'?result.value:[])
  })
},{immediate:true})

const weather=ref<WeatherReview|null>(null),weatherBusy=ref(false),weatherFailed=ref(false)
const weatherCanRefresh=computed(()=>!!record.value&&!!draft.value&&dateVersion(record.value.data)===dateVersion(draft.value))
function weatherCacheKey(trip:TripRecord) {return 'trip-weather:'+auth.uid+':'+trip.id+':'+dateVersion(trip.data)}
let weatherRequest:AbortController|undefined
async function fetchWeather(force=false){
  const trip=record.value
  if(!trip||!weatherCanRefresh.value)return
  const id=trip.id,version=dateVersion(trip.data)
  const key=weatherCacheKey(trip)
  weatherRequest?.abort()
  const controller=new AbortController()
  weatherRequest=controller
  weatherBusy.value=true
  weatherFailed.value=false
  try {
    const result=await api<WeatherReview>('/trips/'+id+'/schedule-weather'+(force?'?refresh=1':''),undefined,{signal:controller.signal,timeoutMs:20000})
    if(!controller.signal.aborted&&result.dateVersion===version){
      const byDate=new Map(weather.value?.days.map(day=>[day.date,day]))
      weatherFailed.value=result.days.some(day=>day.unavailableReason==='upstream')
      const days=result.days.map(day=>{
        const previous=byDate.get(day.date)
        return day.unavailableReason==='upstream'&&previous?.kind==='forecast'&&Date.now()-Date.parse(previous.source.checkedAt)<=6*3600000
          ?previous:day
      })
      weather.value={...result,days}
      if(result.days.some(day=>day.kind==='forecast'))writeCache(key,weather.value)
    }
  }catch{
    if(!controller.signal.aborted)weatherFailed.value=true
  }finally{
    if(weatherRequest===controller)weatherBusy.value=false
  }
}
watch([()=>auth.uid,()=>record.value?.id,()=>record.value?dateVersion(record.value.data):'',()=>draft.value?dateVersion(draft.value):''],()=>{
  weatherRequest?.abort()
  weatherRequest=undefined
  weather.value=null
  weatherBusy.value=false
  weatherFailed.value=false
  if(record.value&&weatherCanRefresh.value){
    const cached=readCache<WeatherReview>(weatherCacheKey(record.value))
    if(cached?.dateVersion===dateVersion(record.value.data)&&Date.now()-Date.parse(cached.checkedAt)<=6*3600000){
      const today=localDate(appNow(),record.value.data.timeZone)
      weather.value={...cached,days:cached.days.filter(day=>day.date>=today&&Date.now()-Date.parse(day.source.checkedAt)<=6*3600000)}
    }
  }
  void fetchWeather()
},{immediate:true})
onUnmounted(()=>weatherRequest?.abort())

const generating=ref(false),planningMessage=ref('')
const working=computed(()=>saving.value||generating.value||conversationBusy.value)
const tickets=ref<TransportTicket[]>([])
const ticketKey=computed(()=>record.value&&[
  'itinerary-tickets',auth.uid,record.value.id,dateVersion(record.value.data),record.value.data.departure,record.value.data.scheduleDetails?.returnTo,
].join(':'))
watch(ticketKey,key=>{
  const cached=key?readCache<{time:number;tickets:TransportTicket[]}>(key):null
  tickets.value=cached&&Date.now()-cached.time<6*3600000?cached.tickets:[]
})
function updateTickets(rows:TransportTicket[]){
  const trip=record.value?.data,key=ticketKey.value
  if(!trip||!key)return
  const applicable=rows.filter(ticket=>ticket.direction==='outbound'
    ?ticket.date===trip.startDate&&ticket.from===trip.departure.trim()
    :ticket.date===trip.endDate&&ticket.to===(trip.scheduleDetails?.returnTo?.trim()||trip.departure.trim()))
  if(!applicable.length)return
  const next=new Map(tickets.value.map(ticket=>[ticket.mode+':'+ticket.direction,ticket]))
  for(const ticket of applicable)next.set(ticket.mode+':'+ticket.direction,ticket)
  tickets.value=[...next.values()]
  writeCache(key,{time:Date.now(),tickets:tickets.value})
}
function applyEvidence(evidence:JourneyResearch){
  updateTickets(evidence.tickets)
  suggestedPlaces.value=evidence.places
  const forecast=evidence.weather
  if(record.value&&forecast?.dateVersion===dateVersion(record.value.data)&&forecast.days.some(day=>day.kind==='forecast')){
    weather.value=forecast
    weatherFailed.value=false
    writeCache(weatherCacheKey(record.value),forecast)
  }
}
let planningRequest:AbortController|undefined
function cancelPlanning(){
  planningRequest?.abort()
  planningRequest=undefined
  generating.value=false
  planningMessage.value=''
}
onUnmounted(cancelPlanning)
watch([()=>auth.uid,()=>route.params.id],()=>{cancelPlanning();suggestedPlaces.value=[];clearGuide()})
function openSettings(){
  if(settings.value){
    settings.value.open=true
    settings.value.scrollIntoView({block:'start'})
    settings.value.querySelector('summary')?.focus()
  }
}
async function generatePlan(mode:'personalized'|'selected'='personalized',signal?:AbortSignal,day?:string,placeIds?:string[]):Promise<PlanningReply> {
  const rejected=t('请先保存当前修改，再生成日程。','Save the current changes before generating an itinerary.')
  if(generating.value||saving.value||!editable.value||!draft.value||!record.value||saveConflict.value)return {text:rejected}
  if(countPending.value||!dates.value.length){
    const text=t('这趟旅行实际有几人出发？','How many people are travelling on this trip?')
    if(!signal){await goTab('overview');await nextTick();openSettings()}
    return {text}
  }
  if(mode==='personalized'&&!draft.value.departure.trim()){
    return {text:t('这趟旅行从哪个城市出发？','What city are you leaving from?')}
  }
  const controller=new AbortController()
  const abort=()=>controller.abort(signal?.reason)
  if(signal?.aborted)abort()
  signal?.addEventListener('abort',abort,{once:true})
  planningRequest=controller
  generating.value=true
  planningMessage.value=''
  const uid=auth.uid,id=record.value.id
  const current=()=>!controller.signal.aborted&&loadedUid===uid&&auth.uid===uid&&route.params.id===id&&record.value?.id===id
  try {
    if(dirty.value)await persist()
    if(!current()||!record.value)return {text:rejected}
    const source=record.value
    const {draft:result,evidence}=await api<{draft:JourneyDraft;evidence:JourneyResearch}>(
      '/trips/'+id+'/journey/generate',{keepExisting:true,selectedOnly:mode==='selected',day,placeIds},{signal:controller.signal,timeoutMs:55000})
    if(!current())return {text:rejected}
    if(result.baseVersion!==source.version)throw new Error(t('旅行已有新编辑，请重新生成。','The trip changed. Generate the draft again.'))
    ensurePlanningSource(source)
    applyEvidence(evidence)
    const currentItems=source.data.candidate??source.data.itinerary
    if(!result.items.length||result.items.length<=currentItems.length){
      const text=result.warnings.find(warning=>warning.startsWith('待安排必去景点'))||t('当前没有可补进的景点，可以在「景点」添加，或指定要调整的一项。','There are no places to add in the available time. Add a place or name a stop to change.')
      if(!signal)planningMessage.value=text
      return {text}
    }
    const nextData={...source.data,candidate:result.items,candidateReason:[result.reason,...result.warnings].join('\n'),
      scheduleDetails:{...source.data.scheduleDetails,
        ...(result.recommendedMode?{transportMode:result.recommendedMode}:{}),...(result.stayArea?{stayArea:result.stayArea}:{})}}
    // Walk the user through the draft: each day's weather and stops, and what to watch out for.
    const en=locale.value==='en-US',placeById=new Map(evidence.places.map(place=>[place.id,place]))
    const dayLines=datesBetween(source.data.startDate,source.data.endDate).map(date=>{
      const items=result.items.filter(item=>item.date===date).sort((a,b)=>a.start.localeCompare(b.start))
      if(!items.length)return ''
      const w=evidence.weather?.days.find(day=>day.date===date)
      const weather=!w||w.kind==='missing'||w.min===null||w.max===null?t('天气待核实','weather to confirm'):Math.round(w.min)+'–'+Math.round(w.max)+'°C'+(w.rain!==null&&w.rain>=2?t('，有雨',', rain likely'):'')
      const stops=items.map(item=>{const place=item.placeId?placeById.get(item.placeId):undefined;const hint=place?.indoor?t('室内','indoors'):place?.category==='culture'?t('核对开放时间','check opening hours'):w&&w.max!==null&&w.max<5?t('户外，注意保暖','outdoors, dress warmly'):w&&w.rain!==null&&w.rain>=2?t('户外，带雨具','outdoors, bring rain gear'):'';return item.start+' '+(place&&place.name===item.name?t(item.name):item.name)+(hint?' ('+hint+')':'')}).join(en?', ':'，')
      return '- '+formatDate(date,{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'})+' · '+weather+' · '+stops
    }).filter(Boolean)
    const tips=evidence.insights.map(item=>item.text).filter(Boolean).slice(0,2)
    const text=[t('日程草案已保存在每日行程，先看一下安排：','Your draft is in Daily itinerary. Here is the plan:'),dayLines.join('\n'),...tips.map(tip=>(en?'Watch out: ':'注意：')+tip),t('满意就说「确认保存这版」；想调整，直接告诉我改哪一项。','If it looks good, say “save this itinerary”. To change something, tell me which stop.')].filter(Boolean).join('\n\n')
    await savePlanningData(source,nextData,t('日程草案已保存，可以在每日行程查看。','The draft is ready to review under Daily itinerary.'))
    if(!signal)await goTab('plan',day?{day}:{})
    return {text,
      destination:{section:'plan',day,draft:true},
      receipt:{title:t('已写入规划草稿','Saved to itinerary draft'),lines:[t('每日行程','Daily itinerary')+' · '+result.items.length+' '+t('项安排','stops'),...(result.stayArea?[t('建议住区','Suggested area')+' · '+result.stayArea]:[])]}}
  }catch(e){
    const text=e instanceof Error?e.message:t('暂时无法生成日程','Could not create the itinerary')
    if(current()&&!signal)planningMessage.value=text
    if(signal&&!signal.aborted)throw e
    return {text}
  }finally{
    signal?.removeEventListener('abort',abort)
    if(planningRequest===controller){planningRequest=undefined;generating.value=false}
  }
}
async function load(discardConfirmed=false){if(!discardConfirmed&&dirty.value&&!window.confirm(t('重新加载会放弃尚未保存的编辑，继续吗？')))return;const id=String(route.params.id),uid=auth.uid;loading.value=true;error.value='';try{let trip=await getTrip(id);const latest=assistantTripSaved.value;if(latest?.uid===uid&&latest.trip.id===id&&latest.trip.version>trip.version)trip=clone(latest.trip);const [canEdit,tripMembers]=await Promise.all([canEditTrip(trip.id),members(trip.id)]);if(id!==String(route.params.id)||uid!==auth.uid)return;const finalSaved=assistantTripSaved.value;if(finalSaved?.uid===uid&&finalSaved.trip.id===id&&finalSaved.trip.version>trip.version)trip=clone(finalSaved.trip);record.value=trip;draft.value=clone(trip.data);saveConflict.value=false;loadedUid=uid;editable.value=canEdit;team.value=tripMembers}catch(e){if(id!==String(route.params.id)||uid!==auth.uid)return;record.value=null;draft.value=null;error.value=e instanceof Error?e.message:t('旅行加载失败')}finally{if(id===String(route.params.id)&&uid===auth.uid)loading.value=false}}
async function persist(){if(!draft.value||!record.value||!editable.value)throw new Error(t('你没有旅行编辑权限'));if(saving.value)throw new Error(t('正在保存，请稍后重试'));if(saveConflict.value)throw new Error(t('旅行已更新，请重新加载后再保存'));const source=record.value,uid=auth.uid;const stillCurrent=()=>source.id===String(route.params.id)&&source.id===record.value?.id&&uid===auth.uid;saving.value=true;error.value='';try{const data=clone(draft.value);if(String(data.budget)==='')data.budget=null;validateItinerary(data,data.itinerary,[]);const next=await saveTrip(data,source);if(!stillCurrent())return;record.value=next;draft.value=clone(next.data);saved.value=t('已保存到你的账号 · ')+formatDate(new Date(),{hour:'2-digit',minute:'2-digit'})}catch(e){if(stillCurrent())error.value=e instanceof Error?e.message:t('保存未完成，编辑保留');throw e}finally{saving.value=false}}
async function saveClick(){try{await persist()}catch{}}
/** Adds a "free together" plan from the classmates card and saves; undone if the save fails. */
async function addTogether(item:PlanItem){if(!draft.value||draft.value.itinerary.some(i=>i.id===item.id))return;draft.value.itinerary.push(item);try{await persist()}catch{draft.value.itinerary=draft.value.itinerary.filter(i=>i.id!==item.id)}}
function ensurePlanningSource(source:TripRecord){
  if(!editable.value||loadedUid!==auth.uid||source.id!==route.params.id||source.id!==record.value?.id)throw new Error(t('你没有当前旅行的编辑权限','Editing this trip requires permission.'))
  if(source.version!==record.value.version||saveConflict.value)throw new Error(t('旅行已有新编辑，请重新加载后再操作。','The trip changed. Reload it before continuing.'))
  if(dirty.value||saving.value)throw new Error(t('请先保存当前页面的修改。','Save your current edits first.'))
}
async function savePlanningData(source:TripRecord,data:TripData,message:string){
  ensurePlanningSource(source)
  const uid=auth.uid
  saving.value=true
  try{
    validateItinerary(data,data.itinerary,source.data.itinerary)
    if(data.candidate)validateItinerary(data,data.candidate)
    const next=await saveTrip(data,source)
    if(source.id!==route.params.id||record.value?.id!==source.id||auth.uid!==uid)throw new Error(t('请回到原旅行查看保存结果。','Return to the original trip to view the saved result.'))
    if(dirty.value||record.value.version!==source.version){saveConflict.value=true;throw new Error(t('旅行已保存新版本，请重新加载核对。','A new version was saved. Reload to review it.'))}
    record.value=next;draft.value=clone(next.data);saved.value=message
    publishAssistantTrip(uid,next)
  }finally{saving.value=false}
}
async function prepareCompanionAdjustment(adjustment:CompanionAdjustment){
  const source=record.value
  if(!source||source.version!==adjustment.baseVersion)throw new Error(t('旅行已更新，请重新提出调整','The trip changed. Ask for a new adjustment.'))
  if(source.data.candidate)throw new Error(t('每日行程还有待确认的草案，请先确认或放弃这版。','Review or discard the existing draft first.'))
  await savePlanningData(source,{...source.data,candidate:clone(adjustment.items),candidateReason:[adjustment.reason,...adjustment.warnings].join('\n')},t('调整草案已保存','Adjustment draft saved'))
  const changed=adjustment.items.find(item=>!source.data.itinerary.some(before=>before.id===item.id&&JSON.stringify(before)===JSON.stringify(item)))
  return {text:t('打开日程草案核对这次调整。','Review this change in the itinerary draft.'),
    destination:{section:'plan',draft:true,day:changed?.date,stopId:changed?.id},
    receipt:{title:t('已写入规划草稿','Saved to itinerary draft'),lines:changed?[changed.name+' · '+changed.date+' '+changed.start]:[t('每日行程','Daily itinerary')]}} satisfies PlanningReply
}
async function confirmDraft(){
  const source=record.value
  if(!source?.data.candidate)return {text:t('当前没有待确认的草案。','There is no draft to confirm.')}
  const text=t('正式行程已保存。','Itinerary saved.')
  await savePlanningData(source,applyCandidate(source.data),text)
  return {text:'',destination:{section:'plan',day:activeDay.value||undefined},
    receipt:{title:t('正式行程已保存','Itinerary saved'),lines:[t('每日行程','Daily itinerary')+' · '+source.data.candidate.length+' '+t('项安排','stops')]}} satisfies PlanningReply
}
async function interpretPlanning({message,history,signal,progress}:PlanningRequest):Promise<PlanningReply|null>{
  const source=record.value,uid=auth.uid
  if(!source||!draft.value)return null
  if(/一日游|跟团|同学.{0,12}(?:路线|经验)|getyourguide|klook|\bday tour\b/i.test(message))return null
  const relevant=()=>{signal.throwIfAborted();if(auth.uid!==uid||source.id!==route.params.id||record.value?.id!==source.id)throw new Error(t('请在当前旅行重新发送。','Send the request from the current trip.'))}
  conversationBusy.value=true
  planningMessage.value=''
  try{
    if(confirmItinerary.test(message))return await confirmDraft()
    if(buildItinerary.test(message)){
      progress(t('正在核对天气、交通与景点…','Checking weather, transport and places…'))
      return await generatePlan('personalized',signal)
    }
    const stage=section.value==='places'?'places':section.value==='stays'?'transport':'review'
    const pool=[...new Map([...catalogFor(source.data.destination),...suggestedPlaces.value].map(place=>[place.id,place])).values()]
    const page=requestedPlanningPage(message,pool)
    if(page)return {text:t('现在查看','Opening')+' '+guideLabel(page)+'。',destination:page}
    const active=draft.value.candidate??draft.value.itinerary
    const scoped=activeDay.value?[...active.filter(item=>item.date===activeDay.value),...active.filter(item=>item.date!==activeDay.value)]:active
    const comparing=compareTransport.test(message)
    const lastReply=history.at(-1)?.role==='assistant'?history.at(-1)!.content:''
    const answeringBasics=/从哪个城市出发|实际有几人出发|What city are you leaving from|How many people are travelling/i.test(lastReply)
    const directTurn=directPlanningEdit(message,pool)
    const recommendation=/^(?:按我的偏好推荐(?:景点)?|推荐景点|recommend places)[。！!.]*$/i.test(message)
    const turn:JourneyTurn = directTurn??(comparing||recommendation ? {reply:'',fields:{},choices:[],action:recommendation?'recommend':'research'} : await api<JourneyTurn>('/journey/turn',{
      tripId:source.id,message:message.slice(0,3000),locale:locale.value,currentDate:localDate(appNow(),source.data.timeZone),stage,
      fields:journeyContext(draft.value),history:history.slice(-6).map(entry=>({...entry,content:entry.content.trim().slice(0,1800)})).filter(entry=>entry.content),
      places:pool.slice(0,25).map(place=>({name:place.name.slice(0,150),choice:draft.value?.selected[place.id]})),
      itinerary:{day:activeDay.value||undefined,stops:scoped.slice(0,45).map(({name,date,start,locked})=>({name:name.slice(0,160),date,start,locked}))},
      hasDraft:draft.value.candidate!==null,traveller:await travellerContext(),
    },{signal,timeoutMs:33000}))
    relevant()
    if(record.value?.version!==source.version)throw new Error(t('旅行已有新编辑，请重新发送。','The trip changed. Send the request again.'))
    const adviceOnly=wantsOnlyRecommendations(message) || turn.action==='recommend'
    const wantsEdits=!adviceOnly&&(Object.keys(turn.fields).length>0||turn.choices.length>0)
    let text=turn.reply,adjusted=false,additions:string[]=[]
    let destination:PlanningDestination|undefined,receipt:PlanningReply['receipt']
    if(wantsEdits){
      ensurePlanningSource(source)
      const revisions=await reviseJourney(source.data,turn,pool,async name=>{
        const result=await api<{places:Place[]}>('/trips/'+source.id+'/discover',{query:name.slice(0,100),locale:locale.value},{signal,timeoutMs:20000})
        return result.places
      })
      relevant()
      suggestedPlaces.value=[...new Map([...suggestedPlaces.value,...revisions.searchResults].map(place=>[place.id,place])).values()]
      if(revisions.unresolved.length){
        return {text:t('请在「景点」核对这些名称','Check these names under Places')+' · '+revisions.unresolved.join('、'),destination:{section:'places'}}
      }
      adjusted=revisions.adjusted;additions=revisions.additions
      if(adjusted)destination={section:'plan',day:revisions.affectedDay,draft:true,stopId:revisions.affectedStop}
      else if(revisions.focusedPlaceId)destination={section:'places',placeId:revisions.focusedPlaceId}
      else if(turn.fields.stayArea!==undefined)destination={section:'stays'}
      else if(turn.fields.budget!==undefined||turn.fields.currency!==undefined)destination={section:'expenses'}
      else if(turn.fields.transportMode||turn.fields.returnTo)destination={section:'plan'}
      else destination={section:'overview',settings:true}
      if(JSON.stringify(revisions.data)!==JSON.stringify(source.data)){
        const label=t('已同步到行程','Itinerary updated')
        await savePlanningData(source,revisions.data,label)
        receipt={title:t('已写入规划草稿','Saved to itinerary draft'),lines:revisions.labels.length?revisions.labels:[guideLabel(destination)]}
        text=''
      }
    }
    if(adjusted&&!additions.length){
      return {text:t('调整草案已保存。请在每日行程核对并确认。','Your change is ready to review under Daily itinerary.'),destination,receipt}
    }
    if((turn.action==='generate'||additions.length||answeringBasics&&wantsEdits)&&!adviceOnly){
      progress(t('正在核对天气、交通与景点…','Checking weather, transport and places…'))
      const day=additions.length&&turn.choices.length===1?turn.choices[0]?.date:activeDay.value&&/这一天|当天|this day/i.test(message)?activeDay.value:undefined
      const generated=await generatePlan(additions.length?'selected':'personalized',signal,day,additions.length?additions:undefined)
      return {...generated,destination:generated.destination??destination,receipt:generated.receipt??receipt}
    }
    if(turn.action==='research'||turn.action==='recommend'){
      const trip=record.value!
      progress(t('正在查询当前旅行资料…','Looking up this trip’s details…'))
      const evidence=await api<JourneyResearch>('/trips/'+source.id+'/journey/research',{analyse:true},{signal,timeoutMs:55000})
      relevant()
      if(record.value?.version!==trip.version)throw new Error(t('旅行已有新编辑，请重新查询。','The trip changed. Run the search again.'))
      applyEvidence(evidence)
      if(comparing||/火车|飞机|航班|往返|班次|铁路|trains?|flights?|round.trip/i.test(message)){
        const rail=/火车|铁路|trains?|rail/i.test(message),air=/飞机|机票|航班|flights?/i.test(message)
        const mode=rail!==air?(rail?'train':'flight'):evidence.recommendation??trip.data.scheduleDetails?.transportMode??'train'
        return {text:evidence.summary||t('往返交通方案','Round-trip transport'),tickets:evidence.tickets.filter(ticket=>ticket.mode===mode),destination:destination??{section:'plan',day:trip.data.startDate},receipt}
      }
      if(turn.action==='recommend'){
        const picks=evidence.places.filter(place=>!trip.data.selected[place.id]).slice(0,3)
        const lead=picks[0]??evidence.places[0]
        // Explain each pick and the weather it depends on, so a first-time user learns what to watch for.
        const en=locale.value==='en-US'
        const kind=(place:Place)=>place.indoor?t('室内，下雨也合适','indoor, fine in rain'):place.category==='nature'?t('户外，最好留给晴天','outdoors, best on a dry day'):place.category==='culture'?t('建筑与历史','architecture and history'):t('城市漫步','city walk')
        const days=(evidence.weather?.days??[]).filter(day=>day.date>=trip.data.startDate&&day.date<=trip.data.endDate)
        const dayWeather=(day:typeof days[number])=>day.kind==='missing'||day.min===null||day.max===null?t('天气待核实','weather to confirm'):Math.round(day.min)+'–'+Math.round(day.max)+'°C'+(day.rain!==null&&day.rain>=2?t('，有雨',', rain likely'):'')
        const weatherLine=days.map(day=>day.date.slice(5)+' '+dayWeather(day)).join(en?'; ':'；')
        const tips=evidence.insights.filter(item=>item.role==='weather'||item.role==='places').map(item=>item.text).slice(0,2)
        const label=(place:Place)=>t(place.name)
        const lines=picks.map((place,index)=>(index+1)+'. '+label(place)+' — '+kind(place))
        const recommendation=[t('按你的偏好，先看看这几个：','Based on your preferences, start with these:'),lines.join('\n'),weatherLine?t('天气：','Weather: ')+weatherLine+(en?'. ':'。')+t('户外景点排在天气好的那天，雨天换成室内。','I will put outdoor stops on the drier day and swap in indoor ones if it rains.'):'',...tips,t('点一个标为必去，选好后说「排行程」，我按交通和天气排每天的安排。','Tap one to mark it as a must-see. When you are ready, say “plan my days” and I will arrange each day around transport and weather.')].filter(Boolean).join('\n\n')
        return {text:picks.length?recommendation:t('可以在「景点」查看当前选择。','Review your choices under Places.'),
          destination:{section:'places',placeId:lead?.id},
          choices:picks.map(place=>({label:label(place),message:locale.value==='en-US'?'Mark '+label(place)+' as a must-see':place.name+'必去'}))}
      }
      const area=trip.data.scheduleDetails?.stayArea||evidence.areas[0]?.name
      if(/住区|住宿|住哪|住在|stay area|where to stay/i.test(message))return {
        text:area?t('可考虑住在','Consider staying near')+' '+area+'。':t('先加入想去的景点，我再按路线推荐住区。','Add places first so I can suggest an area.'),destination:destination??{section:'stays'},receipt}
      return {text:evidence.summary||text||t('查到的资料已更新在每日行程。','The available information is now in Daily itinerary.'),destination:destination??{section:'plan',day:activeDay.value||undefined},receipt}
    }
    if(!wantsEdits&&active.length&&/调整|调整今天|改安排|change (?:today|the itinerary)/i.test(message))return null
    return {text:text||(receipt?'':destination?t('这个选择已记录。','This choice is already saved.'):t('想查看或调整哪一项？','Which part would you like to review or change?')),destination,receipt}
  }finally{conversationBusy.value=false}
}
async function applyCompanionAdjustment(adjustment:CompanionAdjustment){
  if(!record.value||!draft.value||!editable.value||loadedUid!==auth.uid)throw new Error(t('你没有当前旅行的编辑权限'))
  if(saving.value)throw new Error(t('正在保存，请稍后重试'))
  if(saveConflict.value)throw new Error(t('旅行已更新，请重新加载后再调整'))
  if(dirty.value)throw new Error(t('工作区有尚未保存的编辑，请先保存，再重新提出调整'))
  const source=record.value,uid=auth.uid
  if(source.id!==String(route.params.id)||source.version!==adjustment.baseVersion)throw new Error(t('旅行已更新，请重新提出调整'))
  validateItinerary(source.data,adjustment.items)
  const nextData=applyCandidate({...clone(source.data),candidate:clone(adjustment.items),candidateReason:adjustment.reason})
  const stillCurrent=()=>source.id===String(route.params.id)&&source.id===record.value?.id&&uid===auth.uid&&loadedUid===uid&&record.value?.version===source.version
  saving.value=true;error.value=''
  try{
    const next=await saveTrip(nextData,source)
    if(!stillCurrent())throw new Error(t('旅行或账号已切换，请在原旅行中查看保存结果'))
    const changedDuringSave=dirty.value
    record.value=next
    if(!changedDuringSave)draft.value=clone(next.data)
    else {saveConflict.value=true;error.value=t('调整已保存，工作区还有其他编辑；请重新加载最新旅行后核对');throw new Error(error.value)}
    saved.value=t('随行助手调整已保存 · ')+formatDate(new Date(),{hour:'2-digit',minute:'2-digit'})
  }catch(e){if(stillCurrent())error.value=e instanceof Error?e.message:t('调整保存未完成');throw e}
  finally{saving.value=false}
}
function goTab(key:string,options:{day?:string;category?:Place['category'];place?:string}={}){
  if(more.value)more.value.open=false
  const itinerary=isItinerarySection(key)
  const query={...route.query,tab:itinerary?'plan':key,section:itinerary&&key!=='plan'?key:undefined,
    day:itinerary?(options.day??route.query.day):undefined,category:options.category,place:options.place,assistant:undefined}
  return router.replace({query})
}
async function openAssistant(){
  await nextTick()
  await assistant.value?.open()
}
function guideLabel(destination:PlanningDestination){
  if(destination.section==='plan')return destination.draft?t('日程草案','Itinerary draft'):t('每日行程','Daily itinerary')
  if(destination.section==='places')return t('景点','Places')
  if(destination.section==='stays')return t('住宿','Stay')
  if(destination.section==='expenses')return t('费用','Expenses')
  return t('旅行设置','Trip settings')
}
function guidedAnchor(destination:PlanningDestination){
  const at=(selector:string)=>document.querySelector<HTMLElement>(selector)
  if(destination.section==='plan'){
    const plan=destination.draft?at('#travel-schedule-draft'):at('#daily-itinerary')
    const stopId=destination.stopId
    if(stopId&&plan)return [...plan.querySelectorAll<HTMLElement>('[data-stop-id]')].find(item=>item.dataset.stopId===stopId)??plan
    return plan??at('#daily-itinerary')
  }
  if(destination.section==='places'){
    const placeId=destination.placeId
    return (placeId?[...document.querySelectorAll<HTMLElement>('[data-place-id]')].find(item=>item.dataset.placeId===placeId):undefined)??at('#trip-places')
  }
  if(destination.section==='stays')return at('.stay-page [data-stay-area]')??at('.stay-page')
  if(destination.section==='expenses')return at('#trip-expenses')
  return settings.value
}
async function guideTo(destination:PlanningDestination){
  const tripId=record.value?.id,uid=auth.uid
  if(!tripId||route.params.id!==tripId)return
  clearGuide()
  const id=++guideId,label=guideLabel(destination)
  guide.value={id,destination,label,arrived:false}
  assistant.value?.revealPage(label)
  const day=destination.section==='plan'&&destination.day&&dates.value.includes(destination.day)?destination.day:undefined
  const place=destination.section==='places'?destination.placeId:undefined
  try{
    await goTab(destination.section,{day,place})
    await nextTick()
    if(guide.value?.id!==id||route.params.id!==tripId||auth.uid!==uid)return
    if(destination.section==='overview'&&settings.value)settings.value.open=true
    guidedElement=guidedAnchor(destination)??undefined
    if(guidedElement){
      guidedElement.classList.add('assistant-focus-target')
      guidedElement.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
    }
    guide.value={id,destination,label,arrived:true}
  }finally{if(guide.value?.id===id)guideTimer=setTimeout(clearGuide,1750)}
}
watch(()=>[record.value?.id,route.query.assistant] as const,([id,show])=>{if(id&&show==='open')void openAssistant()},{flush:'post'})
async function createInvite(){if(!record.value)return;error.value='';try{const invite=await rpc<{code:string;expires_at:string}>('cems_invite',{p_trip_id:record.value.id});inviteUrl.value=new URL(import.meta.env.BASE_URL,window.location.origin).href+'#/travel/join/'+invite.code}catch(e){error.value=e instanceof Error?e.message:t('未能创建邀请')}}
async function role(uid:string,value:string){if(!record.value)return;try{await rpc('cems_member_role',{p_trip_id:record.value.id,p_uid:uid,p_role:value});team.value=await members(record.value.id)}catch(e){error.value=e instanceof Error?e.message:t('权限修改未完成')}}
watch(assistantTripSaved,event=>{
 if(!event||event.uid!==auth.uid||event.uid!==loadedUid||event.trip.id!==record.value?.id||event.trip.id!==route.params.id||event.trip.version<=record.value.version)return
 if(dirty.value||saving.value){saveConflict.value=true;error.value=t('助手已保存旅行的新版本；本页还有编辑，请重新加载核对');return}
 record.value=clone(event.trip);draft.value=clone(event.trip.data);saved.value=t('助手已同步规划 · ')+formatDate(new Date(),{hour:'2-digit',minute:'2-digit'})
})
onMounted(()=>load());onBeforeRouteLeave(()=>!dirty.value||window.confirm(t('旅行有尚未保存的编辑，要离开吗？')))
onBeforeRouteUpdate(to=>to.params.id===route.params.id||!dirty.value||window.confirm(t('旅行有尚未保存的编辑，要离开吗？')))
watch(()=>route.params.id,()=>{void load(true)})
watch(()=>auth.uid,()=>{record.value=null;draft.value=null;team.value=[];editable.value=false;loadedUid='';saveConflict.value=false;if(auth.uid)void load(true)})
</script>
<template>
<div class="travel-page">
<div v-if="loading" class="loading" role="status">{{ t('正在打开旅行工作区…') }}</div>
<template v-else-if="draft&&record">
  <nav v-if="!firstRun" class="workspace-breadcrumb"><RouterLink to="/home">{{ t('我的旅行') }}</RouterLink><span>/</span><span>{{ draft.customDestination?.city||t(destinationInfo[draft.destination].name) }}</span></nav>
  <header class="workspace-header">
    <h1>{{ draft.title }}</h1>
    <PageGuide id="trip-workspace" :title="t('你的旅行方案', 'Your trip plan')" :purpose="t('方案在这里成形：景点、交通和天气，一天一天排好。', 'This is where the plan comes together: places, transport and weather, day by day.')" :steps="[
      t('点底栏中间的 Sense，说「帮我推荐」。', 'Tap Sense in the middle of the tab bar and say “Recommend for me”.'),
      t('把想去的地方标为必去，再说「帮我排每天的行程」。', 'Mark the places you want, then say “Plan my days”.'),
      t('看一下草案，没问题就说「保存这个行程」。', 'Check the draft, then say “Save this itinerary”.'),
    ]" :agent="t('推荐景点并说明理由，查火车和天气，排出每天的安排并在你确认后保存。', 'Recommends places with reasons, checks trains and weather, plans each day and saves it once you agree.')" />
    <div class="row workspace-actions">
      <button v-if="saveConflict" class="btn small" :disabled="saving" @click="load()">{{ t('重新加载') }}</button>
      <button v-if="dirty&&editable" class="btn primary small" :disabled="working||saveConflict" @click="saveClick">{{ saving?t('正在保存…'):t('保存修改') }}</button>
    </div>
  </header>
  <p v-if="firstRun" class="first-run-bar" role="status"><span>{{ t('第一次旅行模式：先只显示行程和助手。', 'First trip mode: just your plan and the assistant for now.') }}</span><button type="button" class="link-button" @click="leaveFirstRun">{{ t('显示全部', 'Show everything') }}</button></p>
  <nav v-else class="workspace-tabs" :aria-label="t('旅行工作区')">
    <button v-for="[key,label,en] in tabs" :key="key" :aria-current="tab===key?'page':undefined" :class="{active:tab===key}" @click="goTab(key)">{{ t(label,en) }}</button>
    <details ref="more" class="workspace-more">
      <summary :class="{active:extraTabs.some(([key])=>key===tab)}">{{ extraTabs.find(([key])=>key===tab)?t(extraTabs.find(([key])=>key===tab)![1],extraTabs.find(([key])=>key===tab)![2]):t('更多','More') }} <TravelIcon name="chevron" :size="12" /></summary>
      <div class="workspace-menu">
        <button v-for="[key,label,en] in extraTabs" :key="key" type="button" :aria-current="tab===key?'page':undefined" @click="goTab(key)">{{ t(label,en) }}</button>
        <RouterLink :to="'/travel/'+record.id+'/coordinate'">{{ t('同行协调','Coordinate together') }}</RouterLink>
      </div>
    </details>
  </nav>
  <nav v-if="tab==='plan'&&!firstRun" class="itinerary-sections" :aria-label="t('行程内导航','Itinerary sections')">
    <div>
      <button v-for="[key,label,en] in itinerarySections" :key="key" type="button" :aria-current="section===key?'page':undefined" @click="goTab(key)">{{ t(label,en) }}</button>
    </div>
  </nav>
  <p v-if="error" class="error" role="alert">{{ t(error) }}</p>
  <p v-if="planningMessage" class="notice" role="status">{{ t(planningMessage) }}</p>
  <p v-if="dirty" class="muted unsaved" role="status">{{ t('有待保存的修改','Unsaved changes') }}</p>
  <p v-else-if="saved" class="muted unsaved" role="status">{{ t(saved) }}</p>

  <section v-if="fitOffer" class="panel fit-offer" aria-labelledby="fit-offer-title">
    <div><h2 id="fit-offer-title">{{ t('第一份行程已保存。让下一次更贴合你：', 'Your first plan is saved. Make the next one fit you better:') }}</h2>
    <div class="fit-offer-actions"><RouterLink class="btn small" :to="optionalLink('timetable')">{{ t('添加课表', 'Add your timetable') }}</RouterLink><RouterLink class="btn small" :to="optionalLink('group')">{{ t('加入旅行团', 'Join a travel group') }}</RouterLink><RouterLink class="btn small" to="/onboarding/case">{{ t('看一个团队示例', 'See a group example') }}</RouterLink></div>
    <p class="muted">{{ t('课表让 Agent 避开上课和考试；旅行团让你和同学找共同空档。', 'A timetable lets the Agent avoid classes and exams. A travel group finds days you and classmates are all free.') }}</p></div>
    <button type="button" class="link-button" @click="startGuide.setFitOffer(false)">{{ t('以后再说', 'Later') }}</button>
  </section>
  <div class="workspace-main">
  <template v-if="tab==='overview'">
    <section class="panel overview-summary" aria-labelledby="overview-next">
      <div class="overview-facts">
        <div><span>{{ t('旅行日期','Trip dates') }}</span><strong>{{ formatDateRange(draft.startDate, draft.endDate) }}</strong></div>
        <div><span>{{ t('出行人数','Travellers') }}</span><strong>{{ countPending?t('待确认','To confirm'):draft.travelerCount+' '+t('人','travellers') }}</strong></div>
      </div>
      <div class="overview-next">
        <div>
          <h2 id="overview-next">{{ t('下一步','Next step') }}</h2>
          <p v-if="countPending">{{ t('请确认实际出行人数。','Confirm how many people are travelling.') }}</p>
          <p v-else-if="draft.candidate">{{ t('查看并确认日程草案。','Review your itinerary draft.') }}</p>
          <p v-else-if="!draft.itinerary.length">{{ t('按你的旅行偏好生成日程，或先挑想去的景点。','Build a draft from your preferences or pick places to visit.') }}</p>
          <p v-else-if="stayPending">{{ t('按行程看推荐住区。','See where to stay for this itinerary.') }}</p>
          <p v-else>{{ t('打开行程查看每天的安排。','Open the itinerary to see each day’s plan.') }}</p>
        </div>
        <div class="row">
          <button v-if="countPending&&editable" class="btn primary" @click="openSettings">{{ t('确认人数','Confirm travellers') }}</button>
          <button v-else-if="draft.candidate" class="btn primary" @click="goTab('plan')">{{ t('查看草案','Review draft') }}</button>
          <button v-else-if="draft.itinerary.length&&stayPending" class="btn primary" @click="goTab('stays')">{{ t('查看推荐住区','See where to stay') }}</button>
          <button v-else-if="draft.itinerary.length" class="btn primary" @click="goTab('plan')">{{ t('查看行程','View itinerary') }}</button>
          <button v-else-if="editable" class="btn primary" :disabled="working||saveConflict" @click="openAssistant">{{ t('AI 规划','AI planning') }}</button>
          <button v-if="!draft.itinerary.length&&!draft.candidate" class="btn" @click="goTab('places')">{{ editable?t('手动选景点','Choose places manually'):t('查看景点','View places') }}</button>
        </div>
      </div>
      <ul class="overview-checklist" :aria-label="t('旅行待办','Trip checklist')">
        <li><button type="button" @click="goTab('plan')">{{ mainStatus }}</button></li>
        <li v-if="dates.length>1"><button type="button" @click="goTab('stays')">{{ stayPending?t('住宿待确认','Stay to confirm'):t('住宿已记录','Stay recorded') }}</button></li>
        <li v-if="!draft.departure.trim()"><button type="button" @click="openSettings">{{ t('填写出发城市','Add a departure city') }}</button></li>
      </ul>
    </section>
    <div class="overview-alerts">
      <WeatherAlertCard :trip="draft" :trip-id="record.id" :editable="editable&&!working&&!saveConflict" @ask="message=>assistant?.ask(message)" />
      <ClassmatesNearbyCard :trip="draft" :trip-id="record.id" :editable="editable&&!working&&!saveConflict" @add="addTogether" />
    </div>
    <div class="overview-grid">
      <section class="panel overview-places" aria-labelledby="overview-places">
        <div class="row between"><h2 id="overview-places">{{ t('景点','Places') }}</h2><span class="muted">{{ placeScope }}</span></div>
        <button
          v-for="(category,key) in placeCategories" :key="key" class="overview-category" type="button"
          :style="{ '--category-color':category.color }" @click="goTab('places',{category:key})"
        >
          <span class="category-dot" aria-hidden="true"></span><span>{{ t(category.label,category.english) }}</span><strong>{{ placeCounts[key] }}</strong><TravelIcon name="chevron" :size="14" />
        </button>
        <p v-if="uncategorized" class="muted">{{ t('待归类','Uncategorized') }} · {{ uncategorized }}</p>
      </section>
      <WeatherPanel :dates="dates" :weather="weather" :busy="weatherBusy" :failed="weatherFailed" :can-refresh="weatherCanRefresh" @refresh="fetchWeather(true)" @select="day=>goTab('plan',{day})" />
    </div>
    <GroupGearCard v-model="draft" :editable="editable&&!working&&!saveConflict" :persist="persist" />
    <details ref="settings" class="panel workspace-settings">
      <summary>{{ t('旅行设置','Trip settings') }}</summary>
      <div class="fields"><label class="field full">{{ t("旅行名称") }}<input v-model="draft.title" :disabled="!editable||working" maxlength="120" /></label><label class="field">{{ t("出发日期") }}<input v-model="draft.startDate" type="date" :disabled="!editable||working" /></label><label class="field">{{ t("结束日期") }}<input v-model="draft.endDate" type="date" :disabled="!editable||working" /></label><label class="field">{{ t("实际人数") }}<input v-model.number="draft.travelerCount" type="number" min="1" max="100" :disabled="!editable||working" @change="draft.memberCountConfirmed=false" /></label><label class="field full">{{ t("出发城市","Departure city") }}<input v-model="draft.departure" maxlength="120" :disabled="!editable||working" /></label><label class="field">{{ t("节奏") }}<select v-model="draft.pace" :disabled="!editable||working"><option value="relaxed">{{ t("轻松") }}</option><option value="balanced">{{ t("均衡") }}</option><option value="active">{{ t("充实") }}</option></select></label><label class="field">{{ t("总预算") }}<input v-model.number="draft.budget" type="number" min="0" :disabled="!editable||working" /></label><label class="field">{{ t("目标币种") }}<select v-model="draft.currency" :disabled="!editable||working"><option>CHF</option><option>EUR</option><option>CNY</option><option>GBP</option><option>USD</option></select></label><label class="field full">{{ t("兴趣、成员需要与限制") }}<textarea v-model="draft.needs" maxlength="3000" :disabled="!editable||working" /></label><label class="field full">{{ t("旅行备注") }}<textarea v-model="draft.notes" maxlength="10000" :disabled="!editable||working" /></label></div><p v-if="countPending||registered!==draft.travelerCount" class="notice">{{ t("目前") }} {{ registered }} {{ t("位账号加入，实际出行") }} {{ draft.travelerCount }} {{ t("人。") }}<label class="checkline"><input v-model="draft.memberCountConfirmed" type="checkbox" :disabled="!editable||working" />{{ t("确认出行人数","Confirm traveller count") }}</label></p>
      <button v-if="editable" type="button" class="btn primary small" :disabled="!dirty||saving||generating||saveConflict" @click="saveClick">{{ t('保存修改') }}</button>
    </details>
  </template>
  <PlaceExplorer v-else-if="section==='places'" :key="record.id" v-model="draft" :trip-id="record.id" :editable="editable&&!working&&!saveConflict" :route-category="routeCategory" :focus-place="typeof route.query.place==='string'?route.query.place:undefined" :generating="generating" :suggested="suggestedPlaces" @plan="goTab('plan')" @generate="generatePlan('selected')" />
  <LodgingPanel v-else-if="section==='stays'" :key="record.id" v-model="draft" :trip-id="record.id" :editable="editable&&!working&&!saveConflict" :persist="persist" :dirty="dirty" @places="goTab('places')" />
  <template v-else-if="section==='plan'">
    <PlanPanel v-model="draft" :trip-id="record.id" :editable="editable&&!working&&!saveConflict" :persist="persist" :day="activeDay" :weather="weather" :tickets="tickets" :generating="generating" @day="day=>goTab('plan',{day:day||'all'})" @places="goTab('places')" @ask="message=>assistant?.ask(message)" />
  </template>
<ExpensePanel v-else-if="section==='expenses'" :trip-id="record.id" :trip="draft" :editable="editable&&!working&&!saveConflict" />
<MemoriesPanel v-else-if="tab==='memories'" :trip-id="record.id" :trip="draft" :editable="editable&&!saving" />
<section v-else-if="tab==='members'"><header class="section-head"><div><h2>{{ t('同行人','Travellers') }}</h2><p class="muted">{{ draft.travelerCount }} {{ t('人出行','travelling') }} · {{ registered }} {{ t('人已加入','joined') }}</p></div></header><div class="panel"><div class="list-row"><strong>{{ record.owner_id===auth.uid?t('我 · 旅行发起人'):record.owner_id+t(' · 发起人') }}</strong><p class="muted">{{ t("管理旅行、邀请与成员编辑权限") }}</p></div><div v-for="member in team.filter(m=>m.uid!==record?.owner_id)" :key="member.uid" class="list-row row between"><span>{{ member.uid===auth.uid?t('我'):member.uid }}</span><select v-if="record.owner_id===auth.uid" style="width:150px" :value="member.role" :aria-label="member.uid+t('的权限')" @change="role(member.uid,($event.target as HTMLSelectElement).value)"><option value="viewer">{{ t("只读成员") }}</option><option value="editor">{{ t("可编辑") }}</option><option value="remove">{{ t("移出旅行") }}</option></select><span v-else class="muted">{{ member.role==='editor'?t('可编辑'):t('只读') }}</span></div><div v-if="record.owner_id===auth.uid" style="margin-top:22px"><button class="btn primary" @click="createInvite">{{ t("生成新的同行邀请链接") }}</button><p class="muted">{{ t("七天有效。重新生成会替换旧邀请，不改变已加入成员。") }}</p><label v-if="inviteUrl" class="field">{{ t("发送给同行人的邀请链接") }}<input :value="inviteUrl" readonly @focus="($event.target as HTMLInputElement).select()" /></label></div></div><p class="notice">{{ t("旅行计划与费用字段按成员权限共享；收据默认仅上传者可见，日记和照片默认仅作者可见。作者明确选择后才分享给本旅行成员。") }}</p></section>
</div>
<TravelCompanion v-if="loadedUid===auth.uid" ref="assistant" :key="record.id+loadedUid" :trip="record" :day="activeDay" :view="section||tab" :editable="editable&&!working&&!saveConflict" :dirty="dirty||saveConflict" :apply-adjustment="applyCompanionAdjustment" :prepare-adjustment="prepareCompanionAdjustment" :plan-turn="interpretPlanning" :first-trip="route.query.guide==='first'" @tickets="updateTickets" @navigate="guideTo" />
<Teleport v-if="guide" to="body">
  <div :key="guide.id" class="assistant-guide-glow" :data-section="guide.destination.section" aria-hidden="true"></div>
  <div class="assistant-guide-status" role="status"><TravelIcon name="compass" :size="18" /><span>{{ guide.arrived?t('助手已打开','Assistant opened'):t('助手正在打开','Assistant is opening') }} {{ guide.label }}</span></div>
</Teleport>
</template><section v-else class="panel empty"><TravelIcon name="compass" :size="36" /><h1>{{ t("这段旅行暂时没有打开。") }}</h1><p class="error" role="alert">{{ t(error) }}</p><div class="row" style="justify-content:center"><button class="btn" :disabled="saving" @click="load()">{{ t("重新加载") }}</button><RouterLink class="btn primary" to="/home">{{ t("回到我的旅行") }}</RouterLink></div></section></div></template>
<style scoped>
.workspace-breadcrumb{display:flex;gap:10px;font-size:.8rem;color:var(--tt-text-secondary);margin-bottom:10px}
.workspace-header{display:flex;align-items:center;justify-content:space-between;gap:16px}
.workspace-header h1{margin:0;overflow-wrap:anywhere}
.workspace-tabs{display:flex;align-items:stretch;gap:clamp(12px,3vw,34px);border-bottom:1px solid var(--tt-border);margin:16px 0 24px}
.workspace-tabs>button,.workspace-more summary{display:flex;align-items:center;gap:5px;white-space:nowrap;min-height:46px;border:0;border-bottom:2px solid transparent;padding:10px 1px;background:none;color:var(--tt-text-secondary);font:600 .875rem var(--tt-font-sans);cursor:pointer}
.workspace-tabs .active{border-bottom-color:var(--tt-accent);color:var(--tt-ink)}
.itinerary-sections{display:flex;align-items:center;justify-content:space-between;gap:8px 14px;flex-wrap:wrap;margin:0 0 18px}
.itinerary-sections>div{display:flex;flex-wrap:wrap;gap:5px;border:1px solid var(--tt-border);background:var(--tt-surface);border-radius:8px;padding:4px}
.itinerary-sections>div>button{min-height:37px;border:1px solid transparent;border-radius:5px;background:none;color:var(--tt-text-secondary);padding:5px clamp(9px,2vw,18px);font:600 14px var(--tt-font-sans);cursor:pointer;white-space:nowrap}
.itinerary-sections>div>button[aria-current='page']{border-color:var(--tt-accent);background:var(--tt-surface-soft);color:var(--tt-ink)}
.workspace-main{min-width:0}
.assistant-guide-glow{position:fixed;inset:0;z-index:2110;pointer-events:none;--guide-color:#629af2;
  box-shadow:inset 0 0 0 2px var(--guide-color),inset 0 0 52px 5px color-mix(in srgb,var(--guide-color) 55%,transparent);
  background:radial-gradient(ellipse at 100% 100%,color-mix(in srgb,var(--guide-color) 20%,transparent),transparent 54%);
  animation:assistant-guide-in 1.75s ease-out both}
.assistant-guide-glow[data-section='places']{--guide-color:#57bca0}
.assistant-guide-glow[data-section='stays']{--guide-color:#dfac59}
.assistant-guide-status{position:fixed;z-index:2111;top:calc(14px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:8px;width:max-content;max-width:calc(100vw - 26px);padding:9px 14px;background:var(--tt-ink);color:var(--tt-on-primary);border-radius:24px;box-shadow:0 4px 15px #14275236;pointer-events:none;font:600 13px var(--tt-font-sans)}
.workspace-main :deep(.assistant-focus-target){scroll-margin-top:98px;outline:2px solid var(--tt-primary);outline-offset:3px}
@keyframes assistant-guide-in{0%{opacity:0}18%,58%{opacity:1}100%{opacity:.12}}
@media(prefers-reduced-motion:reduce){.assistant-guide-glow{animation:none;opacity:.65}}
.workspace-more{position:relative}
.workspace-more summary{list-style:none}
.workspace-more summary::-webkit-details-marker{display:none}
.workspace-more summary svg{transform:rotate(90deg)}
.workspace-menu{position:absolute;z-index:12;inset-inline-end:0;top:100%;min-width:150px;background:var(--tt-surface);border:1px solid var(--tt-border);border-radius:9px;box-shadow:0 6px 24px #15274514;padding:4px}
.workspace-menu>*{display:block;width:100%;min-height:42px;padding:9px 12px;border:0;border-radius:5px;background:transparent;color:var(--tt-ink);text-align:left;font:inherit;text-decoration:none;white-space:nowrap;cursor:pointer}
.workspace-menu>*:hover,.workspace-menu>[aria-current]{background:var(--tt-surface-hover)}
.overview-summary{padding:0}
.overview-facts{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:20px;padding:clamp(16px,3vw,27px)}
.overview-facts div{display:grid;gap:5px;align-content:start}
.overview-facts span,.overview-places .row span{color:var(--tt-text-secondary);font-size:.8rem}
.overview-facts strong{font-size:clamp(.93rem,2vw,1.17rem);overflow-wrap:anywhere}
.overview-next{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:clamp(16px,3vw,23px) clamp(16px,3vw,27px);background:var(--tt-surface-hover)}
.overview-next h2,.overview-places h2{font-size:1.25rem;margin:0}
.overview-next p{margin:5px 0 0;color:var(--tt-text-secondary)}
.overview-next .row{flex-shrink:0}
.overview-checklist{display:flex;flex-wrap:wrap;gap:6px 17px;list-style:none;margin:0;padding:8px clamp(16px,3vw,27px)}
.overview-checklist button{font:inherit;font-size:.85rem;text-decoration:underline;text-underline-offset:3px;color:var(--tt-text-secondary);border:0;background:none;min-height:34px;padding:4px 0;cursor:pointer}
.overview-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:16px 0;align-items:start}
.overview-grid>.panel{margin:0}
.overview-alerts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));gap:16px;margin:16px 0;align-items:stretch}
.overview-alerts>.panel{margin:0}
.overview-alerts:empty{display:none}
.overview-places .row{margin-bottom:10px}
.overview-category{display:grid;grid-template-columns:10px 1fr auto auto;gap:10px;align-items:center;width:100%;min-height:48px;border:0;border-top:1px solid var(--tt-border);background:none;text-align:left;color:var(--tt-ink);font:inherit;cursor:pointer;padding:8px 0}
.overview-category:hover{text-decoration:underline;text-underline-offset:3px}
.category-dot{width:9px;height:9px;background:var(--category-color);border-radius:50%}
.overview-category strong{color:var(--tt-ink);font-variant-numeric:tabular-nums}
.overview-places>p{font-size:.8rem;margin:8px 0 0}
.workspace-settings,.workspace-map{margin:16px 0}
.workspace-settings .fields{margin-top:18px}
.workspace-settings .btn{margin-top:14px}
.workspace-settings summary,.workspace-map summary{color:var(--tt-ink);font-weight:650;cursor:pointer}
.unsaved{margin:0 0 12px;font-size:.85rem}
@media(max-width:740px){.overview-grid{grid-template-columns:1fr}.overview-next{align-items:flex-start;flex-direction:column}.overview-next .row{width:100%}.workspace-actions{justify-content:flex-end}.workspace-header{align-items:flex-start;flex-wrap:wrap;gap:10px 16px}.workspace-header h1{flex:1 1 100%;font-size:clamp(1.55rem,7vw,2rem);line-height:1.15}.workspace-tabs{gap:clamp(7px,3vw,18px)}}
@media(max-width:390px){.workspace-tabs>button,.workspace-more summary{font-size:.77rem}.workspace-header h1{font-size:1.55rem}}
.first-run-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin:12px 0 16px;padding:10px 14px;border:1px solid var(--tt-border);border-radius:8px;font-size:13px;color:var(--tt-text-secondary)}
.link-button{border:0;background:none;padding:0;color:var(--tt-ink);font:600 13px var(--tt-font-sans);text-decoration:underline;cursor:pointer}
.fit-offer{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin:0 0 18px}.fit-offer h2{font-size:16px;margin:0 0 10px}.fit-offer-actions{display:flex;flex-wrap:wrap;gap:8px}.fit-offer p{margin:10px 0 0;font-size:12px}
</style>

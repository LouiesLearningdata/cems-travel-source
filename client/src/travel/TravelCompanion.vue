<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { askSenseRequest, focusAskSense } from '@/composables/askSense'
import { api,appendCompanionHistory,listCompanionHistory,type CompanionMessage } from '@/travel/service'
import { searchPeerRoutes } from '@/stories/service'
import VoiceButton from '@/components/common/VoiceButton.vue'
import TravelIcon from '@/components/common/TravelIcon.vue'
import TransportTicketCard from './TransportTicketCard.vue'
import EmergencyPlaybookCard from './EmergencyPlaybookCard.vue'
import { detectEmergencies } from '../../../server/shared/emergencyPlaybooks'
import { queryKnowledge } from '../../../server/shared/knowledgeQuery'
import HourlyWeatherCard from './HourlyWeatherCard.vue'
import { localTime } from '@/utils/hourlyWeather'
import { transportQuestion, type TransportAnswer, type TransportQuestion, type TransportTicket } from '../../../server/shared/transportTickets'
import { renderAssistantMarkdown } from '@/utils/markdown'
import { appNow } from '@/utils/clock'
import { clearCache,readCache,writeCache } from '@/utils/cache'
import { runCompanionTurn } from '@/utils/travelCompanion'
import { searchLocalSupplier,searchTravel,searchDayTours } from '@/utils/travelSearch'
import { travellerContext } from '@/onboarding/service'
import { localPreview } from '@/onboarding/service'
import { mentionsBookingCom } from '../../../server/shared/partnerSearch'
import { companionRouteLinks, extractCompanionRouteQuery, loadCompanionWeather, requestCompanionLocation, resolveCompanionTargets, type CompanionLocation, type CompanionTarget, type CompanionWeatherResult } from '@/utils/travelCompanionTools'
import { clone, datesBetween, destinationInfo, localDate, type TripRecord } from '../../../server/shared/travel'
import type { CompanionAdjustment, CompanionObservation, CompanionPayload, CompanionToolCall } from '../../../server/shared/travelCompanion'
import { buildItinerary, compareTransport, confirmItinerary, planningMessage, type PlanningDestination, type PlanningReply, type PlanningRequest } from './workspacePlanning'

const props = defineProps<{
  trip: TripRecord; editable: boolean; dirty: boolean; view?: string; day?: string
  applyAdjustment: (adjustment: CompanionAdjustment) => Promise<void>
  prepareAdjustment?: (adjustment: CompanionAdjustment) => Promise<PlanningReply>
  planTurn?: (request: PlanningRequest) => Promise<PlanningReply | null>
  /** First trip after onboarding: explain how the Agent will plan it before the first message. */
  firstTrip?: boolean
}>()
const emit = defineEmits<{ tickets:[TransportTicket[]]; navigate:[PlanningDestination] }>()
const auth = useAuthStore()
const now = ref(appNow())
const voiceActive = ref(false)
const opened = ref(false), draft = ref(''), busy = ref(false), applying = ref(false), progress = ref(''), error = ref(''), voiceError = ref(''), notice = ref('')
const messages=ref<CompanionMessage[]>([]), unsavedMessages=ref<CompanionMessage[]>([])
const historyLoading=ref(false), historySaving=ref(false), historyReadError=ref(false), historyWriteError=ref(false)
const olderCursor=ref<number>()
let historyLoaded=false, historyGeneration=0, loadingOlder=false
const pendingOrigin=ref<TransportQuestion|null>(null), originCity=ref('')
let lastTransport:TransportQuestion|null=null
const panel = ref<HTMLElement>(), log = ref<HTMLElement>(), input = ref<HTMLTextAreaElement>()
const location = ref<CompanionLocation|null>(null), locating = ref(false), locationError = ref(''), manualOrigin = ref('')
const target = ref<CompanionTarget|null>(null), candidates = ref<CompanionTarget[]>([]), targetNote = ref('')
const weather = ref<CompanionWeatherResult|null>(null), adjustment = ref<CompanionAdjustment|null>(null)
/** On the day itself, the first located stop also gets an hourly reading from the current local time. */
const hourlyStop=computed(()=>{
  const value=weather.value,reading=value?.readings.find(item=>item.kind!=='unavailable')||value?.readings[0]
  if(!value||!reading||value.date!==localDate(appNow(),props.trip.data.timeZone))return null
  return {place:reading.place,latitude:reading.latitude,longitude:reading.longitude,date:value.date,timeZone:props.trip.data.timeZone,from:localTime(appNow(),props.trip.data.timeZone)}
})
let controller: AbortController | null = null, locationController: AbortController | null = null, voiceBase = ''
let planningOperation: AbortController | null = null
const narrow = ref(false)
const minimized=ref(false)
const expanded=computed(()=>opened.value&&!minimized.value)
const choices=ref<NonNullable<PlanningReply['choices']>>([])
type GuidanceOption={label:string;message:string;icon:'calendar'|'heart'|'bed'|'map'|'rain'|'train';transport?:TransportQuestion}
const transportBack:TransportQuestion={direction:'roundtrip'}
const guidance=computed<{question:string;options:GuidanceOption[]}>(()=>{
  if(props.trip.data.candidate)return {question:t('这版草案下一步怎么做？','What would you like to do with this draft?'),options:[
    {icon:'calendar',label:t('查看草案','Review draft'),message:t('查看日程草案','Open itinerary draft')},
    ...(props.editable?[{icon:'heart' as const,label:t('确认保存这版','Save this itinerary'),message:t('确认保存正式行程','Confirm itinerary')}]:[]),
  ]}
  if(props.view==='places'&&Object.values(props.trip.data.selected).some(value=>value==='want'||value==='must'))return {
    question:t('按已经选好的景点排日程？','Build around your chosen places?'),options:[
      ...(props.editable?[{icon:'calendar' as const,label:t('生成日程草案','Build itinerary draft'),message:t('生成日程草案','Generate itinerary draft')}]:[]),
      {icon:'bed',label:t('查看住宿','View stay'),message:t('打开住宿','Open stay')},
    ]}
  /* Figma 10 · A5: a trip that already has a plan is asked what should change. */
  if(props.trip.data.itinerary.length)return {question:t(`${place.value}要怎么调整？`,`What should change in ${place.value}?`),options:[
    {icon:'rain',label:t(`按天气调整${dayName.value}`,`Rework ${dayName.value} for the weather`),message:t(`看看${queryDate.value}的天气，需要的话调整那天的安排`,`Check the weather on ${queryDate.value} and adjust that day if needed`)},
    ...(props.editable?[{icon:'calendar' as const,label:t('把选好的景点排进日程','Turn saved places into a day plan'),message:t('生成日程草案','Generate itinerary draft')}]:[]),
    {icon:'train',label:t('往返交通','Trains and flights there and back'),message:t('查看往返交通','Find round-trip transport'),transport:transportBack},
  ]}
  return {question:t('这趟旅行想先安排什么？','What should we plan first?'),options:[
    {icon:'heart',label:t('选必去景点','Choose must-sees'),message:t('打开景点','Open places')},
    {icon:'map',label:t('按我的偏好推荐','Recommend for me'),message:t('按我的偏好推荐景点','Recommend places')},
    {icon:'bed',label:t('查看住宿','View stay'),message:t('打开住宿','Open stay')},
    ...(props.editable?[{icon:'calendar' as const,label:t('生成日程草案','Build itinerary draft'),message:t('生成日程草案','Generate itinerary draft')}]:[]),
    ...(props.view!=='places'?[{icon:'train' as const,label:t('往返交通','Round-trip transport'),message:t('查看往返交通','Find round-trip transport'),transport:transportBack}]:[]),
  ]}

})
/** Where the trip goes and which day is in view, for the "Looking at" chip and the A5 heading. */
const place=computed(()=>props.trip.data.destination==='custom'?props.trip.data.customDestination?.city||t('这里','here'):t(destinationInfo[props.trip.data.destination].name,destinationInfo[props.trip.data.destination].local))
const dayName=computed(()=>{const date=queryDate.value+'T12:00:00Z';return formatDate(date,{timeZone:'UTC',weekday:'short'})+' '+formatDate(date,{timeZone:'UTC',day:'numeric'})})
/** The welcome screen: nothing said yet and no follow-up choices from the last answer. */
/** Seconds since the current request started, for the status line (Figma 10 · A2). */
const elapsed=ref(0)
let elapsedTimer:ReturnType<typeof setInterval>|undefined
watch(busy,running=>{clearInterval(elapsedTimer);elapsed.value=0;if(running){const started=Date.now();elapsedTimer=setInterval(()=>{elapsed.value=Math.round((Date.now()-started)/1000)},1000)}})
onUnmounted(()=>clearInterval(elapsedTimer))
/** Follow-up choices from the planner carry no transport question; guidance options may. */
function transportOf(option:object){return 'transport' in option?(option as GuidanceOption).transport:undefined}
const welcome=computed(()=>!messages.value.length&&!choices.value.length)
/** Drag the sheet down by its header to close it (phones only). */
let dragFrom=0,dragBy=0
function dragStart(event:PointerEvent){
  if(!narrow.value||(event.target as HTMLElement).closest('button')||!panel.value)return
  dragFrom=event.clientY;dragBy=0;panel.value.style.transition='none'
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}
function dragMove(event:PointerEvent){if(!dragFrom||!panel.value)return;dragBy=Math.max(0,event.clientY-dragFrom);panel.value.style.transform=`translateY(${dragBy}px)`}
function dragEnd(){
  if(!dragFrom||!panel.value)return
  dragFrom=0;panel.value.style.transition='';panel.value.style.transform=''
  if(dragBy>90)close()
}
let viewport: MediaQueryList | undefined, previousFocus: HTMLElement | null = null
function updateViewport(){narrow.value=!!viewport?.matches}
onMounted(()=>{viewport=window.matchMedia('(max-width: 760px)');updateViewport();viewport.addEventListener('change',updateViewport)})
onUnmounted(()=>viewport?.removeEventListener('change',updateViewport))
let clockTimer: ReturnType<typeof setInterval> | undefined
let chooseTarget: ((target: CompanionTarget) => void) | null = null
const origin = computed(() => manualOrigin.value.trim() || location.value)
const links = computed(() => target.value && origin.value ? companionRouteLinks(target.value, origin.value) : [])
const queryDate = computed(() => {
  if(props.day)return props.day
  const today = localDate(now.value, props.trip.data.timeZone)
  return today < props.trip.data.startDate ? props.trip.data.startDate : today > props.trip.data.endDate ? props.trip.data.endDate : today
})
const changes = computed(() => {
  if (!adjustment.value) return []
  const before = props.trip.data.itinerary, after = adjustment.value.items
  return [
    ...before.filter(item => !after.some(next => next.id === item.id)).map(item => ({ id:item.id, name:item.name, text:`${t('移除')} ${item.date} ${item.start}` })),
    ...after.flatMap(item => {
      const old = before.find(row => row.id === item.id)
      if (!old) return [{ id:item.id, name:item.name, text:`${t('新增：')} ${item.date} ${item.start} · ${item.durationMinutes} ${t('分钟')}` }]
      return old.date !== item.date || old.start !== item.start || old.durationMinutes !== item.durationMinutes ? [{ id:item.id, name:item.name, text:`${old.date} ${old.start} · ${old.durationMinutes} ${t('分钟')} → ${item.date} ${item.start} · ${item.durationMinutes} ${t('分钟')}` }] : []
    }),
  ]
})
function stop() { controller?.abort(new DOMException(t('已停止本次查询'), 'AbortError')) }
function cancelAll() { stop(); locationController?.abort(); chooseTarget = null; candidates.value = []; clearInterval(clockTimer); clockTimer = undefined }
async function open() {
  minimized.value=false
  if(opened.value){await nextTick();(narrow.value?panel.value:input.value)?.focus({preventScroll:true});return}
  previousFocus=document.activeElement instanceof HTMLElement?document.activeElement:null
  opened.value=true
  now.value=new Date()
  clearInterval(clockTimer)
  clockTimer=setInterval(()=>{now.value=new Date()},60000)
  if(!historyLoaded){
    if(!unsavedMessages.value.length){
      unsavedMessages.value=readCache<CompanionMessage[]>(pendingKey())??[]
      const existing=new Set(messages.value.map(entry=>entry.id))
      messages.value.push(...unsavedMessages.value.filter(entry=>!existing.has(entry.id)))
    }
    await restoreHistory()
  }
  void saveHistory()
  await nextTick()
  if(narrow.value)panel.value?.focus({preventScroll:true})
  else input.value?.focus({preventScroll:true})
}
function pendingKey(){return 'companion-outbox:'+auth.uid+':'+props.trip.id}
function saveOutbox(){
  const key=pendingKey()
  if(unsavedMessages.value.length)writeCache(key,unsavedMessages.value)
  else clearCache(key)
}
async function restoreHistory(before?:number){
  if(!auth.uid||historyLoading.value)return
  const tripId=props.trip.id,uid=auth.uid,generation=historyGeneration
  const current=()=>generation===historyGeneration&&auth.uid===uid&&props.trip.id===tripId
  const scrollHeight=log.value?.scrollHeight??0, scrollTop=log.value?.scrollTop??0
  historyLoading.value=true
  historyReadError.value=false
  loadingOlder=before!==undefined
  try{
    const result=await listCompanionHistory(tripId,uid,before)
    if(!current())return
    const savedIds=new Set(result.entries.map(entry=>entry.id))
    messages.value=[...result.entries,...messages.value.filter(entry=>!savedIds.has(entry.id))]
    olderCursor.value=result.before
    historyLoaded=true
    if(loadingOlder){
      await nextTick()
      if(current()&&log.value)log.value.scrollTop=scrollTop+log.value.scrollHeight-scrollHeight
    }
  }catch{
    if(current())historyReadError.value=true
  }finally{
    if(current()){historyLoading.value=false;loadingOlder=false}
  }
}
async function saveHistory(){
  if(!auth.uid||historySaving.value||!unsavedMessages.value.length)return
  const tripId=props.trip.id,uid=auth.uid,generation=historyGeneration
  const current=()=>generation===historyGeneration&&auth.uid===uid&&props.trip.id===tripId
  historySaving.value=true
  historyWriteError.value=false
  try{
    while(current()&&unsavedMessages.value.length){
      const entries=unsavedMessages.value.slice(0,100).map(entry=>clone(entry))
      await appendCompanionHistory(tripId,uid,entries)
      if(!current())return
      unsavedMessages.value=unsavedMessages.value.slice(entries.length)
      saveOutbox()
    }
  }catch{
    if(current())historyWriteError.value=true
  }finally{
    if(current())historySaving.value=false
  }
}
/** Emergency guide for an assistant reply, from the traveller message just before it. */
function emergencyAt(index:number){
  const previous=messages.value[index-1]
  return messages.value[index]?.role==='assistant'&&previous?.role==='user'?detectEmergencies(previous.content)[0]:undefined
}
function addMessage(role:CompanionMessage['role'],content:string,tickets?:TransportTicket[],persist=true){
  const record={id:crypto.randomUUID(),role,content:content.slice(0,12000),...(tickets?.length?{tickets}:{})}
  messages.value.push(record)
  if(!persist)return
  unsavedMessages.value.push(record)
  saveOutbox()
  void saveHistory()
}
function publishResult(result:PlanningReply){
  const escape=(value:string)=>value.replace(/[\\`*_\[\]{}()<>]/g,'\\$&').replace(/\s+/g,' ').trim()
  const receipt=result.receipt?['> **'+escape(result.receipt.title)+'**','>',...result.receipt.lines.map(line=>'> - '+escape(line))].join('\n'):''
  const content=[result.text,receipt].filter(Boolean).join('\n\n')
  if(content)addMessage('assistant',content,result.tickets)
  if(result.tickets?.length)emit('tickets',result.tickets)
  choices.value=result.choices??[]
  if(result.destination)emit('navigate',result.destination)
}
function close(restoreFocus=true) {
  if(!opened.value)return
  opened.value=false
  minimized.value=false
  cancelAll()
  if(restoreFocus)void nextTick(()=>{if(previousFocus?.isConnected)previousFocus.focus();else focusAskSense()})
}
/** The page the assistant opened stays visible: on phones the sheet steps aside until Ask Sense is tapped again. */
function revealPage(_label:string){
  if(narrow.value&&opened.value){input.value?.blur();minimized.value=true}
}
/** Open the assistant and send a request prepared elsewhere on the page (e.g. the day briefing's route adjustment). */
async function ask(text:string){await open();if(busy.value)return;await send(text)}
/** The tab bar's Ask Sense button opens this assistant on the trip workspace. */
watch(askSenseRequest,()=>{void open()})
defineExpose({open,revealPage,ask})
function keyboard(event: KeyboardEvent) {
  if (event.key === 'Escape') { event.preventDefault(); close(); return }
  if (!narrow.value) return
  if (event.key !== 'Tab') return
  const focusable = [...(panel.value?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],textarea:not(:disabled),input:not(:disabled)') || [])].filter(element => element.getClientRects().length)
  const first = focusable[0], last = focusable[focusable.length - 1]
  if (!first) { event.preventDefault(); panel.value?.focus() }
  else if (!panel.value?.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus() }
  else if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.value)) { event.preventDefault(); last?.focus() }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
}
async function locate(signal?: AbortSignal) {
  const operation = new AbortController()
  locationController?.abort(); locationController = operation
  const abort = () => operation.abort(signal?.reason)
  signal?.addEventListener('abort', abort, { once:true })
  if (signal?.aborted) abort()
  locating.value = true; locationError.value = ''
  try {
    const fix = await requestCompanionLocation(operation.signal)
    operation.signal.throwIfAborted()
    location.value = fix; manualOrigin.value = ''
  } catch (cause) {
    if (!operation.signal.aborted) locationError.value = cause instanceof Error ? cause.message : t('未取得定位，请填写出发地。')
  } finally {
    signal?.removeEventListener('abort', abort)
    if (locationController === operation) { locating.value = false; locationController = null }
  }
}
function pick(value: CompanionTarget) { chooseTarget?.(value) }
async function selectTarget(values: CompanionTarget[], signal: AbortSignal): Promise<CompanionTarget> {
  signal.throwIfAborted(); candidates.value = values; progress.value = t('请先选择你要去的地点')
  try {
    return await new Promise<CompanionTarget>((resolve, reject) => {
      const abort = () => { chooseTarget = null; reject(signal.reason) }
      chooseTarget = value => { signal.removeEventListener('abort', abort); chooseTarget = null; resolve(value) }
      signal.addEventListener('abort', abort, { once:true })
    })
  } finally { candidates.value = [] }
}
async function resolveTarget(query: string, trip: TripRecord, signal: AbortSignal, confirm = true) {
  const result = await resolveCompanionTargets(query, trip.data, null, signal)
  signal.throwIfAborted(); targetNote.value = result.note
  if (!result.targets.length) throw new Error(t('暂未找到目标，请补充具体地点名称。'))
  const selected = confirm || result.targets.length > 1 ? await selectTarget(result.targets, signal) : result.targets[0]
  signal.throwIfAborted(); target.value = selected; targetNote.value = selected.verified ? t('目标已确定；路线、交通时刻和营业情况请在 Google 中确认。') : result.note
  return { selected, result }
}
async function execute(call: CompanionToolCall, trip: TripRecord, signal: AbortSignal): Promise<CompanionObservation> {
  if(call.tool==='search_partner'||call.tool==='search_dida')return {...call,ok:true,data:await searchLocalSupplier(call.tool,call.args,signal)}
  if(call.tool==='search_day_tours')return{...call,ok:true,data:await searchDayTours(call.args,signal)}
  if (call.tool === 'search_peer_routes') return { ...call, ok:true, data:await searchPeerRoutes(call.args.query,call.args.country) }
  if (call.tool === 'search_travel_info') return { ...call, ok:true, data:await searchTravel(call.args, signal) }
  if (call.tool === 'query_knowledge') return { ...call, ok:true, data:queryKnowledge(call.args, locale.value==='en-US'?'en':'zh') }
  if (call.tool === 'get_weather') {
    const value = await loadCompanionWeather(trip.data, call.args.date || queryDate.value, null, signal)
    signal.throwIfAborted(); weather.value = value
    const available = value.readings.some(reading => reading.kind !== 'unavailable')
    return { ...call, ok:available, data:value, ...(available ? {} : { error:t('未取得对应地点和日期的可用天气，不能判断当天晴雨。') }) }
  }
  const { selected, result } = await resolveTarget(call.args.query, trip, signal)
  if (!selected.verified || selected.latitude === null || selected.longitude === null) return { ...call, ok:false, error:t('此地点尚未核实坐标，请在 Google 确认。不能直接加入正式行程。') }
  const candidates = result.targets.filter(row => row.verified && row.latitude !== null && row.longitude !== null).map(row => ({ id:row.id, name:row.name, latitude:row.latitude, longitude:row.longitude, ...(row.address ? { address:row.address } : {}), ...(row.sourceUrl ? { sourceUrl:row.sourceUrl } : {}) }))
  return { ...call, ok:true, data:{ candidates, selectedId:selected.id, note:result.note } }
}
function submitKey(event: KeyboardEvent) { if(event.isComposing||event.keyCode===229)return;event.preventDefault();void send() }
function submitOrigin(){
  const city=originCity.value.trim()
  if(!pendingOrigin.value||!city)return
  void send(city,{...pendingOrigin.value,origin:city})
}
async function send(text = draft.value, requestedTransport?:TransportQuestion) {
  const message = text.trim()
  if (!message || busy.value || applying.value || voiceActive.value || historyLoading.value) return
  const trip = clone(props.trip), uid = auth.uid, operation = new AbortController()
  controller = operation
  const timer = setTimeout(() => operation.abort(new DOMException(t('查询用时较长，请重试'), 'TimeoutError')), 180000)
  const current = () => controller === operation && uid === auth.uid && trip.id === props.trip.id &&
    (planningOperation === operation || trip.version === props.trip.version)
  const history = messages.value.filter(item=>item.content).slice(-8).map(({role,content}) => ({role,content:content.slice(0,8000)}))
  const previous=history.at(-1)
  const bookingDetails=previous?.role==='assistant'&&mentionsBookingCom(previous.content)&&/[?？]\s*$/.test(previous.content)
    && /入住|退房|所在国|居住|间房|位成人|人间|\d+\s*(?:人|位|间|晚)|[两一二三四五六]人|\d{4}-\d{2}-\d{2}|\b(?:rooms?|adults?|nights?|CHF|EUR|GBP|USD|CNY)\b/i.test(message)
  // Local preview: flight and hotel questions go to the assistant, which searches Dida.
  const supplierTurn=!requestedTransport&&/\bdida\b|航班|机票|酒店|\b(?:flights?|hotels?)\b/i.test(message)
  const bookingTurn=localPreview&&!requestedTransport&&(mentionsBookingCom(message)||bookingDetails)||supplierTurn
  choices.value=[]
  addMessage('user',message); draft.value = ''; busy.value = true; error.value = ''; voiceError.value = ''; notice.value = ''; adjustment.value = null; target.value = null; candidates.value = []; targetNote.value = ''
  try {
    const question=requestedTransport||transportQuestion(message)||(
      lastTransport&&/^(?:那?票价|那?多少钱|费用呢|价格呢|fare\??|how much\??)[？?。]*$/i.test(message)?lastTransport:null)
    const askedBasics = history.at(-1)?.role==='assistant'&&/从哪个城市出发|实际有几人出发|What city are you leaving from|How many people are travelling/i.test(history.at(-1)?.content??'')
    const usePlanner = props.planTurn && !requestedTransport && !pendingOrigin.value &&
      (buildItinerary.test(message)||compareTransport.test(message)||confirmItinerary.test(message)||askedBasics||
      (planningMessage.test(message)&&(!question||/改成|出发城市|出发地|从.{1,25}出发|depart(?:ing)? from/i.test(message))))
    pendingOrigin.value=null
    if(!bookingTurn&&question&&!usePlanner){
      progress.value=t('正在查班次和票价…','Checking times and fares…')
      const answer=await api<TransportAnswer>(`/trips/${trip.id}/transport`,question,{signal:operation.signal,timeoutMs:27000})
      if(!current())return
      if(answer.missing==='origin'){
        pendingOrigin.value=question
        originCity.value=''
        addMessage('assistant',t('这趟旅行从哪个城市出发？','What city are you leaving from?'))
      }else if(answer.missing==='destination'){
        addMessage('assistant',t('先在行程中选定到达的城市或景点。','Choose a destination city or stop in the itinerary first.'))
      }else if(answer.missing==='dates'){
        addMessage('assistant',t('请先保存出发和返回日期。','Save your departure and return dates first.'))
      }else{
        lastTransport=question
        publishResult({text:t('往返交通','Round-trip transport'),tickets:answer.tickets,
          destination:{section:'plan',day:answer.tickets[0]?.date}})
      }
      return
    }
    if(!bookingTurn&&usePlanner&&props.planTurn){
      planningOperation=operation
      progress.value=t('正在读取当前行程…','Reading your current itinerary…')
      const result=await props.planTurn({message,history,signal:operation.signal,progress:value=>{if(current())progress.value=value}})
      if(!current()||operation.signal.aborted)return
      if(result){
        publishResult(result)
        return
      }
      planningOperation=null
    }
    const routeQuery = bookingTurn ? null : extractCompanionRouteQuery(message, trip.data)
    if (routeQuery) {
      progress.value = t('正在查找地点与出发位置…')
      const [, resolved] = await Promise.all([manualOrigin.value.trim() ? Promise.resolve() : locate(operation.signal), resolveTarget(routeQuery, trip, operation.signal, false)])
      operation.signal.throwIfAborted()
      if (current()) addMessage('assistant',`${/下一站/.test(message)?t('按已保存安排，'):''}${resolved.selected.verified?t('已找到'):t('可在 Google 确认')} ${resolved.selected.name}。${origin.value ? t('请选择下方交通方式，在 Google 查看路线与班次。') : t('请授权定位或填写出发地，再选择交通方式。')}`)
      return
    }
    const observations: CompanionObservation[] = []
    let searchedBooking=false
    const traveller = await travellerContext()
    const payload: CompanionPayload = { locale:locale.value, message, history, observations, location:null, ...(traveller ? { traveller } : {}) }
    const result = await runCompanionTurn(payload, trip, {
      request:(body, signal) => api(`/trips/${trip.id}/companion`, body, { signal, timeoutMs:100000 }),
      execute:(call, signal) => {
        if(call.tool==='search_partner'||call.tool==='search_dida') searchedBooking=true
        return execute(call, trip, signal)
      },
      onProgress:value => { if (current()) progress.value = value },
    }, operation.signal)
    if (!current()) return
    if (searchedBooking||bookingTurn) {
      if(result.reply)addMessage('assistant',result.reply,undefined,!searchedBooking)
      return
    }
    if (result.adjustment&&props.prepareAdjustment&&props.editable){
      planningOperation=operation
      const prepared=await props.prepareAdjustment(result.adjustment)
      if(current()&&!operation.signal.aborted)publishResult(prepared)
    }else{
      if (result.reply) addMessage('assistant',result.reply)
      adjustment.value = result.adjustment
    }
  } catch (cause) {
    if (current()) {
      error.value = operation.signal.aborted ? operation.signal.reason instanceof Error && operation.signal.reason.name === 'TimeoutError' ? t('查询用时较长，请重试。行程尚未改动。') : t('已停止查询，行程尚未改动。') : cause instanceof Error ? cause.message : t('查询暂未完成，请重试。')
    }
  } finally {
    clearTimeout(timer)
    if (controller === operation) { controller = null; busy.value = false; progress.value = ''; candidates.value = []; chooseTarget = null }
    if(planningOperation===operation)planningOperation=null
  }
}
async function apply() {
  const proposal = adjustment.value
  if (!proposal || applying.value || !props.editable || props.dirty || proposal.baseVersion !== props.trip.version) return
  applying.value = true; error.value = ''
  try { await props.applyAdjustment(proposal); adjustment.value = null; notice.value = t('已将这份调整保存到正式行程。') }
  catch (cause) { error.value = cause instanceof Error ? cause.message : t('保存未完成，请重试。') }
  finally { applying.value = false }
}
function voiceResult(text: string) { if(busy.value||applying.value||!opened.value)return;draft.value = [voiceBase, text].filter(Boolean).join(' ').slice(0,4000) }
watch([() => props.trip.id, () => auth.uid], () => {
  cancelAll()
  historyGeneration++;historyLoaded=false;loadingOlder=false;olderCursor.value=undefined
  historyLoading.value=false;historySaving.value=false;historyReadError.value=false;historyWriteError.value=false
  unsavedMessages.value=[]
  choices.value=[];minimized.value=false
  opened.value = false; messages.value = []; pendingOrigin.value=null; lastTransport=null; draft.value = ''; target.value = null; weather.value = null; adjustment.value = null; location.value = null; manualOrigin.value = ''; error.value = ''; notice.value = ''
})
watch(() => props.trip.version, () => { if(controller!==planningOperation)stop(); pendingOrigin.value=null; lastTransport=null; adjustment.value = null; weather.value = null })
watch(locale, () => { stop(); adjustment.value = null; weather.value = null })
watch(() => [messages.value.length, busy.value, candidates.value.length, weather.value, adjustment.value], async () => { if(loadingOlder)return;await nextTick(); log.value?.scrollTo({ top:log.value.scrollHeight, behavior:'smooth' }) })
onUnmounted(()=>{historyGeneration++;cancelAll()})
</script>

<template>
  <Teleport to="body">
    <div v-if="expanded" :class="narrow?'companion-backdrop':'companion-corner'" @click.self="narrow&&close()">
      <section id="travel-companion" ref="panel" class="companion" :class="{'companion-sheet':narrow}" :role="narrow?'dialog':'complementary'" :aria-modal="narrow?true:undefined" aria-labelledby="companion-title" tabindex="-1" @keydown="keyboard">
        <header class="sense-head companion-header" @pointerdown="dragStart" @pointermove="dragMove" @pointerup="dragEnd" @pointercancel="dragEnd">
          <span v-if="narrow" class="sense-grabber" aria-hidden="true"></span>
          <div class="sense-title"><span class="sense-orb" aria-hidden="true"><TravelIcon name="sparkles" :size="18" /></span><h2 id="companion-title">{{ t('问问 Sense','Ask Sense') }}</h2></div>
          <div class="sense-actions"><button type="button" class="sense-round" :aria-label="t('收起助手','Close assistant')" @click="close()"><TravelIcon name="close" :size="18" /></button></div>
        </header>
        <p class="sense-looking companion-looking"><TravelIcon name="map" :size="14" />{{ t('正在看：','Looking at:') }} <strong>{{ trip.data.title }} · {{ dayName }}</strong></p>
        <div ref="log" class="companion-log" role="log" aria-live="polite" aria-relevant="additions">
          <p v-if="historyLoading" class="companion-status" role="status">{{ t('正在读取对话记录…','Loading conversation…') }}</p>
          <button v-if="olderCursor&&!historyLoading" type="button" class="btn small" :disabled="busy" @click="restoreHistory(olderCursor)">{{ t('更早的对话','Earlier messages') }}</button>
          <button v-if="historyReadError" type="button" class="btn small" @click="restoreHistory()">{{ t('历史读取失败，重试','Retry loading history') }}</button>
          <article v-for="(message,index) in messages" :key="message.id" class="companion-message" :class="message.role">
            <small>{{ message.role==='user'?t('我','You'):t('Sense','Sense') }}</small>
            <p v-if="message.role==='user'">{{ message.content }}</p>
            <template v-else>
              <div v-if="!message.tickets?.length||!message.content.startsWith('{\u0022transport\u0022:')" class="companion-markdown" v-html="renderAssistantMarkdown(message.content)" />
              <div v-if="message.tickets?.length" class="companion-tickets"><TransportTicketCard v-for="ticket in message.tickets" :key="ticket.mode+ticket.direction" :ticket="ticket" /></div>
              <EmergencyPlaybookCard v-if="emergencyAt(index)" :playbook="emergencyAt(index)!" />
            </template>
          </article>
          <form v-if="pendingOrigin" class="companion-card companion-ticket-origin" @submit.prevent="submitOrigin">
            <label for="ticket-origin">{{ t('出发城市','Departure city') }}</label>
            <div>
              <input id="ticket-origin" v-model="originCity" maxlength="120" autocomplete="off" required />
              <button type="submit" :disabled="busy||!originCity.trim()">{{ t('查班次','Find services') }}</button>
            </div>
          </form>
          <div v-if="candidates.length" class="companion-card"><span class="companion-kicker">{{ t("确认目标地点") }}</span><h3>{{ t("你要去的是哪一处？") }}</h3><p>{{ t(targetNote) }}</p><button v-for="candidate in candidates" :key="candidate.id" type="button" class="companion-choice" @click="pick(candidate)"><span><strong>{{ candidate.name }}</strong><small>{{ candidate.address || (candidate.verified?t('已找到地点坐标'):t('地点尚未核实，请在 Google 确认')) }}</small></span><TravelIcon name="chevron" :size="16" /></button></div>
          <section v-if="target" class="companion-card" :aria-label="t('Google 路线选择')"><span class="companion-kicker">GOOGLE MAPS</span><h3>{{ target.name }}</h3><p>{{ t(targetNote) }}</p><p v-if="location&&!manualOrigin" class="companion-meta">{{ t("起点：本次定位 · 精度约") }} {{ Math.round(location.accuracy) }} {{ t("米") }}</p><div class="companion-origin"><button type="button" :disabled="locating" @click="locate()"><TravelIcon name="pin" :size="16" />{{ locating?t('定位中…'):location?t('更新定位'):t('使用当前位置') }}</button><label>{{ t("或填写出发地") }}<input v-model="manualOrigin" maxlength="300" :placeholder="t('酒店、车站或地址')" /></label></div><p v-if="locationError" class="companion-error" role="alert">{{ locationError }}</p><div v-if="links.length" class="companion-routes"><a v-for="link in links" :key="link.mode" :href="link.url" target="_blank" rel="noopener noreferrer">{{ link.label }}<TravelIcon name="arrow" :size="15" /></a></div><p v-else class="companion-meta">{{ t("取得位置或填写出发地后，即可选择交通方式。") }}</p><p class="companion-meta">{{ t("由你打开 Google 选择路线与班次。当前位置仅本次使用。") }}</p></section>
          <section v-if="weather" class="companion-card" :aria-label="t('天气依据')"><span class="companion-kicker">WEATHER & YOUR DAY</span><h3>{{ weather.date }} {{ t("· 行程地点天气") }}</h3><div v-for="reading in weather.readings" :key="reading.place" class="companion-weather"><strong>{{ reading.place }}</strong><span>{{ reading.summary }}</span><small>{{ reading.kind==='forecast'?t('天气预报'):reading.kind==='climate'?t('历史参考，不能判断当天晴雨'):t('暂不可用') }} · <a v-if="reading.sourceUrl" :href="reading.sourceUrl" target="_blank" rel="noopener noreferrer">{{ reading.source }}</a><span v-else>{{ reading.source }}</span></small><small>{{ reading.note }}</small></div><HourlyWeatherCard v-if="hourlyStop" :key="hourlyStop.date+hourlyStop.place" v-bind="hourlyStop" /><p>{{ weather.note }}</p><p class="companion-meta">{{ t("查询于") }} {{ formatDate(weather.fetchedAt,{timeZone:trip.data.timeZone,dateStyle:'medium',timeStyle:'short'}) }} {{ t("· 旅行时区") }} {{ trip.data.timeZone }}</p></section>
          <section v-if="adjustment" class="companion-card companion-adjustment" :aria-label="t('待确认行程调整')"><span class="companion-kicker">{{ t("待你确认") }}</span><h3>{{ t("这次会改变这些安排") }}</h3><p>{{ adjustment.reason }}</p><ul><li v-for="change in changes" :key="change.id"><strong>{{ change.name }}</strong><span>{{ change.text }}</span></li></ul><details><summary>{{ t("查看调整后的完整行程") }}</summary><div v-for="date in datesBetween(trip.data.startDate,trip.data.endDate)" :key="date" class="companion-day"><strong>{{ date }}</strong><p v-for="item in adjustment.items.filter(row=>row.date===date).sort((a,b)=>a.start.localeCompare(b.start))" :key="item.id">{{ item.start }} · {{ item.name }}{{ item.locked?t(' · 已锁定'):'' }}</p></div></details><p v-for="warning in adjustment.warnings" :key="warning" class="companion-meta">{{ warning }}</p><p v-if="dirty" class="companion-error">{{ t("请先保存工作区中的编辑，再重新提出调整。") }}</p><p v-else-if="!editable" class="companion-meta">{{ t("你目前为只读成员，可以查看建议；保存需要编辑权限。") }}</p><div class="companion-actions"><button type="button" :disabled="applying" @click="adjustment=null">{{ t("暂不调整") }}</button><button type="button" class="companion-primary" :disabled="applying||dirty||!editable||adjustment.baseVersion!==trip.version" @click="apply">{{ applying?t('正在保存…'):t('确认并保存调整') }}</button></div></section>
          <section v-if="!busy&&!historyLoading&&!pendingOrigin&&!adjustment" :class="welcome?'companion-welcome':'companion-guidance'">
            <div v-if="firstTrip&&welcome" class="companion-first-trip"><strong>{{ t('你的第一次旅行已创建。我会这样陪你做方案：','Your first trip is ready. Here is how I will plan it with you:') }}</strong><ol><li>{{ t('先选景点：你可以自己标「必去」，也可以让我按你的偏好推荐。','Pick places: mark your must-sees, or let me recommend some based on your preferences.') }}</li><li>{{ t('查往返交通和天气：从你的出发城市比较火车和航班，看每天的天气。','Check transport and weather: compare trains and flights from where you leave, and look at each day’s forecast.') }}</li><li>{{ t('排每天的行程：户外景点放在天气好的时段，并提醒每个地点要注意什么。','Build each day: outdoor stops go in the best weather, with a note on what to watch for at each stop.') }}</li></ol></div>
            <template v-if="welcome">
              <h3 class="sense-heading">{{ guidance.question }}</h3>
              <button v-for="option in guidance.options" :key="option.message" type="button" class="sense-suggestion" :disabled="applying||voiceActive" @click="send(option.message,option.transport)"><span class="sense-suggestion-icon"><TravelIcon :name="option.icon" :size="18" /></span><span>{{ option.label }}</span><TravelIcon name="chevron" :size="16" /></button>
              <button v-if="localPreview&&view==='stays'" type="button" class="sense-suggestion" :disabled="applying||voiceActive" @click="send(t('用 Booking.com 查这趟旅行的住宿','Search Booking.com for stays on this trip'))"><span class="sense-suggestion-icon"><TravelIcon name="bed" :size="18" /></span><span>{{ t('查 Booking.com 住宿','Search Booking.com stays') }}</span><TravelIcon name="chevron" :size="16" /></button>
              <p class="sense-privacy"><TravelIcon name="lock" :size="16" />{{ trip.data.travelerCount>1?t('这趟旅行的成员都能看到它。草案要你保存后才会改动行程。','Everyone on this trip can see it. Drafts only change it after you save.'):t('草案要你保存后才会改动行程。','Drafts only change the trip after you save.') }}</p>
            </template>
            <template v-else>
              <p v-if="!choices.length">{{ guidance.question }}</p>
              <div class="companion-prompts">
                <button v-for="option in (choices.length?choices:guidance.options)" :key="option.message" type="button" :disabled="applying||voiceActive" @click="send(option.message,transportOf(option))">{{ option.label }}</button>
                <button v-if="localPreview&&view==='stays'&&!choices.length" type="button" :disabled="applying||voiceActive" @click="send(t('用 Booking.com 查这趟旅行的住宿','Search Booking.com for stays on this trip'))">{{ t('查 Booking.com 住宿','Search Booking.com stays') }}</button>
              </div>
            </template>
          </section>
          <button v-if="historyWriteError" type="button" class="btn small" :disabled="historySaving" @click="saveHistory">{{ t('对话尚未保存，重试','Retry saving messages') }}</button>
          <p v-if="busy" class="companion-status companion-thinking" role="status"><span class="companion-dot" aria-hidden="true"></span>{{ t(progress) }} · {{ elapsed }} s</p><p v-if="error" class="companion-error" role="alert">{{ t(error) }}</p><p v-if="notice" class="companion-status" role="status">{{ t(notice) }}</p>
        </div>
        <form class="companion-form" @submit.prevent="send()">
          <div class="sense-composer">
            <textarea id="companion-message" ref="input" v-model="draft" rows="1" maxlength="4000" :aria-label="t('给 Sense 的消息','Message Sense')"
              :placeholder="t('问问这趟旅行…','Ask about this trip…')" :disabled="busy||applying||historyLoading" :readonly="voiceActive" @keydown.enter.exact="submitKey" />
            <VoiceButton v-if="!busy&&!applying" compact :show-error="false" @active="voiceActive=$event" @start="voiceBase=draft.trim();voiceError=''" @result="voiceResult" @error="voiceError=$event" />
            <button v-if="busy" type="button" class="companion-stop" @click="stop"><span aria-hidden="true">■</span>{{ t('停止','Stop') }}</button>
            <button v-else type="submit" class="sense-send" :disabled="!draft.trim()||applying||voiceActive" :aria-label="t('发送','Send')"><TravelIcon name="arrow" :size="18" /></button>
          </div>
          <p v-if="voiceError" class="companion-error" role="alert">{{ voiceError }}</p>
        </form>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.companion-corner{position:fixed;z-index:1500;right:28px;bottom:91px;width:min(420px,calc(100vw - 56px));height:min(590px,calc(100dvh - 108px))}
.companion-corner .companion{width:100%;height:100%}
.companion-backdrop .companion-sheet{width:100%;height:min(75dvh,650px);border:0;border-radius:var(--tt-radius-xl) var(--tt-radius-xl) 0 0;box-shadow:var(--tt-shadow-xl);overflow:hidden;transition:transform var(--tt-transition-slow)}
.companion-tickets{display:grid;gap:9px;margin-top:7px}
.companion-ticket-origin label{display:block;margin-bottom:6px}
.companion-ticket-origin>div{display:flex;flex-wrap:wrap;gap:7px}
.companion-ticket-origin input{min-width:0;flex:1 1 110px;padding:8px 10px;border:1px solid var(--tt-border);border-radius:6px;font:inherit}
.companion-ticket-origin button{padding:8px 12px;border:1px solid var(--tt-border);border-radius:7px;background:var(--tt-primary);color:white;font:inherit;cursor:pointer}
.companion-ticket-origin button:disabled{opacity:.55}

.companion-backdrop{position:fixed;inset:0;z-index:2100;background:var(--tt-backdrop);display:flex;justify-content:flex-end;padding:20px}.companion{display:flex;flex-direction:column;width:min(510px,100%);height:100%;max-height:100%;border:1px solid var(--tt-border);border-radius:16px;background:var(--tt-bg);color:var(--tt-text);box-shadow:0 16px 60px color-mix(in srgb, var(--tt-ink) 20%, transparent);font-family:var(--tt-font-sans);overflow:hidden;outline:0}.companion-header{display:flex;align-items:flex-start;justify-content:space-between;padding:23px 24px 18px;background:var(--tt-primary);color:var(--tt-on-primary)}.companion-header h2{color:inherit;font-size:23px;line-height:1.5;font-weight:500;margin:8px 0 5px}.companion-log{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:22px}.companion-card>p{font-size:12px;line-height:1.9;color:var(--tt-text-secondary)}.companion-prompts{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:20px}.companion-prompts button{border:1px solid var(--tt-border);border-radius:20px;background:var(--tt-surface);font:inherit;font-size:11px;color:var(--tt-ink);padding:8px 12px;cursor:pointer}.companion-message{padding:14px 16px;border:1px solid var(--tt-border);border-radius:11px;margin-bottom:14px;font-size:13px;line-height:1.9;overflow-wrap:anywhere;background:var(--tt-surface)}.companion-message.user{margin-left:38px;background:var(--tt-surface-soft)}.companion-message.assistant{margin-right:14px}.companion-message small{font-size:10px;color:var(--tt-accent-ink)}.companion-message p{white-space:pre-wrap;margin:5px 0 0}.companion-markdown :deep(p){margin:5px 0}.companion-markdown :deep(ul),.companion-markdown :deep(ol){padding-left:20px}.companion-markdown :deep(a),.companion-weather a{color:var(--tt-ink);text-decoration:underline}.companion-card{padding:18px;margin:16px 0;border:1px solid var(--tt-border);background:var(--tt-surface);border-radius:10px;overflow-wrap:anywhere}.companion-kicker{font-size:9px;letter-spacing:1.5px;color:var(--tt-accent-ink);font-weight:700}.companion-card h3{font-size:17px;line-height:1.6;margin:8px 0 10px;font-weight:600}.companion-choice{display:flex;justify-content:space-between;align-items:center;gap:14px;width:100%;border:1px solid var(--tt-border);border-radius:7px;text-align:left;color:var(--tt-ink);background:var(--tt-bg);padding:12px;margin-top:9px;cursor:pointer;font:inherit}.companion-choice strong{font-size:13px}.companion-choice small{display:block;margin-top:5px;font-size:11px;color:var(--tt-text-secondary)}.companion-origin{display:flex;flex-direction:column;gap:12px;margin-top:14px}.companion-origin>button{display:flex;align-items:center;gap:6px;align-self:flex-start}.companion-origin label{display:flex;flex-direction:column;gap:7px;font-size:11px;color:var(--tt-text-secondary)}.companion-origin input{width:100%;box-sizing:border-box;padding:11px 12px;border:1px solid var(--tt-border);border-radius:7px;background:var(--tt-bg);color:var(--tt-ink);font:inherit;font-size:13px}.companion-routes{display:flex;gap:8px;margin-top:16px}.companion-routes a{flex:1;display:flex;align-items:center;justify-content:center;gap:6px;min-height:44px;border:1px solid var(--tt-border);border-radius:7px;color:var(--tt-ink);font-size:12px;text-decoration:none}.companion-routes a:hover{border-color:var(--tt-accent);background:var(--tt-surface-soft)}.companion-meta{font-size:10px!important;line-height:1.8;color:var(--tt-text-secondary);margin:9px 0 0}.companion-weather{display:flex;flex-direction:column;gap:6px;padding:13px 0;border-bottom:1px solid var(--tt-border);font-size:12px}.companion-weather small{font-size:10px;line-height:1.8;color:var(--tt-text-secondary)}.companion-adjustment{border-color:var(--tt-accent)}.companion-adjustment ul{padding-left:18px;font-size:12px;line-height:1.8}.companion-adjustment li{padding-bottom:9px}.companion-adjustment li span{display:block;font-size:11px;color:var(--tt-text-secondary)}.companion-adjustment details{font-size:11px;line-height:1.8;margin:14px 0}.companion-adjustment summary{cursor:pointer;color:var(--tt-ink)}.companion-day{padding-top:14px}.companion-day p{margin:5px 0}.companion-actions{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:16px}.companion-form{flex-shrink:0;padding:16px 22px;border-top:1px solid var(--tt-border);background:var(--tt-surface)}.companion button{font-family:inherit}.companion-origin>button,.companion-actions>button{min-height:42px;border:1px solid var(--tt-border);border-radius:7px;padding:9px 13px;background:var(--tt-bg);color:var(--tt-ink);font-size:12px;cursor:pointer}.companion .companion-primary{background:var(--tt-primary);color:var(--tt-on-primary);border-color:var(--tt-primary)}.companion button:disabled{opacity:.5;cursor:default}.companion button:focus-visible,.companion a:focus-visible,.companion input:focus-visible{outline:2px solid var(--tt-primary);outline-offset:3px}.companion-error{font-size:12px;line-height:1.8;color:var(--tt-danger);overflow-wrap:anywhere}.companion-status{font-size:12px;line-height:1.8;color:var(--tt-text-secondary)}
.companion-header{align-items:center;padding:22px 16px 8px;background:transparent;color:var(--tt-ink);border-bottom:0}
.companion-header .sense-grabber{top:8px}
.companion-header h2{margin:0;font-size:18px;line-height:1.2;font-weight:700}
.companion-looking{margin:4px 16px 0}
.companion-log{padding:var(--tt-space-base) 16px}
.companion-message{padding:0;border:0;background:transparent;font-size:15px;line-height:24px}
.companion-message.user{margin-left:48px;padding:10px 14px;border-radius:var(--tt-radius-lg) var(--tt-radius-lg) var(--tt-radius-sm) var(--tt-radius-lg);background:var(--tt-ink);color:var(--tt-bg);line-height:22px}
.companion-message.user>small{display:none}
.companion-message.user p{margin:0}
.companion-message.assistant{margin-right:0}
.companion-thinking{display:flex;align-items:center;gap:var(--tt-space-sm)}
.companion-dot{flex:none;width:8px;height:8px;border-radius:var(--tt-radius-full);background:var(--tt-agent-gradient);animation:companion-pulse 1.5s ease infinite}
@keyframes companion-pulse{50%{opacity:.35}}
.companion-stop{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 var(--tt-space-base);border:1px solid var(--tt-border-strong);border-radius:var(--tt-radius-full);background:var(--tt-surface);color:var(--tt-ink);font-size:14px;font-weight:600;cursor:pointer}
.companion-stop span{font-size:10px}
.companion-markdown :deep(blockquote){margin:6px 0;padding:9px 11px;background:var(--tt-surface);border:1px solid var(--tt-border);border-left:3px solid var(--tt-accent);border-radius:7px;color:var(--tt-ink)}
.companion-markdown :deep(blockquote p){margin:0 0 4px}
.companion-markdown :deep(blockquote ul){margin:0;padding-inline-start:17px}
.companion-guidance{margin:7px 0 12px;padding:10px 12px;background:var(--tt-surface);border:1px solid var(--tt-border);border-radius:9px}
.companion-guidance>p{margin:0 0 7px;color:var(--tt-ink);font-size:13px;font-weight:650}
.companion-guidance .companion-prompts{display:flex;gap:5px;flex-wrap:wrap;margin:0;padding:0}
.companion-first-trip{font-size:12px;line-height:1.8;margin-bottom:12px}.companion-first-trip ol{padding-left:18px;margin:6px 0 0}
.companion-guidance .companion-prompts button{border-radius:7px;min-height:34px;padding:5px 9px;background:var(--tt-surface-soft)}
.companion-form{padding:10px 16px;border-top:1px solid var(--tt-border);background:var(--tt-bg)}
.companion-form .sense-composer{margin-top:0}
@media(max-width:760px){
    .companion-backdrop{padding:0;align-items:flex-end;justify-content:center}
  .companion-sheet .companion-form{padding-bottom:calc(12px + env(safe-area-inset-bottom,0px))}
  .companion-form textarea{font-size:16px}
}
@media(prefers-reduced-motion:reduce){.companion *{scroll-behavior:auto!important}.companion-dot{animation:none}}
</style>

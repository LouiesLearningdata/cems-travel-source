<template>
  <component :is="embedded ? 'section' : 'el-drawer'" v-model="visible" :class="['cems-assistant', { 'assistant-embedded': embedded, 'is-sheet': phone }]" :direction="phone ? 'btt' : 'rtl'" :size="phone ? '92%' : 'min(420px, 100vw)'" :with-header="!embedded" :show-close="false" :modal="phone" :modal-penetrable="!phone" :lock-scroll="phone" :trap-focus="phone" :aria-modal="phone ? 'true' : 'false'" append-to-body @opened="scroll" @closed="onClosed">
    <template #header>
      <div class="sense-head" @pointerdown="dragStart" @pointermove="dragMove" @pointerup="dragEnd" @pointercancel="dragEnd">
        <span v-if="phone" class="sense-grabber" aria-hidden="true"></span>
        <div class="sense-title"><span class="sense-orb" aria-hidden="true"><TravelIcon name="sparkles" :size="18" /></span><strong>{{ t('问问 Sense', 'Ask Sense') }}</strong></div>
        <div class="sense-actions">
          <button type="button" class="sense-round" :disabled="busy || signingIn || !messages.length" :aria-label="t('新对话', 'New chat')" :title="t('新对话', 'New chat')" @click="newChat"><TravelIcon name="plus" :size="18" /></button>
          <button type="button" class="sense-round" :aria-label="t('关闭', 'Close')" @click="visible = false"><TravelIcon name="close" :size="18" /></button>
        </div>
      </div>
    </template>
    <div class="assistant-body">
      <p class="sense-looking"><TravelIcon name="map" :size="14" />{{ t('正在看：', 'Looking at:') }} <strong>{{ lookingAt }}</strong></p>
      <section v-if="!tripId && !proposalId && Object.keys(planningSession.draft).length" class="planning-brief" :aria-label="t('已收集的旅行条件')"><strong>{{ t("正在一起设计") }}{{ currentDestination || t('你的旅行') }}</strong><p>{{ planningSession.draft.startDate || t('出发日期待定') }} — {{ planningSession.draft.endDate || t('结束日期待定') }} · {{ planningSession.draft.travelerCount ? planningSession.draft.travelerCount + t(' 人') : t('人数待定') }}</p><small>{{ t("直接在下面告诉我，其余条件可以边聊边补。") }}</small></section>
      <div ref="chatList" class="assistant-messages" aria-live="polite" aria-relevant="additions">
        <div v-if="!messages.length" class="sense-welcome">
          <h2 class="sense-heading">{{ heading }}</h2>
          <button v-for="item in suggestions" :key="item.text[1]" type="button" class="sense-suggestion" :disabled="waitingForSemester || busy" @click="ask(t(item.text[0], item.text[1]), item.readOnly)"><span class="sense-suggestion-icon"><TravelIcon :name="item.icon" :size="18" /></span><span>{{ t(item.text[0], item.text[1]) }}</span><TravelIcon name="chevron" :size="16" /></button>
          <p v-if="scope === 'trip'" class="sense-privacy"><TravelIcon name="lock" :size="16" />{{ embedded ? t('你确认的条件会存进规划表单；正式行程要你保存后才会改动。', 'Details you confirm go into the planning form. The itinerary only changes after you save.') : t('草案要你保存后才会改动行程。', 'Drafts only change the trip after you save.') }}</p>
          <template v-else>
            <p class="sources-title">{{ t('我能查', 'What I can check') }}</p>
            <ul class="sources"><li v-for="source in senseSources" :key="source[1]">{{ t(source[0], source[1]) }}</li></ul>
          </template>
        </div>
        <article v-for="(message, index) in messages" :key="index" :class="['assistant-message', message.role]">
          <small>{{ message.role === 'user' ? t('你') : 'Sense' }}</small>
          <div v-if="message.role === 'assistant'" class="md-body" v-html="renderMarkdown(message.content)"></div>
          <p v-else>{{ message.content }}</p>
          <RouterLink v-if="message.draftTripId" :to="{path:'/travel/'+message.draftTripId,query:{tab:'plan'}}">{{ t('打开日程草案','Open schedule draft') }}</RouterLink>
          <ol v-if="message.log?.length" class="assistant-log"><li v-for="(entry, i) in message.log" :key="i"><TravelIcon :name="entry.ok ? 'check' : 'clock'" :size="13" />{{ entry.text }}</li></ol>
          <section v-if="message.plan" class="assistant-review planning-candidate"><div class="assistant-review-head"><TravelIcon name="calendar" :size="16" /><strong>{{ message.plan.state === 'applied' ? t('这版已经保存为正式行程') : t('一起看看这版每日安排') }}</strong></div><div class="planning-days"><section v-for="date in message.plan.dates" :key="date"><strong>{{ date }}</strong><ul><li v-for="item in message.plan.items.filter(item=>item.date===date)" :key="item.id"><time>{{ item.start }}</time><span>{{ item.name }}<small>{{ t("约") }} {{ item.durationMinutes }} {{ t("分钟") }}</small></span></li><li v-if="!message.plan.items.some(item=>item.date===date)" class="planning-free">{{ t("暂留弹性时间，可以继续告诉我想补什么。") }}</li></ul></section></div><details class="planning-basis"><summary>{{ t("安排依据与待核实事项") }}</summary><p>{{ message.plan.reason }}</p></details><p class="review-note">{{ t("你可以继续说哪里想改。交通、开放和预约以实际查询为准。") }}</p><p v-if="message.plan.error" class="review-error" role="alert">{{ message.plan.error }}</p><div v-if="message.plan.state==='pending'" class="review-buttons"><button type="button" :disabled="busy" @click="message.plan.state='dismissed'">{{ t("继续讨论") }}</button><button type="button" class="primary" :disabled="busy" @click="confirmPlan(message.plan)">{{ t("确认保存这版行程") }}</button></div><span v-else class="review-status">{{ message.plan.state==='applied'?t('已保存，可继续调整'):message.plan.state==='saving'?t('正在保存…'):t('候选仍保留在正式行程页面') }}</span></section>
          <section v-for="(review, ri) in message.reviews" :key="ri" class="assistant-review">
            <div class="assistant-review-head"><TravelIcon name="book" :size="16" /><strong>{{ review.state === 'applied' ? t('已保存到这趟旅行') : t('请查看这次修改') }}</strong></div>
            <dl><div v-for="(change, ci) in review.changes" :key="ci"><dt>{{ change.label }}</dt><dd class="before">{{ change.before }}</dd><dd class="after">{{ change.after }}</dd></div></dl>
            <p v-if="review.action.type === 'update_itinerary'" class="review-note">{{ t("调整地点或日期后，请重新核实交通和地点资料。") }}</p><p v-if="review.action.type === 'edit_itinerary'" class="review-note">{{ t('共 {0} 项修改，点「应用修改」后一起保存到正式行程；改名或调整顺序的地点，交通与地点资料会重新获取。','{0} changes. They are saved together when you apply; renamed or reordered stops get fresh directions and place details.').replace('{0}', String(review.changes.length)) }}</p>
            <p v-if="review.error" class="review-error" role="alert">{{ review.error }}</p>
            <div v-if="review.state === 'pending'" class="review-buttons"><button type="button" :disabled="busy" @click="review.state = 'dismissed'">{{ t("保留原样") }}</button><button type="button" class="primary" :disabled="busy" @click="applyReview(review)">{{ t("应用修改") }}</button></div>
            <span v-else class="review-status">{{ ({saving:t('正在保存…'), applied:t('已保存'), dismissed:t('未应用'), error:t('未确认保存，请重新读取核对')} as Record<string,string>)[review.state] }}</span>
          </section>
        </article>
        <div v-if="busy" class="assistant-thinking" role="status"><span class="thinking-dot"></span><span class="thinking-text">{{ stopping ? t('已停止，正在结束当前请求…') : operation || t('正在整理你的问题…') }}<template v-if="!stopping"> · {{ elapsed }} s</template></span><button v-if="!stopping" type="button" class="stop" @click="stop"><span aria-hidden="true">■</span>{{ t("停止", "Stop") }}</button></div>
      </div>
      <p v-if="notice" class="assistant-notice" role="status">{{ t(notice) }}</p>
      <form v-if="pendingSignIn && localReconnect" class="assistant-reconnect" @submit.prevent="reconnect">
        <label for="assistant-test-password">{{ t('本地测试密码','Local test password') }}</label>
        <div>
          <input id="assistant-test-password" v-model="testPassword" type="password" autocomplete="current-password" required :disabled="signingIn" />
          <button type="submit" :disabled="signingIn || !testPassword">{{ signingIn?t('正在登录…','Signing in…'):t('登录并继续','Sign in and continue') }}</button>
        </div>
        <p v-if="reconnectError" role="alert">{{ reconnectError }}</p>
      </form>
      <RouterLink v-else-if="pendingSignIn" class="assistant-sign-in" :to="{path:'/auth',query:{redirect:route.fullPath}}" target="_blank" rel="noopener">{{ t('重新登录','Sign in again') }}</RouterLink>
      <form v-if="!pendingSignIn || !localReconnect" class="sense-composer" @submit.prevent="send">
        <label class="sr-only" for="assistant-message">{{ t('问问 Sense', 'Ask Sense') }}</label>
        <textarea id="assistant-message" v-model="input" rows="1" maxlength="4000" :disabled="!configured" :readonly="voiceActive" :placeholder="busy ? t('Sense 正在处理…你可以先输入', 'Sense is working… you can still type') : scope === 'trip' ? t('问问这趟旅行…', 'Ask about this trip…') : t('问问旅行或某个地方…', 'Ask about a trip or a place…')" @keydown.enter.exact="sendOnEnter"></textarea>
        <VoiceButton compact :disabled="busy||!configured||!visible" :show-error="false" @active="voiceActive=$event" @start="voiceStart" @result="voiceResult" @end="listening = false" @error="voiceError" />
        <button type="submit" class="sense-send" :disabled="busy || !input.trim() || !configured || voiceActive || waitingForSemester" :aria-label="t('发送消息', 'Send')"><TravelIcon name="arrow" :size="18" /></button>
        <small v-if="listening || waitingForSemester" class="composer-hint">{{ listening ? t('正在聆听…') : t('正在读取学期资料…','Loading your semester…') }}</small>
      </form>
    </div>
  </component>
  <Teleport to="body">
    <div v-if="operation" class="agent-execution-edge" aria-hidden="true"></div>
    <div v-if="operation" class="agent-execution-status" role="status"><span class="execution-dot"></span><span>{{ t("助手正在") }}{{ operation }}</span><button type="button" @click="stop">{{ t("停止") }}</button></div>
  </Teleport>
</template>

<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import TravelIcon from '@/components/common/TravelIcon.vue'
import VoiceButton from '@/components/common/VoiceButton.vue'
import { cancelActiveVoiceInput } from '@/composables/useVoiceInput'
import { useAuthStore } from '@/stores/auth'
import { useGroupStore } from '@/stores/group'
import { useAgentStore } from '@/stores/agent'
import { askSenseRequest, focusAskSense } from '@/composables/askSense'
import { scopeLabels, scopeSuggestions, senseScope, senseSources } from './askSenseCopy'
import { chatWithAssistantStream, isAgentConfigured } from '@/utils/agentApi'
import { renderAssistantMarkdown as renderMarkdown } from '@/utils/markdown'
import { requiresAssistantSignIn, runAssistantLoop } from '@/utils/assistantLoop'
import { finishAgentFeedback } from '@/utils/assistantFeedback'
import { readAssistantTool, prepareAssistantChange, applyAssistantChange, type PageContext, type ToolCall, type AssistantResult, type ChangeReview } from '@/utils/assistantTools'
import { reviseAssistantDraft } from '@/utils/assistantDraft'
import {assistantSemester} from '@/utils/assistantSemester'
import { assistantPage } from '@/utils/assistantBridge'
import { positiveId, record, validateTool, tripTabs, workspaceTabs, workspaceTripId, assistantContextKey } from '../../../../server/shared/assistant'
import { assistantWorkspace, assistantSection } from '@/utils/assistantWorkspace'
import { datesBetween, destinationInfo } from '../../../../server/shared/travel'
import { findDestination } from '@/data/cems-destinations'
import { freshPlanningSession, planningStorageKey, runPlanningIntent, savePlanningCandidate, type PlanningSession, type PlanningPorts } from '@/utils/assistantPlanning'
import { asksForTripSchedule, parsePlanningDraft, wantsOnlyRecommendations } from '../../../../server/shared/assistantPlanning'
import { api, canEditTrip, getTrip, listTrips, saveTrip } from '@/travel/service'
import { publishAssistantTrip } from '@/utils/assistantWorkspace'
import { localTest } from '@/utils/localTest'
import type { PlanItem, TripRecord } from '../../../../server/shared/travel'

interface PlanCard { uid:string; tripId:string; version:number; items:PlanItem[]; dates:string[]; reason:string; state:'pending'|'saving'|'applied'|'dismissed'; error?:string }
interface Message { ephemeralQuote?:boolean; role:'user'|'assistant'; content:string; reviews?:ChangeReview[]; log?:{ text:string; ok:boolean }[]; plan?:PlanCard; draftTripId?:string }
const props=withDefaults(defineProps<{embedded?:boolean}>(),{embedded:false})
const authStore = useAuthStore(), groups = useGroupStore(), agent = useAgentStore()
const route = useRoute(), router = useRouter()
const visible = ref(props.embedded), input = ref(''), busy = ref(false), operation = ref(''), notice = ref(''), listening = ref(false)
const stopping = ref(false)
const voiceActive = ref(false)
const messages = ref<Message[]>([]), chatList = ref<HTMLElement>()
const planningSession = ref<PlanningSession>(freshPlanningSession())
const localReconnect = localTest.enabled && import.meta.env.VITE_LOCAL_PREVIEW === 'true'
const pendingSignIn = ref<{ text:string; readOnly:boolean } | null>(null)
const testPassword=ref(''), signingIn=ref(false), reconnectError=ref('')
let handoverTripId = ''
let nextRequestReadOnly=false
const configured = isAgentConfigured()
let controller: AbortController | undefined, voiceBase = ''
const proposalId = computed(() => { const id = Number(route.params.proposalId); return positiveId(id) ? id : undefined })
const tripId = computed(() => route.path.startsWith('/travel/') && workspaceTripId(route.params.id) ? route.params.id : undefined)
const waitingForSemester = computed(() => route.path==='/semester' && assistantSemester(authStore.uid)?.loading!==false)
const pageDestination = computed(() => route.path.startsWith('/destinations/') ? findDestination(route.params.id)?.id : findDestination(route.query.destination)?.id)
const currentDestination = computed(() => {
  const semester=route.path==='/semester'?assistantSemester(authStore.uid):undefined
  if(semester) return semester.draft.wishes.find(w=>w.id===semester.wishId)?.destination||semester.draft.city
  const page = tripId.value ? assistantWorkspace(tripId.value, authStore.uid) : undefined
  return page ? (page.draft.destination==='custom'?page.draft.customDestination?.city||t('欧洲自选城市','European city'):t(destinationInfo[page.draft.destination].name)) : groups.proposals.find(item => item.id === proposalId.value)?.destination || planningSession.value.draft.customDestination?.city || findDestination(planningSession.value.draft.destination || pageDestination.value)?.name || ''
})
/* ---------- Ask Sense sheet (Figma 10 · A1–A4) ---------- */
const phoneQuery = typeof window !== 'undefined' ? window.matchMedia('(max-width: 768px)') : null
const phone = ref(!props.embedded && !!phoneQuery?.matches)
function onPhoneChange() { phone.value = !props.embedded && !!phoneQuery?.matches }
onMounted(() => phoneQuery?.addEventListener('change', onPhoneChange))
onUnmounted(() => phoneQuery?.removeEventListener('change', onPhoneChange))
const scope = computed(() => senseScope(route.path))
const lookingAt = computed(() => currentDestination.value || (scope.value === 'group' ? groups.myGroups.find(g => Number(g.id) === Number(route.params.id))?.group_name : '') || t(scopeLabels[scope.value][0], scopeLabels[scope.value][1]))
const suggestions = computed(() => scopeSuggestions[scope.value])
/** Inside a trip (Figma 10 · A5) Sense asks what should change; elsewhere it greets you (A1). */
const heading = computed(() => scope.value === 'trip'
  ? (currentDestination.value ? t(`${currentDestination.value}要怎么调整？`, `What should change in ${currentDestination.value}?`) : t('这趟旅行要怎么调整？', 'What should change in this trip?'))
  : firstName.value ? t(`${firstName.value}，想规划点什么？`, `Hi ${firstName.value}. What should we plan?`) : t('想规划点什么？', 'What should we plan?'))
const firstName = computed(() => (authStore.nickname || '').trim().split(/\s+/)[0] || '')
/** Seconds since the current run started, for the status line next to Stop. */
const elapsed = ref(0)
let elapsedTimer: ReturnType<typeof setInterval> | undefined
watch(busy, running => {
  clearInterval(elapsedTimer)
  elapsed.value = 0
  if (running) { const started = Date.now(); elapsedTimer = setInterval(() => { elapsed.value = Math.round((Date.now() - started) / 1000) }, 1000) }
})
onUnmounted(() => clearInterval(elapsedTimer))
/** Drag the sheet down by its header to close it (phones only). */
let dragFrom = 0, dragBy = 0, sheet: HTMLElement | null = null
function dragStart(event: PointerEvent) {
  if (!phone.value || (event.target as HTMLElement).closest('button')) return
  sheet = (event.currentTarget as HTMLElement).closest('.el-drawer')
  if (!sheet) return
  dragFrom = event.clientY; dragBy = 0
  sheet.style.transition = 'none'
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}
function dragMove(event: PointerEvent) {
  if (!sheet) return
  dragBy = Math.max(0, event.clientY - dragFrom)
  sheet.style.transform = `translateY(${dragBy}px)`
}
function dragEnd() {
  if (!sheet) return
  sheet.style.transition = ''
  if (dragBy > 90) visible.value = false
  else sheet.style.transform = ''
  if (dragBy <= 90) sheet = null
}
function onClosed() { if (sheet) { sheet.style.transform = ''; sheet = null } focusAskSense() }
function context(): PageContext {const semester=route.path==='/semester'?assistantSemester(authStore.uid):undefined; return {...(semester?{semesterId:semester.id,wishId:semester.wishId}:{}), route:route.path + ([...tripTabs, ...workspaceTabs].some(tab => tab === route.query.tab) ? '?tab=' + String(route.query.tab) : ''), proposalId:proposalId.value, tripId:tripId.value, ...(!tripId.value && positiveId(Number(route.params.id)) ? { groupId:Number(route.params.id) } : {}), proposalDestination:currentDestination.value, destinationId:pageDestination.value, planningDraft:parsePlanningDraft(planningSession.value.draft), currentDate:new Date().toLocaleDateString('en-CA') } }
function persistPlanning() { try { localStorage.setItem(planningStorageKey(authStore.uid,assistantContextKey(context())),JSON.stringify(planningSession.value)) } catch { /* Local preferences are optional. */ } }
function loadPlanning() {
  const initial = freshPlanningSession(pageDestination.value)
  try {
    const value=JSON.parse(localStorage.getItem(planningStorageKey(authStore.uid,assistantContextKey(context())))||'null')
    planningSession.value=value&&workspaceTripId(value.id)?{id:value.id,draft:parsePlanningDraft(value.draft),attempted:value.attempted===true,collectingSchedule:value.collectingSchedule===true,...(workspaceTripId(value.createdTripId)?{createdTripId:value.createdTripId}:{})}:initial
  } catch { planningSession.value=initial }
}
function historyKey() { return 'cems-pi-assistant-v2:' + authStore.uid + ':' + assistantContextKey(context()) }
function persist() {
  try { localStorage.setItem(historyKey(), JSON.stringify(messages.value.filter(message=>!message.ephemeralQuote).slice(-30).map(({ role, content, draftTripId }) => ({ role, content, draftTripId })))) } catch { /* Storage is optional. */ }
}
function loadHistory() {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(historyKey()) || '[]')
    messages.value = Array.isArray(value) ? value.slice(-30).filter((item): item is Message => {
      const row = record(item); return ['user','assistant'].includes(String(row.role)) && typeof row.content === 'string' && row.content.length <= 12000
    }).map(item => ({ role:item.role, content:item.content, ...(workspaceTripId(item.draftTripId)?{draftTripId:item.draftTripId}:{}) })) : []
  } catch { messages.value = [] }
}
function clearReconnect() { pendingSignIn.value=null;testPassword.value='';reconnectError.value='' }
/** The trip page's own header carries the New chat button for the embedded copy. */
defineExpose({ newChat })
function newChat() { if (busy.value || signingIn.value) return; cancelActiveVoiceInput();clearReconnect();messages.value = []; notice.value = ''; planningSession.value=freshPlanningSession(pageDestination.value);persistPlanning();persist() }
async function reconnect() {
  const request=pendingSignIn.value
  if(!request||!testPassword.value||signingIn.value)return
  const uid=authStore.uid, scope=assistantContextKey(context())
  signingIn.value=true;reconnectError.value=''
  try {
    await authStore.signInForLocalTest(testPassword.value,uid)
  }catch{
    if(request===pendingSignIn.value)reconnectError.value=t('登录未成功，请核对测试密码。','Sign-in failed. Check the test password.')
    return
  }finally{signingIn.value=false;testPassword.value=''}
  if(uid!==authStore.uid||scope!==assistantContextKey(context())||request!==pendingSignIn.value)return
  clearReconnect()
  messages.value.splice(-2)
  ask(request.text,request.readOnly)
}
async function scroll() { await nextTick(); chatList.value?.scrollTo({ top:chatList.value.scrollHeight, behavior:'smooth' }) }
function check(signal: AbortSignal, captured: PageContext, uid: string) {
  if (signal.aborted || uid !== authStore.uid || assistantContextKey(captured) !== assistantContextKey(context())) throw new DOMException(t('已停止'), 'AbortError')
}
function stop() {
  const saving = operation.value.includes(t('保存'))
  stopping.value = busy.value
  controller?.abort(); operation.value = ''
  notice.value = saving ? t('已停止后续操作。已经开始的保存请求仍可能完成，请核对保存状态。') : t('已停止后续操作。尚未应用的修改没有保存。')
}

async function execute(call: ToolCall, captured: PageContext, signal: AbortSignal, uid: string, message: Message): Promise<unknown> {
  check(signal,captured,uid); validateTool(call)
  const started = performance.now()
  const names = {search_partner:call.args.kind==='booking'?t('查询 Booking.com 住宿','Searching Booking.com stays'):t('查询 Trainline 列车','Searching Trainline services'),query_knowledge:t('查阅 CEMS 知识库','Checking the CEMS knowledge base'),research_trip_plan:t('研究景点、交通、费用与住宿区域','Researching sights, transport, costs and stay areas'), get_current_trip:t('读取当前旅行'), get_itinerary:t('读取正式行程'), get_my_groups:t('读取你的群组'), get_my_schedule:t('读取你的排期'), show_trip_section:t('切换旅行页面'), search_peer_routes:t('检索可阅读的同学路线','Finding authorized peer routes'), search_library:t('检索平台资料库'), get_my_trips:t('读取我的旅行'), search_day_tours:t('一日游与天气研究','Researching day tours and weather'), search_dida:t('查询 Dida 航班或酒店','Searching Dida flights or hotels'), search_travel_info:t('搜索交通与旅行资料', 'Searching transport and travel sources'), get_planning_options:t('挑选适合你的真实地点') }
  if (call.tool === 'search_partner') message.ephemeralQuote=true
  operation.value = names[call.tool]
  try {
    let result: unknown
    if (call.tool === 'show_trip_section') {
      const section = assistantSection(captured, call.args)
      await router.push({ path:route.path, query:{ ...route.query, tab:section.tab, plannerStep:section.plannerStep } })
      await nextTick()
      const step = section.plannerStep || ''
      if (step) document.getElementById('planner-step-' + step)?.scrollIntoView({ behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block:'center' })
      result = { opened:true, tab:section.tab, step, proposalId:captured.proposalId, tripId:captured.tripId }
    } else result = await readAssistantTool(call,captured,signal)
    check(signal,captured,uid)
    await finishAgentFeedback(started,signal)
    check(signal,captured,uid)
    message.log?.push({ text:names[call.tool] + t(' · 完成'), ok:true })
    return result
  } catch (error) {
    if (!signal.aborted) message.log?.push({ text:names[call.tool] + t(' · 未完成'), ok:false })
    throw error
  } finally { operation.value = ''; void scroll() }
}
async function openPlanningTrip(row:TripRecord, captured:PageContext, signal:AbortSignal, uid:string) {
  check(signal,captured,uid)
  const path='/travel/'+row.id
  const switching=captured.tripId!==row.id
  const previousKey=switching?planningStorageKey(uid,assistantContextKey(captured)):''
  if(switching)handoverTripId=row.id
  try {
    if(switching)await router.push({path,query:{tab:'plan'}})
    else await router.replace({path,query:{...route.query,tab:'plan'}})
    await nextTick()
  }finally{if(handoverTripId===row.id)handoverTripId=''}
  const opened=route.path===path&&route.query.tab==='plan'
  if(opened&&switching){
    delete captured.semesterId;delete captured.wishId;delete captured.recommendationOnly
    captured.tripId=row.id;captured.route=path+'?tab=plan'
  }
  check(signal,captured,uid)
  if(opened&&previousKey){
    try { localStorage.removeItem(previousKey) } catch { /* Optional local draft cleanup. */ }
    persistPlanning()
  }
  return opened
}
function planningPorts(captured: PageContext, signal: AbortSignal, uid: string, message: Message): PlanningPorts {
  return {
    uid,
    check() {
      check(signal,captured,uid)
      if (captured.tripId && assistantWorkspace(captured.tripId,uid)?.dirty) throw new Error(t('页面有尚未保存的编辑，请先保存或放弃，再继续对话规划'))
    },
    persist: persistPlanning, get:getTrip, list:listTrips, canEdit:canEditTrip,
    async save(data, previous) { operation.value=previous?t('保存旅行规划'):t('保存新旅行'); const row=await saveTrip(data,previous); return row },
    async generate(id,schedule) { operation.value=t('设计每天的安排'); return api('/trips/'+id+'/plan',schedule?{schedule}:{}, {signal}) },
    async created(row) {
      check(signal,captured,uid)
      message.content=t('正在生成日程草案…','Preparing the daily draft…')
      if(!captured.scheduleRequest)await openPlanningTrip(row,captured,signal,uid)
    },
    saved(row) { if(uid===authStore.uid) publishAssistantTrip(uid,row) },
  }
}
function planCard(row:TripRecord, uid:string):PlanCard {
  return {uid,tripId:row.id,version:row.version,items:row.data.candidate||[],dates:datesBetween(row.data.startDate,row.data.endDate),reason:row.data.candidateReason,state:'pending'}
}
async function confirmPlan(card:PlanCard) {
  if(busy.value||card.state!=='pending')return
  if(card.uid!==authStore.uid||card.tripId!==tripId.value){card.error=t('请在原账号和旅行中确认这版安排');return}
  const uid=authStore.uid,captured=context()
  controller=new AbortController();const signal=controller.signal
  busy.value=true;stopping.value=false;card.state='saving';card.error='';operation.value=t('保存正式行程')
  try {
    const next=await savePlanningCandidate(card.tripId,card.version,planningPorts(captured,signal,uid,{role:'assistant',content:''}))
    check(signal,captured,uid);card.state='applied'
    messages.value.push({role:'assistant',content:t('已把这版 ')+next.data.itinerary.length+t(' 项安排保存为正式行程。你还可以继续告诉我哪里想调整。')})
    persist()
  } catch(error) {card.state='pending';card.error=signal.aborted?t('后续操作已停止，已开始的保存可能完成，请核对旅行。'):error instanceof Error?error.message:t('保存未完成，请核对后再试')}
  finally {busy.value=false;stopping.value=false;operation.value='';controller=undefined;void scroll()}
}
async function send() {
  const text = input.value.trim()
  if (!text || busy.value || signingIn.value || voiceActive.value || !configured || !authStore.isAuthed || waitingForSemester.value) return
  const readOnly=nextRequestReadOnly||wantsOnlyRecommendations(text)
  const scheduleRequest=!readOnly&&!proposalId.value&&(asksForTripSchedule(text)||planningSession.value.collectingSchedule===true)
  const captured:PageContext = {...context(),...(readOnly?{recommendationOnly:true}:{}),...(scheduleRequest?{scheduleRequest:true}:{})}
  const uid=authStore.uid
  nextRequestReadOnly=false
  clearReconnect()
  // A new request invalidates uncommitted cards from older turns.
  for (const message of messages.value) {for (const review of message.reviews || []) if (review.state === 'pending') review.state = 'dismissed';if(message.plan?.state==='pending')message.plan.state='dismissed'}
  const history = messages.value.slice(-8).map(({ role,content }) => ({ role,content }))
  while(history.length>2&&JSON.stringify(history).length>24000)history.shift()
  messages.value.push({ role:'user', content:text })
  input.value = ''; notice.value = ''; busy.value = true; stopping.value = false
  controller = new AbortController(); const signal = controller.signal
  const index = messages.value.push({ role:'assistant', content:'', ...(scheduleRequest?{}:{log:[]}), reviews:[] }) - 1
  const message = messages.value[index]
  void scroll()
  try {
    const page=captured.proposalId?assistantPage(captured.proposalId):undefined
    await page?.settle()
    check(signal,captured,uid)
    const initialDraft=JSON.stringify(page?.draft() ?? null)
    let checkedPeerRoutes = false
    const result = await runAssistantLoop({ locale:locale.value, message:text, pageContext:captured, history }, async (payload,requestSignal) => {
      let response: AssistantResult | undefined
      await chatWithAssistantStream(payload, { onDone:value => { response = value } }, requestSignal)
      if (!response) throw new Error(t('助手没有返回结果，请重试'))
      return response
    }, (call,toolSignal) => {
      if (call.tool === 'search_peer_routes') checkedPeerRoutes = true
      return execute(call,captured,toolSignal,uid,message)
    }, signal)
    check(signal,captured,uid)
    message.content = result.reply || t('已整理好，请查看下面的修改建议。')
    if(result.planning) {
      planningSession.value.collectingSchedule=scheduleRequest&&result.planning.kind==='collect'
      operation.value=result.planning.kind==='collect'?t('整理你说的旅行条件'):t('保存旅行规划')
      if(result.planning.kind!=='collect')message.content=t('正在生成日程草案…','Preparing the daily draft…')
      const row=await runPlanningIntent(result.planning,captured,planningSession.value,planningPorts(captured,signal,uid,message))
      check(signal,captured,uid)
      if(row) {
        const peerNote = checkedPeerRoutes ? result.reply : ''
        message.content=[t('日程草案已生成。','The daily draft is ready.'),peerNote].filter(Boolean).join('\n\n')
        if(scheduleRequest && await openPlanningTrip(row,captured,signal,uid)){
          if (!peerNote) visible.value=false
          else message.plan=planCard(row,uid)
          document.getElementById('travel-schedule-draft')?.scrollIntoView({block:'start'})
        }else if(scheduleRequest || tripId.value!==row.id)message.draftTripId=row.id
        else message.plan=planCard(row,uid)
      }
    }
    let unchangedDraft=initialDraft
    for (const action of result.actions) {
      check(signal,captured,uid)
      if(action.type==='revise_draft') {
        // A new draft version only; the formal itinerary changes when the traveller applies it.
        operation.value=t('修改 AI 草案','Revising the AI draft')
        const revised=await reviseAssistantDraft(action,captured,signal)
        check(signal,captured,uid)
        message.content=[message.content,revised.reply,revised.version?t('已保存为第 {0} 版草案。到「行程与地图」点「应用到正式行程」后才会生效。','Saved as draft version {0}. Apply it from Itinerary and map to make it official.').replace('{0}',String(revised.version)):''].filter(Boolean).join('\n\n')
        continue
      }
      // Only planning inputs and the current member’s details auto-save here. Bookings, expenses and formal itinerary never do.
      const draftAction=props.embedded && (action.type==='update_plan'||action.type==='update_my_info'||action.type==='update_lodging')
      // Embedded in the page, switching tabs would hide the review card and its apply button.
      const itineraryAction=action.type==='update_itinerary'||action.type==='edit_itinerary'
      if(!draftAction && !(props.embedded && itineraryAction)) await execute({tool:'show_trip_section',args:action.type==='update_itinerary'||action.type==='edit_itinerary'?{tab:'itinerary'}:{tab:'plan',step:action.type==='update_my_info'?'meet':action.type==='update_lodging'?'lodging':'basic'}},captured,signal,uid,message)
      operation.value=t('准备修改预览')
      const review=await prepareAssistantChange(action,captured)
      check(signal,captured,uid)
      if(review.changes.length) {
        message.reviews?.push(review)
        if(draftAction && review.draft===unchangedDraft && Object.values(action.patch).every(value=>typeof value==='string'?Boolean(value.trim()):Array.isArray(value)?value.length>0:true)) {
          operation.value=t('保存规划条件')
          try {
            await applyAssistantChange(review,captured,signal)
            check(signal,captured,uid)
            unchangedDraft=JSON.stringify(page?.draft() ?? null)
            notice.value=t('规划条件已保存，表单已同步。')
          } catch(error) {
            review.state='error';review.error=error instanceof Error?error.message:t('保存未完成，请核对后重试');notice.value=t('本次规划条件尚未确认保存，请核对错误后重试。')
          }
        }
      }
    }
  } catch (error) {
    if (uid === authStore.uid) {
      if(!signal.aborted&&requiresAssistantSignIn(error)) {
        pendingSignIn.value={text,readOnly}
        message.content=t('登录已失效。重新登录后继续。','Sign in again to continue.')
      }else message.content=signal.aborted?t('已停止后续操作。已开始的创建或保存仍可能完成，请在“我的旅行”核对。'):error instanceof Error?error.message:t('助手暂时不可用，请重试')
    }
  } finally {
    busy.value = false; stopping.value = false; operation.value = ''; controller = undefined
    if (uid === authStore.uid) { persist(); void scroll() }
  }
}
async function applyReview(review: ChangeReview) {
  if (busy.value || review.state !== 'pending') return
  const capturedUid = authStore.uid, capturedProposal = proposalId.value
  const started = performance.now()
  busy.value = true; stopping.value = false; notice.value = ''; controller = new AbortController(); operation.value = t('保存你确认的修改')
  try {
    await applyAssistantChange(review,context(),controller.signal)
    await finishAgentFeedback(started,controller.signal)
    if (capturedUid !== authStore.uid || capturedProposal !== proposalId.value) return
    notice.value = t('修改已保存，页面信息已同步。')
    messages.value.push({ role:'assistant', content:t('已保存你确认的修改：') + review.changes.slice(0, 8).map(item => item.label + ' → ' + item.after).join('；') + (review.changes.length > 8 ? t(' 等 {0} 项','… {0} changes in total').replace('{0}', String(review.changes.length)) : '') + '。' })
    // Other cards were based on the previous snapshot.
    for (const message of messages.value) for (const other of message.reviews || []) if (other !== review && other.state === 'pending') other.state = 'dismissed'
    persist()
  } catch (error) {
    review.state = 'error'; review.error = error instanceof Error ? error.message : t('保存未完成，请重新读取核对')
  } finally { busy.value = false; stopping.value = false; operation.value = ''; controller = undefined; void scroll() }
}
function sendOnEnter(event:KeyboardEvent) {if(event.isComposing || event.keyCode===229) return;event.preventDefault();void send()}
function ask(text: string,readOnly=false) {nextRequestReadOnly=readOnly;input.value=text;void send()}
function voiceStart() { voiceBase = input.value; listening.value = true }
function voiceResult(text: string) { if (!busy.value && visible.value) input.value = (voiceBase + ' ' + text).trim().slice(0,4000) }
function voiceError(error: string) { listening.value = false; notice.value = error }
watch(() => authStore.uid, () => { stop();clearReconnect();visible.value = props.embedded; notice.value = ''; handoverTripId='';loadPlanning();loadHistory() }, { immediate:true })
watch(locale, () => { if (busy.value) stop() })
watch(() => assistantContextKey(context()), () => {
  if(handoverTripId&&handoverTripId===tripId.value){handoverTripId='';return}
  stop()
  clearReconnect()
  for (const message of messages.value) for (const review of message.reviews || []) if (review.state === 'pending') review.state = 'dismissed'
  notice.value = ''
  loadPlanning();loadHistory()
})
/** The tab bar's Ask Sense button opens the drawer; the embedded copy is always open and ignores it. */
watch(askSenseRequest, () => { if (!props.embedded) visible.value = true })
function onSemesterResearch(event:Event) {
  if(route.path!=='/semester')return
  const detail=record((event as CustomEvent).detail),semester=assistantSemester(authStore.uid)
  if(!semester || detail.semesterId && detail.semesterId!==semester.id || typeof detail.wishId!=='string')return
  const wish=semester.draft.wishes.find(w=>w.id===detail.wishId)
  if(!wish || busy.value)return
  visible.value=true
  ask(t('请研究我的学期心愿城市“','Please research my semester wish city “')+wish.destination+t('”：结合我已填的交换期间、预算、出发城市和偏好，推荐适合的月份、当地景点与玩法，并参考同学走过的路线。先给推荐和来源，不创建旅行，不修改正式行程。','”: use my exchange dates, budget, base city and preferences to recommend suitable months, sights and activities, referencing peer routes. Give recommendations and sources first; do not create a trip or change an itinerary.'),true)
}
onMounted(()=>window.addEventListener('cems-semester-research',onSemesterResearch))
onUnmounted(()=>window.removeEventListener('cems-semester-research',onSemesterResearch))
/** A request prepared elsewhere on the trip page (e.g. the day briefing's "adjust for the weather"). It goes through the normal send path, so adjustments still need the user's confirmation. */
function onPageAsk(event:Event) {
  const detail=record((event as CustomEvent).detail)
  if(typeof detail.text!=='string'||!detail.text.trim()||busy.value)return
  if(detail.proposalId!==undefined&&Number(detail.proposalId)!==Number(proposalId.value))return
  visible.value=true
  input.value=detail.text.trim().slice(0,1000)
  void send()
}
onMounted(()=>window.addEventListener('cems-assistant-ask',onPageAsk))
onUnmounted(()=>window.removeEventListener('cems-assistant-ask',onPageAsk))
onUnmounted(() => controller?.abort())
</script>

<style scoped>
.assistant-reconnect{padding:14px 0;border-top:1px solid var(--tt-border);font-size:13px;display:grid;gap:8px}
.assistant-reconnect>div{display:flex;gap:8px}
.assistant-reconnect input{min-width:0;flex:1;padding:9px;border:1px solid var(--tt-border);border-radius:6px;background:var(--tt-surface);color:var(--tt-text)}
.assistant-reconnect button,.assistant-sign-in{background:var(--tt-primary);color:var(--tt-on-primary);padding:9px 12px;border:0;border-radius:6px;font:inherit;cursor:pointer}
.assistant-reconnect button:disabled{opacity:.55;cursor:default}
.assistant-reconnect p{margin:0;color:var(--tt-danger)}
.assistant-embedded{height:100%;min-height:0;display:block;background:var(--tt-bg)}.assistant-embedded .assistant-body{padding:8px 16px 12px;box-sizing:border-box}

.planning-brief{padding:13px 0 0;font-size:12px}.planning-brief strong{font-weight:600}.planning-brief p{margin:7px 0;color:var(--tt-text-secondary);font-size:11px}.planning-brief small{font-size:10px;color:var(--tt-text-secondary)}.planning-days{padding:4px 14px;max-height:390px;overflow:auto}.planning-days section{padding:12px 0;border-bottom:1px solid var(--tt-border)}.planning-days section>strong{font:600 12px 'DM Sans',sans-serif}.planning-days ul{list-style:none;padding:0;margin:9px 0 0}.planning-days li{display:flex;gap:12px;align-items:baseline;margin:9px 0;font-size:12px}.planning-days time{font:500 11px 'DM Sans',sans-serif;color:var(--tt-text-secondary);flex-shrink:0}.planning-days li small{display:block;color:var(--tt-text-secondary);font-size:10px}.planning-basis{font-size:11px;padding:12px 14px;color:var(--tt-text-secondary)}.planning-basis summary{cursor:pointer}.planning-basis p{white-space:pre-wrap;margin-top:10px}
.assistant-title{display:flex;gap:11px;align-items:center;color:var(--tt-ink)}.assistant-title strong{display:block;font-size:18px}.assistant-title span{display:block;margin-top:5px;font:10px 'DM Sans',sans-serif;letter-spacing:1.3px;color:var(--tt-text-muted)}
.assistant-body{height:100%;display:flex;flex-direction:column;gap:var(--tt-space-md);min-height:0;font-family:'DM Sans','Noto Sans SC',sans-serif;color:var(--tt-ink)}
.assistant-messages{flex:1;overflow-y:auto;overscroll-behavior:contain;min-height:0;padding:26px 0 12px}
.assistant-message{margin:0 0 23px;font-size:13px;line-height:1.85;overflow-wrap:anywhere}.assistant-message>small{display:block;color:var(--tt-text-muted);font-size:10px;margin-bottom:8px}.assistant-message.user{margin-left:28px;padding:12px 15px;background:var(--tt-primary-soft);border-radius:12px 12px 0 12px}.assistant-message p{white-space:pre-wrap;margin:0}.assistant-message :deep(.md-body p){margin:0 0 10px}.assistant-message :deep(.md-body ul),.assistant-message :deep(.md-body ol){padding-left:20px}.assistant-message :deep(table){display:block;overflow-x:auto}
.assistant-log{list-style:none;padding:0;margin:12px 0 0;font-size:11px;color:var(--tt-text-secondary)}.assistant-log li{display:flex;align-items:center;gap:6px}
.assistant-review{margin:15px 0 0;border:1px solid var(--tt-border);border-radius:10px;overflow:hidden;background:var(--tt-surface)}.assistant-review-head{display:flex;gap:8px;align-items:center;padding:12px 14px;background:var(--tt-primary-soft);font-size:12px}
.assistant-review dl{padding:0 14px;margin:0;max-height:min(420px,55vh);overflow:auto}.assistant-review dl>div{padding:12px 0;border-bottom:1px solid var(--tt-border)}.assistant-review dt{font-size:11px;color:var(--tt-text-muted)}.assistant-review dd{margin:4px 0;white-space:pre-wrap;font-size:12px}.before{color:var(--tt-text-muted);text-decoration:line-through}.after{color:var(--tt-success)}.review-buttons{display:flex;gap:8px;justify-content:flex-end;padding:12px}.review-buttons button{padding:8px 13px;border:1px solid var(--tt-border-strong);background:transparent;border-radius:5px;color:inherit;font:inherit;font-size:11px;cursor:pointer}.review-buttons .primary{background:var(--tt-primary);border-color:var(--tt-primary);color:var(--tt-on-primary)}.review-status{display:block;padding:12px 14px;font-size:11px}.review-error,.review-note{padding:8px 14px;font-size:11px!important;color:var(--tt-danger)}
.assistant-thinking{display:flex;gap:8px;align-items:center;font-size:12px;color:var(--tt-text-muted);padding:8px 0}.assistant-thinking button{margin-left:auto;border:0;background:none;color:var(--tt-ink);cursor:pointer}.thinking-dot{width:6px;height:6px;border-radius:50%;background:var(--tt-accent);animation:assistant-pulse 1.5s ease infinite}
.assistant-notice{font-size:11px;line-height:1.6;padding:10px;background:var(--tt-primary-soft);margin:0 0 8px}
.sources-title{margin:var(--tt-space-lg) 0 var(--tt-space-sm);font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--tt-text-muted)}
.sources{display:flex;flex-wrap:wrap;gap:var(--tt-space-sm);margin:0;padding:0;list-style:none}
.sources li{padding:6px 12px;border-radius:var(--tt-radius-full);background:var(--tt-surface-soft);font-size:13px;color:var(--tt-text-secondary)}
.thinking-text{flex:1;min-width:0}
.assistant-thinking .stop{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 var(--tt-space-base);border:1px solid var(--tt-border-strong);border-radius:var(--tt-radius-full);background:var(--tt-surface);color:var(--tt-ink);font:inherit;font-size:14px;font-weight:600}
.assistant-thinking .stop span{font-size:10px}
.composer-hint{flex-basis:100%;padding:0 0 4px;font-size:11px;color:var(--tt-text-muted)}
.cems-assistant .assistant-messages{padding-top:var(--tt-space-sm)}
.cems-assistant .assistant-message.user{margin-left:48px;padding:10px 14px;border-radius:var(--tt-radius-lg) var(--tt-radius-lg) var(--tt-radius-sm) var(--tt-radius-lg);background:var(--tt-ink);color:var(--tt-bg);font-size:15px;line-height:22px}
.cems-assistant .assistant-message.user>small{display:none}
.cems-assistant .assistant-message.assistant{font-size:15px;line-height:24px}
button:focus-visible{outline:2px solid var(--tt-primary);outline-offset:3px}
@keyframes assistant-pulse{50%{opacity:.35}}
@media(prefers-reduced-motion:reduce){.thinking-dot{animation:none}}
</style>
<style>
.cems-assistant.el-drawer{background:var(--tt-bg);box-shadow:-8px 0 40px color-mix(in srgb, var(--tt-ink) 10%, transparent)}.cems-assistant .el-drawer__header{margin-bottom:0;padding:24px 22px 18px}.cems-assistant .el-drawer__body{padding:0 22px 20px;overflow:hidden}
.cems-assistant.is-sheet.el-drawer{border-radius:var(--tt-radius-xl) var(--tt-radius-xl) 0 0;box-shadow:var(--tt-shadow-xl);transition:transform var(--tt-transition-slow)}
.cems-assistant.is-sheet .el-drawer__header{padding:26px 16px 12px}
.cems-assistant.is-sheet .el-drawer__body{padding:0 16px calc(12px + env(safe-area-inset-bottom,0px))}
.agent-execution-edge{position:fixed;inset:0;z-index:4000;pointer-events:none;border-radius:12px;padding:5px;background:conic-gradient(from var(--agent-edge-angle,0deg),var(--tt-primary),var(--tt-accent),var(--tt-info),var(--tt-primary));mask:linear-gradient(black 0 0) content-box exclude,linear-gradient(black 0 0);-webkit-mask:linear-gradient(black 0 0) content-box,linear-gradient(black 0 0);-webkit-mask-composite:xor;mask-composite:exclude;animation:agent-edge-turn 4s linear infinite;filter:drop-shadow(0 0 5px var(--tt-primary))}
@property --agent-edge-angle{syntax:'<angle>';initial-value:0deg;inherits:false}
@keyframes agent-edge-turn{to{--agent-edge-angle:360deg}}
.agent-execution-status{position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:4001;display:flex;align-items:center;gap:10px;max-width:calc(100vw - 24px);width:max-content;padding:10px 12px 10px 16px;border:1px solid var(--tt-border);border-radius:30px;background:var(--tt-bg);color:var(--tt-ink);box-shadow:0 4px 24px color-mix(in srgb, var(--tt-ink) 13%, transparent);font:12px 'DM Sans','Noto Sans SC',sans-serif}.execution-dot{width:8px;height:8px;border-radius:50%;background:var(--tt-agent-gradient)}.agent-execution-status button{background:var(--tt-ink);color:var(--tt-bg);border:0;border-radius:20px;padding:6px 12px;cursor:pointer;font:inherit}.agent-execution-status button:focus-visible{outline:2px solid var(--tt-primary);outline-offset:2px}
@media(prefers-reduced-motion:reduce){.agent-execution-edge{animation:none}}
</style>

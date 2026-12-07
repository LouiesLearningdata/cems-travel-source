<script setup lang="ts">
import ActionButton from '@/components/common/ActionButton.vue'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { t, formatDateRange } from '@/i18n'
import { catalogFor } from '../../../server/shared/catalog'
import { applyCandidate, type TripRecord } from '../../../server/shared/travel'
import type { AvailabilityResult, CoordinationCommand, CoordinationContext } from '../../../server/shared/coordination'
import { getTrip, canEditTrip, rpc, saveTrip } from '@/travel/service'
import { availability, command, context, requestPlan, requestReport } from '@/team/service'
import { useScopedTask } from '@/team/useScopedTask'
import { displayTime } from '@/team/time'
import { renderAssistantMarkdown } from '@/utils/markdown'
import MemberInputs from '@/team/MemberInputs.vue'
import SharedWishes from '@/team/SharedWishes.vue'
import DecisionRound from '@/team/DecisionRound.vue'
import TravelIcon from '@/components/common/TravelIcon.vue'
import '@/travel/travel.css'
import '@/team/team.css'

type Page = { coordination: CoordinationContext | null; trip: TripRecord | null; editable: boolean }
const route=useRoute(),auth=useAuthStore(),page=ref<Page|null>(null),tab=ref('overview'),inviteUrl=ref(''),joinNote=ref('')
const tripId=computed(()=>String(route.params.id||'')),scope=computed(()=>auth.uid+':'+tripId.value)
const {busy,error,notice,run}=useScopedTask(()=>scope.value)
const actionStatus = computed(() => error.value ? 'error' : notice.value ? 'success' : 'idle')
const checks=ref<Record<string,AvailabilityResult[]>>({})
const ctx=computed(()=>page.value?.coordination||null),trip=computed(()=>page.value?.trip||null)
const me=computed(()=>ctx.value?.participants.find(p=>p.uid===auth.uid)),isCaptain=computed(()=>ctx.value?.captainUid===auth.uid)
const city=computed(()=>trip.value?.data.customDestination?.city||(trip.value?.data.destination==='swiss'?'Lucerne':trip.value?.data.destination==='barcelona'?'Barcelona':'Vienna'))
const country=computed(()=>trip.value?.data.customDestination?.country||(trip.value?.data.destination==='swiss'?'CH':trip.value?.data.destination==='barcelona'?'ES':'AT'))
const timeZone=computed(()=>trip.value?.data.timeZone||'Europe/Rome')
const places=computed(()=>trip.value&&trip.value.data.destination!=='custom'?catalogFor(trip.value.data.destination):[])
const ownRequest=computed(()=>ctx.value?.joinRequests.find(request=>request.uid===auth.uid))
const pending=computed(()=>ownRequest.value?.status==='pending')
const needsApproval=computed(()=>ctx.value?.departure==='departed'&&me.value?.participation!=='confirmed'&&ownRequest.value?.status!=='approved')
const canConfirm=computed(()=>!!me.value?.questionnaire&&!needsApproval.value&&ctx.value?.departure!=='completed')
const tabs=computed(()=>[{id:'overview',label:t('概览与报告','Overview & report')},{id:'inputs',label:t('我的输入','My inputs')},{id:'wishes',label:t('意愿与重合','Wishes & overlap')},{id:'decision',label:t('协商与定稿','Decision & plan')}])
async function readPage(id:string,signal?:AbortSignal):Promise<Page>{
  const coordination=await context(id)
  signal?.throwIfAborted()
  // Pending applicants receive only their application, never the private trip.
  if(coordination&&coordination.participants.length===0&&coordination.viewerUid!==coordination.captainUid)return {coordination,trip:null,editable:false}
  const [record,editable]=await Promise.all([getTrip(id),canEditTrip(id)])
  return {coordination,trip:record,editable}
}
function load(){if(!auth.uid||!tripId.value)return;const id=tripId.value;void run(signal=>readPage(id,signal),value=>{page.value=value;checks.value={}})}
watch(()=>scope.value,()=>{page.value=null;tab.value='overview';inviteUrl.value='';joinNote.value='';checks.value={};load()},{immediate:true})
async function act(name:CoordinationCommand,payload:Record<string,unknown>){
  if(busy.value)return;const id=tripId.value,version=ctx.value?.version||0
  await run(async signal=>{await command(id,version,name,payload);signal.throwIfAborted();return readPage(id,signal)},value=>{page.value=value;checks.value={};notice.value=t('已保存本次更新。','This update has been saved.')})
}
function generate(kind:'report'|'plan'){
  if(!ctx.value||busy.value)return;const id=tripId.value,version=ctx.value.version
  void run(async signal=>{if(kind==='report')await requestReport(id,version,signal);else await requestPlan(id,version,signal);signal.throwIfAborted();return readPage(id,signal)},value=>{page.value=value;notice.value=kind==='report'?t('初步报告已更新。请核对建议依据。','The initial report is ready. Review its evidence and recommendations.'):t('候选行程已生成，确认前不会成为正式安排。','The candidate plan is ready. It becomes official only after confirmation.')})
}
function checkOption(optionId:string){const id=tripId.value;void run(()=>availability(id,optionId),value=>{checks.value={...checks.value,[optionId]:value}})}
function applyPlan(){
  const record=trip.value;if(!record||!page.value?.editable||!record.data.candidate||busy.value)return
  void run(async signal=>{await saveTrip(applyCandidate(record.data),record,record.group_id);signal.throwIfAborted();return readPage(record.id,signal)},value=>{page.value=value;notice.value=t('已确认并保存正式行程。','The official itinerary has been confirmed and saved.')})
}
function invite(){const id=tripId.value;void run(()=>rpc<{code:string}>('cems_invite',{p_trip_id:id}),result=>{inviteUrl.value=new URL(`#/travel/join/${result.code}`,window.location.href).href})}
function participation(value:string){return value==='confirmed'?t('已确认同行','Confirmed'):value==='withdrawn'?t('暂不同行','Not joining'):t('有兴趣','Interested')}
function phase(value:string){return value==='departed'?t('已出发','Departed'):value==='completed'?t('旅行已结束','Completed'):t('行前协调','Planning')}
</script>

<template>
  <div class="team-page">
    <RouterLink class="team-hint" to="/coordination">{{ t('返回团队协调','Back to team coordination') }}</RouterLink>
    <header class="team-hero"><div><span class="team-eyebrow">A JOURNEY WE CHOOSE TOGETHER</span><h1>{{ trip?.data.title||t('一起把旅行商量好。','A trip we agree on together.') }}</h1><p v-if="trip">{{ formatDateRange(trip.data.startDate, trip.data.endDate) }} · {{ timeZone }}</p><p v-else>{{ t('每个人表达自己的时间与意愿，最终安排由同行者确认。','Everyone shares their availability and wishes. The travelers confirm the final plan.') }}</p><div v-if="ctx" class="team-progress"><span :class="{current:ctx.decision.status==='collecting'}">01 {{ t('输入','Inputs') }}</span><span :class="{current:['voting','tied'].includes(ctx.decision.status)}">02 {{ t('协商','Decision') }}</span><span :class="{current:ctx.decision.status==='decided'}">03 {{ t('定稿','Confirm') }}</span><span>04 {{ t('与同学相遇','Meet others') }}</span></div></div><aside v-if="ctx" class="team-aside-note"><strong>{{ ctx.confirmedCount }} / 2</strong><p>{{ t('已确认同行／最低成团人数','Confirmed travelers / minimum to form a trip') }} · {{ phase(ctx.departure) }}</p></aside></header>
    <div class="team-toolbar"><ActionButton class="btn" :disabled="busy" @click="load" :loading="busy" :settled-status="actionStatus">{{ t('重新载入','Reload') }}</ActionButton><RouterLink v-if="trip" class="btn" :to="`/travel/${trip.id}`">{{ t('打开旅行工作区','Open trip workspace') }}</RouterLink><RouterLink class="btn" to="/encounters"><TravelIcon name="coffee" :size="17" />{{ t('寻找见面机会','Find a meeting opportunity') }}</RouterLink></div>
    <p v-if="busy" class="team-busy" role="status">{{ t('正在处理，请稍候…','Working on it…') }}</p><p v-if="error" class="team-error" role="alert">{{ error }}</p><p v-if="notice" class="team-notice" role="status">{{ notice }}</p>
    <section v-if="page&&!ctx&&trip" class="team-section"><h2>{{ t('为这次旅行开启协调','Enable coordination for this trip') }}</h2><p class="team-hint">{{ t('收集逐人问卷与意愿，确认同行者，再共同选定方案。既有行程仍保留。','Collect individual questionnaires and wishes, confirm who is coming, and decide together. Existing itinerary items are retained.') }}</p><ActionButton v-if="trip.owner_id===auth.uid" class="btn primary" :disabled="busy" @click="act('enable',{})" :loading="busy" :settled-status="actionStatus" variant="primary">{{ t('开启团队协调','Enable team coordination') }}</ActionButton><p v-else class="team-banner">{{ t('请旅行发起人先开启团队协调。','Ask the trip owner to enable team coordination first.') }}</p></section>
    <section v-if="ctx&&(!me||needsApproval)" class="team-section"><h2>{{ pending?t('等待队长审批','Waiting for the captain'):t('申请加入这次旅行','Request to join this trip') }}</h2><p class="team-hint">{{ t('已出发的旅行由队长审批新成员。批准后才获得旅行详情，再由本人确认参加。','The captain reviews new members after departure. Trip details become available after approval; you then confirm participation yourself.') }}</p><form v-if="!pending" @submit.prevent="act('request_join',{note:joinNote})"><label class="team-field">{{ t('给队长的说明','A note for the captain') }}<textarea v-model.trim="joinNote" maxlength="1500" /></label><div class="team-actions"><ActionButton class="btn primary" :disabled="busy" type="submit" :loading="busy" :settled-status="actionStatus" variant="primary">{{ t('提交加入申请','Send join request') }}</ActionButton></div></form><p v-else class="team-banner">{{ t('申请已经提交。可以稍后重新载入查看审批结果。','Your request has been submitted. Reload later to check the decision.') }}</p></section>
    <template v-if="ctx&&me&&trip">
      <nav class="team-tabs" role="tablist" :aria-label="t('协调步骤','Coordination steps')"><button v-for="item in tabs" :id="`team-tab-${item.id}`" :key="item.id" role="tab" :aria-selected="tab===item.id" :aria-controls="`team-panel-${item.id}`" @click="tab=item.id">{{ item.label }}</button></nav>
      <section :id="`team-panel-${tab}`" role="tabpanel" :aria-labelledby="`team-tab-${tab}`">
        <template v-if="tab==='overview'">
          <div class="team-columns"><div><section class="team-section"><span class="team-eyebrow">SHOW CASE 01</span><h2>{{ t('先理解彼此，再推荐地点。','Understand the people before recommending places.') }}</h2><p class="team-hint">{{ t('报告结合每人的当前问卷与可核对的旅行证据，列出共同兴趣、偏好差异与新体验的增量价值。','The report combines each person’s current questionnaire with attributable travel evidence to explain common interests, differences and the value of new experiences.') }}</p><div class="team-actions"><ActionButton class="btn primary" data-testid="generate-report" :disabled="busy||!isCaptain" @click="generate('report')" :loading="busy" :settled-status="actionStatus" variant="primary" :busy-label="t('正在生成报告…', 'Generating report…')">{{ ctx.report?t('更新初步报告','Update initial report'):t('生成初步报告','Generate initial report') }}</ActionButton><ActionButton class="btn" @click="tab='inputs'">{{ t('完善我的输入','Complete my inputs') }}</ActionButton></div><p v-if="!isCaptain" class="team-hint">{{ t('队长可以生成与更新团队报告。','The captain can generate and update the group report.') }}</p><p v-if="ctx.reportStale" class="team-banner">{{ t('输入已经改变，请重新生成报告后再参考。','Inputs have changed. Generate a fresh report before relying on it.') }}</p><div v-if="ctx.report&&!ctx.reportStale" class="team-report" v-html="renderAssistantMarkdown(ctx.report)" /><div v-else class="team-empty">{{ t('报告会在这里展示。问卷不足或历史缺失会明确说明。','The report will appear here. Missing questionnaires or history will be stated explicitly.') }}</div><p v-if="ctx.reportUpdatedAt" class="team-hint">{{ t('报告更新时间：','Report updated: ') }}{{ displayTime(ctx.reportUpdatedAt,timeZone) }}</p></section></div>
            <aside><section class="team-section"><h2>{{ t('这次和谁同行？','Who is coming?') }}</h2><div v-for="person in ctx.participants" :key="person.uid" class="team-person"><img v-if="person.avatarUrl.startsWith('https://')" class="team-avatar" :src="person.avatarUrl" :alt="person.displayName" referrerpolicy="no-referrer" /><div v-else class="team-avatar" aria-hidden="true">{{ person.displayName.slice(0,1).toUpperCase() }}</div><div><strong>{{ person.displayName }}{{ person.uid===auth.uid?t(' · 我',' · me'):'' }}</strong><small>{{ person.role==='captain'?t('队长','Captain'):t('同行成员','Traveler') }} · {{ person.questionnaire?t('已填问卷','Questionnaire ready'):t('尚未填写问卷','Questionnaire missing') }}</small></div><span class="team-status" :class="{good:person.participation==='confirmed'}">{{ participation(person.participation) }}</span></div><div class="team-actions"><ActionButton v-if="me.participation!=='confirmed'" class="btn primary" data-testid="confirm-participation" :disabled="busy||!canConfirm" @click="act('confirm_participation',{confirmed:true})" :loading="busy" :settled-status="actionStatus" variant="primary">{{ t('我确认同行','Confirm I’m joining') }}</ActionButton><ActionButton v-else class="btn" :disabled="busy" @click="act('confirm_participation',{confirmed:false})" :loading="busy" :settled-status="actionStatus">{{ t('撤回我的同行确认','Withdraw my confirmation') }}</ActionButton><ActionButton v-if="isCaptain" class="btn" :disabled="busy" @click="invite" :loading="busy" :settled-status="actionStatus">{{ t('生成同行邀请','Create a trip invitation') }}</ActionButton></div><p v-if="!me.questionnaire" class="team-hint">{{ t('请先在“我的输入”填写问卷。','First complete your questionnaire under “My inputs”.') }}</p><p v-if="!me.availability?.confirmed" class="team-banner">{{ t('你的课表覆盖信息仍未知，不会被标为已验证空闲。你可以自行核对后明确确认参加，也可以先填写可出行时间。','Your timetable coverage is unknown and is not marked as verified free. You may review your commitments and explicitly confirm participation, or add an availability window first.') }}</p><label v-if="inviteUrl" class="team-field" style="margin-top:15px">{{ t('邀请链接（七天有效）','Invitation link (valid for seven days)') }}<input :value="inviteUrl" readonly @focus="($event.target as HTMLInputElement).select()" /></label><p class="team-hint">{{ t('兴趣不等于参加；没有回复不会计入人数。出发后的加入申请由队长审核。','Interest is not participation; no response does not count. The captain reviews applications after departure.') }}</p></section>
              <section v-if="isCaptain&&ctx.joinRequests.length" class="team-section"><h2>{{ t('加入申请','Join requests') }}</h2><article v-for="request in ctx.joinRequests" :key="request.uid" class="team-list-row"><div><strong>{{ request.displayName }}</strong><p>{{ request.note }}</p><span class="team-status">{{ request.status==='pending'?t('待审批','Pending'):request.status==='approved'?t('已批准','Approved'):t('已拒绝','Declined') }}</span></div><div v-if="request.status==='pending'" class="team-actions"><ActionButton class="btn primary small" :disabled="busy" @click="act('review_join',{targetUid:request.uid,approved:true})" :loading="busy" :settled-status="actionStatus" variant="primary">{{ t('批准','Approve') }}</ActionButton><ActionButton class="btn small" :disabled="busy" @click="act('review_join',{targetUid:request.uid,approved:false})" :loading="busy" :settled-status="actionStatus">{{ t('拒绝','Decline') }}</ActionButton></div></article></section>
            </aside></div>
        </template>
        <MemberInputs :action-status="actionStatus" v-else-if="tab==='inputs'" :key="scope" :person="me" :busy="busy" :editable="ctx.departure!=='completed'&&!needsApproval" :history-editable="!needsApproval" :start-date="trip.data.startDate" :end-date="trip.data.endDate" @questionnaire="act('save_questionnaire',{questionnaire:$event})" @availability="act('save_availability',{availability:$event})" @history="act('save_history',{history:$event})" />
        <SharedWishes :action-status="actionStatus" v-else-if="tab==='wishes'" :key="scope" :context="ctx" :catalog="places" :busy="busy" :city="city" :country="country" @save="act('save_wish',{wish:$event})" @remove="act('remove_wish',{id:$event})" />
        <template v-else-if="tab==='decision'"><DecisionRound :action-status="actionStatus" :key="scope" :context="ctx" :busy="busy" :city="city" :country="country" :start-date="trip.data.startDate" :end-date="trip.data.endDate" :time-zone="timeZone" :checks="checks" @command="act" @check="checkOption" @inputs="tab='inputs'" />
          <section class="team-section"><span class="team-eyebrow">FROM DECISION TO ITINERARY</span><h2>{{ t('核对依据，再保存正式安排。','Review the evidence, then make it official.') }}</h2><p class="team-hint">{{ t('Agent 结合已选方案、天气与交通条件生成候选。缺失的实时信息会保留标记，不会变成已核实承诺。','The Agent uses the selected option, weather and transport evidence to propose a candidate. Missing live information remains explicitly unverified.') }}</p><div class="team-actions"><ActionButton class="btn primary" data-testid="generate-plan" :disabled="busy||!page?.editable||ctx.decision.status!=='decided'" @click="generate('plan')" :loading="busy" :settled-status="actionStatus" variant="primary" :busy-label="t('正在核对天气与交通…', 'Checking weather and transport…')">{{ t('生成天气与交通候选','Generate a weather & transport candidate') }}</ActionButton><RouterLink class="btn" :to="`/travel/${trip.id}?tab=weather`">{{ t('查看天气来源','Review weather sources') }}</RouterLink></div>
            <template v-if="trip.data.candidate"><p class="team-banner">{{ t('以下仍是候选，尚未修改正式行程。','This is a candidate. The official itinerary has not changed.') }} {{ trip.data.candidateReason }}</p><article v-for="item in trip.data.candidate" :key="item.id" class="team-candidate"><strong>{{ item.date }} · {{ item.start }} · {{ item.name }}</strong><p>{{ item.reason }}</p><p class="team-hint">{{ item.transport.mode }}{{ item.transport.minutes===null?'':` · ${item.transport.minutes} min` }} · {{ item.transport.basis }}</p><p class="team-hint"><a v-if="item.source.url" :href="item.source.url" target="_blank" rel="noopener noreferrer">{{ item.source.name }}</a><span v-else>{{ item.source.name }}</span></p></article><div class="team-actions"><ActionButton class="btn primary" data-testid="apply-plan" :disabled="busy||!page?.editable" @click="applyPlan" :loading="busy" :settled-status="actionStatus" variant="primary">{{ t('确认并保存正式行程','Confirm and save official itinerary') }}</ActionButton></div></template><p v-else-if="trip.data.itinerary.length" class="team-notice">{{ trip.data.itinerary.length }} {{ t('项已保存在正式行程。','items are saved in the official itinerary.') }}</p><p v-else class="team-hint">{{ t('先选定方案，再生成候选。','Select an option first, then generate a candidate.') }}</p>
            <div v-if="isCaptain" class="team-actions"><ActionButton v-if="ctx.departure==='planning'" class="btn" data-testid="depart" :disabled="busy||!ctx.canDepart||!trip.data.itinerary.length" @click="act('depart',{})" :loading="busy" :settled-status="actionStatus">{{ t('确认团队出发','Confirm the team’s departure') }}</ActionButton><ActionButton v-if="ctx.departure==='departed'" class="btn" :disabled="busy" @click="act('complete',{})" :loading="busy" :settled-status="actionStatus">{{ t('标记旅行已结束','Mark trip completed') }}</ActionButton></div><p v-if="ctx.departure==='planning'" class="team-hint">{{ t('出发前需要至少两人确认、完成方案决议并保存正式行程。','Before departure: at least two confirmed travelers, a decided option and a saved official itinerary.') }}</p>
          </section>
        </template>
      </section>
    </template>
  </div>
</template>

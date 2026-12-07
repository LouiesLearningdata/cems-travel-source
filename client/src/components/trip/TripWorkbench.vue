<template>
  <div class="workbench" :aria-busy="loading">
    <header class="wb-header">
      <div>
        <RouterLink v-if="runtime.mode!=='presentation'" :to="groupId ? `/group/${groupId}` : '/home'" class="wb-back-link"><TravelIcon name="back" :size="14" />{{ groupId ? tr('返回群组', 'Back to group') : tr('我的旅行') }}</RouterLink>
        <div class="wb-title-row"><h1>{{ proposal?.destination || tr('正在打开旅行…') }}</h1><button v-if="proposal && proposalEditable" type="button" class="wb-edit-link" @click="proposalEditOpen = true">✎ {{ tr('修改', 'Edit') }}</button></div>
        <div class="wb-meta"><span v-if="proposal">{{ formatDateRange(proposal.start_date, proposal.end_date) }}</span><span>{{ days.length }} {{ tr('天') }}</span><span>{{ soloTrip ? tr('仅我一人') : tf('{0} 位旅伴', [members.length]) }}<template v-if="runtime.mode!=='presentation' && isProposer && presentationPhase!=='after'"> · <button type="button" class="wb-text-link" @click="inviteVisible = true">{{ tr('邀请旅伴') }}</button></template></span><span class="wb-status">{{ tr(tripStatus) }}</span></div>
      </div>
      <div class="wb-header-actions">
        <el-button v-if="travelModeVisible && tripStatus === '进行中'" :type="canConfirm ? 'default' : 'primary'" @click="openTravelMode()"><TravelIcon name="compass" :size="16" />{{ tr('进入旅行模式', 'Enter travel mode') }}</el-button>
        <el-dropdown v-else-if="travelModeVisible" trigger="click" @command="openTravelMode">
          <el-button :type="canConfirm ? 'default' : 'primary'"><TravelIcon name="compass" :size="16" />{{ tr('预览旅行模式') }} ▾</el-button>
          <template #dropdown>
            <div class="wb-mode-title">{{ tr('预览哪一天', 'Preview which day') }}</div>
            <el-dropdown-menu>
              <el-dropdown-item v-for="(d, i) in modeDays" :key="d" :command="d"><b class="wb-mode-day">D{{ i + 1 }}</b>{{ dayLabel(d) }}</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <el-button v-if="canConfirm" type="primary" :loading="confirming" @click="confirmTrip">
          {{ soloTrip ? tr('确认出行') : tr('确认成团') }}
        </el-button>
      </div>
    </header>


    <ProposalInfoEditor v-model="proposalEditOpen" :proposal="proposal || null" />
    <p v-if="proposalEditAccessError" class="wb-notice" role="status">{{ tr('修改权限暂未加载。', 'Edit access could not be checked.') }} <button type="button" @click="checkProposalAccess">{{ tr('重试', 'Retry') }}</button></p>
    <nav class="wb-nav" :aria-label="tr('旅行功能')">
      <button v-for="t in tabs" :key="t.key" type="button" :class="{ active: activeTab === t.key }" :aria-current="activeTab === t.key ? 'page' : undefined" @click="activeTab = t.key"><el-icon><component :is="t.icon" /></el-icon>{{ tr(t.label) }}</button>
      <div v-if="!soloTrip" class="wb-scope" :aria-label="tr('查看范围')">
        <button type="button" :aria-pressed="scope === 'team'" @click="scope = 'team'">{{ tr('团队', 'Team') }}</button><button type="button" :aria-pressed="scope === 'mine'" @click="scope = 'mine'">{{ tr('我的', 'Mine') }}</button>
      </div>
    </nav>
    <div v-if="error" class="wb-notice is-error" role="alert">{{ tr(error) }} <button type="button" @click="refresh">{{ tr('重新加载') }}</button></div>
    <div class="wb-context"><span>{{ scope === 'mine' ? tr('我的预订、分摊与来回信息 · 行程为团队共享') : tr('与旅伴一起安排这次旅行') }}</span><span aria-live="polite">{{ saving ? tr('正在保存顺序…') : lastSynced ? tf('上次同步 {0}', [lastSynced]) : tr('正在加载…') }}</span></div>

    <section v-if="activeTab === 'itinerary'" class="wb-itinerary">
      <div v-if="previewingDraft" class="wb-draft-banner" role="status">
        <div><strong>{{ tr('AI 方案 · 第 {0} 版 · 还没应用', 'AI plan · version {0} · not applied').replace('{0}', String(savedOutline?.version ?? '')) }}</strong><p>{{ tr('虚线是草案里的安排。', 'Dashed items are from the draft.') }}</p></div>
        <div v-if="presentationPhase!=='after'" class="wb-draft-actions">
          <el-button text :disabled="draftBusy" @click="discardDraft">{{ tr('放弃这版', 'Discard this version') }}</el-button>
          <el-button :disabled="draftBusy" @click="refineDraft">💬 {{ tr('继续和助手调整', 'Keep refining with the assistant') }}</el-button>
          <el-button type="primary" :loading="draftBusy" @click="applyDraft">{{ tr('应用到正式行程', 'Apply to itinerary') }}</el-button>
        </div>
      </div>
      <div class="wb-toolbar">
        <div class="wb-days" :aria-label="tr('选择行程日期')"><button type="button" :class="{ active: !selectedDate }" @click="selectDay('')">{{ tr('全程') }}</button><button v-for="(d, i) in days" :key="d.date" type="button" :class="{ active: d.date === selectedDate }" @click="selectDay(d.date)"><b>D{{ i + 1 }}</b><span>{{ d.date.slice(5).replace('-', '/') }}</span></button></div>
        <div class="wb-tools"><el-button v-if="undoRows" :disabled="saving" @click="undo">{{ tr('撤销上次移动') }}</el-button><el-button :disabled="previewingDraft || loading" @click="addVisible = true">{{ tr('＋ 添加安排') }}</el-button><button class="wb-map-toggle" type="button" @click="mobileMap = !mobileMap">{{ mobileMap ? tr('查看行程') : tr('查看地图') }}</button></div>
      </div>
      <details class="wb-booking-records" :open="bookingOpen" @toggle="bookingOpen=($event.target as HTMLDetailsElement).open"><summary><TravelIcon name="book" :size="17" />{{ tr('预订记录 · 机票、接驳与酒店') }}</summary><LedgerBookingTab v-if="bookingOpen" :proposal-id="proposalId" :members="members" :scope="scope" @updated="loadMemberData" /></details>
      <div v-if="!itemCount && !loading" class="wb-empty"><el-icon><MapLocation /></el-icon><h2>{{ tr('把想去的地方，排进这次旅行') }}</h2><p>{{ tr('让 AI 根据你的偏好规划，或者先添加一个已经确定的安排。') }}</p><el-button type="primary" @click="activeTab = 'plan'">{{ tr('开始 AI 规划') }}</el-button><el-button @click="addVisible = true">{{ tr('手动添加') }}</el-button></div>
      <div v-else class="wb-split" :class="{ 'show-mobile-map': mobileMap }">
        <section class="wb-list-panel" :aria-label="tr('每日行程')"><div class="wb-panel-heading"><h2>{{ selectedDate ? tf('D{0} · 当天安排', [days.findIndex(d => d.date === selectedDate) + 1]) : tr('每日安排') }}</h2><span>{{ visibleDays.reduce((n, d) => n + d.items.length, 0) }} {{ tr('个地点与安排') }}</span></div>
          <TripTimeline :key="timelineRevision" :days="days" :draft="previewingDraft" :selected-date="selectedDate" :selected-id="selectedId" :disabled="saving || previewingDraft || presentationPhase==='after'" @select-day="selectDay" @select-place="selectPlace" @reorder="onReorder" @remove="removeItem" @edit="openEdit">
            <template #day-extra="{ day }">
              <DayBriefCard v-if="!previewingDraft && day.items.some(item => item.category !== 'note' && item.category !== 'transport')" :brief-path="`/proposals/${proposalId}/day-brief`" :date="day.date" :stops="day.items.map(item => ({ id: String(item.id), name: item.name }))" :editable="presentationPhase !== 'after'" @ask="askAssistant" />
            </template>
          </TripTimeline>
        </section>
        <section class="wb-map-panel" :aria-label="tr('行程地图')"><div class="wb-panel-heading"><h2>{{ tr('地点与路线') }}</h2><span>{{ tr('点击景点看详情，点击虚线查看交通', 'Select a stop for details, or a dashed line for directions') }}</span></div><TripMapView :destination="proposal?.destination" :days="mapDays" :draft="previewingDraft" :lodgings="stays" :active-date="selectedDate" :selected-id="selectedId" :show-dates="false" :missing-count="previewingDraft ? 0 : missingCoordCount" :locating="locating" height="560px" @select-date="selectDay" @select-place="selectPlace" @locate-missing="locateMissing" @clear-selection="selectedId = undefined" /></section>
      </div>
    </section>

    <section v-if="visited.has('plan')" v-show="activeTab==='plan'" class="wb-planning">
      <div class="wb-planning-bar"><div><span>PLAN TOGETHER</span><h2>{{ tr('一起设计这次旅行') }}</h2></div><button v-if="runtime.mode==='production'" ref="assistantLauncher" type="button" class="wb-ask" @click="openPlanningAssistant"><TravelIcon name="compass" :size="18" />{{ tr('问助手') }}</button></div>
      <div :class="['wb-planning-grid',{'assistant-collapsed':assistantCollapsed || runtime.mode!=='production'}]">
        <div v-if="mobileAgentOpen" class="wb-assistant-backdrop" @click="closePlanningAssistant"></div>
        <aside v-if="runtime.mode==='production'" ref="assistantPanel" :class="['wb-planning-assistant',{open:mobileAgentOpen}]" :role="mobileAgentOpen?'dialog':'complementary'" :aria-modal="mobileAgentOpen?'true':undefined" :aria-label="tr('旅行规划助手')" @keydown="assistantKeys">
          <div class="sense-head wb-assistant-heading"><span v-if="mobileAgentOpen" class="sense-grabber" aria-hidden="true"></span><div class="sense-title"><span class="sense-orb" aria-hidden="true"><TravelIcon name="sparkles" :size="18" /></span><strong>{{ tr('问问 Sense','Ask Sense') }}</strong></div><div class="sense-actions"><button type="button" class="sense-round" :aria-label="tr('新对话','New chat')" :title="tr('新对话','New chat')" @click="planningChat?.newChat()"><TravelIcon name="plus" :size="18" /></button><button type="button" class="sense-round" :aria-label="tr('收起助手','Close assistant')" @click="closePlanningAssistant"><TravelIcon name="close" :size="18" /></button></div></div>
          <SmartAssistant ref="planningChat" embedded />
        </aside>
        <div class="wb-planning-form"><TripPlannerPanel :proposal-id="proposalId" :group-id="groupId" :members="members" @done="onPlanDone" /></div>
      </div>
    </section>
    <section v-if="visited.has('expense')" v-show="activeTab === 'expense'" class="wb-section"><div class="wb-section-head"><div><h2>{{ scope === 'mine' ? tr('我的费用与分摊') : tr('旅行费用') }}</h2><p>{{ tr('原币记账，清晰分摊。结算采用固定参考汇率折算为人民币。') }}</p></div></div><LedgerExpenseTab :proposal-id="proposalId" :members="members" :scope="scope" /></section>
    <section v-if="activeTab === 'team'" class="wb-section">
      <div class="wb-section-head"><div><h2>{{ scope === 'mine' ? tr('我的出行信息') : tr('旅伴与汇合') }}</h2><p>{{ filledCount }} / {{ members.length }} {{ tr('人已填写到达信息 · 仅统计本次旅行的发起人和已接受成员') }}</p></div><el-button @click="activeTab = 'plan'">{{ tr('在规划中填写信息') }}</el-button></div>
      <div class="wb-members"><article v-for="m in displayedMembers" :key="m.uid" class="wb-member"><div class="wb-person"><span class="wb-avatar">{{ (m.nickname || tr('旅'))[0] }}</span><div><h3>{{ m.nickname || tr('旅人') }}{{ m.uid === uid ? tr(' · 我') : '' }}</h3><span>{{ infoFor(m.uid)?.arrival_time ? tr('已填写到达信息') : tr('待填写到达信息') }}</span></div></div><dl><dt>{{ tr('到达') }}</dt><dd>{{ infoFor(m.uid)?.arrival_time || tr('待确认') }} {{ infoFor(m.uid)?.arrival_place || '' }}</dd><dt>{{ tr('离开') }}</dt><dd>{{ infoFor(m.uid)?.departure_time || tr('待确认') }} {{ infoFor(m.uid)?.departure_place || '' }}</dd><dt>{{ tr('偏好') }}</dt><dd>{{ infoFor(m.uid)?.interests?.join('、') || tr('尚未填写') }}</dd></dl></article></div>
      <MeetupPanel :proposal-id="proposalId" :members="members" :uid="uid || ''" :is-proposer="isProposer" :confirmed="proposal?.status === 'confirmed'" @edit-origin="activeTab = 'plan'" />
      <MeetingTimeline :members="displayedMembers" :scope="scope" />
    </section>

    <!-- 旅行回忆：把相册 / 游记 / 视频链接留在这里 -->
    <section v-if="activeTab === 'memory'" class="wb-section">
      <div class="wb-section-head">
        <div>
          <h2>{{ tr('旅行里的几页') }}</h2>
          <p>{{ tr('把相册、游记或视频的链接放在这里，随时回来翻看；') }}{{ soloTrip ? '' : tr('同行的人也能看到。') }}</p>
        </div>
      </div>

      <figure v-if="tripVisual" class="memory-destination-cover"><img :src="tripVisual.image" :alt="tripVisual.imageAlt" width="1200" height="500" /><figcaption><strong>{{ tr('有些风景，值得一再翻看。') }}</strong><span>{{ tripVisual.name }} {{ tr('· 目的地风景参考，照片来自 Unsplash') }}</span></figcaption></figure>
      <div class="wb-memory">
        <template v-if="shareLink">
          <a
            v-if="isImageLink(shareLink)"
            :href="shareLink"
            target="_blank"
            rel="noopener noreferrer"
            class="wb-memory-preview"
          >
            <img :src="shareLink" :alt="tr('旅行回忆预览')" />
          </a>
          <a :href="shareLink" target="_blank" rel="noopener noreferrer" class="wb-memory-link">
            <TravelIcon name="book" :size="16" />{{ shareLink }}
          </a>
          <div v-if="isProposer" class="wb-memory-actions">
            <el-button @click="startEditLink">{{ tr('编辑') }}</el-button>
            <el-button @click="openShareLink">{{ tr('在新窗口打开') }}</el-button>
            <el-button type="danger" plain :loading="savingLink" @click="clearShareLink">{{ tr('清除') }}</el-button>
          </div>
        </template>

        <template v-else>
          <div class="memory-empty"><TravelIcon name="book" :size="30" /><h3>{{ tr('把旅行里的一页，留在这里。') }}</h3><p class="wb-memory-empty">{{ tr('添加你自己的相册、游记或视频链接，回头再看。') }}</p></div>
          <el-button v-if="isProposer" type="primary" @click="startEditLink">{{ tr('添加回忆录链接') }}</el-button>
        </template>

        <div v-if="editingLink" class="wb-memory-edit">
          <el-input
            v-model="shareLinkInput"
            :placeholder="tr('粘贴相册 / 游记 / 视频链接（以图片结尾会直接显示预览）')"
            clearable
            @keyup.enter="saveShareLink"
          />
          <div class="wb-memory-edit-actions">
            <el-button @click="editingLink = false">{{ tr('取消') }}</el-button>
            <el-button type="primary" :loading="savingLink" @click="saveShareLink">{{ tr('保存') }}</el-button>
          </div>
        </div>
      </div>
    </section>

    <section v-for="extension in additionalTabs || []" v-show="activeTab===extension.key" :key="extension.key" class="wb-section"><slot :name="extension.key" /></section>

    <el-dialog v-model="addVisible" :title="tr('添加一个旅行安排')" width="min(480px, 92vw)" :close-on-click-modal="false">
      <el-form label-position="top" @submit.prevent="addItem"><el-form-item :label="tr('安排在哪一天')"><el-select v-model="newDate" style="width:100%"><el-option v-for="(d, i) in days" :key="d.date" :value="d.date" :label="`D${i + 1} · ${d.date}`" /></el-select></el-form-item><el-form-item :label="tr('名称')"><el-input v-model="newName" :placeholder="tr('例如：到酒店办理入住')" maxlength="200" /></el-form-item><el-form-item :label="tr('类别')"><el-select v-model="newCategory"><el-option v-for="c in categories" :key="c.value" :value="c.value" :label="tr(c.label)" /></el-select></el-form-item></el-form><template #footer><el-button @click="addVisible = false">{{ tr('取消') }}</el-button><el-button type="primary" :loading="adding" @click="addItem">{{ tr('添加到行程') }}</el-button></template>
    </el-dialog>

    <el-dialog v-model="editVisible" :title="tr('编辑这一站', 'Edit this stop')" width="min(480px, 92vw)" :close-on-click-modal="false">
      <el-form label-position="top" @submit.prevent="saveEdit"><el-form-item :label="tr('名称')"><el-input v-model="editForm.name" maxlength="200" /></el-form-item><el-form-item :label="tr('类别')"><el-select v-model="editForm.category"><el-option v-for="c in categories" :key="c.value" :value="c.value" :label="tr(c.label)" /></el-select></el-form-item><el-form-item :label="tr('预计时长', 'Estimated duration')"><el-input v-model="editForm.duration" maxlength="80" :placeholder="tr('例如：1.5–2 小时', 'e.g. 1.5–2 hours')" /></el-form-item><el-form-item :label="tr('备注提示', 'Notes')"><el-input v-model="editForm.tips" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" maxlength="1000" /></el-form-item></el-form><template #footer><el-button @click="editVisible = false">{{ tr('取消') }}</el-button><el-button type="primary" :loading="saving" @click="saveEdit">{{ tr('保存', 'Save') }}</el-button></template>
    </el-dialog>

    <!-- 邀请旅伴：提案邀请码（一人开团后也能拉人加入） -->
    <el-dialog v-model="inviteVisible" :title="tr('邀请旅伴')" width="min(440px, 92vw)">
      <template v-if="isProposer">
        <template v-if="inviteCode">
          <p style="margin: 0 0 12px; font-size: 13px; color: var(--tt-text-secondary); line-height: 1.8"> {{ tr('把邀请码发给朋友，对方在「我的日历 → ✈️ 我的旅行」里输入即可加入这趟旅行。') }} </p>
          <div style="display: flex; align-items: center; gap: 12px">
            <span
              :style="{
                fontFamily: 'ui-monospace, monospace',
                fontSize: '22px',
                fontWeight: 800,
                letterSpacing: '3px',
                color: 'var(--tt-primary)',
              }"
            >{{ inviteCode }}</span>
            <el-button size="small" @click="copyInvite">{{ tr('复制') }}</el-button>
          </div>
        </template>
        <p v-else style="margin: 0; font-size: 13px; color: var(--tt-text-secondary); line-height: 1.8"> {{ tr('生成邀请码后，朋友即可加入这趟旅行一起规划；不邀请也可以一个人安排。') }} </p>
      </template>
      <p v-else style="margin: 0; font-size: 13px; color: var(--tt-text-secondary); line-height: 1.8"> {{ tr('只有这趟旅行的发起人可以邀请旅伴。') }} </p>
      <template #footer>
        <el-button v-if="isProposer && inviteCode" :loading="inviteBusy" @click="closeInvite">{{ tr('关闭邀请') }}</el-button>
        <el-button v-if="isProposer && inviteCode" @click="copyInvite">{{ tr('复制邀请码') }}</el-button>
        <el-button v-if="isProposer" type="primary" :loading="inviteBusy" @click="genInvite">
          {{ inviteCode ? tr('重新生成') : tr('生成邀请码') }}
        </el-button>
        <el-button v-else @click="inviteVisible = false">{{ tr('知道了') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { useTripRuntime } from './tripRuntime'
import { t as tr, locale, formatDateRange } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import TravelIcon from '@/components/common/TravelIcon.vue'
import { cemsDestinations } from '@/data/cems-destinations'

import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { MapLocation, MagicStick, Tickets, Wallet, User, Picture } from '@element-plus/icons-vue'
import type { TravelItineraryItem, ItineraryCategory, MemberView } from '@/stores/group'
import type { TripMemberInfo, TravelOutlineRow } from '@/stores/agent'
import type { DayTransport, TransportSegment } from '@/utils/agentApi'
import ProposalInfoEditor from './ProposalInfoEditor.vue'
import TripTimeline, { type TimelineDay } from './TripTimeline.vue'
import { api, guidePhotoUrl, proposalStopGuides, type GuidePhoto, type StopIntro } from '@/travel/service'
import DayBriefCard from '@/travel/DayBriefCard.vue'
import TripMapView, { type MapDay } from './TripMapView.vue'
import TripPlannerPanel from './TripPlannerPanel.vue'
import SmartAssistant from '@/components/assistant/SmartAssistant.vue'
import { askSenseRequest } from '@/composables/askSense'
import LedgerBookingTab from './LedgerBookingTab.vue'
import MeetupPanel from './MeetupPanel.vue'
import LedgerExpenseTab from './LedgerExpenseTab.vue'
import MeetingTimeline from './MeetingTimeline.vue'
import { useToday } from '@/composables/useToday'
import { normalizeStay } from '@/utils/lodging'
import type { LodgingStay } from '@/utils/agentApi'

/** groupId 可选：个人提案（/trip/:proposalId）没有群组 */
const props = defineProps<{ proposalId: number; groupId?: number; presentationPhase?: 'before' | 'after'; additionalTabs?: { key: string; label: string }[] }>()
const runtime = useTripRuntime(), group = runtime.group, agentStore = runtime.agent, tripStore = runtime.trip
const uid = computed(() => runtime.auth.uid)
const route = useRoute(), router = useRouter()
const selectedId = ref<number | undefined>()
const mobileAgentOpen=ref(false),assistantCollapsed=ref(false)
const planningChat=ref<InstanceType<typeof SmartAssistant>>()
const assistantPanel=ref<HTMLElement>(),assistantLauncher=ref<HTMLButtonElement>()
let previousOverflow=''
let assistantBreakpoint:MediaQueryList|undefined
const resizeAssistant=()=>{if(assistantBreakpoint?.matches && mobileAgentOpen.value)closePlanningAssistant()}
onMounted(()=>{assistantBreakpoint=window.matchMedia('(min-width:851px)');assistantBreakpoint.addEventListener('change',resizeAssistant)})
async function openPlanningAssistant() {
  if(window.matchMedia('(max-width: 850px)').matches) {
    mobileAgentOpen.value=true;previousOverflow=document.body.style.overflow;document.body.style.overflow='hidden'
    await nextTick();assistantPanel.value?.querySelector<HTMLTextAreaElement>('textarea')?.focus()
  } else assistantCollapsed.value=false
}
function closePlanningAssistant() {
  if(mobileAgentOpen.value) {mobileAgentOpen.value=false;document.body.style.overflow=previousOverflow;assistantLauncher.value?.focus()}
  else assistantCollapsed.value=true
}
function assistantKeys(event:KeyboardEvent) {
  if(!mobileAgentOpen.value) return
  if(event.key==='Escape') {event.preventDefault();closePlanningAssistant();return}
  if(event.key!=='Tab') return
  const nodes=Array.from(assistantPanel.value?.querySelectorAll<HTMLElement>('button:not(:disabled),textarea:not(:disabled),a[href],input:not(:disabled)')||[]).filter(el=>el.getClientRects().length)
  const first=nodes[0],last=nodes.at(-1)
  if(event.shiftKey && document.activeElement===first) {event.preventDefault();last?.focus()}
  else if(!event.shiftKey && document.activeElement===last) {event.preventDefault();first?.focus()}
}


const timelineRevision = ref(0)
const mobileMap = ref(false), loading = ref(true), saving = ref(false), locating = ref(false)
const error = ref(''), lastSynced = ref('')
const memberInfos = ref<TripMemberInfo[]>([]), savedOutline = ref<TravelOutlineRow | null>(null)
/** Saved stays (address + coordinates), drawn on the map as each day's start and end. */
const stays = ref<LodgingStay[]>([])
const proposal = computed(() => group.proposals.find(p => p.id === props.proposalId))
const proposalEditOpen = ref(false), proposalEditable = ref(false), proposalEditAccessError = ref(false)
let proposalAccessVersion = 0
async function checkProposalAccess() {
  const version = ++proposalAccessVersion, user = uid.value, id = props.proposalId
  proposalEditable.value = false; proposalEditAccessError.value = false
  if (!user) return
  try { const allowed = await group.canEditProposalInfo(id); if (version === proposalAccessVersion && uid.value === user) proposalEditable.value = allowed }
  catch { if (version === proposalAccessVersion && uid.value === user) proposalEditAccessError.value = true }
}
watch(() => [props.proposalId, uid.value], () => { proposalEditOpen.value = false; void checkProposalAccess() }, { immediate: true })

const tripVisual = computed(() => {
  const text = (proposal.value?.destination || '').toLocaleLowerCase()
  return cemsDestinations.find(d => [d.name, d.english, ...d.coverage].some(name => text.includes(name.toLocaleLowerCase())))
})
/** 参与人 = 发起人 ∪ 已接受者，由 loadProposalContext 统一推导（个人提案没有群成员名单） */
const participants = ref<MemberView[]>([])
const members = computed(() => participants.value)
/** 单人出行：隐藏「旅伴」tab 与「团队/我的」切换；有人加入后自动恢复 */
const soloTrip = computed(() => members.value.length < 2)
const allTabs = [{ key:'itinerary',label:'行程与地图',icon:MapLocation },{ key:'plan',label:'AI 规划',icon:MagicStick },{ key:'expense',label:'记账',icon:Wallet },{ key:'team',label:'旅伴与汇合',icon:User },{ key:'memory',label:'旅行笔记',icon:Picture }]
const tabs = computed(() => {
 const allowed=allTabs.filter(t=>!(soloTrip.value&&t.key==='team') && !(props.presentationPhase==='before'&&t.key==='memory') && !(props.presentationPhase==='after'&&['plan','booking'].includes(t.key)))
 return [...allowed,...(props.additionalTabs||[]).map(t=>({...t,icon:Tickets}))]
})
const validTab = (value: unknown) => ['booking','team'].includes(String(value)) || tabs.value.some(t => t.key === value) ? String(value) : props.presentationPhase==='after'?'memory':props.presentationPhase==='before'?'plan':'itinerary'
const bookingOpen=ref(route.query.tab==='booking')
const activeTab = ref(route.query.tab==='booking'?'itinerary':validTab(route.query.tab))
watch(activeTab,tab=>{if(tab!=='plan' && mobileAgentOpen.value) closePlanningAssistant()})
/** The tab bar's Ask Sense button opens this trip's planning assistant (Figma 10 · A5). */
watch(askSenseRequest,()=>{if(runtime.mode==='production')void refineDraft()})
onUnmounted(()=>{if(mobileAgentOpen.value)document.body.style.overflow=previousOverflow;assistantBreakpoint?.removeEventListener('change',resizeAssistant)})
const scope = ref<'team' | 'mine'>(route.query.scope === 'mine' ? 'mine' : 'team')
const selectedDate = ref(typeof route.query.day === 'string' ? route.query.day : '')
const visited = ref(new Set([activeTab.value]))
// 单人时「旅伴」tab 不可见：若从 URL 直接进来，回退到行程并固定「我的」视角
watch(soloTrip, solo => {
  if (!solo) return
  if (activeTab.value === 'team') activeTab.value = 'itinerary'
  scope.value = 'mine'
})
const displayedMembers = computed(() => scope.value === 'mine' ? members.value.filter(m => m.uid === uid.value) : members.value)
const filledCount = computed(() => members.value.filter(m => infoFor(m.uid)?.arrival_time).length)
const currentDate = useToday()
const tripStatus = computed(() => {
  const today = currentDate.value
  const p = proposal.value
  if (!p) return '加载中'
  if (props.presentationPhase==='after') return '已结束'
  if (props.presentationPhase==='before') return p.status==='confirmed'?'已确认':'筹备中'
  if (p.end_date < today) return '已结束'
  if (p.start_date <= today) return '进行中'
  return p.status === 'confirmed' ? '已确认' : '筹备中'
})
function todayStr(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
/** 今天是行程第几天（1 起；不在区间内时为 0） */
const currentDayIndex = computed(() => dates().indexOf(todayStr()) + 1)
/** 今天的条目数：旅行中入口横幅展示 */
const todayCount = computed(() => formalItems.value.filter(i => i.itinerary_date === todayStr()).length)
const formalItems = computed(() => group.itinerary.filter(i => i.proposal_id === props.proposalId))
/** Applying an outline rewrites the AI rows, so the newest AI row shows when the last apply happened. */
const lastApplied = computed(() => formalItems.value.filter(i => i.source === 'agent').reduce((latest, i) => i.create_time > latest ? i.create_time : latest, ''))
/** A draft is pending while the latest AI version is newer than the last apply and was not discarded. */
const previewingDraft = computed(() => {
  const row = savedOutline.value
  if (!row?.outline.days?.length || row.status === 'published' || row.status === 'discarded') return false
  return !lastApplied.value || new Date(row.create_time).getTime() > new Date(lastApplied.value).getTime()
})
/** Where each formal stop sits today, so draft cards can say 新增 / 已调整. */
const formalPositions = computed(() => {
  const map = new Map<string, string>()
  for (const date of dates()) formalItems.value.filter(i => i.itinerary_date === date).sort((a, b) => a.sort_order - b.sort_order).forEach((item, index) => { if (!map.has(item.content)) map.set(item.content, date + '#' + index) })
  return map
})
function draftTag(name: string, date: string, index: number): string | undefined {
  if (!formalItems.value.length) return undefined
  const position = formalPositions.value.get(name.slice(0, 200))
  if (!position) return tr('新增', 'New')
  return position === date + '#' + index ? undefined : tr('已调整', 'Changed')
}
function infoFor(userId: string) { return memberInfos.value.find(m => m.user_id === userId) }
function dates(): string[] {
  const p = proposal.value
  if (!p) return []
  const result: string[] = [], end = new Date(`${p.end_date}T12:00:00`)
  for (let date = new Date(`${p.start_date}T12:00:00`); date <= end && result.length < 366; date.setDate(date.getDate() + 1)) result.push(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`)
  return result
}
function toItem(i: TravelItineraryItem) {
  const d = (i.detail || {}) as Record<string, any>
  return { id: i.id, name: i.content, category: i.category, description: d.description, search_query: d.search_query, visit_duration: d.visit_duration, tips: d.tips, intro: introText(foundIntros.value[i.id]), intro_loading: introLoading.value.has(i.id), intro_sources: foundIntros.value[i.id]?.sources ?? [], image_url: d.image_url || foundPhotos.value[i.id]?.url || null, image_credit: d.image_url ? null : foundPhotos.value[i.id]?.credit ?? null, lat: typeof d.lat === 'number' ? d.lat : null, lon: typeof d.lon === 'number' ? d.lon : null, transport_to_next: (d.transport_to_next ?? null) as TransportSegment | null, mountain_trail_id: (d.mountain_trail_id ?? null) as string | null }
}
/** Stops saved without image_url get a photo from the travel service (saved free photo → Wikipedia/Commons/Unsplash/Pexels → Google). */
const foundPhotos = ref<Record<number, { url: string; credit: string } | null>>({})
let photoRun = 0
watch(() => [props.proposalId, formalItems.value.filter(i => !(i.detail as Record<string, unknown> | null)?.image_url && i.category !== 'note').map(i => i.id).join(',')] as const, async ([proposalId, list]) => {
  const ids = list ? list.split(',').map(Number).filter(id => !(id in foundPhotos.value)) : []
  if (!ids.length) return
  const run = ++photoRun
  for (let start = 0; start < ids.length; start += 24) {
    const chunk = ids.slice(start, start + 24)
    try {
      const { photos } = await api<{ photos: Record<string, GuidePhoto | null> }>(`/proposals/${proposalId}/itinerary-photos`, { itemIds: chunk }, { timeoutMs: 60000 })
      if (run !== photoRun) return
      foundPhotos.value = { ...foundPhotos.value, ...Object.fromEntries(chunk.map(id => { const photo = photos[id]; return [id, photo ? { url: guidePhotoUrl(photo), credit: photo.credit } : null] })) }
    } catch { return }
  }
}, { immediate: true })
/** Live-searched intros for saved stops (what the place is and how it relates to the city). */
const foundIntros = ref<Record<number, StopIntro | null>>({})
const introLoading = ref(new Set<number>())
let introRun = 0
const INTRO_BATCH = 3, INTRO_PARALLEL = 3
function introText(guide: StopIntro | null | undefined) { return guide?.intro ? (locale.value === 'en-US' ? guide.intro.en : guide.intro.zh) : null }
watch(() => [props.proposalId, formalItems.value.filter(i => i.category !== 'note' && i.category !== 'transport').map(i => i.id).join(',')] as const, async ([proposalId, list]) => {
  const ids = list ? list.split(',').map(Number).filter(id => !(id in foundIntros.value)) : []
  if (!ids.length) return
  const run = ++introRun
  introLoading.value = new Set([...introLoading.value, ...ids])
  // Small batches, a few at a time: each intro shows as soon as its batch returns instead of after the slowest of all stops.
  const chunks = Array.from({ length: Math.ceil(ids.length / INTRO_BATCH) }, (_, n) => ids.slice(n * INTRO_BATCH, (n + 1) * INTRO_BATCH))
  const settle = (chunk: number[], guides: Record<string, StopIntro>) => {
    foundIntros.value = { ...foundIntros.value, ...Object.fromEntries(chunk.map(id => [id, guides[id] ?? null])) }
    const next = new Set(introLoading.value); chunk.forEach(id => next.delete(id)); introLoading.value = next
  }
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(INTRO_PARALLEL, chunks.length) }, async () => {
    while (cursor < chunks.length && run === introRun) {
      const chunk = chunks[cursor++]
      const guides = await proposalStopGuides(proposalId, chunk).then(r => r.guides).catch(() => ({}))
      if (run === introRun) settle(chunk, guides)
    }
  }))
}, { immediate: true })
/** Hand a request prepared on the page (e.g. the day briefing's route adjustment) to the planning assistant. */
async function askAssistant(text: string) {
  activeTab.value = 'plan'
  await nextTick()
  await openPlanningAssistant()
  for (let attempt = 0; attempt < 20; attempt++) {
    if (assistantPanel.value?.querySelector('textarea')) { window.dispatchEvent(new CustomEvent('cems-assistant-ask', { detail: { text, proposalId: props.proposalId } })); return }
    await new Promise(resolve => setTimeout(resolve, 150))
  }
}
const days = computed<TimelineDay[]>(() => {
  if (previewingDraft.value) return savedOutline.value!.outline.days.map((day, di) => ({ date: day.date, theme: day.theme, transport: day.transport, items: day.places.map((p, pi) => ({ ...p, id: -(di * 1000 + pi + 1), category: p.category || 'place', transport_to_next: day.transport?.segments.find(s => s.from === p.name) ?? null, draft_tag: draftTag(p.name, day.date, pi) })) }))
  return dates().map(date => { const rows = formalItems.value.filter(i => i.itinerary_date === date).sort((a, b) => a.sort_order - b.sort_order); return { date, items: rows.map(toItem), transport: (rows[0]?.detail?.day_transport as DayTransport) ?? null } })
})
const visibleDays = computed(() => selectedDate.value ? days.value.filter(d => d.date === selectedDate.value) : days.value)
const itemCount = computed(() => days.value.reduce((n, d) => n + d.items.length, 0))
const missingCoordCount = computed(() => days.value.reduce((n, d) => n + d.items.filter(i => !Number.isFinite(i.lat) || !Number.isFinite(i.lon)).length, 0))
const mapDays = computed<MapDay[]>(() => days.value.map(d => ({ date: d.date, items: d.items.filter(i => Number.isFinite(i.lat) && Number.isFinite(i.lon)).map(i => ({ ...i, lat: i.lat as number, lon: i.lon as number })) })))
function selectDay(date: string) { selectedDate.value = date; selectedId.value = undefined }
function selectPlace(id: number) { const day = days.value.find(d => d.items.some(i => i.id === id)); if (day) selectedDate.value = day.date; selectedId.value = id }
watch([activeTab, scope, selectedDate], () => {
  visited.value.add(activeTab.value)
  const query = { ...route.query, tab: activeTab.value, scope: scope.value, day: selectedDate.value || undefined }
  void router.replace({ query })
})
watch(() => route.query, q => { if(q.tab==='booking') bookingOpen.value=true; activeTab.value = q.tab==='booking'?'itinerary':validTab(q.tab); scope.value = q.scope === 'mine' ? 'mine' : 'team'; selectedDate.value = typeof q.day === 'string' ? q.day : '' })
async function loadMemberData() { memberInfos.value = await agentStore.loadMemberInfos(props.proposalId); await tripStore.loadTimeline(props.proposalId) }
async function refresh() {
  loading.value = true; error.value = ''; undoRows.value = null
  try {
    // 按提案自足加载：群组提案与个人提案共用，不再依赖 groupId
    participants.value = await group.loadProposalContext(props.proposalId)
    if (!proposal.value) throw new Error(tr('未找到这次旅行，或你已不在该旅行中。请返回我的旅行重试。'))
    const results = await Promise.allSettled([loadMemberData(), agentStore.loadOutline(props.proposalId).then(row => { savedOutline.value = row }), agentStore.loadPlanInput(props.proposalId).then(input => { stays.value = Array.isArray(input?.lodging) ? input.lodging.map(normalizeStay) : [] }), tripStore.loadBookings(props.proposalId), tripStore.loadExpenses(props.proposalId)])
    if (results.some(r => r.status === 'rejected')) error.value = '部分旅行信息暂时未能加载，可刷新重试。已加载的内容仍可查看。'
    if (selectedDate.value && !days.value.some(d => d.date === selectedDate.value)) selectedDate.value = ''
    lastSynced.value = new Date().toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit' })
  } catch (e: any) { error.value = e?.message || '旅行加载失败，请重试' }
  finally { loading.value = false }
}
type OrderRow = { id: number; itinerary_date: string; sort_order: number }
const undoRows = ref<OrderRow[] | null>(null)
async function onReorder(rows: OrderRow[]) {
  if (saving.value || previewingDraft.value) return
  const old = formalItems.value.map(i => ({ id: i.id, itinerary_date: i.itinerary_date, sort_order: i.sort_order }))
  const changed = rows.filter(r => old.some(i => i.id === r.id && (i.itinerary_date !== r.itinerary_date || i.sort_order !== r.sort_order)))
  if (!changed.length) return
  saving.value = true
  try { await group.updateItineraryOrder(changed); undoRows.value = old; ElMessage.success(tr('顺序已保存，可撤销上次移动；交通说明请按新顺序复核')) }
  catch (e: any) { undoRows.value = null; error.value = '部分顺序可能已保存，请刷新核对。'; try { participants.value = await group.loadProposalContext(props.proposalId) } catch { /* keep recovery notice */ } timelineRevision.value++; ElMessage.error(e?.message || tr('排序保存失败')) }
  finally { saving.value = false }
}
const editVisible = ref(false), editId = ref<number | null>(null)
const editForm = ref<{ name: string; category: ItineraryCategory; duration: string; tips: string }>({ name: '', category: 'attraction', duration: '', tips: '' })
function openEdit(id: number) {
  if (saving.value || previewingDraft.value) return
  const item = formalItems.value.find(i => i.id === id)
  if (!item) return
  const d = (item.detail ?? {}) as Record<string, unknown>
  editId.value = id
  editForm.value = { name: item.content, category: item.category, duration: typeof d.visit_duration === 'string' ? d.visit_duration : '', tips: typeof d.tips === 'string' ? d.tips : '' }
  editVisible.value = true
}
async function saveEdit() {
  const id = editId.value, f = editForm.value
  if (id === null) return
  if (!f.name.trim()) return ElMessage.warning(tr('请填写安排名称', 'Please enter a name'))
  saving.value = true
  try {
    await group.updateItineraryItem(id, { content: f.name.trim(), category: f.category, detail: { visit_duration: f.duration.trim() || null, tips: f.tips.trim() || null } })
    editVisible.value = false
    ElMessage.success(tr('已保存修改', 'Changes saved'))
  } catch (e: any) { ElMessage.error(e?.message || tr('保存失败', 'Could not save')) }
  finally { saving.value = false }
}
async function removeItem(id: number) {
  if (saving.value || previewingDraft.value) return
  const item = formalItems.value.find(i => i.id === id)
  if (!item) return
  try { await ElMessageBox.confirm(tr('从行程中删除「{0}」？删除后无法撤销，可再通过「添加安排」加回。', 'Remove "{0}" from the itinerary? This cannot be undone; you can add it back later.').replace('{0}', item.content), tr('删除这一站', 'Remove this stop'), { confirmButtonText: tr('删除'), cancelButtonText: tr('取消'), type: 'warning' }) } catch { return }
  saving.value = true
  try {
    await group.removeItineraryItem(id)
    if (selectedId.value === id) selectedId.value = undefined
    undoRows.value = null
    // 补齐同一天剩余条目的顺序，避免 sort_order 出现空洞
    const rest = formalItems.value.filter(i => i.itinerary_date === item.itinerary_date).sort((a, b) => a.sort_order - b.sort_order)
    const gaps = rest.map((i, index) => ({ id: i.id, itinerary_date: i.itinerary_date, sort_order: index })).filter((r, index) => rest[index].sort_order !== r.sort_order)
    if (gaps.length) await group.updateItineraryOrder(gaps)
    ElMessage.success(tr('已删除'))
  } catch (e: any) { timelineRevision.value++; ElMessage.error(e?.message || tr('删除失败')) }
  finally { saving.value = false }
}
async function undo() {
  if (!undoRows.value) return
  saving.value = true
  try { await group.updateItineraryOrder(undoRows.value); undoRows.value = null; ElMessage.success(tr('已恢复移动前的顺序')) }
  catch { error.value = '撤销未完成，请刷新后核对顺序。' }
  finally { saving.value = false }
}
async function locateMissing() {
  locating.value = true
  try { const count = await group.backfillItineraryCoords(props.proposalId); ElMessage.info(count ? tf('已补全 {0} 个地点', [count]) : tr('暂未找到坐标，可使用地点卡中的地图搜索')) } catch (e: any) { ElMessage.error(e?.message || tr('坐标补全失败')) } finally { locating.value = false }
}
async function onPlanDone() { await refresh(); activeTab.value = 'itinerary' }

/* ---------------- 旅行模式入口：先选看哪一天 ---------------- */
const travelModeVisible = computed(() => runtime.mode !== 'presentation' && Boolean(proposal.value) && tripStatus.value !== '已结束' && tripStatus.value !== '加载中')
const modeDays = computed(() => dates())
function dayLabel(date: string) { return new Date(date + 'T12:00:00').toLocaleDateString(locale.value, { month: 'short', day: 'numeric', weekday: 'short' }) }
function openTravelMode(day?: string) {
  if (tripStatus.value === '进行中') return void router.push(`/trip/${props.proposalId}/live`)
  void router.push({ path: `/trip/${props.proposalId}/live`, query: { preview: '1', day: day || undefined } })
}

/* ---------------- AI 草案：放弃 / 继续调整 / 应用 ---------------- */
const draftBusy = ref(false)
async function discardDraft() {
  const row = savedOutline.value
  if (!row) return
  try { await ElMessageBox.confirm(tr('放弃第 {0} 版草案？正式行程不会改变。', 'Discard version {0}? Your itinerary stays as it is.').replace('{0}', String(row.version)), tr('放弃这版', 'Discard this version'), { confirmButtonText: tr('放弃', 'Discard'), cancelButtonText: tr('取消'), type: 'warning' }) } catch { return }
  draftBusy.value = true
  try { await agentStore.setOutlineStatus(props.proposalId, row.version, 'discarded'); savedOutline.value = { ...row, status: 'discarded' }; ElMessage.success(tr('已放弃这版草案', 'Draft discarded')) }
  catch (e: any) { ElMessage.error(e?.message || tr('操作失败，请稍后重试')) }
  finally { draftBusy.value = false }
}
async function refineDraft() {
  activeTab.value = 'plan'
  await nextTick()
  await openPlanningAssistant()
  // The planning tab mounts lazily; wait for the assistant's message box, then focus it.
  for (let attempt = 0; attempt < 20; attempt++) {
    const input = assistantPanel.value?.querySelector<HTMLTextAreaElement>('textarea')
    if (input) { input.focus(); return }
    await new Promise(resolve => setTimeout(resolve, 150))
  }
}
async function applyDraft() {
  const row = savedOutline.value
  if (!row) return
  draftBusy.value = true
  try {
    await agentStore.applyOutlineToItinerary(props.proposalId, row.outline)
    await agentStore.setOutlineStatus(props.proposalId, row.version, 'published').catch(() => undefined)
    await refresh()
    ElMessage.success(tr('已应用到正式行程'))
  } catch (e: any) { ElMessage.error(e?.message || tr('应用失败')) }
  finally { draftBusy.value = false }
}
// Coming back from AI planning: pick up any new draft version.
watch(activeTab, async (tab, previous) => {
  if (tab !== 'itinerary' || previous !== 'plan') return
  try { savedOutline.value = await agentStore.loadOutline(props.proposalId) } catch { /* keep the last loaded draft */ }
})
const addVisible = ref(false), adding = ref(false), newName = ref(''), newDate = ref(''), newCategory = ref<ItineraryCategory>('attraction')
const categories = [{ value: 'attraction', label: '景点' }, { value: 'food', label: '餐饮' }, { value: 'accommodation', label: '住宿' }, { value: 'transport', label: '交通' }, { value: 'note', label: '备注' }]
watch(addVisible, open => { if (open) newDate.value = selectedDate.value || days.value[0]?.date || '' })
async function addItem() {
  if (!newDate.value || !newName.value.trim()) return ElMessage.warning(tr('请选择日期并填写安排名称'))
  adding.value = true
  try { await group.addItineraryItem(props.proposalId, newDate.value, newCategory.value, newName.value.trim()); selectedDate.value = newDate.value; newName.value = ''; addVisible.value = false; ElMessage.success(tr('已添加到行程')) } catch (e: any) { ElMessage.error(e?.message || tr('添加失败')) } finally { adding.value = false }
}
/* ---------------- 邀请旅伴（提案邀请码） ---------------- */

const inviteVisible = ref(false)
const inviteBusy = ref(false)
const inviteCode = computed(() => proposal.value?.invite_code || '')
/** 只有发起人能生成/关闭邀请码（受邀者可加入，但不能扩散邀请） */
const isProposer = computed(() => !!proposal.value && proposal.value.proposer_id === uid.value)

async function genInvite() {
  inviteBusy.value = true
  try {
    await group.generateProposalInviteCode(props.proposalId)
    ElMessage.success(tr('邀请码已生成，发给朋友吧'))
  } catch (e: any) {
    ElMessage.error(e?.message || tr('生成失败，请稍后重试'))
  } finally {
    inviteBusy.value = false
  }
}

async function copyInvite() {
  if (!inviteCode.value) return
  try {
    await navigator.clipboard.writeText(inviteCode.value)
    ElMessage.success(tf('邀请码 {0} 已复制，发给同伴吧', [inviteCode.value]))
  } catch {
    ElMessage.info(tf('邀请码：{0}', [inviteCode.value]))
  }
}

async function closeInvite() {
  inviteBusy.value = true
  try {
    await group.clearProposalInviteCode(props.proposalId)
    ElMessage.success(tr('已关闭邀请，原邀请码立即失效'))
  } catch (e: any) {
    ElMessage.error(e?.message || tr('操作失败，请稍后重试'))
  } finally {
    inviteBusy.value = false
  }
}

/* ---------------- 确认出行 / 确认成团 ---------------- */

const confirming = ref(false)
/** 只有发起人、且尚未确认时，才显示确认按钮（单人即为「确认出行」） */
const canConfirm = computed(() => props.presentationPhase!=='after' && isProposer.value && proposal.value?.status !== 'confirmed')

async function confirmTrip() {
  confirming.value = true
  try {
    await group.confirmProposal(props.proposalId)
    await refresh()
    ElMessage.success(soloTrip.value ? tr('已确认出行，祝你顺利') : tr('已确认成团'))
  } catch (e: any) {
    ElMessage.error(e?.message || tr('确认失败，请稍后重试'))
  } finally {
    confirming.value = false
  }
}

/* ---------------- 旅行回忆（共享链接，复用 travel_proposal.share_link） ---------------- */

const shareLink = computed(() => proposal.value?.share_link || '')
const editingLink = ref(false)
const shareLinkInput = ref('')
const savingLink = ref(false)

function startEditLink() {
  shareLinkInput.value = shareLink.value
  editingLink.value = true
}

/** 链接是否直接指向一张图片（是则展示缩略图预览） */
function isImageLink(url: string): boolean {
  return /\.(png|jpe?g|gif|webp|avif|bmp|svg)(\?.*)?$/i.test(url)
}

async function saveShareLink() {
  savingLink.value = true
  try {
    await group.updateShareLink(props.proposalId, shareLinkInput.value)
    editingLink.value = false
    ElMessage.success(shareLinkInput.value.trim() ? tr('回忆录链接已保存') : tr('已清除回忆录链接'))
  } catch (e: any) {
    ElMessage.error(e?.message || tr('保存失败，请稍后重试'))
  } finally {
    savingLink.value = false
  }
}

async function clearShareLink() {
  savingLink.value = true
  try {
    await group.updateShareLink(props.proposalId, '')
    ElMessage.success(tr('已清除回忆录链接'))
  } catch (e: any) {
    ElMessage.error(e?.message || tr('操作失败，请稍后重试'))
  } finally {
    savingLink.value = false
  }
}

function openShareLink() {
  if (shareLink.value) window.open(shareLink.value, '_blank', 'noopener')
}

onMounted(refresh)
watch(() => agentStore.assistantRevision, revision => { if (revision.proposalId === props.proposalId) void refresh() })
</script>

<style scoped>
.workbench{color:var(--tt-text);min-width:0}.wb-header{display:flex;justify-content:space-between;gap:24px;align-items:center;padding:14px 0 24px}.wb-eyebrow{font-size:11px;letter-spacing:2px;color:var(--tt-text-secondary);font-weight:600}.wb-header h1{font-size:30px;line-height:1.3;margin:10px 0 12px;letter-spacing:-.8px}.wb-meta{display:flex;gap:14px;align-items:center;flex-wrap:wrap;font-size:13px;color:var(--tt-text-secondary)}.wb-status{background:var(--tt-primary-soft);color:var(--tt-ink);padding:4px 10px;border-radius:20px}.wb-header-actions{display:flex;gap:10px;flex-wrap:wrap}.wb-header-actions .el-button+.el-button{margin-left:0}.wb-nav{display:flex;gap:8px;align-items:center;border-bottom:1px solid var(--tt-border);flex-wrap:wrap}.wb-nav>button{border:0;background:none;color:var(--tt-text-secondary);font:inherit;font-size:14px;padding:15px 14px;display:flex;align-items:center;gap:7px;cursor:pointer;border-bottom:2px solid transparent}.wb-nav>button.active{color:var(--tt-ink);border-bottom-color:var(--tt-primary);font-weight:700}.wb-scope{margin-left:auto;display:flex;background:var(--tt-surface-soft);padding:3px;border-radius:9px}.wb-scope button{padding:7px 14px;border:0;background:none;color:var(--tt-text-secondary);border-radius:7px;cursor:pointer;font:inherit;font-size:13px}.wb-scope button[aria-pressed=true]{background:var(--tt-surface);color:var(--tt-text);box-shadow:0 1px 3px #0001}.wb-context{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:12px;color:var(--tt-text-secondary);padding:16px 0}.wb-notice{display:flex;align-items:center;justify-content:space-between;gap:16px;border:1px solid var(--tt-border);background:var(--tt-surface-soft);padding:14px 18px;border-radius:12px;margin-bottom:16px;font-size:13px}.wb-notice span{display:block;color:var(--tt-text-secondary);margin-top:5px;line-height:1.6}.wb-notice.is-error{color:var(--tt-danger)}.wb-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:18px}.wb-days{display:flex;gap:6px;flex-wrap:wrap}.wb-days button{border:1px solid var(--tt-border);background:var(--tt-surface);border-radius:10px;padding:9px 12px;color:var(--tt-text-secondary);display:flex;gap:6px;align-items:center;cursor:pointer;font:inherit;font-size:12px;min-height:42px}.wb-days button.active{background:var(--tt-primary-soft);color:var(--tt-ink);border-color:var(--tt-primary)}.wb-tools{display:flex;gap:8px;flex-wrap:wrap}.wb-split{display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1.15fr);gap:20px;align-items:start}.wb-list-panel,.wb-map-panel{min-width:0}.wb-map-panel{position:sticky;top:18px}.wb-panel-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}.wb-panel-heading h2{font-size:15px;margin:0}.wb-panel-heading span{font-size:12px;color:var(--tt-text-secondary)}.wb-map-toggle{display:none}.wb-empty{text-align:center;padding:64px 16px;border:1px dashed var(--tt-border);border-radius:16px;background:var(--tt-surface-soft)}.wb-empty>.el-icon{font-size:36px;color:var(--tt-ink)}.wb-empty h2{font-size:20px}.wb-empty p{font-size:14px;color:var(--tt-text-secondary);line-height:1.8}.wb-section{padding:8px 0}.wb-section-head{display:flex;justify-content:space-between;align-items:center;gap:16px;margin:0 0 24px}.wb-section-head h2{font-size:22px;margin:0 0 8px}.wb-section-head p{font-size:14px;color:var(--tt-text-secondary);line-height:1.7;margin:0}.wb-members{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;margin-bottom:24px}.wb-member{border:1px solid var(--tt-border);border-radius:16px;padding:20px;background:var(--tt-surface)}.wb-person{display:flex;gap:12px;align-items:center}.wb-avatar{background:var(--tt-primary-soft);color:var(--tt-ink);width:44px;height:44px;display:grid;place-items:center;border-radius:50%;font-weight:700}.wb-person h3{font-size:15px;margin:0 0 4px}.wb-person span{font-size:12px;color:var(--tt-text-secondary)}.wb-member dl{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:12px 16px;align-items:start;font-size:13px;margin:20px 0 0}.wb-member dt{color:var(--tt-text-secondary)}.wb-member dd{min-width:0;margin:0;overflow-wrap:anywhere}.wb-tools .el-button+.el-button{margin-left:0}
@media(max-width:1100px){.wb-header{align-items:flex-start;flex-direction:column;gap:14px}.wb-split{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.wb-panel-heading{align-items:flex-start;flex-direction:column;gap:4px}}
@media(max-width:768px){.wb-header h1{font-size:25px}.wb-meta{gap:8px 14px}.wb-nav{gap:0}.wb-nav>button{padding:12px 9px;font-size:13px}.wb-nav>button .el-icon{display:none}.wb-scope{margin:8px 0 8px auto}.wb-split{display:block}.wb-map-panel{display:none;position:static}.wb-split.show-mobile-map .wb-map-panel{display:block}.wb-split.show-mobile-map .wb-list-panel{display:none}.wb-map-toggle{display:inline-block;border:1px solid var(--tt-border);color:var(--tt-ink);background:var(--tt-surface);border-radius:8px;padding:9px 12px;font:inherit;font-size:13px}.wb-notice{flex-direction:column;align-items:flex-start}.wb-notice .el-button{margin:0}.wb-section-head{align-items:flex-start;flex-direction:column}.wb-members{grid-template-columns:1fr}.wb-context{font-size:12px}.wb-tools button{min-height:40px}}
/* 旅行回忆 */
.wb-memory{max-width:640px}
.wb-memory-preview{display:block;margin-bottom:14px;border-radius:14px;overflow:hidden;border:1px solid var(--tt-border)}
.wb-memory-preview img{display:block;width:100%;max-height:420px;object-fit:cover}
.wb-memory-link{display:block;font-size:13px;color:var(--tt-ink);word-break:break-all;line-height:1.7;margin-bottom:14px}
.wb-memory-actions{display:flex;gap:10px;flex-wrap:wrap}
.wb-memory-empty{font-size:14px;color:var(--tt-text-secondary);margin:0 0 14px}
.wb-memory-edit{margin-top:16px;display:flex;flex-direction:column;gap:10px}
.wb-memory-edit-actions{display:flex;gap:10px}

/* Dispatch shared workspace; plan, account permissions and mutations are preserved. */
.wb-header{padding:4px 0 28px;gap:30px}.wb-back-link{display:inline-flex;align-items:center;gap:5px;color:var(--tt-text-secondary);font-size:11px}.wb-header h1{font-size:34px;font-weight:750;letter-spacing:-.03em;line-height:1.5;margin:12px 0 13px}.wb-meta{font-size:11px;gap:14px}.wb-status{background:var(--tt-accent-light);color:var(--tt-accent-ink);border-radius:5px;font-weight:600;padding:5px 8px}.wb-header-actions{gap:8px}.wb-header-actions .el-button{font-size:11px}
.wb-nav{gap:28px;flex-wrap:wrap}.wb-nav>button{padding:14px 0;border-bottom-width:2px;font-size:13px;min-height:46px}.wb-nav>button.active{border-bottom-color:var(--tt-accent);color:var(--tt-ink)}.wb-context{font-size:11px;padding:19px 0}.wb-scope{border-radius:5px}.wb-scope button{font-size:11px;border-radius:4px}.wb-days button{border-radius:6px;font-size:11px}.wb-list-panel,.wb-map-panel,.wb-section{border-radius:10px}.wb-panel-heading h2{font-size:16px;font-weight:650}.wb-panel-heading>span{font-size:10px}.wb-section-head h2{font-size:24px;font-weight:700}.wb-section-head p{font-size:12px;line-height:1.9}.wb-member{border-radius:10px}.wb-member h3{font-size:15px}.wb-empty{background:var(--tt-surface);border-radius:10px}.wb-empty h2{font-size:23px}.wb-empty p{font-size:12px;line-height:1.9}
.memory-destination-cover{max-width:100%;height:300px;position:relative;margin:0 0 28px;overflow:hidden;border-radius:3px}.memory-destination-cover>img{width:100%;height:100%;display:block;object-fit:cover}.memory-destination-cover>figcaption{position:absolute;bottom:23px;left:25px;padding:17px 22px;background:rgb(28 14 8 / .8);color:#FFF;border-radius:5px;max-width:calc(100% - 50px)}.memory-destination-cover strong{display:block;font-size:22px;font-weight:650;line-height:1.7}.memory-destination-cover span{display:block;margin-top:7px;font-size:9px;color:#D9E1EE}.wb-memory{max-width:740px}.wb-memory-link{display:flex;align-items:flex-start;gap:9px;font-size:12px}.wb-memory-link>svg{flex-shrink:0;margin-top:3px}.memory-empty{padding:7px 0 25px}.memory-empty>svg{color:var(--tt-accent)}.memory-empty h3{font-size:20px;font-weight:650;margin:16px 0 10px}.memory-empty p{font-size:12px;line-height:1.8}
@media(max-width:1100px){.wb-header{align-items:flex-start;flex-direction:column;gap:8px}.wb-nav{gap:22px}}
@media(max-width:760px){.wb-header h1{font-size:28px}.wb-header-actions{gap:7px}.wb-nav{gap:17px}.wb-nav>button{font-size:12px;padding:13px 0}.wb-context{font-size:10px}.wb-meta{font-size:10px}.wb-section-head h2{font-size:22px}.wb-section-head p{font-size:11px}.wb-header-actions .el-button{font-size:11px;padding:8px 10px}.memory-destination-cover{height:240px}.memory-destination-cover>figcaption{left:16px;bottom:16px;padding:14px 16px;max-width:calc(100% - 32px)}.memory-destination-cover strong{font-size:18px}.memory-destination-cover span{font-size:8px}.memory-empty h3{font-size:19px}}

/* Header per spec: title + inline edit, invite as text link, at most two buttons. */
.wb-title-row{display:flex;align-items:baseline;gap:14px;flex-wrap:wrap}.wb-title-row h1{margin-bottom:13px}
.wb-edit-link,.wb-text-link{border:0;background:none;padding:0;font:inherit;cursor:pointer;color:var(--tt-accent-ink)}
.wb-edit-link{font-size:13px;font-weight:600;min-height:32px}.wb-text-link{font-size:inherit;text-decoration:underline;text-underline-offset:3px}
.wb-edit-link:hover,.wb-text-link:hover{color:var(--tt-ink)}
.wb-edit-link:focus-visible,.wb-text-link:focus-visible{outline:2px solid var(--tt-primary);outline-offset:3px;border-radius:3px}
.wb-header-actions .el-dropdown+.el-button{margin-left:0}
.wb-mode-title{padding:10px 16px 4px;font-size:12px;font-weight:600;color:var(--tt-text-secondary)}
.wb-mode-day{display:inline-block;min-width:30px;color:var(--tt-ink)}
/* AI draft banner: dashed, three actions. */
.wb-draft-banner{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;border:1.5px dashed #a87a2c;background:#fffaf0;border-radius:12px;padding:16px 20px;margin-bottom:16px}
.wb-draft-banner strong{display:block;font-size:16px;color:#8a6420}.wb-draft-banner p{margin:5px 0 0;font-size:13px;color:var(--tt-text-secondary)}
.wb-draft-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.wb-draft-actions .el-button+.el-button{margin-left:0}
@media(max-width:760px){.wb-draft-banner{flex-direction:column;align-items:stretch}.wb-draft-actions{justify-content:flex-start}}
.wb-planning{padding:0 0 24px;min-width:0}.wb-planning-bar{display:flex;justify-content:space-between;align-items:center;gap:16px;margin:8px 0 24px}.wb-planning-bar span{font:10px 'DM Sans',sans-serif;letter-spacing:2px;color:#96743e}.wb-planning-bar h2{font-size:24px;margin:8px 0}.wb-ask{display:flex;align-items:center;gap:7px;background:var(--tt-ink);color:white;border:0;border-radius:8px;padding:12px 16px;cursor:pointer;font:inherit;font-size:13px;min-height:44px}.wb-planning-grid{display:grid;grid-template-columns:minmax(270px,340px) minmax(0,1fr);gap:28px;align-items:start}.wb-planning-assistant{position:sticky;top:20px;height:min(760px,calc(100dvh - 40px));border:1px solid var(--tt-border);border-radius:12px;overflow:hidden;display:flex;flex-direction:column;min-height:400px}.wb-planning-assistant :deep(.assistant-embedded){flex:1;min-height:0}.wb-assistant-heading{padding:22px 16px 8px;background:var(--tt-bg)}.wb-assistant-heading .sense-grabber{top:8px}.wb-planning-form{min-width:0;padding:24px;background:var(--tt-surface);border:1px solid var(--tt-border);border-radius:12px}.assistant-collapsed{grid-template-columns:1fr}.assistant-collapsed .wb-planning-assistant{display:none}.wb-booking-records{border:1px solid var(--tt-border);border-radius:8px;margin:0 0 20px;background:var(--tt-surface);padding:0 16px}.wb-booking-records>summary{cursor:pointer;min-height:54px;display:flex;align-items:center;gap:9px;font-size:13px;font-weight:600}.wb-assistant-backdrop{display:none}.wb-ask:focus-visible,.wb-assistant-heading button:focus-visible{outline:2px solid var(--tt-primary);outline-offset:3px}
@media(max-width:850px){.wb-planning-grid{display:block}.wb-planning-form{padding:16px}.wb-planning-assistant{display:none}.wb-planning-assistant.open,.assistant-collapsed .wb-planning-assistant.open{display:flex;position:fixed;inset:auto 0 0;top:auto;height:78dvh;max-height:calc(100dvh - 20px);min-height:0;z-index:2201;border:0;border-radius:var(--tt-radius-xl) var(--tt-radius-xl) 0 0;box-shadow:var(--tt-shadow-xl);background:var(--tt-surface);padding-bottom:env(safe-area-inset-bottom)}.wb-assistant-backdrop{display:block;position:fixed;inset:0;background:color-mix(in srgb, var(--tt-ink) 40%, transparent);z-index:2200}.wb-planning-bar{margin:0 0 16px}.wb-planning-bar h2{font-size:20px}.wb-nav{gap:14px}.wb-nav>button{font-size:12px}.wb-context{flex-wrap:wrap;gap:7px}.wb-header-actions{flex-wrap:wrap}}
/* Phones: one scrollable tab row instead of wrapping onto two lines. */
@media(max-width:760px){.wb-nav{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;gap:18px}.wb-nav::-webkit-scrollbar{display:none}.wb-nav>button{flex:none;white-space:nowrap}.wb-scope{flex:none;margin:6px 0 6px 4px}}
</style>

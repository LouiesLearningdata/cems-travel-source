<script setup lang="ts">
import ActionButton from '@/components/common/ActionButton.vue'
import { computed, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { locale, t } from '@/i18n'
import { destinationInfo, type DestinationId } from '../../../server/shared/travel'
import { EUROPE_COUNTRY_CODES } from '../../../server/shared/coordination'
import { createCoordinatedTrip, home, type NewTeamTrip, type TeamHome } from '@/team/service'
import { useScopedTask } from '@/team/useScopedTask'
import { browserTimeZone } from '@/team/time'
import { tripStage, type OverviewTrip } from '@/travel/overview'
import TravelIcon from '@/components/common/TravelIcon.vue'
import GuideTip from '@/onboarding/GuideTip.vue'
import '@/travel/travel.css'
import '@/team/team.css'

const auth = useAuthStore(), router = useRouter(), state = ref<TeamHome>({ groups: [], trips: [], errors: [] })
const { busy, error, notice, run } = useScopedTask(() => auth.uid)
const actionStatus = computed(() => error.value ? 'error' : notice.value ? 'success' : 'idle')
const creating = ref(false)
const form = reactive<NewTeamTrip>({ title: '', destination: 'swiss', start: '', end: '', groupId: null, city: 'Lucerne', country: 'CH', timeZone: 'Europe/Zurich', latitude: null, longitude: null })
const countryChoices = computed(() => { const names = new Intl.DisplayNames([locale.value], { type: 'region' }); return [...EUROPE_COUNTRY_CODES].map(code => ({ code, name: names.of(code) || code })).sort((a,b) => a.name.localeCompare(b.name)) })
watch(() => form.destination, (value: DestinationId) => {
  if (value === 'custom') { form.city = ''; form.country = ''; form.timeZone = browserTimeZone(); form.latitude = null; form.longitude = null; return }
  form.city = value === 'swiss' ? 'Lucerne' : destinationInfo[value].local
  form.country = value === 'swiss' ? 'CH' : value === 'barcelona' ? 'ES' : 'AT'
  form.timeZone = destinationInfo[value].timeZone
  form.latitude = destinationInfo[value].latitude; form.longitude = destinationInfo[value].longitude
})
function load() { if (!auth.uid) return; void run(() => home(auth.uid), value => { state.value = value }) }
watch(() => auth.uid, () => { state.value = { groups: [], trips: [], errors: [] }; creating.value = false; load() }, { immediate: true })
async function create() {
  if (busy.value) return
  const uid = auth.uid
  await run(async signal => {
    try { return await createCoordinatedTrip({ ...form, title: form.title.trim() || t('一起去旅行', 'Our next trip') }, signal) }
    catch (cause) {
      // A created trip is opened for recovery instead of creating a duplicate.
      if (cause instanceof Error && 'tripId' in cause && typeof cause.tripId === 'string') return { id: cause.tripId }
      throw cause
    }
  }, trip => { if (auth.uid === uid) void router.push(`/travel/${trip.id}/coordinate`) })
}
const tripFilter = ref('upcoming')
const listedTrips = computed(() => state.value.trips.filter(trip=>tripFilter.value==='all'||['upcoming','during'].includes(tripStage(trip))).sort((a,b)=>{const pastA=['past','cancelled'].includes(tripStage(a)),pastB=['past','cancelled'].includes(tripStage(b));return Number(pastA)-Number(pastB)||(pastA?b.startDate.localeCompare(a.startDate):a.startDate.localeCompare(b.startDate))}))
function groupTripCount(id:number) { return state.value.trips.filter(trip=>trip.groupId===id).length }
function stageLabel(trip:OverviewTrip) { return {upcoming:t('准备出发','Upcoming'),during:t('正在旅途','On the trip'),past:t('旅行回忆','Travel memories'),cancelled:t('已取消','Cancelled')}[tripStage(trip)] }
function memberLabel(count:number|null) { return count==null?t('人数暂不可用','Member count unavailable'):locale.value==='zh-CN'?count+' 位成员':count+(count===1?' member':' members') }
</script>

<template>
  <div class="team-page">
    <header class="team-hero">
      <div><span class="team-eyebrow">BETTER TOGETHER</span><h1>{{ t('先找到共识，再一起出发。', 'Find common ground. Then go together.') }}</h1><p>{{ t('把每个人的时间、兴趣和底线放到一起，让协商有依据，让旅行自然发生。', 'Bring everyone’s time, interests and limits into one conversation, and turn shared intentions into a trip.') }}</p></div>
      <aside class="team-aside-note"><strong>{{ t('两人即可成行', 'Two is enough') }}</strong><p>{{ t('包括队长，至少两人明确确认参加。没有同行的朋友，依然留在原来的群组。', 'At least two people, including the captain, explicitly confirm. Friends who stay behind remain part of the group.') }}</p></aside>
    </header>
    <nav class="team-toolbar" :aria-label="t('团队入口', 'Team navigation')"><ActionButton class="btn primary" :disabled="busy" @click="creating = !creating" variant="primary"><TravelIcon name="plus" :size="17" />{{ t('发起一次同行', 'Plan a group trip') }}</ActionButton><RouterLink class="btn" to="/encounters"><TravelIcon name="coffee" :size="17" />{{ t('与同学相遇', 'Meet CEMS travelers') }}</RouterLink><RouterLink class="btn" to="/group/create">{{ t('建立群组', 'Create a group') }}</RouterLink><RouterLink class="btn" to="/group/join">{{ t('加入群组', 'Join a group') }}</RouterLink><ActionButton class="btn" :disabled="busy" @click="load" :loading="busy" :settled-status="actionStatus">{{ t('刷新', 'Refresh') }}</ActionButton></nav>
    <GuideTip tip="groups" icon="users" :title="t('先有小组，再发起旅程', 'Start with a group, then plan trips')" :points="[
      t('小组是长期的旅伴圈（室友、同课同学）；旅程是小组里的一次具体出行。', 'A group is your circle of regular companions; a trip is one outing within it.'),
      t('点「建立群组」起个名字，把 6 位邀请码发给同学；收到邀请码的人点「加入群组」。', 'Create a group and share its 6-character code; whoever receives a code uses Join a group.'),
      t('在小组里共享排期与心愿，再用「发起一次同行」选日期和目的地。两人确认即可成行。', 'Share calendars and wishes in the group, then use Plan a group trip. Two confirmed travelers is enough.'),
    ]">
      <div class="guide-tip-actions"><RouterLink class="btn small primary" to="/group/create">{{ t('建立群组', 'Create a group') }}</RouterLink><RouterLink class="btn small" to="/group/join">{{ t('加入群组', 'Join a group') }}</RouterLink></div>
    </GuideTip>
    <p v-if="error" class="team-error" role="alert">{{ error }}</p><p v-if="notice" class="team-notice" role="status">{{ notice }}</p>
    <p v-if="state.errors.length" class="team-error" role="alert">{{ t('部分群组或旅行资料暂未取回，当前列表可能不完整。请刷新重试。','Some group or trip details could not be loaded. This list may be incomplete. Refresh to retry.') }}</p>
    <section :aria-label="t('我的小组','My groups')">
      <div class="section-head"><div><span class="team-eyebrow">YOUR GROUPS</span><h2>{{ t('我的旅行小组','My travel groups') }} · {{ state.groups.length }}</h2><p class="team-hint">{{ t('查看小组成员、共享排期，以及每个小组已有的旅行计划。','Open members, shared availability and the plans in each group.') }}</p></div></div>
      <p v-if="busy && !state.groups.length" class="team-busy" role="status">{{ t('正在读取小组…','Loading groups…') }}</p>
      <div v-else-if="!state.groups.length && !error && !state.errors.length" class="team-empty">{{ t('还没有加入小组。建立小组，或使用邀请码加入同伴。','No groups yet. Create one or join your companions with an invitation code.') }}</div>
      <div class="team-grid"><article v-for="group in state.groups" :key="group.id" class="team-card"><span class="team-eyebrow">{{ group.owner_id===auth.uid?t('我创建的小组','Group owner'):t('我加入的小组','Group member') }}</span><h3>{{ group.group_name }}</h3><p>{{ memberLabel(group.memberCount) }} · {{ groupTripCount(group.id) }} {{ t('个计划','plans') }}</p><RouterLink class="btn" :to="'/group/'+group.id">{{ t('打开小组','Open group') }}<TravelIcon name="arrow" :size="16" /></RouterLink></article></div>
    </section>
    <form v-if="creating" class="team-section" @submit.prevent="create">
      <h2>{{ t('这一次，想和谁去哪里？', 'Who is coming, and where next?') }}</h2>
      <fieldset :disabled="busy"><div class="team-fields">
        <label class="team-field full">{{ t('旅行名称', 'Trip title') }}<input v-model.trim="form.title" maxlength="120" :placeholder="t('例如：周末一起去卢塞恩', 'For example: A weekend in Lucerne')" /></label>
        <label class="team-field">{{ t('同行群组', 'Travel group') }}<select v-model="form.groupId"><option :value="null">{{ t('自由邀请同行人', 'Invite travelers directly') }}</option><option v-for="group in state.groups" :key="group.id" :value="group.id">{{ group.group_name }}</option></select></label>
        <label class="team-field">{{ t('目的地资料', 'Destination material') }}<select v-model="form.destination"><option value="swiss">{{ t('瑞士', 'Switzerland') }}</option><option value="barcelona">{{ t('巴塞罗那', 'Barcelona') }}</option><option value="vienna">{{ t('维也纳', 'Vienna') }}</option><option value="custom">{{ t('其他欧洲城市 · 手动补充地点', 'Another European city · add stops manually') }}</option></select></label>
        <label class="team-field">{{ t('城市', 'City') }}<input v-model.trim="form.city" required maxlength="100" /></label>
        <label class="team-field">{{ t('国家', 'Country') }}<select v-model="form.country" required><option disabled value="">{{ t('选择国家', 'Choose a country') }}</option><option v-for="country in countryChoices" :key="country.code" :value="country.code">{{ country.name }}</option></select></label>
        <label class="team-field">{{ t('出发日期', 'Start date') }}<input v-model="form.start" type="date" required /></label><label class="team-field">{{ t('结束日期', 'End date') }}<input v-model="form.end" type="date" :min="form.start" required /></label>
        <label class="team-field full">{{ t('旅行时区', 'Trip time zone') }}<input v-model.trim="form.timeZone" required placeholder="Europe/Zurich" /><small class="team-hint">{{ t('使用城市的 IANA 时区。自由城市默认使用设备时区，请核对。', 'Use the city’s IANA time zone. Other cities start with your device time zone; please check it.') }}</small></label>
      </div><div class="team-actions"><ActionButton class="btn primary" type="submit" :loading="busy" :settled-status="actionStatus" variant="primary" :busy-label="t('正在建立…', 'Creating…')">{{ t('建立协调工作区', 'Create coordination workspace') }}</ActionButton><ActionButton class="btn" type="button" :disabled="busy" @click="creating=false">{{ t('收起', 'Close') }}</ActionButton></div></fieldset>
    </form>
    <div class="team-columns">
      <section><div class="section-head"><div><span class="team-eyebrow">YOUR JOURNEYS</span><h2>{{ t('一起筹划的旅行','Trips to coordinate') }}</h2></div></div>
        <nav class="team-toolbar" :aria-label="t('筛选小组计划','Filter group plans')"><button class="btn small" :aria-pressed="tripFilter==='upcoming'" @click="tripFilter='upcoming'">{{ t('接下来的旅行','Upcoming') }}</button><button class="btn small" :aria-pressed="tripFilter==='all'" @click="tripFilter='all'">{{ t('全部计划','All plans') }} · {{ state.trips.length }}</button></nav>
        <p v-if="busy && !state.trips.length" class="team-busy" role="status">{{ t('正在读取旅行与群组…','Loading trips and groups…') }}</p><div v-else-if="!listedTrips.length && !error && !state.errors.length" class="team-empty">{{ state.trips.length?t('暂无接下来的旅行，可查看全部计划。','No upcoming trips. View all plans to revisit earlier journeys.'):t('还没有旅行。发起一次同行，先收集大家的意愿。','No trips yet. Start a group trip and collect everyone’s wishes.') }}</div>
        <div class="team-grid"><article v-for="trip in listedTrips" :key="trip.key" class="team-card"><span class="team-eyebrow">{{ stageLabel(trip) }}</span><h3>{{ trip.title }}</h3><p>{{ trip.startDate }} — {{ trip.endDate }}</p><p>{{ state.groups.find(group=>group.id===trip.groupId)?.group_name || (trip.groupId==null?t('个人旅行','Personal trip'):t('团队旅行','Team trip')) }}</p><p v-if="trip.participation==='pending'">{{ t('待我回应','Awaiting my response') }}</p><p v-else-if="trip.participation==='declined'">{{ t('已婉拒','Declined') }}</p><RouterLink class="btn" :to="trip.coordinationHref">{{ trip.source==='proposal'?t('打开规划','Open plan'):t('打开协调','Coordinate this trip') }}<TravelIcon name="arrow" :size="16" /></RouterLink></article></div>
      </section>
      <aside class="team-section"><span class="team-eyebrow">HOW IT COMES TOGETHER</span><h2>{{ t('从不同，到同行。', 'Different people. Shared plans.') }}</h2><ol class="team-steps"><li>{{ t('各自表达旅行风格、时间和想去的地方。', 'Share your style, availability and places you want to go.') }}</li><li>{{ t('看清共同兴趣与分歧，再通过协商和投票收敛。', 'See shared interests and differences, then discuss and decide.') }}</li><li>{{ t('核对天气、交通与硬约束，确认后保存行程。', 'Check weather, transport and hard limits before saving a plan.') }}</li><li>{{ t('主动开放见面时间，与其他群组的同学相遇。', 'Choose a meeting window and connect with another CEMS group.') }}</li></ol><p class="team-hint">{{ t('当前推荐资料覆盖瑞士、巴塞罗那、维也纳。其他欧洲城市可以提出意愿、手动补点与安排见面。', 'Detailed recommendations cover Switzerland, Barcelona and Vienna. Other European cities support wishes, manual stops and meeting opportunities.') }}</p></aside>
    </div>
  </div>
</template>

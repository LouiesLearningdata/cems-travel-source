<script setup lang="ts">
import ActionButton from '@/components/common/ActionButton.vue'
import { computed, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { locale, t, formatDateRange } from '@/i18n'
import { destinationInfo, type DestinationId } from '../../../server/shared/travel'
import { EUROPE_COUNTRY_CODES } from '../../../server/shared/coordination'
import { createCoordinatedTrip, home, type NewTeamTrip, type TeamHome } from '@/team/service'
import { useScopedTask } from '@/team/useScopedTask'
import { browserTimeZone } from '@/team/time'
import { tripStage, type OverviewTrip } from '@/travel/overview'
import TravelIcon from '@/components/common/TravelIcon.vue'
import '@/travel/travel.css'
import '@/team/team.css'

const auth = useAuthStore(), router = useRouter(), state = ref<TeamHome>({ groups: [], trips: [], errors: [] })
const { busy, error, notice, run } = useScopedTask(() => auth.uid)
const actionStatus = computed(() => error.value ? 'error' : notice.value ? 'success' : 'idle')
const needsReply = computed(() => state.value.trips.filter(trip => trip.participation === 'pending' && ['upcoming','during'].includes(tripStage(trip))))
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
function tripGroup(trip:OverviewTrip) { return state.value.groups.find(group=>group.id===trip.groupId)?.group_name || (trip.groupId==null?t('个人旅行','Personal trip'):t('团队旅行','Team trip')) }
function memberLabel(count:number|null) { return count==null?t('人数暂不可用','Member count unavailable'):locale.value==='zh-CN'?count+' 位成员':count+(count===1?' member':' members') }
</script>

<template>
  <div class="team-page groups-home">
    <header class="g-head"><h1>{{ t('小组', 'Groups') }}</h1><button type="button" class="g-pill dark" :aria-expanded="creating" @click="creating = !creating"><TravelIcon name="plus" :size="16" />{{ t('发起同行', 'Plan a trip') }}</button></header>
    <div class="g-actions"><RouterLink class="g-pill dark" to="/group/create"><TravelIcon name="plus" :size="16" />{{ t('建立小组', 'Create group') }}</RouterLink><RouterLink class="g-pill" to="/group/join"><TravelIcon name="users" :size="16" />{{ t('用邀请码加入', 'Join with code') }}</RouterLink></div>
    <RouterLink class="g-row" to="/encounters"><span class="g-thumb tone-primary"><TravelIcon name="coffee" :size="20" /></span><span class="g-text"><strong>{{ t('与同学相遇', 'Meet CEMS travelers') }}</strong></span><TravelIcon name="chevron" :size="18" /></RouterLink>
    <p v-if="error" class="team-error" role="alert">{{ error }} <button class="g-retry" @click="load">{{ t('重试', 'Retry') }}</button></p><p v-if="notice" class="team-notice" role="status">{{ notice }}</p>
    <p v-if="state.errors.length" class="team-error" role="alert">{{ t('部分资料暂未取回，列表可能不完整。','Some details could not be loaded, so this list may be incomplete.') }} <button class="g-retry" @click="load">{{ t('重试', 'Retry') }}</button></p>
    <section v-if="needsReply.length" class="g-section"><h2>{{ t('待你回应', 'Needs a reply') }}</h2>
      <RouterLink v-for="trip in needsReply" :key="trip.key" class="g-row" :to="trip.coordinationHref"><span class="g-thumb tone-warning">{{ trip.title.charAt(0).toUpperCase() }}</span><span class="g-text"><strong>{{ trip.title }}</strong><small>{{ formatDateRange(trip.startDate, trip.endDate) }} · {{ tripGroup(trip) }}</small></span><em class="g-chip warn">{{ t('回应', 'Reply') }}</em><TravelIcon name="chevron" :size="18" /></RouterLink>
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
    <section class="g-section" :aria-label="t('我的小组','My groups')"><h2>{{ t('我的小组','My groups') }} · {{ state.groups.length }}</h2>
      <template v-if="busy && !state.groups.length"><div v-for="n in 2" :key="n" class="g-row skeleton" role="status"><span class="g-thumb"></span><span class="g-text"><i></i><i></i></span></div></template>
      <p v-else-if="!state.groups.length && !error && !state.errors.length" class="g-empty">{{ t('还没有小组。建立一个，或用邀请码加入。','No groups yet. Create one or join with a code.') }}</p>
      <RouterLink v-for="group in state.groups" :key="group.id" class="g-row" :to="'/group/'+group.id"><span class="g-thumb tone-success">{{ group.group_name.charAt(0).toUpperCase() }}</span><span class="g-text"><strong>{{ group.group_name }}</strong><small>{{ memberLabel(group.memberCount) }} · {{ groupTripCount(group.id) }} {{ t('个计划','plans') }}</small></span><em class="g-chip" :class="{own:group.owner_id===auth.uid}">{{ group.owner_id===auth.uid?t('创建者','Owner'):t('成员','Member') }}</em><TravelIcon name="chevron" :size="18" /></RouterLink>
    </section>
    <section class="g-section"><div class="g-sub"><h2>{{ t('一起筹划的旅行','Trips to coordinate') }}</h2><span class="g-seg"><button :aria-pressed="tripFilter==='upcoming'" @click="tripFilter='upcoming'">{{ t('接下来','Upcoming') }}</button><button :aria-pressed="tripFilter==='all'" @click="tripFilter='all'">{{ t('全部','All') }} {{ state.trips.length }}</button></span></div>
      <p v-if="!busy && !listedTrips.length && !error && !state.errors.length" class="g-empty">{{ state.trips.length?t('暂无接下来的旅行。','Nothing coming up.'):t('还没有一起筹划的旅行。','No group trips yet.') }}</p>
      <RouterLink v-for="trip in listedTrips" :key="trip.key" class="g-row" :to="trip.coordinationHref"><span class="g-thumb tone-info">{{ trip.title.charAt(0).toUpperCase() }}</span><span class="g-text"><strong>{{ trip.title }}</strong><small>{{ formatDateRange(trip.startDate, trip.endDate) }} · {{ tripGroup(trip) }}</small></span><TravelIcon name="chevron" :size="18" /></RouterLink>
    </section>
  </div>
</template>

<style scoped>
/* Groups home (Figma 11 · R3) */
.groups-home{max-width:720px;margin:0 auto;display:flex;flex-direction:column;gap:var(--tt-space-md)}
.g-head{display:flex;align-items:center;justify-content:space-between;gap:var(--tt-space-md)}
.g-head h1{margin:0;font-size:26px;line-height:1.2;color:var(--tt-ink)}
.g-pill{display:inline-flex;align-items:center;justify-content:center;gap:var(--tt-space-xs);min-height:44px;padding:0 var(--tt-space-base);border:1px solid var(--tt-border);border-radius:var(--tt-radius-full);background:var(--tt-surface);color:var(--tt-ink);font:600 14px var(--tt-font-sans);text-decoration:none;white-space:nowrap;cursor:pointer}
.g-pill.dark{border-color:var(--tt-ink);background:var(--tt-ink);color:var(--tt-bg)}
.g-head .g-pill{min-height:40px}
.g-actions{display:grid;grid-template-columns:1fr 1fr;gap:var(--tt-space-sm)}
.g-section{display:flex;flex-direction:column;gap:var(--tt-space-sm)}
.g-section h2{margin:var(--tt-space-sm) 0 0;font-size:13px;font-weight:700;color:var(--tt-text-muted)}
.g-sub{display:flex;align-items:center;justify-content:space-between;gap:var(--tt-space-sm)}
.g-seg{display:inline-flex;padding:3px;border-radius:var(--tt-radius-full);background:var(--tt-surface-soft)}
.g-seg button{min-height:30px;padding:0 var(--tt-space-md);border:0;border-radius:var(--tt-radius-full);background:none;color:var(--tt-text-secondary);font:600 12px var(--tt-font-sans);cursor:pointer}
.g-seg button[aria-pressed=true]{background:var(--tt-surface);color:var(--tt-ink)}
.g-row{display:flex;align-items:center;gap:var(--tt-space-md);padding:var(--tt-space-sm);border:1px solid var(--tt-border-light);border-radius:var(--tt-radius-xl);background:var(--tt-surface);color:var(--tt-ink);text-decoration:none}
.g-row>svg{flex:none;color:var(--tt-text-muted)}
.g-thumb{display:grid;place-items:center;flex:none;width:48px;height:48px;border-radius:var(--tt-radius-md);font:800 18px var(--tt-font-sans)}
.tone-primary{background:var(--tt-primary-soft);color:var(--tt-primary-active)}.tone-success{background:var(--tt-success-bg);color:var(--tt-success)}.tone-warning{background:var(--tt-warning-bg);color:var(--tt-warning)}.tone-info{background:var(--tt-surface-soft);color:var(--tt-text-secondary)}
.g-text{display:flex;flex:1;min-width:0;flex-direction:column;gap:2px}
.g-text strong{font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.g-text small{font-size:12px;color:var(--tt-text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.g-chip{flex:none;padding:2px var(--tt-space-sm);border-radius:var(--tt-radius-full);background:var(--tt-surface-soft);color:var(--tt-text-secondary);font:600 11px var(--tt-font-sans);font-style:normal}
.g-chip.own{background:var(--tt-primary-soft);color:var(--tt-primary-active)}
.g-chip.warn{background:var(--tt-warning-bg);color:var(--tt-warning)}
.g-empty{margin:0;padding:var(--tt-space-base);border-radius:var(--tt-radius-xl);background:var(--tt-surface);color:var(--tt-text-secondary);font-size:14px}
.g-retry{border:0;background:none;color:var(--tt-primary);font-weight:600;cursor:pointer}
.skeleton{animation:pulse 1.2s ease-in-out infinite alternate}.skeleton .g-thumb{background:var(--tt-surface-soft)}.skeleton i{display:block;height:12px;width:60%;border-radius:var(--tt-radius-full);background:var(--tt-surface-soft)}.skeleton i+i{width:80%}
@keyframes pulse{to{opacity:.55}}
</style>

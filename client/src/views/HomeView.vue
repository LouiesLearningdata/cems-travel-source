<script setup lang="ts">
import { t, locale, formatDate, registerMessages } from '@/i18n'
import { onMounted, computed, ref, watch } from 'vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import TripDaySummary from '@/components/trip/TripDaySummary.vue'
import { useGroupStore } from '@/stores/group'
import { useAgentStore } from '@/stores/agent'
import TravelIcon from '@/components/common/TravelIcon.vue'
import { cemsDestinations } from '@/data/cems-destinations'
import { listGuestPlans } from '@/utils/guestPlan'
import { useAuthGuard } from '@/utils/authGuard'
import { Calendar, Plus, Link, Compass, MapLocation, ArrowRight, Suitcase, User, Star, StarFilled } from '@element-plus/icons-vue'
import { resolveTripCover, coverCandidates, type TripCoverMedia } from '@/utils/tripCover'

const auth = useAuthStore()
const group = useGroupStore()
const router = useRouter()
const agentStore = useAgentStore()
const { requireAuth, goLogin } = useAuthGuard()

// 游客可探索目的地并规划本地旅行；群组和个人数据需要登录
async function onEntry(path: string, action: string, needAuth: boolean) {
  if (needAuth && !(await requireAuth(t(action), path))) return
  router.push(path)
}

/** 进入旅程规划工作台（规划入口已收敛到此） */
function openWorkbench(proposalId: number) {
  const p = group.proposals.find((x) => x.id === proposalId)
  // 个人提案（group_id 为空）没有群组，走通用工作台路由
  if (!p?.group_id) {
    router.push(`/trip/${proposalId}`)
    return
  }
  router.push(`/group/${p.group_id}/trip/${proposalId}`)
}

const localDrafts = ref(listGuestPlans())
function tripVisual(destination: string) {
  const text = destination.toLocaleLowerCase()
  return cemsDestinations.find(d => [d.name, d.english, ...d.coverage].some(name => text.includes(name.toLocaleLowerCase())))
}
const retrying = ref(false)

onMounted(async () => {
  await group.loadHomeData()
})

async function handleRetry() {
  retrying.value = true
  try {
    await group.loadHomeData()
  } finally {
    retrying.value = false
  }
}

function isOwner(g: { owner_id?: string }) {
  return !!g.owner_id && g.owner_id === auth.uid
}

/* ---------------- 置顶：把自己想规划的旅行排到最前 ---------------- */

/** 置顶偏好按用户区分，存 localStorage（换账号互不影响） */
const PINNED_TRIP_KEY = 'tt:pinned-trip'
const pinnedTripId = ref<number | null>(null)

function loadPinnedTrip(): number | null {
  try {
    const uid = auth.uid
    if (!uid) return null
    const raw = localStorage.getItem(`${PINNED_TRIP_KEY}:${uid}`)
    const n = raw ? Number(raw) : NaN
    return Number.isFinite(n) ? n : null
  } catch {
    return null
  }
}

function persistPinnedTrip(id: number | null) {
  try {
    const uid = auth.uid
    if (!uid) return
    const key = `${PINNED_TRIP_KEY}:${uid}`
    if (id === null) localStorage.removeItem(key)
    else localStorage.setItem(key, String(id))
  } catch {
    /* 隐私模式等场景下静默失败，不影响浏览 */
  }
}

/** 置顶 / 取消置顶：同一趟再点一次即取消 */
function togglePin(id: number) {
  pinnedTripId.value = pinnedTripId.value === id ? null : id
  persistPinnedTrip(pinnedTripId.value)
}

// 登录状态确定后（含切换账号）重新读取偏好
watch(() => auth.uid, () => { pinnedTripId.value = loadPinnedTrip() }, { immediate: true })

// 我已确认参加的旅行（我发起的 + 我已接受的）；置顶的永远第一，其余按出发日期从早到晚
const myTrips = computed(() =>
  group.proposals
    .filter(
      (p) => p.proposer_id === auth.uid || group.responses.some(
        (r) => r.proposal_id === p.id && r.user_id === auth.uid && r.response === 'accepted'
      )
    )
    .slice()
    .sort((a, b) => {
      const pin = pinnedTripId.value
      if (a.id === pin) return -1
      if (b.id === pin) return 1
      return Number(isTripEnded(a)) - Number(isTripEnded(b)) || (isTripEnded(a) ? b.start_date.localeCompare(a.start_date) : a.start_date.localeCompare(b.start_date))
    })
)

const tripFilter = ref('upcoming')
const upcomingTrips = computed(() => myTrips.value.filter(p => !isTripEnded(p)))
const filteredTrips = computed(() => myTrips.value.filter(p => tripFilter.value === 'all' || (tripFilter.value === 'ended' ? isTripEnded(p) : !isTripEnded(p))))
// 置顶优先；未置顶（或置顶的那趟已结束）时沿用原规则：优先已成行，否则最早出发
const featuredTrip = computed(() => {
  const pinned = upcomingTrips.value.find(p => p.id === pinnedTripId.value)
  return pinned || upcomingTrips.value.find(p => p.status === 'confirmed') || upcomingTrips.value[0]
})

/** 「接下来的旅行」封面：优先用户手写的具体地点，经 Wikipedia 检索真实照片；无可用图片时保持无图版式 */
const coverMedia = ref<TripCoverMedia | null>(null)
const coverLoading = ref(false)
watch(featuredTrip, async (trip) => {
  coverMedia.value = null
  if (!trip) return
  coverLoading.value = true
  try {
    const plan = await agentStore.loadPlanInput(trip.id).catch(() => null)
    const items = group.itinerary.filter((i) => i.proposal_id === trip.id)
    coverMedia.value = await resolveTripCover(coverCandidates(trip, plan, items))
  } catch {
    coverMedia.value = null
  } finally {
    coverLoading.value = false
  }
}, { immediate: true })
const travelActions = [
  { title: '找共同空闲', description: '先把大家有空的日子找出来', path: '/schedule', icon: Calendar, auth: true },
  { title: '欧洲旅行地图', description: '从三份起步指南发现下一站', path: '/world-map', icon: MapLocation, auth: false },
  { title: '创建旅行小队', description: '邀请旅伴，一起开始计划', path: '/group/create', icon: Plus, auth: true },
  { title: '加入小队', description: '用邀请码加入同伴', path: '/group/join', icon: Link, auth: true },
]
// ---- 行程弹窗（与 GroupDetailView 一致） ----
const ITINERARY_CATEGORIES = [
  { key: 'attraction', label: '景点', icon: '🗼', color: '#16284B' },
  { key: 'food', label: '美食', icon: '🍽️', color: '#ff8a00' },
  { key: 'accommodation', label: '住宿', icon: '🏨', color: '#00a699' },
  { key: 'transport', label: '交通', icon: '🚆', color: '#4f7cff' },
  { key: 'note', label: '备注', icon: '📝', color: '#6a6a6a' },
] as const

type ItineraryCategory = typeof ITINERARY_CATEGORIES[number]['key']

// 主弹窗
const itineraryDialogVisible = ref(false)
const itineraryProposal = ref<{ id: number; destination: string; start_date: string; end_date: string } | null>(null)
// 子弹窗
const dayDialogVisible = ref(false)
const dayDialogTitle = ref('')
const dayDialogDate = ref('')
const dayDialogProposal = ref<typeof itineraryProposal.value | null>(null)
const daySummaryItems = computed(() => group.itinerary.filter(item => item.proposal_id === dayDialogProposal.value?.id && item.itinerary_date === dayDialogDate.value))
// 输入框内容

/** 该提案是否已保存 AI 大纲（入口文案区分） */
const outlineSaved = ref(false)

function openItineraryDialog(p: { id: number; destination: string; start_date: string; end_date: string }) {
  itineraryProposal.value = p
  itineraryDialogVisible.value = true
  // 查询该提案是否已保存 AI 大纲（入口文案区分"查看"与"生成"）
  outlineSaved.value = false
  agentStore
    .outlineExistsMap([p.id])
    .then((map) => {
      outlineSaved.value = Boolean(map[p.id])
    })
    .catch(() => undefined)
}
function openDayDialog(date: string, idx: number) {
  if (!itineraryProposal.value) return
  dayDialogProposal.value = itineraryProposal.value
  dayDialogDate.value = date
  dayDialogTitle.value = fmtDateLabel(date, idx)
  dayDialogVisible.value = true
}

function proposalDates(p: { start_date: string; end_date: string }): string[] {
  const dates: string[] = []
  const start = new Date(p.start_date)
  const end = new Date(p.end_date)
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    dates.push(d.toISOString().slice(0, 10))
  }
  return dates
}
function fmtDateLabel(dateStr: string, idx: number): string {
  return `Day ${idx + 1} · ${formatDate(new Date(dateStr + 'T12:00:00'), { month: 'numeric', day: 'numeric', weekday: 'short' })}`
}
function itemsForDay(proposalId: number, date: string, category: ItineraryCategory) {
  return group.itinerary.filter(
    (i) => i.proposal_id === proposalId && i.itinerary_date === date && i.category === category
  )
}
// 某提案的参与者
function tripParticipants(p: { proposer_id: string; id: number }) {
  const proposerUid = p.proposer_id
  const accepters = group.responses
    .filter((r) => r.proposal_id === p.id && r.response === 'accepted')
    .map((r) => r.user_id)
  const uids = [proposerUid, ...accepters]
  // 查找昵称
  const gid = group.proposals.find((pp) => pp.id === p.id)?.group_id
  const members = group.myGroups.find((g) => g.id === gid)
  // 从 responses 中收集所有相关 uid 的昵称（暂用 uid 首字母）
  const seen = new Set<string>()
  const list: { uid: string; nickname: string }[] = []
  for (const uid of uids) {
    if (seen.has(uid)) continue
    seen.add(uid)
    list.push({ uid, nickname: uid === auth.uid ? t('我', 'Me') : t('同伴', 'Companion') })
  }
  return list
}

// 某提案的地点摘要
function tripLocationSummary(proposalId: number, maxItems = 3) {
  const items = group.itinerary.filter((i) => i.proposal_id === proposalId)
  const byCat: Record<string, string[]> = {}
  for (const item of items) {
    ;(byCat[item.category] ||= []).push(item.content)
  }
  const result: { cat: string; icon: string; color: string; text: string; more: number }[] = []
  for (const cat of ITINERARY_CATEGORIES) {
    const list = byCat[cat.key] || []
    if (!list.length) continue
    result.push({
      cat: cat.label,
      icon: cat.icon,
      color: cat.color,
      text: list[0],
      more: Math.max(0, list.length - 1),
    })
  }
  return result.slice(0, maxItems)
}

function tripItemCount(proposalId: number) {
  return group.itinerary.filter((i) => i.proposal_id === proposalId).length
}

/** 本地今天的 YYYY-MM-DD（与 proposal 的日期字段同为本地日期字符串，可直接比较） */
function localToday(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 旅行是否已结束：结束日期当天仍算行程内，次日 00:00 起视为「旅行结束」 */
function isTripEnded(p: { end_date: string }): boolean {
  return Boolean(p.end_date) && p.end_date < localToday()
}

/** 旅行是否进行中：开始日期 ≤ 今天 ≤ 结束日期（首末两天都算行程内） */
function isTripOngoing(p: { start_date: string; end_date: string }): boolean {
  const today = localToday()
  return Boolean(p.start_date) && Boolean(p.end_date) && p.start_date <= today && today <= p.end_date
}

type TripState = 'ended' | 'ongoing' | 'confirmed' | 'pending'

/**
 * 卡片状态（时间优先）：
 * 旅行结束（已过结束日）> 进行中（在行程日期内）> 已成行（有人接受）> 待确认
 */
function tripState(p: {
  id: number
  proposer_id: string
  group_id: number | null
  start_date: string
  end_date: string
  status?: string
}): TripState {
  if (isTripEnded(p)) return 'ended'
  if (isTripOngoing(p)) return 'ongoing'
  return p.status === 'confirmed' ? 'confirmed' : 'pending'
}

function fmtDateShort(d: string) {
  if (!d) return ''
  return formatDate(new Date(d.slice(0, 10) + 'T12:00:00'), { month: 'numeric', day: 'numeric' })
}

function goToGroup(groupId: number) {
  router.push('/group/' + groupId)
}

async function handleDelete(g: { id?: number; group_name: string }) {
  try {
    await ElMessageBox.confirm(
      t(`确定要删除群组「${g.group_name}」吗？该操作会移除全部成员且不可恢复。`, `Delete ${g.group_name}? All members will be removed. This cannot be undone.`),
      t('删除群组', 'Delete group'),
      { type: 'warning', confirmButtonText: t('删除', 'Delete'), cancelButtonText: t('取消', 'Cancel') }
    )
    await group.remove(g.id!)
    ElMessage.success(t('群组已删除', 'Group deleted'))
  } catch (e: any) {
    if (e !== 'cancel') ElMessage.error(e?.message ? t(e.message) : t('删除失败', 'Could not delete'))
  }
}

async function handleQuit(g: { id?: number; group_name: string }) {
  try {
    await ElMessageBox.confirm(
      t(`确定要退出群组「${g.group_name}」吗？`, `Leave ${g.group_name}?`),
      t('退出群组', 'Leave group'),
      { type: 'warning', confirmButtonText: t('退出', 'Leave'), cancelButtonText: t('取消', 'Cancel') }
    )
    await group.quit(g.id!)
    ElMessage.success(t('已退出群组', 'Left the group'))
  } catch (e: any) {
    if (e !== 'cancel') ElMessage.error(e?.message ? t(e.message) : t('退出失败', 'Could not leave'))
  }
}

// Keep stable source labels; translate them when rendered.
registerMessages({
  "找共同空闲": "Find shared free time",
  "先把大家有空的日子找出来": "Find days that work for everyone",
  "欧洲旅行地图": "European travel map",
  "从三份起步指南发现下一站": "Discover your next stop in three starter guides",
  "创建旅行小队": "Create a travel group",
  "邀请旅伴，一起开始计划": "Invite companions and start planning",
  "加入小队": "Join a group",
  "用邀请码加入同伴": "Join companions with an invitation code",
  "景点": "Attractions",
  "美食": "Food",
  "住宿": "Accommodation",
  "交通": "Transport",
  "备注": "Notes"
})
</script>

<template>
  <div class="travel-home">
    <header class="travel-head"><div><h1>{{ auth.isAuthed ? (auth.nickname || t('旅人', 'Traveller')) + t('，下一站去哪？', ', where next?') : t('我的旅行，从这里开始。', 'My travels start here.') }}</h1><p>{{ t('把旅行的灵感、每天的路线、预订和花费，留在同一个地方。', 'Keep travel ideas, daily routes, bookings and expenses together.') }}</p></div><button type="button" class="editorial-button" @click="router.push({path:'/world-map',query:{plan:'1'}})"><TravelIcon name="plus" :size="17" />{{ t('计划一次旅行', 'Plan a trip') }}</button></header>
    <section v-if="!auth.isAuthed" class="home-editorial"><div class="home-editorial-photo"><img :src="cemsDestinations[1].image" :alt="t(cemsDestinations[1].imageAlt, 'Swiss landscape reference photo')" width="850" height="480" /><span>{{ t('瑞士 · 山谷里的慢时光', 'Switzerland · slow days in the valleys') }}</span></div><div class="home-editorial-copy"><h2>{{ t('把交换的日子，', 'Turn your exchange days') }}<br />{{ t('过成一段好旅程。', 'into a memorable journey.') }}</h2><p>{{ t('一个周末、一段铁路、几个想去的地方。先留下计划，再和同学一起出发。', 'A weekend, a railway and a few places to explore. Make a plan and travel with classmates.') }}</p><button type="button" class="editorial-button gold" @click="router.push('/world-map')">{{ t('去欧洲地图找灵感', 'Find inspiration on the map') }} <TravelIcon name="arrow" :size="17" /></button><small>{{ t('无需登录即可规划 · 草稿保存在当前浏览器', 'Plan without signing in · drafts stay in this browser') }}</small></div></section>

    <section v-if="auth.isAuthed && featuredTrip" class="next-trip" :class="{ 'has-cover': !!coverMedia, 'cover-pending': coverLoading }">
      <img v-if="coverMedia" class="next-trip-cover" :src="coverMedia.url" :srcset="coverMedia.srcset" sizes="(max-width:600px) 100vw, 1300px" :alt="featuredTrip.destination + t(' 行程封面 · ', ' · trip cover · ') + coverMedia.title" @error="coverMedia = null" />
      <div v-if="coverMedia" class="next-trip-shade" aria-hidden="true"></div>
      <div class="next-trip-main"><span class="travel-eyebrow">{{ pinnedTripId === featuredTrip.id ? t('当前规划的旅行', 'Your current travel plan') : t('接下来的旅行', 'Your next trip') }}</span><h2>{{ featuredTrip.destination }}</h2><p>{{ featuredTrip.start_date }} — {{ featuredTrip.end_date }}<span> · {{ tripParticipants(featuredTrip).length }} {{ t('位旅伴', 'companions') }}</span></p><div class="next-trip-actions"><el-button type="primary" @click="openWorkbench(featuredTrip.id)">{{ t('继续规划', 'Continue planning') }} <el-icon><ArrowRight /></el-icon></el-button><el-button v-if="featuredTrip.group_id" @click="goToGroup(featuredTrip.group_id)">{{ t('查看小队与排期', 'View group and schedule') }}</el-button></div></div>
      <div class="next-trip-note"><span class="next-trip-symbol"><el-icon><MapLocation /></el-icon></span><strong>{{ t('一趟旅行，一个工作台', 'One trip, one workspace') }}</strong><p>{{ t('行程与地图 · 预订凭证', 'Plans and maps · booking confirmations') }}<br>{{ t('共同花费 · 旅伴汇合', 'Shared expenses · meeting companions') }}</p></div>
      <a v-if="coverMedia" class="next-trip-credit" :href="coverMedia.page" target="_blank" rel="noopener noreferrer">{{ coverMedia.title }} {{ t('· 图片来源 ↗', '· photo source ↗') }}</a>
      <span v-else-if="coverLoading" class="next-trip-credit is-pending" role="status">{{ t('正在查找行程封面…', 'Finding a cover photo…') }}</span>
    </section>
    <section v-if="localDrafts.length" class="local-drafts"><div class="travel-section-head"><div><h2>{{ t('继续我的旅行草稿', 'Continue my travel drafts') }}</h2><p>{{ t('保存在当前浏览器，换设备后不会自动显示。', 'Saved in this browser; they do not automatically sync to another device.') }}</p></div><RouterLink to="/world-map?plan=1" class="editorial-text">{{ t('规划新旅行', 'Plan a new trip') }} <TravelIcon name="plus" :size="16" /></RouterLink></div><div class="local-draft-list"><RouterLink v-for="draft in localDrafts" :key="draft.id" :to="'/plan/' + draft.id"><span class="draft-cover"><img v-if="tripVisual(draft.destinations.join(' '))" :src="tripVisual(draft.destinations.join(' '))?.image" :alt="tripVisual(draft.destinations.join(' '))?.imageAlt" width="72" height="66" /><TravelIcon v-else name="bag" :size="26" /></span><span><strong>{{ draft.destinations.join(' · ') }}</strong><small>{{ draft.startDate && draft.endDate ? draft.startDate + ' — ' + draft.endDate : t('日期待定 · 继续完善计划', 'Dates to be decided · continue planning') }}</small></span><span class="draft-open">{{ t('继续规划', 'Continue planning') }} <TravelIcon name="arrow" :size="17" /></span></RouterLink></div></section>
    <section v-if="auth.isAuthed" class="travel-collection">
      <div class="travel-section-head"><h2>{{ t('我的旅行', 'My trips') }} <span>{{ myTrips.length }}</span></h2><div class="travel-filters" :aria-label="t('筛选旅行', 'Filter trips')"><button v-for="f in [{key:'upcoming',label:t('即将出发', 'Upcoming')}, {key:'ended',label:t('旅行回忆', 'Travel memories')}, {key:'all',label:t('全部', 'All')}]" :key="f.key" type="button" :aria-pressed="tripFilter === f.key" @click="tripFilter = f.key">{{ t(f.label) }}</button></div></div>
      <el-empty v-if="group.loading && !myTrips.length" :description="t('正在整理你的旅行…', 'Loading your trips…')" />
      <div v-else-if="!filteredTrips.length" class="travel-empty"><el-icon><Suitcase /></el-icon><h3>{{ tripFilter === 'ended' ? t('旅行的回忆，会留在这里', 'Your travel memories live here') : t('期待你的下一趟旅行', 'Your next journey awaits') }}</h3><p>{{ tripFilter === 'ended' ? t('已结束的旅行会自动归到这里，随时回顾。', 'Completed trips appear here for you to revisit.') : t('和小队发起旅行提案，或者先去探索一个目的地。', 'Propose a group trip or explore a destination first.') }}</p><el-button @click="onEntry('/world-map', t('探索目的地', 'Explore destinations'), false)">{{ t('探索目的地', 'Explore destinations') }}</el-button></div>
      <div v-else class="travel-trip-grid"><article v-for="p in filteredTrips" :key="p.id" class="travel-trip-card" :class="{ 'is-pinned': pinnedTripId === p.id }"><img v-if="tripVisual(p.destination)" class="trip-cover-photo" :src="tripVisual(p.destination)?.image" :alt="t(tripVisual(p.destination)?.imageAlt || '', 'Destination reference photo')" width="500" height="280" loading="lazy" /><div class="travel-trip-top"><span class="travel-trip-icon"><el-icon><MapLocation /></el-icon></span><span class="travel-trip-right"><span class="travel-trip-state">{{ {ended:t('已结束', 'Completed'),ongoing:t('进行中', 'In progress'),confirmed:t('已确认', 'Confirmed'),pending:t('筹备中', 'Planning')}[tripState(p)] }}</span><button type="button" class="travel-trip-pin" :class="{ on: pinnedTripId === p.id }" :aria-pressed="pinnedTripId === p.id" :title="pinnedTripId === p.id ? t('取消置顶', 'Unpin') : t('设为当前规划的旅行', 'Pin as your current plan')" @click.stop="togglePin(p.id)"><el-icon><StarFilled v-if="pinnedTripId === p.id" /><Star v-else /></el-icon></button></span></div><h3>{{ p.destination }}</h3><p>{{ fmtDateShort(p.start_date) }} — {{ fmtDateShort(p.end_date) }} · {{ proposalDates(p).length }} {{ t('天', 'days') }}</p><div class="travel-trip-bottom"><span><el-icon><User /></el-icon> {{ tripParticipants(p).length }} {{ t('位旅伴', 'companions') }}</span><button type="button" @click="openWorkbench(p.id)">{{ tripState(p) === 'ended' ? t('回顾旅行', 'Revisit trip') : t('打开旅行', 'Open trip') }} <el-icon><ArrowRight /></el-icon></button></div></article></div>
    </section>
    <section class="travel-start"><div class="travel-section-head"><h2>{{ auth.isAuthed ? t('为下一次出发做准备', 'Prepare for your next journey') : t('旅行，从这里开始', 'Your journey starts here') }}</h2></div><div class="travel-action-grid"><button v-for="entry in travelActions" :key="entry.path" type="button" class="travel-action" @click="onEntry(entry.path, entry.title, entry.auth)"><el-icon><component :is="entry.icon" /></el-icon><strong>{{ t(entry.title) }}</strong><span>{{ t(entry.description) }}</span></button></div></section>
    <section v-if="auth.isAuthed" class="travel-groups"><div class="travel-section-head"><h2>{{ t('我的旅行小队', 'My travel groups') }}</h2></div><el-empty v-if="!group.myGroups.length" :description="t('还没有小队，创建一个或使用邀请码加入', 'No groups yet. Create one or join with an invitation code.')" /><div class="travel-group-list"><div v-for="g in group.myGroups" :key="g.id" class="travel-group-row"><span class="travel-group-avatar">{{ g.group_name[0] }}</span><button type="button" class="travel-group-name" @click="router.push('/group/' + g.id)"><strong>{{ g.group_name }}</strong><span>{{ t('查看成员、旅行提案与共同空闲', 'View members, proposals and shared availability') }}</span></button><el-button @click="router.push('/group/' + g.id)">{{ t('进入小队', 'Open group') }}</el-button></div></div></section>
    <section v-else class="travel-guest"><div><h2>{{ t('让计划跟着你和旅伴走', 'Keep plans with you and your companions') }}</h2><p>{{ t('登录后可保存旅行、同步排期，与同伴共同规划。', 'Sign in to save trips, sync schedules and plan together.') }}</p></div><el-button type="primary" @click="goLogin">{{ t('登录 / 注册', 'Sign in / Register') }}</el-button></section>
  </div>

  <!-- 行程安排主弹窗：天数列表 -->
  <el-dialog
    v-model="itineraryDialogVisible"
    :title="t(`行程安排 · ${itineraryProposal?.destination || ''}`, `Itinerary · ${itineraryProposal?.destination || ''}`)"
    width="520px"
    :append-to-body="true"
  >
    <div v-if="itineraryProposal" class="iti-main">
      <div class="iti-meta">
        <span>📅 {{ fmtDateShort(itineraryProposal.start_date) }} ~ {{ fmtDateShort(itineraryProposal.end_date) }}</span>
        <span>{{ t('共', 'Total') }} {{ proposalDates(itineraryProposal).length }} {{ t('天', 'days') }}</span>
      </div>
      <!-- AI 行程规划入口 -->
      <button class="iti-ai-btn" @click="openWorkbench(itineraryProposal.id)">
        {{ outlineSaved ? t('✨ 查看 AI 攻略（已保存）', '✨ View saved AI guide') : t('✨ AI 行程规划（在工作台中进行）', '✨ Plan with AI in the workspace') }}
      </button>
      <div class="iti-day-list">
        <div
          v-for="(date, di) in proposalDates(itineraryProposal)"
          :key="date"
          class="iti-day-card"
          @click="openDayDialog(date, di)"
        >
          <div class="iti-day-left">
            <div class="iti-day-num">{{ di + 1 }}</div>
            <div class="iti-day-info">
              <div class="iti-day-label">{{ fmtDateLabel(date, di) }}</div>
              <div class="iti-day-summary">
                <span
                  v-for="cat in ITINERARY_CATEGORIES"
                  :key="cat.key"
                  v-show="itemsForDay(itineraryProposal.id, date, cat.key).length"
                  class="iti-cat-badge"
                  :style="{ color: cat.color, background: cat.color + '18' }"
                >{{ cat.icon }} {{ itemsForDay(itineraryProposal.id, date, cat.key).length }}</span>
              </div>
            </div>
          </div>
          <span class="iti-arrow">›</span>
        </div>
      </div>
    </div>
    <template #footer>
      <el-button @click="itineraryDialogVisible = false">{{ t('关闭', 'Close') }}</el-button>
    </template>
  </el-dialog>

  <!-- 单日行程子弹窗 -->
  <el-dialog
    v-model="dayDialogVisible"
    width="540px"
    :append-to-body="true"
    class="day-dialog"
    :show-close="true"
  >
    <template #header>
      <div v-if="dayDialogProposal" class="day-dialog-header">
        <div class="day-dialog-dest">
          <span class="day-dialog-pin">📍</span>
          <span class="day-dialog-dest-name">{{ dayDialogProposal.destination }}</span>
        </div>
        <div class="day-dialog-title">{{ dayDialogTitle }}</div>
      </div>
    </template>
    <div v-if="dayDialogProposal" class="day-main">
      <TripDaySummary :items="daySummaryItems" @open="openWorkbench(dayDialogProposal.id)" />
    </div>
    <template #footer>
      <el-button type="primary" @click="dayDialogVisible = false">{{ t('完成', 'Done') }}</el-button>
    </template>
  </el-dialog>

</template>

<style scoped>
/* 数据加载失败提示条 */
.tt-banner-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  margin-bottom: 20px;
  background: var(--tt-danger-bg);
  border: 1px solid var(--tt-danger);
  border-radius: var(--tt-radius-sm);
  color: var(--tt-danger);
  font-size: 14px;
  font-weight: 500;
}

.btn-retry {
  flex-shrink: 0;
  padding: 6px 14px;
  border: 1px solid var(--tt-danger);
  border-radius: var(--tt-radius-sm);
  background: var(--tt-surface);
  color: var(--tt-danger);
  font-size: 13px;
  font-weight: 600;
  font-family: var(--tt-font-sans);
  cursor: pointer;
  transition: background var(--tt-transition-fast);
}

.btn-retry:hover:not(:disabled) {
  background: var(--tt-danger);
  color: #fff;
}

.btn-retry:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.home-layout {
  display: flex;
  gap: 24px;
  align-items: flex-start;
}

/* ---- 游客提示条 ---- */
.guest-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 18px;
  margin-bottom: 20px;
  background: var(--tt-primary-soft);
  border: 1px solid var(--tt-primary-border);
  border-radius: var(--tt-radius-md);
}

.guest-banner-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 13px;
  color: var(--tt-text-secondary);
  line-height: 1.6;
}

.guest-banner-text strong {
  font-size: 14px;
  color: var(--tt-ink);
}

.guest-banner-btn {
  flex-shrink: 0;
  padding: 8px 18px;
  border: none;
  border-radius: var(--tt-radius-sm);
  background: var(--tt-primary);
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  font-family: var(--tt-font-sans);
  cursor: pointer;
  transition: background var(--tt-transition-fast);
}

.guest-banner-btn:hover {
  background: var(--tt-primary-hover);
}

/* 需要登录的入口角标 */
.entry-lock {
  display: inline-block;
  margin-top: 8px;
  padding: 2px 8px;
  border-radius: var(--tt-radius-full);
  background: var(--tt-surface-soft);
  color: var(--tt-text-muted);
  font-size: 11px;
  font-weight: 700;
}

/* 游客态：左侧旅行安排 / 我的群组 */
.trips-login-btn {
  margin-top: 12px;
  padding: 8px 20px;
  border: none;
  border-radius: var(--tt-radius-sm);
  background: var(--tt-primary);
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  font-family: var(--tt-font-sans);
  cursor: pointer;
  transition: background var(--tt-transition-fast);
}

.trips-login-btn:hover {
  background: var(--tt-primary-hover);
}

.groups-guest {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 28px 0;
}

.groups-guest-text {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--tt-text-secondary);
}

/* 左侧侧边栏 */
.trips-sidebar {
  width: 300px;
  flex-shrink: 0;
  position: sticky;
  top: 0;
  max-height: calc(100vh - 64px);
  overflow-y: auto;
}
.sidebar-inner {
  background: var(--tt-surface);
  border-radius: var(--tt-radius-lg);
  padding: 20px;
  box-shadow: var(--tt-shadow-card);
  border: 1px solid var(--tt-border-light);
}
.sidebar-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 4px;
  font-size: 18px;
  font-weight: 700;
  color: var(--tt-ink);
}
.sidebar-title-icon {
  font-size: 20px;
}
.sidebar-subtitle {
  margin: 0 0 16px;
  font-size: 12px;
  color: var(--tt-text-secondary);
}

/* 空状态 */
.trips-empty {
  text-align: center;
  padding: 32px 0;
}
.trips-empty-icon {
  font-size: 40px;
  margin-bottom: 8px;
}
.trips-empty-text {
  font-size: 14px;
  font-weight: 600;
  color: var(--tt-ink-soft);
  margin: 0 0 4px;
}
.trips-empty-hint {
  font-size: 12px;
  color: var(--tt-text-secondary);
  margin: 0;
}

/* 旅行卡片 */
.trip-cards {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.trip-card {
  background: var(--tt-surface-soft);
  border-radius: var(--tt-radius-md);
  padding: 14px;
  border: 1px solid var(--tt-border-light);
  cursor: pointer;
  transition: border-color var(--tt-transition-fast), box-shadow var(--tt-transition-fast), transform 0.15s;
}
.trip-card:hover {
  border-color: var(--tt-border-strong);
  box-shadow: var(--tt-shadow-md);
  transform: translateY(-1px);
}
.trip-card.is-confirmed {
  border-color: var(--tt-success);
  background: var(--tt-success-bg);
}
/* 旅行进行中：品牌色高亮，区别于已成行（绿色）与已结束（中性） */
.trip-card.is-ongoing {
  border-color: var(--tt-primary);
  background: var(--tt-primary-soft);
}
.trip-card.is-ongoing:hover {
  border-color: var(--tt-primary);
}
.trip-badge-ongoing {
  font-size: 10px;
  font-weight: 700;
  color: #fff;
  background: var(--tt-primary);
  border-radius: var(--tt-radius-sm);
  padding: 2px 8px;
  flex-shrink: 0;
  animation: ongoing-pulse 2s ease-in-out infinite;
}
@keyframes ongoing-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.65; }
}
/* 旅行已结束：弱化绿色成行态，保持卡片可点可查 */
.trip-card.is-ended {
  border-color: var(--tt-border-light);
  background: var(--tt-surface-soft);
}
.trip-badge-ended {
  font-size: 10px;
  font-weight: 700;
  color: var(--tt-text-secondary);
  background: var(--tt-surface-hover);
  border-radius: var(--tt-radius-sm);
  padding: 2px 8px;
  flex-shrink: 0;
}
.trip-card-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
}
.trip-pin {
  font-size: 14px;
}
.trip-dest {
  font-size: 16px;
  font-weight: 700;
  color: var(--tt-ink);
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.trip-badge-confirmed {
  font-size: 10px;
  font-weight: 700;
  color: var(--tt-success);
  background: var(--tt-success-bg);
  border-radius: var(--tt-radius-sm);
  padding: 2px 8px;
  flex-shrink: 0;
}
.trip-badge-pending {
  font-size: 10px;
  font-weight: 700;
  color: var(--tt-warning);
  background: var(--tt-warning-bg);
  border-radius: var(--tt-radius-sm);
  padding: 2px 8px;
  flex-shrink: 0;
}
.trip-card-date {
  font-size: 12px;
  color: var(--tt-text-secondary);
  margin-bottom: 10px;
}
.trip-participants {
  margin-bottom: 10px;
}
.participants-label {
  display: block;
  font-size: 11px;
  font-weight: 600;
  color: var(--tt-text-secondary);
  margin-bottom: 6px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.participants-avatars {
  display: flex;
  align-items: center;
  gap: 0;
}
.participant-avatar {
  width: 28px;
  height: 28px;
  border-radius: var(--tt-radius-full);
  background: var(--tt-primary);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 2px solid var(--tt-surface);
  margin-left: -6px;
}
.participant-avatar:first-child {
  margin-left: 0;
}
.participant-count {
  margin-left: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--tt-ink-soft);
}
.trip-locations {
  margin-bottom: 12px;
}
.locations-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
}
.locations-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--tt-text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.locations-count {
  font-size: 11px;
  font-weight: 700;
  color: var(--tt-text-secondary);
  background: var(--tt-surface);
  border-radius: 8px;
  padding: 1px 8px;
}
.locations-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.location-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--tt-ink-soft);
  background: var(--tt-surface);
  border-radius: 8px;
  padding: 5px 8px;
}
.loc-icon {
  width: 20px;
  height: 20px;
  border-radius: 5px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  flex-shrink: 0;
}
.loc-text {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.loc-more {
  font-size: 10px;
  font-weight: 700;
  color: var(--tt-text-secondary);
  flex-shrink: 0;
}
.locations-empty {
  font-size: 12px;
  color: var(--tt-disabled);
  font-style: italic;
  padding: 4px 0;
}
.trip-view-btn {
  width: 100%;
  padding: 8px;
  border: 1px solid var(--tt-border);
  border-radius: 8px;
  background: var(--tt-surface);
  color: var(--tt-ink-soft);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
}
.trip-view-btn:hover {
  background: var(--tt-primary);
  color: #fff;
  border-color: var(--tt-primary);
}

/* 右侧主内容 */
.home-main {
  flex: 1;
  min-width: 0;
}

/* 响应式 */
@media (max-width: 1024px) {
  .home-layout {
    flex-direction: column;
  }
  .trips-sidebar {
    width: 100%;
    position: static;
    max-height: none;
  }
}

/* 原有样式 */
.entry {
  cursor: pointer;
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}
.entry:hover {
  transform: translateY(-4px);
  box-shadow: var(--tt-shadow-hover);
}
.entry-icon {
  font-size: 28px;
  color: var(--tt-primary);
  margin-bottom: 10px;
}
.entry h3 {
  margin: 0 0 4px;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.01em;
}
.entry p {
  margin: 0;
  color: var(--tt-text-secondary);
  font-size: 13px;
  font-weight: 500;
}
.entry-plaza {
  background: var(--tt-surface-soft);
  border-color: var(--tt-primary-border);
}
.group {
  cursor: pointer;
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}
.group:hover {
  transform: translateY(-2px);
  box-shadow: var(--tt-shadow-hover);
}
.group h3 {
  margin: 0 0 6px;
  font-size: 16px;
  font-weight: 700;
}
.group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

/* ---- 行程弹窗样式 ---- */
.iti-main {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.iti-meta {
  display: flex;
  gap: 16px;
  font-size: 13px;
  color: var(--tt-text-secondary);
  font-weight: 600;
}
.iti-ai-btn {
  width: 100%;
  margin-bottom: 12px;
  padding: 10px 14px;
  border: 1px solid var(--tt-primary, #3b82f6);
  border-radius: 10px;
  background: var(--tt-primary-soft, #eef4ff);
  color: var(--tt-primary, #3b82f6);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
  font-family: var(--tt-font-sans);
}
.iti-ai-btn:hover {
  filter: brightness(0.96);
  box-shadow: 0 2px 10px rgba(59, 130, 246, 0.25);
}
.iti-day-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.iti-day-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  border-radius: var(--tt-radius-md);
  background: var(--tt-surface-soft);
  border: 1px solid var(--tt-border-light);
  cursor: pointer;
  transition: all 0.15s;
}
.iti-day-card:hover {
  border-color: var(--tt-primary);
  background: var(--tt-primary-soft);
}
.iti-day-left {
  display: flex;
  align-items: center;
  gap: 12px;
}
.iti-day-num {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--tt-primary);
  color: #fff;
  font-size: 14px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.iti-day-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.iti-day-label {
  font-size: 14px;
  font-weight: 600;
  color: var(--tt-ink);
}
.iti-day-summary {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}
.iti-cat-badge {
  font-size: 11px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 6px;
}
.iti-arrow {
  font-size: 20px;
  color: var(--tt-text-muted);
  font-weight: 300;
}

/* 子弹窗 */
.day-dialog .el-dialog__header {
  padding: 0;
  margin: 0;
}
.day-dialog .el-dialog__headerbtn {
  top: 16px;
  right: 16px;
  z-index: 2;
}
.day-dialog-header {
  padding: 20px 24px 16px;
  background: var(--tt-primary-light);
  border-bottom: 1px solid var(--tt-primary-border);
  border-radius: var(--tt-radius-lg) var(--tt-radius-lg) 0 0;
}
.day-dialog-dest {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--tt-text-secondary);
  font-weight: 500;
  margin-bottom: 4px;
}
.day-dialog-pin {
  font-size: 14px;
}
.day-dialog-dest-name {
  color: var(--tt-ink-soft);
  font-weight: 600;
}
.day-dialog-title {
  font-size: 20px;
  font-weight: 700;
  color: var(--tt-ink);
  letter-spacing: -0.02em;
}
.day-dialog .el-dialog__body {
  padding: 0 24px;
}
.day-dialog .el-dialog__footer {
  padding: 16px 24px 20px;
}
.day-main {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 18px 0;
}
.day-overview {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  padding-bottom: 14px;
  border-bottom: 1px dashed var(--tt-border);
}
.day-overview-chip {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 20px;
  background: var(--tt-surface-soft);
  font-size: 12px;
  font-weight: 600;
  color: var(--tt-ink-soft);
  transition: opacity 0.2s;
  max-width: 100%;
}
.day-overview-chip.is-empty {
  opacity: 0.4;
}
.day-overview-icon {
  font-size: 13px;
  flex-shrink: 0;
}
.day-overview-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 140px;
}
.day-overview-text.is-placeholder {
  font-weight: 500;
  font-style: italic;
}
.day-overview-more {
  margin-left: 4px;
  font-weight: 700;
  opacity: 0.7;
}
.day-cat {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border-radius: var(--tt-radius-md);
  background: var(--tt-surface);
  border: 1px solid var(--tt-border-light);
  transition: border-color 0.2s;
}
.day-cat:hover {
  border-color: var(--tt-border);
}
.day-cat-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cat-icon {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
}
.cat-label {
  font-size: 14px;
  font-weight: 700;
  flex: 1;
}
.cat-count {
  font-size: 11px;
  font-weight: 700;
  color: var(--tt-text-secondary);
  background: var(--tt-surface-soft);
  border-radius: 10px;
  padding: 1px 8px;
  min-width: 18px;
  text-align: center;
}
.day-items {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 4px;
}
.day-item {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--tt-surface-soft);
  border-radius: 8px;
  padding: 8px 10px 8px 12px;
  font-size: 13px;
  color: var(--tt-ink-soft, #333);
  transition: background 0.15s;
}
.day-item:hover {
  background: var(--tt-surface-hover);
}
.item-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}
.item-content {
  flex: 1;
  word-break: break-word;
  line-height: 1.4;
}
.item-del {
  display: flex;
  align-items: center;
  justify-content: center;
  background: none;
  border: none;
  color: #ccc;
  cursor: pointer;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  flex-shrink: 0;
  transition: all 0.15s;
}
.item-del:hover {
  color: var(--tt-danger);
  background: var(--tt-danger-bg);
}
.day-empty-hint {
  font-size: 12px;
  color: var(--tt-disabled);
  padding: 4px 0;
  font-style: italic;
}
.day-add {
  display: flex;
  gap: 6px;
}
.day-input {
  flex: 1;
  border: 1px solid var(--tt-border);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 13px;
  outline: none;
  transition: border-color 0.2s, box-shadow 0.2s;
  background: var(--tt-surface);
}
.day-input:focus {
  border-color: var(--tt-primary);
  box-shadow: 0 0 0 3px rgba(255, 56, 92, 0.1);
}
.day-input::placeholder {
  color: var(--tt-text-muted);
}
.day-add-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--tt-primary);
  border: none;
  border-radius: 8px;
  width: 36px;
  height: 36px;
  cursor: pointer;
  color: #fff;
  flex-shrink: 0;
  transition: background 0.15s;
}
.day-add-btn:hover {
  background: var(--tt-primary-hover);
}

/* ============================================================
   移动端适配（≤ 768px）
   ============================================================ */
@media (max-width: 768px) {
  .home-layout {
    gap: 16px;
  }

  /* 左侧旅行侧边栏 */
  .trips-sidebar {
    width: 100%;
  }
  .sidebar-inner {
    padding: 14px;
    border-radius: 14px;
  }
  .sidebar-title {
    font-size: 16px;
  }
  .sidebar-subtitle {
    font-size: 11px;
    margin-bottom: 12px;
  }

  /* 空状态 */
  .trips-empty {
    padding: 20px 0;
  }
  .trips-empty-icon {
    font-size: 32px;
  }

  /* 旅行卡片 */
  .trip-cards {
    gap: 10px;
  }
  .trip-card {
    padding: 12px;
    border-radius: 12px;
  }
  .trip-dest {
    font-size: 15px;
  }
  .trip-card-date {
    font-size: 11px;
  }
  .participant-avatar {
    width: 24px;
    height: 24px;
    font-size: 11px;
  }
  .trip-view-btn {
    padding: 7px;
    font-size: 12px;
  }

  /* 游客提示条 */
  .guest-banner {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
    padding: 12px 14px;
  }
  .guest-banner-btn {
    width: 100%;
  }

  /* 右侧主内容 */
  .home-main .page-head h2 {
    font-size: 20px;
  }
  .home-main .page-head p {
    font-size: 12px;
  }

  /* 入口卡片 */
  .entry-icon {
    font-size: 24px;
    margin-bottom: 6px;
  }
  .entry h3 {
    font-size: 15px;
  }
  .entry p {
    font-size: 12px;
  }

  /* 群组卡片 */
  .group h3 {
    font-size: 14px;
  }

  /* 行程弹窗 */
  .iti-meta {
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
  }
  .iti-day-card {
    padding: 10px 12px;
  }
  .iti-day-num {
    width: 28px;
    height: 28px;
    font-size: 13px;
  }
  .iti-day-label {
    font-size: 13px;
  }
  .iti-cat-badge {
    font-size: 10px;
    padding: 1px 5px;
  }

  /* 单日行程子弹窗 */
  .day-dialog-header {
    padding: 14px 16px 12px;
    border-radius: var(--tt-radius-md) var(--tt-radius-md) 0 0;
  }
  .day-dialog-title {
    font-size: 17px;
  }
  .day-dialog .el-dialog__body {
    padding: 0 16px;
  }
  .day-main {
    gap: 10px;
    padding: 14px 0;
  }
  .day-overview {
    gap: 6px;
    padding-bottom: 10px;
  }
  .day-overview-chip {
    padding: 4px 10px;
    font-size: 11px;
  }
  .day-overview-text {
    max-width: 100px;
  }
  .day-cat {
    padding: 10px 12px;
  }
  .cat-icon {
    width: 24px;
    height: 24px;
    font-size: 12px;
  }
  .cat-label {
    font-size: 13px;
  }
  .day-item {
    padding: 7px 8px 7px 10px;
    font-size: 12px;
  }
  .day-input {
    padding: 7px 10px;
    font-size: 12px;
  }
  .day-add-btn {
    width: 32px;
    height: 32px;
  }
}

.travel-home{max-width:1360px;margin:0 auto;color:var(--tt-text,#222);padding:12px 4px 32px}.travel-head{display:flex;justify-content:space-between;align-items:center;gap:24px;margin-bottom:28px}.travel-eyebrow{font-size:11px;letter-spacing:2px;color:var(--tt-text-secondary);font-weight:600}.travel-head h1{font-size:30px;letter-spacing:-.8px;margin:10px 0;line-height:1.4}.travel-head p{font-size:14px;color:var(--tt-text-secondary);margin:0;line-height:1.8}.next-trip{display:flex;justify-content:space-between;align-items:center;gap:24px;border:1px solid var(--tt-border);border-radius:20px;padding:30px 34px;background:var(--tt-surface-soft,#f7f5f3);margin-bottom:34px}.next-trip-main h2{font-size:32px;letter-spacing:-.7px;line-height:1.3;margin:14px 0 12px}.next-trip-main>p{font-size:14px;color:var(--tt-text-secondary)}.next-trip-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:24px}.next-trip-actions .el-button+.el-button{margin-left:0}.next-trip-note{border-left:1px solid var(--tt-border);padding-left:40px;min-width:215px}.next-trip-note strong{display:block;font-size:15px;margin-top:12px}.next-trip-note p{font-size:13px;color:var(--tt-text-secondary);line-height:1.9;margin-bottom:0}.next-trip-symbol{color:var(--tt-primary);font-size:32px}.travel-section-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:16px;margin-bottom:18px}.travel-section-head h2{font-size:19px;margin:0}.travel-section-head h2 span{font-size:13px;color:var(--tt-text-secondary);margin-left:6px;font-weight:400}.travel-filters{display:flex;gap:4px;background:var(--tt-surface-soft);border-radius:10px;padding:4px}.travel-filters button{font:inherit;font-size:13px;border:0;border-radius:7px;padding:8px 12px;color:var(--tt-text-secondary);background:none;cursor:pointer}.travel-filters button[aria-pressed=true]{color:var(--tt-text);background:var(--tt-surface);box-shadow:0 1px 4px #0001}.travel-trip-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}.travel-trip-card{border:1px solid var(--tt-border);border-radius:16px;padding:20px;background:var(--tt-surface);transition:border-color .15s}.travel-trip-card:hover{border-color:var(--tt-primary)}.travel-trip-top{display:flex;justify-content:space-between;align-items:center}.travel-trip-icon{font-size:21px;color:var(--tt-primary);background:var(--tt-primary-soft);padding:9px;border-radius:10px;display:flex}.travel-trip-state{font-size:12px;color:var(--tt-text-secondary)}.travel-trip-card h3{font-size:19px;margin:20px 0 9px;line-height:1.4}.travel-trip-card>p{font-size:13px;color:var(--tt-text-secondary);margin:0 0 22px}.travel-trip-bottom{display:flex;justify-content:space-between;gap:10px;align-items:center;border-top:1px solid var(--tt-border-light);padding-top:16px}.travel-trip-bottom>span{font-size:12px;color:var(--tt-text-secondary)}.travel-trip-bottom button,.travel-text-link{display:flex;align-items:center;gap:7px;border:0;background:none;font:inherit;font-size:13px;font-weight:600;color:var(--tt-primary);cursor:pointer;padding:6px 0}.travel-start,.travel-groups{margin-top:36px}.travel-action-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.travel-action{display:flex;flex-direction:column;align-items:flex-start;gap:10px;border:1px solid var(--tt-border);border-radius:12px;padding:20px;background:var(--tt-surface);color:var(--tt-text);font:inherit;text-align:left;cursor:pointer}.travel-action:hover{background:var(--tt-surface-soft)}.travel-action>.el-icon{font-size:22px;color:var(--tt-primary)}.travel-action strong{font-size:14px}.travel-action span{font-size:12px;color:var(--tt-text-secondary);line-height:1.6}.travel-group-list{border-top:1px solid var(--tt-border)}.travel-group-row{display:flex;align-items:center;gap:14px;padding:18px 0;border-bottom:1px solid var(--tt-border)}.travel-group-avatar{width:42px;height:42px;border-radius:12px;background:var(--tt-surface-soft);display:grid;place-items:center;font-size:16px;color:var(--tt-text-secondary)}.travel-group-name{border:0;background:none;color:var(--tt-text);font:inherit;display:flex;flex-direction:column;gap:6px;text-align:left;flex:1;cursor:pointer;min-width:0}.travel-group-name strong{font-size:14px}.travel-group-name span{font-size:12px;color:var(--tt-text-secondary)}.travel-empty{text-align:center;padding:36px 16px;border:1px dashed var(--tt-border);border-radius:16px}.travel-empty>.el-icon{font-size:32px;color:var(--tt-primary)}.travel-empty h3{font-size:18px}.travel-empty p{font-size:13px;color:var(--tt-text-secondary);line-height:1.8}.travel-guest{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-top:28px;padding:24px;border-radius:16px;background:var(--tt-primary-soft)}.travel-guest h2{font-size:19px}.travel-guest p{font-size:14px;color:var(--tt-text-secondary)}
@media(max-width:1100px){.travel-trip-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.travel-action-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.travel-head{align-items:flex-start;flex-direction:column}.next-trip{padding:24px}.next-trip-note{padding-left:24px;min-width:180px}}
@media(max-width:600px){.travel-head h1{font-size:25px}.next-trip-main h2{font-size:28px}.next-trip{padding:24px;display:block}.next-trip-note{display:none}.travel-trip-grid{grid-template-columns:1fr}.travel-action{padding:16px}.travel-trip-bottom button,.travel-text-link{min-height:40px}.travel-filters button{min-height:40px}.travel-guest{flex-direction:column;align-items:flex-start}.travel-group-row{gap:8px}.travel-group-avatar{display:none}.travel-group-name span{font-size:12px}.travel-home{padding-top:0}}
/* 置顶（当前规划）的视觉强调 + 图钉按钮 */
.travel-trip-card.is-pinned{border-color:var(--tt-primary)}
.travel-trip-card.is-pinned .travel-trip-icon{background:var(--tt-primary);color:#fff}
.travel-trip-right{display:flex;align-items:center;gap:8px}
.travel-trip-pin{display:flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:1px solid var(--tt-border);border-radius:8px;background:none;color:var(--tt-text-secondary);cursor:pointer;transition:border-color .15s,color .15s,background .15s}
.travel-trip-pin:hover{border-color:var(--tt-primary);color:var(--tt-primary)}
.travel-trip-pin.on{border-color:var(--tt-primary);background:var(--tt-primary-soft);color:var(--tt-primary)}
@media(max-width:600px){.travel-trip-pin{width:34px;height:34px}}

/* Approved Dispatch composition, preserving the existing trip data/actions. */
.travel-home{max-width:none;padding:3px 0 20px}
.travel-head{margin-bottom:28px;align-items:center}.travel-head h1{font-size:31px;margin:0 0 12px;font-weight:750;letter-spacing:-.03em}.travel-head p{font-size:12px}.travel-head .editorial-button{font-size:12px;flex-shrink:0}
.home-editorial{display:grid;grid-template-columns:1.15fr 1fr;background:var(--tt-story);border-radius:3px;overflow:hidden;margin:30px 0 38px;min-height:330px}
.home-editorial-photo{position:relative;min-height:330px}.home-editorial-photo img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.home-editorial-photo>span{position:absolute;bottom:20px;left:22px;background:rgb(16 31 58 / .7);color:#FFF;border-radius:4px;padding:7px 10px;font-size:11px}
.home-editorial-copy{padding:35px 40px;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;color:#FFF}.home-editorial-copy h2{font-size:31px;line-height:1.65;letter-spacing:-.03em;color:#FFF;margin:0 0 14px}.home-editorial-copy p{font-size:12px;line-height:1.95;color:#D9E1EE;margin:0 0 22px;max-width:34em}.home-editorial-copy>small{font-size:9px;color:#CFD9E7;margin-top:20px}
.local-drafts{margin:36px 0 42px}.local-drafts .travel-section-head h2{font-size:21px}.local-drafts .travel-section-head p{font-size:11px;color:var(--tt-text-secondary);margin:8px 0 0}.local-draft-list{border-top:1px solid var(--tt-border)}.local-draft-list>a{display:flex;align-items:center;gap:18px;padding:17px 0;border-bottom:1px solid var(--tt-border);color:var(--tt-ink)}.draft-cover{width:72px;height:66px;background:var(--tt-primary-soft);border-radius:5px;display:grid;place-items:center;overflow:hidden;flex-shrink:0}.draft-cover img{width:100%;height:100%;object-fit:cover}.local-draft-list strong{display:block;font-size:14px;font-weight:650}.local-draft-list small{display:block;margin-top:7px;font-size:11px;color:var(--tt-text-secondary)}.draft-open{display:flex;align-items:center;gap:12px;margin-left:auto;font-size:12px}
.travel-trip-card{border-radius:10px;padding:20px;overflow:hidden;box-shadow:none}.trip-cover-photo{display:block;width:calc(100% + 40px);max-width:none;height:145px;object-fit:cover;margin:-20px -20px 18px}.travel-trip-icon{padding:0;background:none;font-size:21px}.travel-trip-card h3{font-size:21px;font-weight:650;letter-spacing:-.02em}
.travel-section-head h2{font-size:21px;font-weight:700}.travel-filters{background:none;padding:0;gap:8px}.travel-filters button{border-radius:5px;font-size:12px}.travel-filters button[aria-pressed=true]{background:var(--tt-primary);color:var(--tt-on-primary);box-shadow:none}
.next-trip{border-radius:10px;background:var(--tt-surface);padding:30px;box-shadow:none}.next-trip-main h2{font-size:30px;font-weight:700}.next-trip-main>.travel-eyebrow{display:inline-block;font-size:11px;letter-spacing:0;color:var(--tt-accent-ink);padding:5px 8px;background:var(--tt-accent-light);border-radius:4px}
/* 行程封面：整卡背景图 + 暗色渐变浮层，无可用图片时保持原文字版式 */
.next-trip{position:relative;overflow:hidden}
.next-trip-cover{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.next-trip-shade{position:absolute;inset:0;background:linear-gradient(100deg,rgba(13,25,48,.94) 0%,rgba(13,25,48,.84) 45%,rgba(13,25,48,.5) 100%)}
.next-trip-main,.next-trip-note{position:relative;z-index:1}
.next-trip-credit{position:absolute;right:16px;bottom:14px;z-index:2;font-size:10px;color:rgba(255,255,255,.72);text-decoration:none}.next-trip-credit:hover{color:#fff}
.next-trip.cover-pending::after{content:'';position:absolute;inset:0;background:linear-gradient(100deg,transparent 30%,rgba(255,255,255,.35) 50%,transparent 70%);animation:next-trip-sweep 1.4s ease infinite;pointer-events:none}
@keyframes next-trip-sweep{from{transform:translateX(-100%)}to{transform:translateX(100%)}}
.next-trip.has-cover{min-height:320px;color:#fff}
.next-trip.has-cover .next-trip-main h2{color:#fff}
.next-trip.has-cover .next-trip-main>p{color:rgba(255,255,255,.85)}
.next-trip.has-cover .next-trip-note{border-left-color:rgba(255,255,255,.3);background:rgba(13,25,48,.32);border-radius:8px;padding:14px 18px}
.next-trip.has-cover .next-trip-note strong{color:#fff}
.next-trip.has-cover .next-trip-note p{color:rgba(255,255,255,.8)}
.next-trip.has-cover .next-trip-symbol{color:#e8c877}
.next-trip.has-cover .el-button{background:transparent;border-color:rgba(255,255,255,.62);color:#fff}
.next-trip.has-cover .el-button:hover{background:rgba(255,255,255,.16);border-color:#fff;color:#fff}
.next-trip.has-cover .el-button--primary{background:var(--tt-accent);border-color:var(--tt-accent);color:#16284b}
.next-trip.has-cover .el-button--primary:hover{background:#d8a94c;border-color:#d8a94c;color:#16284b}
@media(max-width:600px){.next-trip-shade{background:linear-gradient(180deg,rgba(13,25,48,.88) 0%,rgba(13,25,48,.6) 55%,rgba(13,25,48,.45) 100%)}}
@media(prefers-reduced-motion:reduce){.next-trip.cover-pending::after{animation:none}}
.travel-action-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0;border-top:1px solid var(--tt-border);border-bottom:1px solid var(--tt-border)}.travel-action{border:0;border-radius:0;background:none;padding:24px 18px 24px 0;gap:10px}.travel-action>.el-icon{font-size:22px;color:var(--tt-text-secondary)}.travel-action strong{font-size:14px;font-weight:650}.travel-action span{font-size:11px}
.travel-guest{background:var(--tt-accent-light);border-radius:10px;padding:27px}.travel-guest h2{font-size:20px;color:var(--tt-ink)}.travel-guest p{font-size:12px}
@media(max-width:1000px){.home-editorial-copy{padding:30px}.home-editorial-copy h2{font-size:28px}.travel-head{align-items:flex-start}}
@media(max-width:760px){.travel-head h1{font-size:26px}.travel-head p{font-size:12px}.travel-head{gap:18px}.home-editorial{grid-template-columns:1fr;margin-top:25px}.home-editorial-photo{min-height:230px}.home-editorial-copy{padding:26px}.home-editorial-copy h2{font-size:28px}.home-editorial-copy p{font-size:12px}.draft-cover{width:58px;height:62px}.local-draft-list>a{gap:12px}.local-draft-list strong{font-size:13px}.local-draft-list small{font-size:10px}.draft-open{font-size:0;gap:0}.draft-open svg{width:18px}.local-drafts .travel-section-head{gap:12px}.local-drafts .travel-section-head h2{font-size:20px}.travel-action-grid{grid-template-columns:1fr 1fr}.travel-action{padding:20px 12px 20px 0}.travel-action span{font-size:11px}.travel-filters button{font-size:11px;padding:8px 10px}.next-trip{padding:24px}.next-trip-main h2{font-size:27px}}
</style>

<!-- 全局样式：ElMessage 挂载在 body 上，需要非 scoped 样式 -->
<style>
.add-success-msg {
  background: var(--tt-success) !important;
  color: #fff !important;
  border: none !important;
  border-radius: var(--tt-radius-sm) !important;
  padding: 10px 18px !important;
  font-size: 14px !important;
  font-weight: 600 !important;
  box-shadow: var(--tt-shadow-lg) !important;
  top: 24px !important;
}
.add-success-msg .el-message__content {
  color: #fff !important;
}
</style>

<script setup lang="ts">
import { t, locale, formatDate, registerMessages } from '@/i18n'
function formatRange(start: number, end: number): string {
  const value = originalFormatRange(start, end)
  return value === '全天' ? t('全天', 'All day') : value
}
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import TripDaySummary from '@/components/trip/TripDaySummary.vue'
import ProposalInfoEditor from '@/components/trip/ProposalInfoEditor.vue'
import { canEditProposalInfo } from '@/travel/proposalInfo'
import { useGroupStore, type ItineraryCategory, type TravelProposal } from '@/stores/group'
import {
  WEEKDAYS,
  formatRange as originalFormatRange,
  mergeRanges,
  freeRangesOfDay,
  getCalendarDays,
  type CalendarDay,
  type TimeRange,
} from '@/constants'

const route = useRoute()
const group = useGroupStore()
const auth = useAuthStore()
const groupId = Number(route.params.id)

// 规划入口已收敛到「旅程规划工作台」（见 openWorkbench）
const loading = ref(false)
const matching = ref(false)
const result = ref<any>(null)

// 当前群组信息（含邀请码）
const info = computed(() => group.myGroups.find((g) => g.id === groupId))
const editingProposalId = ref<number | null>(null), proposalEditOpen = ref(false)
const editingProposal = computed(() => group.proposals.find(p => p.id === editingProposalId.value) || null)
function canEditProposal(p: TravelProposal) { return canEditProposalInfo(auth.uid, p, info.value) }
function openProposalEditor(p: TravelProposal) { editingProposalId.value = p.id; proposalEditOpen.value = true }
function onProposalEdited(p: TravelProposal) {
  if (dayDialogProposal.value?.id === p.id) dayDialogProposal.value.destination = p.destination
  if (memoryProposal.value?.id === p.id) memoryProposal.value.destination = p.destination
}


async function copyInviteCode() {
  if (!info.value?.invite_code) return
  try {
    await navigator.clipboard.writeText(info.value.invite_code)
    ElMessage.success(t(`邀请码 ${info.value.invite_code} 已复制，发给同伴吧`, `Invitation code ${info.value.invite_code} copied. Share it with companions.`))
  } catch {
    ElMessage.info(t(`邀请码：${info.value.invite_code}`, `Invitation code: ${info.value.invite_code}`))
  }
}

// 月历导航
const now = new Date()
const viewYear = ref(now.getFullYear())
const viewMonth = ref(now.getMonth() + 1)
const calendarDays = computed(() => getCalendarDays(viewYear.value, viewMonth.value))

function prevMonth() {
  if (viewMonth.value === 1) {
    viewMonth.value = 12
    viewYear.value--
  } else {
    viewMonth.value--
  }
  clearSelection()
}
function nextMonth() {
  if (viewMonth.value === 12) {
    viewMonth.value = 1
    viewYear.value++
  } else {
    viewMonth.value++
  }
  clearSelection()
}
function goToday() {
  viewYear.value = now.getFullYear()
  viewMonth.value = now.getMonth() + 1
  clearSelection()
}

/**
 * 成员筛选：空数组 = 查看全员；选中若干人时，日历只统计这些人的忙碌，
 * 绿色「全天空闲」即所选成员在该天都空闲（他们的共同交集）。
 */
const selectedUids = ref<string[]>([])

/** 按选中成员过滤后的忙碌数据；未选择时返回原始数据 */
const filteredBusyByDay = computed<Record<string, any[]> | null>(() => {
  const raw = result.value?.busyByDay
  if (!raw) return null
  if (!selectedUids.value.length) return raw as Record<string, any[]>
  const picked = new Set(selectedUids.value)
  const out: Record<string, any[]> = {}
  for (const [date, entries] of Object.entries(raw as Record<string, any[]>)) {
    const kept = entries.filter((e: any) => picked.has(e.uid))
    if (kept.length) out[date] = kept
  }
  return out
})

/**
 * 忙碌格对应的旅程名。
 * 只暴露本群的提案；他群旅程不泄露目的地，统一显示为「其它安排」。
 */
function tripNameFor(e: any): string {
  if (e.sourceType !== 'trip' || !e.sourceId) return ''
  const p = group.proposals.find((x) => x.id === e.sourceId)
  return p ? p.destination : t('其它安排', 'Other commitments')
}

/** 某天的忙碌条目（已按所选成员过滤） */
function busyEntriesForDay(day: CalendarDay): any[] {
  return (filteredBusyByDay.value?.[day.dateString] || []) as any[]
}

/** 某天所有人忙碌区间的并集（重叠/相接的已合并） */
function busyRangesForDay(day: CalendarDay): TimeRange[] {
  return mergeRanges(busyEntriesForDay(day).map((e) => ({ start: e.start, end: e.end })))
}

/** 某天的共同空闲：一天 24 小时减去所有人忙碌的并集，精确到分钟 */
function freeRangesForDay(day: CalendarDay): TimeRange[] {
  return freeRangesOfDay(busyEntriesForDay(day).map((e) => ({ start: e.start, end: e.end })))
}

// 某天是否有旅行提案覆盖
function tripForDay(day: CalendarDay) {
  const dateStr = day.dateString
  return group.proposals.find((p) => {
    return dateStr >= p.start_date && dateStr <= p.end_date
  })
}

// 某天是否有旅行提案
function hasTripOnDay(day: CalendarDay): boolean {
  return !!tripForDay(day)
}

/** 该天是否全天空闲（绿色背景条件） */
function isAllFree(day: CalendarDay): boolean {
  return busyRangesForDay(day).length === 0
}

/** 一天的忙碌块：合并后的区间 + 该区间内忙碌的人 */
interface BusyBlock {
  text: string
  start: number
  end: number
  users: { uid: string; nickname: string; tripName: string }[]
}

/**
 * 忙碌块列表。
 * 人数按「与该块有交集」统计——用全天总人数会让每块都显示同一个数字，
 * 点开却发现只有一两个人，看起来就像「显示和实际对不上」。
 */
function busyBlocks(day: CalendarDay): BusyBlock[] {
  const entries = busyEntriesForDay(day)
  return mergeRanges(entries.map((e) => ({ start: e.start, end: e.end }))).map((r) => {
    const seen = new Set<string>()
    const users: { uid: string; nickname: string; tripName: string }[] = []
    for (const e of entries) {
      if (e.start < r.end && e.end > r.start && !seen.has(e.uid)) {
        seen.add(e.uid)
        users.push({ uid: e.uid, nickname: e.nickname || t('旅人', 'Traveller'), tripName: tripNameFor(e) })
      }
    }
    return { text: formatRange(r.start, r.end), start: r.start, end: r.end, users }
  })
}

// 点击忙碌格子 → 弹出层
const popoverVisible = ref(false)
const popoverTitle = ref('')
const popoverUsers = ref<{ uid: string; nickname: string; tripName: string }[]>([])

function openBusyPopover(day: CalendarDay, block: BusyBlock) {
  if (!block.users.length) return
  popoverTitle.value = t(`${day.dateString} ${block.text} 忙碌中`, `${day.dateString} ${block.text} · busy`)
  popoverUsers.value = block.users
  popoverVisible.value = true
}

onMounted(async () => {
  loading.value = true
  try {
    if (!group.myGroups.length) await group.loadMyGroups().catch(() => undefined)
    await group.loadMembers(groupId).catch(() => undefined)
    await group.loadProposals(groupId).catch(() => undefined)
  } finally {
    loading.value = false
  }
  await runMatch()
  await group.loadProposals(groupId).catch(() => undefined)
})

/** 匹配失败的错误文案；为空表示正常。用于空状态区分「没数据」和「加载失败」 */
const matchError = ref('')

function matchErrMsg(e: any): string {
  const msg = String(e?.message || '')
  if (/超时|timeout/i.test(msg)) return t('连接超时：服务暂时不可用，请稍后重试', 'Connection timed out. Please try again later.')
  if (/failed to fetch|network/i.test(msg)) return t('网络连接失败，请检查网络后重试', 'Connection failed. Check your network and try again.')
  return msg || t('匹配失败', 'Could not match availability')
}

async function runMatch() {
  matching.value = true
  matchError.value = ''
  result.value = null
  try {
    // 成员列表都没拿到（多半是数据库不可达）时，不要伪装成「全员空闲」
    if (!group.members.length) {
      matchError.value = t('成员数据加载失败，无法计算忙碌时段', 'Could not load members to calculate availability')
      return
    }
    result.value = await group.match(groupId)
  } catch (e: any) {
    matchError.value = matchErrMsg(e)
    ElMessage.error(matchError.value)
  } finally {
    matching.value = false
  }
}

// ---- 旅行提案 ----
const proposalDialogVisible = ref(false)
const proposalForm = ref({
  destination: '',
  startDate: '',
  endDate: '',
  estimatedCost: 0,
  note: '',
})
const submitting = ref(false)

// 成员昵称映射
const uidToNick = computed(() =>
  Object.fromEntries(group.members.map((m) => [m.uid, m.nickname || t('旅人', 'Traveller')]))
)

function openProposalDialog() {
  proposalForm.value = {
    destination: '',
    startDate: '',
    endDate: '',
    estimatedCost: 0,
    note: '',
  }
  proposalDialogVisible.value = true
}

function openProposalDialogFromDrag() {
  if (!selectedRange.value) return
  proposalForm.value = {
    destination: '',
    startDate: selectedRange.value.start,
    endDate: selectedRange.value.end,
    estimatedCost: 0,
    note: '',
  }
  proposalDialogVisible.value = true
}

async function submitProposal() {
  const f = proposalForm.value
  if (!f.destination.trim()) {
    ElMessage.warning(t('请填写旅行地点', 'Enter a destination'))
    return
  }
  if (!f.startDate || !f.endDate) {
    ElMessage.warning(t('请选择旅行日期', 'Select your travel dates'))
    return
  }
  if (f.endDate < f.startDate) {
    ElMessage.warning(t('结束日期不能早于开始日期', 'The end date must be on or after the start date'))
    return
  }
  submitting.value = true
  try {
    await group.createProposal({
      groupId,
      destination: f.destination,
      startDate: f.startDate,
      endDate: f.endDate,
      estimatedCost: Number(f.estimatedCost) || 0,
      note: f.note,
    })
    ElMessage.success(t('旅行提案已发布，等待同伴响应', 'Proposal published. Waiting for companions to respond.'))
    proposalDialogVisible.value = false
  } catch (e: any) {
    ElMessage.error(e?.message ? t(e.message) : t('发布失败', 'Could not publish'))
  } finally {
    submitting.value = false
  }
}

// 某提案的响应列表
function responsesFor(proposalId: number) {
  return group.responses.filter((r) => r.proposal_id === proposalId)
}
function acceptedList(proposalId: number) {
  return responsesFor(proposalId).filter((r) => r.response === 'accepted')
}
function rejectedList(proposalId: number) {
  return responsesFor(proposalId).filter((r) => r.response === 'rejected')
}
// 当前用户对该提案的响应
function myResponse(proposalId: number): 'accepted' | 'rejected' | null {
  const r = group.responses.find(
    (x) => x.proposal_id === proposalId && x.user_id === auth.uid
  )
  return r ? r.response : null
}
// 是否是当前用户发起的
function isMine(p: { proposer_id: string }) {
  return p.proposer_id === auth.uid
}
// 待响应人数（排除发起人自己）
function pendingCount(p: { proposer_id: string; id: number }): number {
  return Math.max(0, group.members.length - 1 - responsesFor(p.id).length)
}
// 是否已确认成团（提案人点击「确认成团」后 status 变为 confirmed）
function isConfirmed(p: { status: string }): boolean {
  return p.status === 'confirmed'
}
// 某天的旅行提案状态：pending（黄色）/ confirmed（浅紫色）
function tripStatusForDay(day: CalendarDay): string {
  const p = tripForDay(day)
  return p ? p.status : ''
}

// 我已确认参加的旅行提案（包括我发起的 + 我已接受的）
const myConfirmedTrips = computed(() =>
  group.proposals.filter((p) => isMine(p) || myResponse(p.id) === 'accepted')
)

// 某提案的参与者（发起人 + 已接受者）
function tripParticipants(p: { proposer_id: string; id: number }) {
  const proposer = { uid: p.proposer_id, nickname: uidToNick.value[p.proposer_id] || t('旅人', 'Traveller') }
  const accepters = acceptedList(p.id).map((r) => ({
    uid: r.user_id,
    nickname: uidToNick.value[r.user_id] || t('旅人', 'Traveller'),
  }))
  // 去重（发起人可能也在接受列表中）
  const seen = new Set<string>([proposer.uid])
  const list = [proposer]
  for (const a of accepters) {
    if (!seen.has(a.uid)) {
      seen.add(a.uid)
      list.push(a)
    }
  }
  return list
}

// 某提案的地点摘要：按类别统计，返回前 N 条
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

// 某提案的行程总数
function tripItemCount(proposalId: number) {
  return group.itinerary.filter((i) => i.proposal_id === proposalId).length
}

async function handleRespond(proposalId: number, response: 'accepted' | 'rejected') {
  try {
    await group.respondProposal(proposalId, response)
    ElMessage.success(response === 'accepted' ? t('已接受邀请', 'Invitation accepted') : t('已拒绝邀请', 'Invitation declined'))
  } catch (e: any) {
    ElMessage.error(e?.message ? t(e.message) : t('操作失败', 'Action could not be completed'))
  }
}

async function handleCancelProposal(proposalId: number, dest: string) {
  try {
    await ElMessageBox.confirm(
      t(`确定要取消「${dest}」的旅行提案吗？`, `Cancel the proposal for ${dest}?`),
      t('取消提案', 'Cancel proposal'),
      { type: 'warning', confirmButtonText: t('取消提案', 'Cancel proposal'), cancelButtonText: t('再想想', 'Go back') }
    )
    await group.cancelProposal(proposalId)
    ElMessage.success(t('提案已取消', 'Proposal cancelled'))
  } catch (e: any) {
    if (e !== 'cancel') ElMessage.error(e?.message ? t(e.message) : t('取消失败', 'Could not cancel'))
  }
}

// 确认成团：提案人将提案状态从 pending 改为 confirmed
async function handleConfirmProposal(proposalId: number, dest: string) {
  try {
    await ElMessageBox.confirm(
      t(`确定将「${dest}」确认为成团旅行吗？确认后时间将锁定，日历显示为浅紫色。`, `Confirm the group trip to ${dest}? The dates will be reserved and shown in purple.`),
      t('确认成团', 'Confirm group trip'),
      { type: 'success', confirmButtonText: t('确认成团', 'Confirm group trip'), cancelButtonText: t('再想想', 'Go back') }
    )
    await group.confirmProposal(proposalId)
    ElMessage.success(t('已确认成团！旅行时间已锁定', 'Group trip confirmed. Travel dates are reserved.'))
    // 成团后直接进入旅程规划工作台
    openWorkbench(proposalId)
  } catch (e: any) {
    if (e !== 'cancel') ElMessage.error(e?.message ? t(e.message) : t('操作失败', 'Action could not be completed'))
  }
}

function fmtDateShort(s: string): string {
  if (!s) return ''
  return formatDate(new Date(String(s).slice(0, 10) + 'T12:00:00'), { year: 'numeric', month: 'short', day: 'numeric' })
}
function fmtCost(n: number): string {
  return Number(n || 0).toLocaleString(locale.value, { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}

// ---- 每日行程（弹窗模式）----
const ITINERARY_CATEGORIES: { key: ItineraryCategory; label: string; icon: string; color: string }[] = [
  { key: 'attraction', label: '景点', icon: '🏛️', color: '#4f7cff' },
  { key: 'food', label: '美食', icon: '🍽️', color: '#e67e22' },
  { key: 'accommodation', label: '住宿', icon: '🏨', color: '#9b59b6' },
  { key: 'transport', label: '交通', icon: '🚆', color: '#1abc9c' },
  { key: 'note', label: '备注', icon: '📝', color: '#6a6a6a' },
]
/** 回忆录弹窗中的提案信息（含共享图片链接） */
type MemoryProposal = {
  id: number
  destination: string
  start_date: string
  end_date: string
  share_link?: string
}

// 回忆录主弹窗（共享图片链接）
const memoryDialogVisible = ref(false)
const memoryProposal = ref<MemoryProposal | null>(null)
// 共享图片链接编辑
const shareLinkEditing = ref(false)
const shareLinkInput = ref('')
// 子弹窗
const dayDialogVisible = ref(false)
const dayDialogTitle = ref('')
const dayDialogDate = ref('')
const dayDialogProposal = ref<MemoryProposal | null>(null)
const daySummaryItems = computed(() => group.itinerary.filter(item => item.proposal_id === dayDialogProposal.value?.id && item.itinerary_date === dayDialogDate.value))
// 输入框内容

/** 打开「回忆录」弹窗：查看 / 维护该次旅行的共享图片链接 */
function openMemoryDialog(p: MemoryProposal) {
  memoryProposal.value = p
  shareLinkEditing.value = false
  shareLinkInput.value = p.share_link || ''
  memoryDialogVisible.value = true
}

/** 链接是否直接指向一张图片（是则展示预览缩略图） */
function isImageLink(url: string): boolean {
  return /\.(png|jpe?g|gif|webp|avif|bmp|svg)(\?.*)?$/i.test(url || '')
}

// 共享图片链接：保存
async function saveShareLink() {
  const p = memoryProposal.value
  if (!p) return
  const url = shareLinkInput.value.trim()
  if (url && !/^https?:\/\//i.test(url)) {
    ElMessage.warning(t('链接需以 http:// 或 https:// 开头', 'The link must start with http:// or https://'))
    return
  }
  try {
    await group.updateShareLink(p.id, url)
    p.share_link = url
    shareLinkEditing.value = false
    ElMessage.success(url ? t('共享图片链接已保存', 'Shared photo link saved') : t('共享图片链接已清除', 'Shared photo link removed'))
  } catch {
    ElMessage.error(t('保存失败，请稍后重试', 'Could not save. Please try again.'))
  }
}

/** 共享图片链接：清除 */
async function clearShareLink() {
  try {
    await ElMessageBox.confirm(t('确定清除这条共享图片链接吗？', 'Remove this shared photo link?'), t('清除链接', 'Remove link'), {
      type: 'warning',
      confirmButtonText: t('清除', 'Clear'),
      cancelButtonText: t('取消', 'Cancel'),
    })
  } catch {
    return
  }
  shareLinkInput.value = ''
  await saveShareLink()
}

// 链接显示文本（截断过长 URL）
function shareLinkLabel(url: string): string {
  if (url.length <= 48) return url
  return url.slice(0, 45) + '…'
}
/**
 * 从日历格子点击已锁定的旅行日期：
 * 直接打开「当天行程详情」，并带上所属大行程的信息与关联链接
 */
function openDayDialogFromCalendar(day: CalendarDay) {
  const p = tripForDay(day)
  if (!p) return
  const dates = proposalDates(p)
  const di = dates.indexOf(day.dateString)
  dayDialogProposal.value = {
    id: p.id,
    destination: p.destination,
    start_date: p.start_date,
    end_date: p.end_date,
    share_link: p.share_link,
  }
  dayDialogDate.value = day.dateString
  dayDialogTitle.value = fmtDateLabel(day.dateString, di >= 0 ? di : 0)
  dayDialogVisible.value = true
}

/** 进入「旅程规划工作台」（统一入口；收敛原 day-dialog / 规划器） */
const router = useRouter()
function openWorkbench(proposalId: number) {
  router.push(`/group/${groupId}/trip/${proposalId}`)
}

// 生成提案的日期列表
function proposalDates(p: { start_date: string; end_date: string }): string[] {
  const dates: string[] = []
  const start = new Date(p.start_date)
  const end = new Date(p.end_date)
  // 用本地时区格式化：toISOString() 按 UTC 输出，东八区以外会把日期整体偏移一天
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    dates.push(`${d.getFullYear()}-${m}-${day}`)
  }
  return dates
}
function fmtDateLabel(dateStr: string, idx: number): string {
  return `Day ${idx + 1} · ${formatDate(new Date(dateStr + 'T12:00:00'), { month: 'numeric', day: 'numeric', weekday: 'short' })}`
}
// 某天某类别的条目
function itemsForDay(proposalId: number, date: string, category: ItineraryCategory) {
  return group.itinerary.filter(
    (i) => i.proposal_id === proposalId && i.itinerary_date === date && i.category === category
  )
}
// ---- 日历拖拽选择日期范围 ----
const isDragging = ref(false)
const dragStartIdx = ref<number | null>(null)
const dragEndIdx = ref<number | null>(null)
// 选中的日期字符串集合（用于高亮）
const selectedDates = ref<Set<string>>(new Set())
// 选中的起止日期（字符串）
const selectedRange = ref<{ start: string; end: string } | null>(null)

function onDragStart(day: CalendarDay, idx: number) {
  // 只允许当前月份的日期开始拖拽
  if (!day.isCurrentMonth) return
  isDragging.value = true
  dragStartIdx.value = idx
  dragEndIdx.value = idx
  updateSelection()
}
function onDragEnter(day: CalendarDay, idx: number) {
  if (!isDragging.value || dragStartIdx.value === null) return
  // 拖到非当前月日期也允许，但不纳入选择
  dragEndIdx.value = idx
  updateSelection()
}
function onDragEnd() {
  if (!isDragging.value) return
  isDragging.value = false
  // 不自动弹出提案弹窗，让用户通过提示条按钮自行发起
}
function clearSelection() {
  selectedDates.value = new Set()
  selectedRange.value = null
  dragStartIdx.value = null
  dragEndIdx.value = null
}
function updateSelection() {
  if (dragStartIdx.value === null || dragEndIdx.value === null) return
  const start = Math.min(dragStartIdx.value, dragEndIdx.value)
  const end = Math.max(dragStartIdx.value, dragEndIdx.value)
  const dates: string[] = []
  for (let i = start; i <= end; i++) {
    const d = calendarDays.value[i]
    if (d && d.isCurrentMonth) {
      dates.push(d.dateString)
    }
  }
  selectedDates.value = new Set(dates)
  if (dates.length) {
    selectedRange.value = { start: dates[0], end: dates[dates.length - 1] }
  } else {
    selectedRange.value = null
  }
}
function isDaySelected(day: CalendarDay): boolean {
  return selectedDates.value.has(day.dateString)
}
// 格式化选中范围用于提示
const selectedRangeText = computed(() => {
  if (!selectedRange.value) return ''
  const s = selectedRange.value
  if (s.start === s.end) return s.start
  return `${s.start} ~ ${s.end}`
})

// ---- 触摸设备支持 ----
function onTouchStart(day: CalendarDay, idx: number) {
  if (!day.isCurrentMonth) return
  isDragging.value = true
  dragStartIdx.value = idx
  dragEndIdx.value = idx
  updateSelection()
}
function onTouchMove(e: TouchEvent) {
  if (!isDragging.value) return
  const touch = e.touches[0]
  if (!touch) return
  const el = document.elementFromPoint(touch.clientX, touch.clientY)
  const cell = el?.closest('.day-cell')
  if (cell) {
    const idx = Number((cell as HTMLElement).dataset.idx)
    if (!Number.isNaN(idx)) {
      dragEndIdx.value = idx
      updateSelection()
    }
  }
}
function onTouchEnd() {
  onDragEnd()
}

// Keep stable source labels; translate them when rendered.
registerMessages({
  "景点": "Attractions",
  "美食": "Food",
  "住宿": "Accommodation",
  "交通": "Transport",
  "备注": "Notes",
  "周日": "Sun",
  "周一": "Mon",
  "周二": "Tue",
  "周三": "Wed",
  "周四": "Thu",
  "周五": "Fri",
  "周六": "Sat"
})
</script>

<template>
  <div>
    <div class="page-head">
      <h2>{{ (group.myGroups.find((g) => g.id === groupId) || {}).group_name || t('群组', 'Group') }}</h2>
      <p>{{ t('成员', 'Members') }} {{ group.members.length }} {{ t('人 · 已自动匹配全员共同空闲，可点刷新更新', 'members · shared availability calculated; refresh to update') }}</p>
    </div>

    <div class="tt-card" style="margin-bottom: 22px">
      <h3 style="margin-top: 0; font-size: 18px; font-weight: 700">{{ t('成员', 'Members') }}</h3>
      <el-empty v-if="!group.members.length" :description="t('暂无成员', 'No members yet')" />
      <div v-else class="tt-grid">
        <div v-for="m in group.members" :key="m.uid" class="tt-card" style="padding: 16px">
          <strong style="font-size: 15px">{{ m.nickname || t('旅人', 'Traveller') }}</strong>
        </div>
      </div>
    </div>

    <!-- 邀请码分享卡片 -->
    <div v-if="info?.invite_code" class="tt-card invite-card">
      <div class="invite-left">
        <h3 style="margin: 0 0 4px; font-size: 18px; font-weight: 700">{{ t('邀请同伴', 'Invite companions') }}</h3>
        <p style="margin: 0; color: var(--tt-muted); font-size: 13px"> {{ t('把 6 位邀请码发给同伴，在「加入群组」页输入即可加入本群', 'Share this six-character code for companions to enter on the Join Group page.') }} </p>
      </div>
      <div class="invite-right">
        <span class="invite-code">{{ info.invite_code }}</span>
        <el-button type="primary" size="small" @click="copyInviteCode">{{ t('复制邀请码', 'Copy invitation code') }}</el-button>
      </div>
    </div>

    <!-- 旅行提案区块 -->
    <div class="tt-card" style="margin-bottom: 22px">
      <div style="display: flex; justify-content: space-between; align-items: center">
        <h3 style="margin: 0; font-size: 18px; font-weight: 700">{{ t('旅行提案', 'Travel proposals') }}</h3>
        <el-button type="primary" @click="openProposalDialog">{{ t('+ 发起旅行', '+ Propose a trip') }}</el-button>
      </div>
      <p style="margin: 8px 0 0; color: var(--tt-muted); font-size: 13px"> {{ t('在大家共同空闲的时间一起去旅行，发起后等待同伴上线响应', 'Propose a trip during shared free time, then invite your companions to respond.') }} </p>

      <el-empty
        v-if="!group.proposals.length"
        :description="t('还没有旅行提案，发起一个吧', 'No proposals yet. Start one.')"
        style="padding: 24px 0"
      />
      <div v-else class="proposal-list">
        <div
          v-for="p in group.proposals"
          :key="p.id"
          class="proposal-card"
          :class="{ 'is-mine': isMine(p) }"
        >
          <div class="proposal-head">
            <div class="proposal-dest">
              <span class="dest-pin">📍</span>
              <strong>{{ p.destination }}</strong>
              <span v-if="isConfirmed(p)" class="badge-confirmed">{{ t('已成团', 'Group confirmed') }}</span>
            </div>
            <div v-if="isMine(p) || canEditProposal(p)" style="display: flex; gap: 8px; flex-wrap: wrap">
              <el-button v-if="canEditProposal(p)" size="small" plain @click="openProposalEditor(p)">{{ t('修改信息', 'Edit information') }}</el-button>
              <el-button
                v-if="isMine(p) && !isConfirmed(p) && acceptedList(p.id).length > 0"
                type="success"
                size="small"
                @click="handleConfirmProposal(p.id, p.destination)"
              >{{ t('确认成团', 'Confirm group trip') }}</el-button>
              <el-button
                type="info"
                size="small"
                plain
                v-if="isMine(p)"
                @click="handleCancelProposal(p.id, p.destination)"
              >{{ t('取消', 'Cancel') }}</el-button>
            </div>
          </div>
          <div class="proposal-meta">
            <span>📅 {{ fmtDateShort(p.start_date) }} ~ {{ fmtDateShort(p.end_date) }}</span>
            <span>{{ t('💰 预期 ¥', '💰 Estimate ¥') }}{{ fmtCost(p.estimated_cost) }} {{ t('/ 人', '/ person') }}</span>
          </div>
          <p v-if="p.note" class="proposal-note">{{ p.note }}</p>
          <div class="proposal-footer">
            <div class="proposal-by">
              <div class="busy-avatar">{{ (uidToNick[p.proposer_id] || t('旅人', 'Traveller'))[0] }}</div>
              <span>{{ isMine(p) ? t('我发起的', 'Proposed by me') : t(`${uidToNick[p.proposer_id] || '旅人'} 发起`, `Proposed by ${uidToNick[p.proposer_id] || 'Traveller'}`) }}</span>
            </div>
            <div class="proposal-stats">
              <span class="stat-accept">✓ {{ acceptedList(p.id).length }} {{ t('人接受', 'accepted') }}</span>
              <span class="stat-reject">✕ {{ rejectedList(p.id).length }} {{ t('人拒绝', 'declined') }}</span>
              <span class="stat-pending">{{ pendingCount(p) }} {{ t('人待响应', 'awaiting a response') }}</span>
            </div>
          </div>

          <!-- 接受者头像列表 -->
          <div v-if="acceptedList(p.id).length" class="resp-avatars">
            <span
              v-for="r in acceptedList(p.id)"
              :key="r.user_id"
              class="resp-avatar accept"
              :title="uidToNick[r.user_id] || t('旅人', 'Traveller')"
            >{{ (uidToNick[r.user_id] || t('旅人', 'Traveller'))[0] }}</span>
          </div>

          <!-- 操作按钮：非发起人显示 -->
          <div v-if="!isMine(p)" class="proposal-actions">
            <el-button
              :type="myResponse(p.id) === 'accepted' ? 'success' : 'primary'"
              size="small"
              :plain="myResponse(p.id) !== 'accepted'"
              @click="handleRespond(p.id, 'accepted')"
            >{{ myResponse(p.id) === 'accepted' ? t('已接受', 'Accepted') : t('接受', 'Accept') }}</el-button>
            <el-button
              :type="myResponse(p.id) === 'rejected' ? 'danger' : 'info'"
              size="small"
              :plain="myResponse(p.id) !== 'rejected'"
              @click="handleRespond(p.id, 'rejected')"
            >{{ myResponse(p.id) === 'rejected' ? t('已拒绝', 'Declined') : t('拒绝', 'Decline') }}</el-button>
          </div>

          <!-- 旅程规划：工作台（统一入口）+ 回忆录弹窗 -->
          <div class="itinerary-section">
            <el-button
              type="primary"
              size="small"
              @click="openWorkbench(p.id)"
            >{{ t('🧭 旅程规划工作台', '🧭 Trip workspace') }}</el-button>
            <el-button
              size="small"
              plain
              @click="openMemoryDialog(p)"
            >{{ t('📷 回忆录 (', '📷 Memories (') }}{{ p.share_link ? 1 : 0 }})</el-button>
          </div>
        </div>
      </div>
    </div>

    <div class="tt-card group-calendar-card">
      <div style="display: flex; justify-content: space-between; align-items: center">
        <h3 style="margin: 0; font-size: 18px; font-weight: 700">{{ t('群组忙碌时段', 'Group availability') }}</h3>
        <el-button type="primary" :loading="matching" @click="runMatch">{{ t('↻ 刷新', '↻ Refresh') }}</el-button>
      </div>

      <div v-if="result || matching" style="margin-top: 16px">
        <!-- 图例 -->
        <div class="legend">
          <span class="legend-dot legend-free"></span> {{ t('全天空闲（无人忙碌）', 'No commitments recorded all day') }} <span class="legend-dot legend-busy"></span> {{ t('有人忙碌（点击红色块查看是谁）', 'Someone is busy (select a red block for details)') }} <span class="legend-dot legend-slot-free"></span> {{ t('共同空闲（精确到分钟）', 'Shared free time (to the minute)') }} <span class="legend-dot legend-select"></span> {{ t('拖拽选择（发起旅行）', 'Drag to select dates for a proposal') }} <span class="legend-dot legend-trip"></span> {{ t('旅行提案（待定）', 'Pending travel proposal') }} <span class="legend-dot legend-trip-confirmed"></span> {{ t('已成团旅行', 'Confirmed group trip') }} </div>

        <!-- 成员筛选：多选后仅统计所选成员的忙碌交集 -->
        <div v-if="group.members.length > 1" class="member-filter">
          <span class="member-filter-label">{{ t('查看成员', 'Filter members') }}</span>
          <el-select
            v-model="selectedUids"
            multiple
            collapse-tags
            clearable
            :placeholder="t('全部成员', 'All members')"
            class="member-filter-select"
          >
            <el-option
              v-for="m in group.members"
              :key="m.uid"
              :label="m.nickname || t('旅人', 'Traveller')"
              :value="m.uid"
            />
          </el-select>
          <span v-if="selectedUids.length" class="member-filter-hint"> {{ t('仅统计所选', 'Showing the selected') }} {{ selectedUids.length }} {{ t('人', 'people') }} </span>
        </div>

        <!-- 月历导航 -->
        <div class="cal-nav">
          <button class="nav-btn" @click="prevMonth">‹</button>
          <span class="nav-label">{{ formatDate(new Date(viewYear, viewMonth - 1, 15), { year: 'numeric', month: 'long' }) }}</span>
          <button class="nav-btn" @click="nextMonth">›</button>
          <button class="today-btn" @click="goToday">{{ t('今天', 'Today') }}</button>
        </div>

        <!-- 拖拽选择提示条 -->
        <div v-if="selectedRange" class="drag-hint-bar">
          <span class="drag-hint-text">{{ t('已选：', 'Selected:') }}{{ selectedRangeText }}</span>
          <div class="drag-hint-actions">
            <el-button type="primary" size="small" @click="openProposalDialogFromDrag">{{ t('发起旅行 →', 'Propose a trip →') }}</el-button>
            <button class="clear-select-mini" @click="clearSelection" :title="t('清除选择', 'Clear selection')">✕</button>
          </div>
        </div>

        <!-- 星期头 -->
        <div class="cal-grid cal-header">
          <div v-for="(d, i) in WEEKDAYS" :key="i" class="cal-cell head">{{ t(d) }}</div>
        </div>

        <!-- 日期格子 -->
        <div
          class="cal-grid cal-body"
          @mouseup="onDragEnd"
          @mouseleave="onDragEnd"
          @touchmove.prevent="onTouchMove"
          @touchend="onTouchEnd"
        >
          <div
            v-for="(day, idx) in calendarDays"
            :key="idx"
            class="cal-cell day-cell"
            :class="{
              'other-month': !day.isCurrentMonth,
              today: day.isToday,
              'is-free': isAllFree(day),
              'is-selected': isDaySelected(day),
              'has-trip-pending': hasTripOnDay(day) && tripStatusForDay(day) === 'pending',
              'has-trip-confirmed': hasTripOnDay(day) && tripStatusForDay(day) === 'confirmed',
            }"
            :data-idx="idx"
            draggable="false"
            @mousedown.prevent="onDragStart(day, idx)"
            @mouseenter="onDragEnter(day, idx)"
            @touchstart="onTouchStart(day, idx)"
          >
            <span class="day-num">{{ day.dayNum }}</span>

            <!-- 本群旅行提案（黄色/紫色）
                 注意：这里必须是独立的 v-if。之前用 v-if/v-else-if/v-else 三选一，
                 导致只要当天有提案就只画提案条，忙碌信息被彻底挡住——
                 成员在别群接受的旅程（以及本群提案本身的忙碌）会整片消失。 -->
            <div
              v-if="hasTripOnDay(day)"
              class="day-trip-overlay"
              @click.stop="openDayDialogFromCalendar(day)"
              @mousedown.stop
              @touchstart.stop
            >
              <span class="trip-icon">✈️</span>
              <span class="trip-dest-text">{{ tripForDay(day)!.destination }}</span>
            </div>

            <!-- 全天空闲：绿色底 + 绿色文字 -->
            <div v-if="isAllFree(day)" class="day-all-free">{{ t('全天空闲', 'No commitments recorded') }}</div>

            <!-- 有忙碌时段：红色块（点击查看谁忙）+ 绿色共同空闲块（精确到分钟） -->
            <div v-else class="day-activities">
              <div
                v-for="blk in busyBlocks(day).slice(0, 2)"
                :key="`busy-${blk.start}`"
                class="day-act busy-act"
                :title="t(`点击查看 ${blk.text} 忙碌人员`, `See who is busy during ${blk.text}`)"
                @click.stop="openBusyPopover(day, blk)"
                @mousedown.stop
                @touchstart.stop
              >
                <span class="day-act-range">{{ blk.text }}</span>
                <span class="day-act-name">{{ blk.users.length }} {{ t('人忙碌', 'busy') }}</span>
              </div>
              <div v-if="busyBlocks(day).length > 2" class="day-act-more">
                +{{ busyBlocks(day).length - 2 }}
              </div>
              <div
                v-for="fr in freeRangesForDay(day).slice(0, 2)"
                :key="`free-${fr.start}`"
                class="day-act free-act"
                :title="t(`全员共同空闲：${formatRange(fr.start, fr.end)}`, `Shared free time: ${formatRange(fr.start, fr.end)}`)"
              >
                <span class="day-act-range">{{ t('空闲', 'Free') }} {{ formatRange(fr.start, fr.end) }}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- 底部统计：全天无忙碌的天数 -->
        <p v-if="result" style="color: var(--tt-success); font-weight: 600; font-size: 14px; margin-top: 14px"> {{ t('共', 'Total') }} {{ calendarDays.filter(d => d.isCurrentMonth && isAllFree(d)).length }} {{ t('天', 'days') }}{{
            selectedUids.length ? t(`所选 ${selectedUids.length} 人全空闲`, `${selectedUids.length} selected members have no commitments`) : t('全员空闲', 'everyone has no recorded commitments')
          }} {{ t('· 其余日期显示的是', '· Other dates show') }}{{
            selectedUids.length ? t(`所选 ${selectedUids.length} 人`, `${selectedUids.length} selected members`) : t(`${result.memberCount} 人`, `${result.memberCount} members`)
          }}{{ t('的共同空闲时段（精确到分钟）', 'shared free time (to the minute)') }} </p>
      </div>
      <!-- 加载失败时给出原因和重试入口，而不是误导性的「无可匹配数据」 -->
      <el-empty v-else-if="!matching" :description="matchError || t('无可匹配数据', 'No availability data')">
        <el-button v-if="matchError" type="primary" @click="runMatch">{{ t('重试', 'Try again') }}</el-button>
      </el-empty>
    </div>

    <!-- 忙碌人员弹窗 -->
    <el-dialog
      v-model="popoverVisible"
      :title="popoverTitle"
      width="320px"
      :append-to-body="true"
    >
      <div v-if="popoverUsers.length" style="display: flex; flex-direction: column; gap: 10px">
        <div
          v-for="u in popoverUsers"
          :key="u.uid"
          style="display: flex; align-items: center; gap: 10px"
        >
          <div class="busy-avatar">{{ (u.nickname || t('旅人', 'Traveller'))[0] }}</div>
          <span style="font-weight: 600">{{ u.nickname || t('旅人', 'Traveller') }}</span>
          <span v-if="u.tripName" class="busy-trip-tag">✈️ {{ u.tripName }}</span>
        </div>
      </div>
      <div v-else style="color: var(--tt-muted); text-align: center; padding: 12px 0"> {{ t('暂无数据', 'No data') }} </div>
      <template #footer>
        <el-button @click="popoverVisible = false">{{ t('关闭', 'Close') }}</el-button>
      </template>
    </el-dialog>

    <!-- 发起旅行提案弹窗 -->
    <el-dialog
      v-model="proposalDialogVisible"
      :title="t('发起旅行提案', 'Propose a trip')"
      width="460px"
      :append-to-body="true"
    >
      <el-form label-position="top" style="margin-top: 4px">
        <el-form-item :label="t('旅行地点', 'Destination')" required>
          <el-input
            v-model="proposalForm.destination"
            :placeholder="t('例如：巴黎、罗马、阿姆斯特丹', 'e.g. Paris, Rome, Amsterdam')"
            maxlength="100"
            show-word-limit
          />
        </el-form-item>
        <el-form-item :label="t('旅行日期', 'Travel dates')" required>
          <div class="proposal-date-range">
            <el-date-picker
              v-model="proposalForm.startDate"
              type="date"
              :placeholder="t('出发日期', 'Departure date')"
              format="YYYY-MM-DD"
              value-format="YYYY-MM-DD"
              style="flex: 1"
            />
            <span class="date-separator">~</span>
            <el-date-picker
              v-model="proposalForm.endDate"
              type="date"
              :placeholder="t('结束日期', 'End date')"
              format="YYYY-MM-DD"
              value-format="YYYY-MM-DD"
              style="flex: 1"
            />
          </div>
        </el-form-item>
        <el-form-item :label="t('预期费用（元 / 人）', 'Estimated cost (CNY per person)')">
          <el-input-number
            v-model="proposalForm.estimatedCost"
            :min="0"
            :step="500"
            :precision="2"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item :label="t('备注（可选）', 'Notes (optional)')">
          <el-input
            v-model="proposalForm.note"
            type="textarea"
            :rows="3"
            :placeholder="t('行程亮点、交通方式、住宿偏好等', 'Highlights, transport and accommodation preferences')"
            maxlength="300"
            show-word-limit
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="proposalDialogVisible = false">{{ t('取消', 'Cancel') }}</el-button>
        <el-button type="primary" :loading="submitting" @click="submitProposal">{{ t('发布提案', 'Publish proposal') }}</el-button>
      </template>
    </el-dialog>

    <!-- 回忆录主弹窗：共享图片链接 -->
    <el-dialog
      v-model="memoryDialogVisible"
      :title="t(`回忆录 · ${memoryProposal?.destination || ''}`, `Memories · ${memoryProposal?.destination || ''}`)"
      width="520px"
      :append-to-body="true"
    >
      <div v-if="memoryProposal" class="iti-main">
        <div class="iti-meta">
          <span>📅 {{ fmtDateShort(memoryProposal.start_date) }} ~ {{ fmtDateShort(memoryProposal.end_date) }}</span>
          <span>{{ t('共', 'Total') }} {{ proposalDates(memoryProposal).length }} {{ t('天', 'days') }}</span>
        </div>

        <p class="memory-hint"> {{ t('📷 把这次旅行的共享相册 / 图片链接放在这里，群成员都能点开一起回味。', '📷 Add a shared album or photo link for your group to enjoy together.') }} </p>

        <!-- 直链图片：缩略图预览 -->
        <a
          v-if="memoryProposal.share_link && isImageLink(memoryProposal.share_link)"
          :href="memoryProposal.share_link"
          target="_blank"
          rel="noopener noreferrer"
          class="memory-preview"
          :title="memoryProposal.share_link"
        >
          <img :src="memoryProposal.share_link" :alt="t('共享图片预览', 'Shared photo preview')" />
        </a>

        <!-- 共享图片链接 -->
        <div class="iti-link">
          <template v-if="!shareLinkEditing">
            <a
              v-if="memoryProposal.share_link"
              :href="memoryProposal.share_link"
              target="_blank"
              rel="noopener noreferrer"
              class="iti-link-anchor"
              :title="memoryProposal.share_link"
            >🔗 {{ shareLinkLabel(memoryProposal.share_link) }}</a>
            <span v-else class="iti-link-empty">{{ t('🔗 暂无共享图片链接', '🔗 No shared photo link') }}</span>
            <button
              type="button"
              class="iti-link-edit"
              @click="shareLinkEditing = true; shareLinkInput = memoryProposal.share_link || ''"
            >
              {{ memoryProposal.share_link ? t('编辑', 'Edit') : t('添加链接', 'Add link') }}
            </button>
            <button
              v-if="memoryProposal.share_link"
              type="button"
              class="iti-link-edit is-danger"
              @click="clearShareLink"
            >{{ t('清除', 'Clear') }}</button>
          </template>
          <div v-else class="iti-link-edit-row">
            <input
              v-model="shareLinkInput"
              type="url"
              :placeholder="t('粘贴共享图片 / 相册链接（https://…）', 'Paste a shared photo or album link (https://…)')"
              class="iti-link-input"
              @keyup.enter="saveShareLink"
            />
            <button type="button" class="iti-link-save" @click="saveShareLink">{{ t('保存', 'Save') }}</button>
            <button type="button" class="iti-link-cancel" @click="shareLinkEditing = false">{{ t('取消', 'Cancel') }}</button>
          </div>
        </div>
      </div>
      <template #footer>
        <el-button @click="memoryDialogVisible = false">{{ t('关闭', 'Close') }}</el-button>
      </template>
    </el-dialog>

    <ProposalInfoEditor v-model="proposalEditOpen" :proposal="editingProposal" @saved="onProposalEdited" />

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
        <!-- 所属大行程：概览 + 关联链接 -->
        <div class="day-trip-bar">
          <div class="day-trip-bar-main">
            <span class="day-trip-bar-icon">✈️</span>
            <div class="day-trip-bar-text">
              <div class="day-trip-bar-dest">
                {{ dayDialogProposal.destination }}
                <span class="day-trip-bar-days">{{ t('共', 'Total') }} {{ proposalDates(dayDialogProposal).length }} {{ t('天', 'days') }}</span>
              </div>
              <div class="day-trip-bar-range">
                {{ fmtDateShort(dayDialogProposal.start_date) }} ~ {{ fmtDateShort(dayDialogProposal.end_date) }}
              </div>
            </div>
          </div>
          <div class="day-trip-bar-link">
            <a
              v-if="dayDialogProposal.share_link"
              :href="dayDialogProposal.share_link"
              target="_blank"
              rel="noopener noreferrer"
              class="day-trip-link-anchor"
              :title="dayDialogProposal.share_link"
            >🔗 {{ shareLinkLabel(dayDialogProposal.share_link) }}</a>
            <span v-else class="day-trip-link-empty">{{ t('🔗 暂无共享计划链接', '🔗 No shared plan link') }}</span>
            
          </div>
        </div>

        <TripDaySummary :items="daySummaryItems" @open="openWorkbench(dayDialogProposal.id)" />
      </div>
      <template #footer>
        <el-button type="primary" @click="dayDialogVisible = false">{{ t('完成', 'Done') }}</el-button>
      </template>
    </el-dialog>

  </div>
</template>

<style scoped>
/* 左右两栏布局 */
.group-layout {
  display: flex;
  gap: 24px;
  align-items: flex-start;
}
.trips-sidebar {
  width: 300px;
  flex-shrink: 0;
  position: sticky;
  top: 24px;
  max-height: calc(100vh - 48px);
  overflow-y: auto;
}
.sidebar-inner {
  background: var(--tt-surface);
  border-radius: var(--tt-radius-lg, 20px);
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
  transition: border-color 0.2s, box-shadow 0.2s;
}
.trip-card:hover {
  border-color: var(--tt-border);
  box-shadow: var(--tt-shadow-md);
}
.trip-card.is-confirmed {
  border-color: var(--tt-success);
  background: var(--tt-surface-soft);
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
  background: rgba(43, 182, 115, 0.12);
  border-radius: 8px;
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
  border-radius: 50%;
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
.trips-main {
  flex: 1;
  min-width: 0;
}

/* 响应式：窄屏时侧边栏移到顶部 */
@media (max-width: 1024px) {
  .group-layout {
    flex-direction: column;
  }
  .trips-sidebar {
    width: 100%;
    position: static;
    max-height: none;
  }
}

/* 邀请码分享卡片 */
.invite-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 22px;
  border: 1.5px dashed rgba(255, 56, 92, 0.35);
}
.invite-left {
  min-width: 220px;
  flex: 1;
}
.invite-right {
  display: flex;
  align-items: center;
  gap: 12px;
}
.invite-code {
  font-size: 26px;
  font-weight: 800;
  letter-spacing: 0.22em;
  color: var(--tt-primary);
  font-family: 'SF Mono', Menlo, Consolas, monospace;
}

.legend {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--tt-muted);
  margin-bottom: 12px;
}
.legend-dot {
  display: inline-block;
  width: 12px;
  height: 12px;
  border-radius: 3px;
  vertical-align: middle;
  margin-left: 4px;
}
.legend-free {
  background: var(--tt-success);
}
.legend-busy {
  background: #ffd0d8;
}

/* Google 日历风格 */
.group-calendar-card {
  background: var(--tt-surface);
  border: 1px solid var(--tt-border);
  border-radius: 16px;
  padding: 16px 20px 20px;
  box-shadow: 0 1px 2px 0 rgba(60, 64, 67, 0.05);
}

.group-calendar-card .cal-nav {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 8px 0 14px;
}

.group-calendar-card .today-btn {
  order: -1;
  margin-left: 0;
  margin-right: 8px;
  padding: 8px 16px;
  border-radius: 999px;
  border: 1px solid var(--tt-border);
  background: var(--tt-surface);
  color: var(--tt-ink);
  font-weight: 500;
  font-size: 13px;
  transition: all 0.15s ease;
}
.group-calendar-card .today-btn:hover {
  background: var(--tt-surface-hover);
  color: var(--tt-ink);
}

.group-calendar-card .nav-btn {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: none;
  background: transparent;
  font-size: 18px;
  color: var(--tt-text-secondary);
  transition: all 0.15s ease;
}
.group-calendar-card .nav-btn:hover {
  background: var(--tt-surface-hover);
  border-color: transparent;
  color: var(--tt-text-secondary);
}

.group-calendar-card .nav-label {
  font-size: 18px;
  font-weight: 500;
  color: var(--tt-ink);
  min-width: auto;
  margin: 0 8px;
}

.group-calendar-card .cal-grid {
  gap: 0;
  border-left: 1px solid var(--tt-border);
}

.group-calendar-card .cal-header .head {
  padding: 8px 0;
  font-size: 11px;
  font-weight: 500;
  color: #70757a;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  border-bottom: 1px solid var(--tt-border);
  border-right: 1px solid var(--tt-border);
}

.group-calendar-card .cal-body {
  border-top: 1px solid var(--tt-border);
}

.group-calendar-card .cal-cell.day-cell {
  min-height: 100px;
  border-radius: 0;
  border-right: 1px solid var(--tt-border);
  border-bottom: 1px solid var(--tt-border);
  background: var(--tt-surface);
  padding: 8px 6px 4px;
  gap: 3px;
  aspect-ratio: auto;
  transition: background 0.15s;
}
.group-calendar-card .cal-cell.day-cell:hover {
  background: var(--tt-surface-hover);
  border-color: var(--tt-border);
}
.group-calendar-card .cal-cell.day-cell.other-month {
  opacity: 1;
}
.group-calendar-card .cal-cell.day-cell.other-month .day-num {
  color: #70757a;
}

.group-calendar-card .day-num {
  font-size: 12px;
  font-weight: 500;
  color: var(--tt-ink);
  align-self: flex-start;
  padding: 4px 6px;
  border-radius: 50%;
  line-height: 1;
}
.group-calendar-card .cal-cell.day-cell.today .day-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 50%;
  background: #1a73e8;
  color: #fff !important;
  font-weight: 500;
  font-size: 13px;
}

.group-calendar-card .cal-cell.day-cell.is-free {
  background: var(--tt-surface);
  border-color: var(--tt-border);
}
.group-calendar-card .day-all-free {
  font-size: 11px;
  font-weight: 600;
  color: #188038;
  text-align: left;
  margin-top: 4px;
  padding: 2px 6px;
  background: #e6f4ea;
  border-radius: 4px;
  width: fit-content;
}

.group-calendar-card .day-activities {
  gap: 3px;
  margin-top: 2px;
}
.group-calendar-card .day-act {
  padding: 3px 6px;
  border-radius: 4px;
  background: #fce8e8;
  border: none;
}
.group-calendar-card .day-act-range {
  font-size: 10px;
  font-weight: 600;
  color: #c5221f;
}
.group-calendar-card .day-act-name {
  font-size: 11px;
  color: var(--tt-ink);
}
/* 共同空闲块：绿色 */
.group-calendar-card .day-act.free-act {
  background: #e6f4ea;
  border: none;
}
.group-calendar-card .day-act.free-act .day-act-range {
  color: #188038;
}

.group-calendar-card .day-trip-overlay {
  flex-direction: row;
  align-items: center;
  justify-content: flex-start;
  gap: 4px;
  padding: 3px 6px;
  border-radius: 4px;
  margin-top: 2px;
  margin-bottom: 2px;
  background: #fef3c7;
}
/* 忙碌块被截断时的计数提示 */
.group-calendar-card .day-act-more {
  font-size: 10px;
  font-weight: 600;
  color: var(--tt-text-secondary);
  padding-left: 2px;
}
.group-calendar-card .cal-cell.day-cell.has-trip-confirmed .day-trip-overlay {
  background: #ede7f6;
}
.group-calendar-card .trip-icon {
  font-size: 11px;
}
.group-calendar-card .trip-dest-text {
  font-size: 11px;
  font-weight: 500;
  color: #b45309;
}
.group-calendar-card .cal-cell.day-cell.has-trip-confirmed .trip-dest-text {
  color: #5e35b1;
}

.group-calendar-card .cal-cell.day-cell.is-selected {
  background: #e8f0fe !important;
  border-color: #8ab4f8 !important;
  box-shadow: none;
}
.group-calendar-card .cal-cell.day-cell.is-selected .day-num {
  color: #1967d2;
  font-weight: 500;
}

.group-calendar-card .cal-cell.day-cell.has-trip-pending:not(.has-schedule),
.group-calendar-card .cal-cell.day-cell.has-trip-confirmed:not(.has-schedule) {
  background: var(--tt-surface);
  border-color: var(--tt-border);
}
.group-calendar-card .cal-cell.day-cell.has-trip-pending.has-schedule,
.group-calendar-card .cal-cell.day-cell.has-trip-confirmed.has-schedule {
  box-shadow: none;
}

.group-calendar-card .drag-hint-bar {
  border-radius: 12px;
}

/* 月历 */
/* 成员筛选行：多选成员，只统计所选人的忙碌交集 */
.member-filter {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 12px 0 4px;
  flex-wrap: wrap;
}

.member-filter-label {
  font-size: 13px;
  font-weight: 700;
  color: var(--tt-text-secondary);
  white-space: nowrap;
}

.member-filter-select {
  flex: 1;
  min-width: 200px;
  max-width: 380px;
}

.member-filter-hint {
  font-size: 12px;
  font-weight: 600;
  color: var(--tt-primary);
  white-space: nowrap;
}

.cal-nav {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 8px 0 14px;
}
.nav-btn {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  border: 1px solid var(--tt-border, #ececec);
  background: var(--tt-surface);
  font-size: 18px;
  cursor: pointer;
  color: var(--tt-ink);
  transition: 0.15s;
}
.nav-btn:hover {
  border-color: var(--tt-primary);
  color: var(--tt-primary);
}
.nav-label {
  font-size: 16px;
  font-weight: 700;
  min-width: 130px;
  text-align: center;
}
.today-btn {
  margin-left: auto;
  padding: 6px 14px;
  border-radius: 10px;
  border: 1px solid var(--tt-border, #ececec);
  background: var(--tt-surface);
  cursor: pointer;
  color: var(--tt-ink);
}
.today-btn:hover {
  border-color: var(--tt-primary);
  color: var(--tt-primary);
}

.cal-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 6px;
}
.cal-header .head {
  text-align: center;
  font-size: 12px;
  font-weight: 600;
  color: var(--tt-muted);
  padding: 4px 0;
}
.cal-cell.day-cell {
  aspect-ratio: 1;
  min-height: 64px;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  background: #fafafa;
  border: 2px solid transparent;
  padding: 6px 4px 4px;
  gap: 4px;
  overflow: hidden;
  transition: 0.15s;
}
.cal-cell.day-cell.other-month {
  opacity: 0.45;
}
.cal-cell.day-cell.today .day-num {
  color: var(--tt-primary);
  font-weight: 700;
}

/* 绿色：全天无人忙碌 */
.cal-cell.day-cell.is-free {
  background: rgba(43, 182, 115, 0.12);
  border-color: rgba(43, 182, 115, 0.4);
}
.day-all-free {
  font-size: 9px;
  font-weight: 700;
  color: var(--tt-success);
  text-align: center;
  margin-top: 2px;
}

.day-num {
  font-size: 15px;
  font-weight: 600;
  color: var(--tt-ink);
  line-height: 1;
  align-self: center;
}
.day-activities {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 2px;
}
.day-act {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
  border-radius: 6px;
  padding: 2px 4px;
  overflow: hidden;
  cursor: pointer;
  transition: opacity 0.15s;
}
.day-act:hover {
  opacity: 0.8;
}
.day-act-range {
  font-size: 9px;
  font-weight: 700;
  white-space: nowrap;
}
.day-act-name {
  font-size: 9px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 忙碌时段：红色块 */
.busy-act {
  background: rgba(255, 56, 92, 0.12);
  border: 1px solid rgba(255, 56, 92, 0.25);
}
.busy-act .day-act-range {
  color: #d92b3a;
}
.busy-act .day-act-name {
  color: #d92b3a;
}

/* 共同空闲时段：绿色块（仅展示，不可点击） */
.free-act {
  background: rgba(43, 182, 115, 0.14);
  border: 1px solid rgba(43, 182, 115, 0.3);
  cursor: default;
}
.free-act:hover {
  opacity: 1;
}
.free-act .day-act-range {
  color: #188038;
}

/* 忙碌人员弹窗里的旅程标记 */
.busy-trip-tag {
  font-size: 12px;
  font-weight: 600;
  color: #5e35b1;
  background: rgba(179, 157, 219, 0.18);
  border-radius: 999px;
  padding: 3px 10px;
  white-space: nowrap;
}

/* 忙碌头像 */
.busy-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #ffd0d8;
  color: #d92b3a;
  font-weight: 700;
  font-size: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

/* ---- 旅行提案 ---- */
.proposal-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin-top: 16px;
}
.proposal-card {
  border: 1px solid var(--tt-border, #ebebeb);
  border-radius: var(--tt-radius-md);
  padding: 16px;
  background: var(--tt-surface);
  transition: box-shadow 0.2s ease;
}
.proposal-card.is-mine {
  border-color: rgba(255, 56, 92, 0.3);
  background: var(--tt-primary-soft);
}
.proposal-card:hover {
  box-shadow: var(--tt-shadow-hover);
}
.proposal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}
.proposal-dest {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 17px;
  font-weight: 700;
  color: var(--tt-ink);
}
.dest-pin {
  font-size: 18px;
}
.badge-confirmed {
  display: inline-block;
  font-size: 11px;
  font-weight: 700;
  color: #fff;
  background: var(--tt-success);
  border-radius: 6px;
  padding: 2px 8px;
  margin-left: 6px;
  vertical-align: middle;
}
.proposal-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  font-size: 13px;
  color: var(--tt-ink-soft);
  font-weight: 500;
  margin-bottom: 6px;
}
.proposal-note {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--tt-text-secondary);
  line-height: 1.5;
  background: var(--tt-surface-soft, #f7f7f7);
  border-radius: 8px;
  padding: 8px 10px;
}
.proposal-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 12px;
}
.proposal-by {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--tt-text-secondary);
  font-weight: 500;
}
.proposal-by .busy-avatar {
  width: 26px;
  height: 26px;
  font-size: 12px;
}
.proposal-stats {
  display: flex;
  gap: 12px;
  font-size: 12px;
  font-weight: 600;
}
.stat-accept {
  color: var(--tt-success);
}
.stat-reject {
  color: #d92b3a;
}
.stat-pending {
  color: var(--tt-text-secondary);
}
.resp-avatars {
  display: flex;
  gap: 6px;
  margin-top: 10px;
  flex-wrap: wrap;
}
.resp-avatar {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  font-size: 12px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
}
.resp-avatar.accept {
  background: rgba(43, 182, 115, 0.15);
  color: var(--tt-success);
  border: 1px solid rgba(43, 182, 115, 0.3);
}
.proposal-actions {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}
.proposal-date-range {
  display: flex;
  gap: 10px;
  width: 100%;
}
.date-separator {
  align-self: center;
  color: var(--tt-muted);
}

/* ---- 日历拖拽选择 ---- */
.legend-dot.legend-slot-free {
  background: rgba(43, 182, 115, 0.35);
  border: 1px solid rgba(43, 182, 115, 0.9);
}
.legend-dot.legend-select {
  background: #4f7cff;
}
.legend-dot.legend-trip {
  background: #ffb400;
}
.legend-dot.legend-trip-confirmed {
  background: #b39ddb;
}
/* 旅行提案覆盖样式：待定（黄色） */
.cal-cell.day-cell.has-trip-pending {
  background: rgba(255, 180, 0, 0.15);
  border-color: rgba(255, 180, 0, 0.5);
}
/* 旅行提案覆盖样式：已成团（浅紫色） */
.cal-cell.day-cell.has-trip-confirmed {
  background: rgba(179, 157, 219, 0.18);
  border-color: rgba(179, 157, 219, 0.55);
}
.cal-cell.day-cell.has-trip-confirmed .trip-dest-text {
  color: #5e35b1;
}
.cal-cell.day-cell.has-trip-confirmed .day-trip-overlay:hover {
  background: rgba(179, 157, 219, 0.25);
}
.day-trip-overlay {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 2px 4px;
  cursor: pointer;
  border-radius: 4px;
  transition: background 0.15s;
}
.day-trip-overlay:hover {
  background: rgba(255, 180, 0, 0.2);
}
.trip-icon {
  font-size: 14px;
}
.trip-dest-text {
  font-size: 9px;
  font-weight: 700;
  color: #b27800;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}
.cal-cell.day-cell.is-selected {
  background: rgba(79, 124, 255, 0.15) !important;
  border-color: #4f7cff !important;
  box-shadow: inset 0 0 0 2px rgba(79, 124, 255, 0.4);
}
.cal-cell.day-cell.is-selected .day-num {
  color: #4f7cff;
  font-weight: 700;
}
.cal-cell.day-cell {
  user-select: none;
  -webkit-user-select: none;
  cursor: pointer;
}
.drag-hint-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 10px 0;
  padding: 10px 14px;
  background: rgba(79, 124, 255, 0.08);
  border: 1px solid rgba(79, 124, 255, 0.25);
  border-radius: 10px;
}
.drag-hint-text {
  font-size: 14px;
  font-weight: 600;
  color: #4f7cff;
}
.drag-hint-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.clear-select-mini {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 1px solid var(--tt-border);
  border-radius: 8px;
  background: var(--tt-surface-soft);
  color: #6a6a6a;
  font-size: 14px;
  cursor: pointer;
  transition: all 0.15s;
  padding: 0;
  line-height: 1;
}
.clear-select-mini:hover {
  background: #ff4d4f;
  border-color: #ff4d4f;
  color: #fff;
}

/* ---- 每日行程：弹窗模式 ---- */
.itinerary-section {
  margin-top: 14px;
  border-top: 1px dashed var(--tt-border, #ebebeb);
  padding-top: 12px;
}
.iti-main {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.iti-meta {
  display: flex;
  justify-content: space-between;
  font-size: 13px;
  color: var(--tt-text-secondary);
  font-weight: 500;
}
.memory-hint {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--tt-text-secondary, #6a6a6a);
}
.memory-preview {
  display: block;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--tt-border, #ebebeb);
  background: rgba(79, 124, 255, 0.03);
}
.memory-preview img {
  display: block;
  width: 100%;
  max-height: 260px;
  object-fit: cover;
}
.iti-link-edit.is-danger {
  color: var(--tt-danger, #e74c3c);
}
.iti-link-edit.is-danger:hover {
  background: rgba(231, 76, 60, 0.1);
}
.iti-link {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border: 1px solid var(--tt-border, #ebebeb);
  border-radius: 10px;
  background: rgba(79, 124, 255, 0.03);
  font-size: 13px;
  min-height: 44px;
}
.iti-link-anchor {
  flex: 1;
  color: #4f7cff;
  text-decoration: none;
  word-break: break-all;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: opacity 0.15s;
}
.iti-link-anchor:hover {
  opacity: 0.8;
  text-decoration: underline;
}
.iti-link-empty {
  flex: 1;
  color: var(--tt-text-secondary, #999);
}
.iti-link-edit {
  flex-shrink: 0;
  border: none;
  background: none;
  color: #4f7cff;
  cursor: pointer;
  font-size: 12px;
  padding: 2px 6px;
  border-radius: 4px;
  transition: background 0.15s;
}
.iti-link-edit:hover {
  background: rgba(79, 124, 255, 0.1);
}
.iti-link-edit-row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
}
.iti-link-input {
  flex: 1;
  border: 1px solid #4f7cff;
  border-radius: 6px;
  padding: 6px 10px;
  font-size: 13px;
  outline: none;
  min-width: 0;
}
.iti-link-save,
.iti-link-cancel {
  flex-shrink: 0;
  border: none;
  border-radius: 6px;
  padding: 6px 12px;
  font-size: 12px;
  cursor: pointer;
  transition: opacity 0.15s;
}
.iti-link-save {
  background: #4f7cff;
  color: #fff;
}
.iti-link-save:hover {
  opacity: 0.85;
}
.iti-link-cancel {
  background: var(--tt-surface-active);
  color: #6a6a6a;
}
.iti-link-cancel:hover {
  background: #e5e5e5;
}
/* 子弹窗内样式 */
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
  border-bottom: 1px solid #ffe0e8;
  border-radius: var(--tt-radius-lg, 20px) var(--tt-radius-lg, 20px) 0 0;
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

/* 所属大行程：概览 + 关联链接 */
.day-trip-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 14px;
  background: var(--tt-surface-soft);
  border: 1px solid rgba(79, 124, 255, 0.18);
  border-radius: 14px;
}
.day-trip-bar-main {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.day-trip-bar-icon {
  font-size: 20px;
  flex-shrink: 0;
}
.day-trip-bar-text {
  min-width: 0;
}
.day-trip-bar-dest {
  font-size: 15px;
  font-weight: 700;
  color: var(--tt-ink, #222);
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.day-trip-bar-days {
  font-size: 11px;
  font-weight: 600;
  color: #fff;
  background: #4f7cff;
  border-radius: 999px;
  padding: 1px 8px;
}
.day-trip-bar-range {
  font-size: 12px;
  color: var(--tt-text-secondary, #717171);
  margin-top: 2px;
}
.day-trip-bar-link {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.day-trip-link-anchor {
  font-size: 12px;
  font-weight: 600;
  color: #4f7cff;
  text-decoration: none;
  background: var(--tt-surface);
  border: 1px solid rgba(79, 124, 255, 0.3);
  border-radius: 999px;
  padding: 5px 12px;
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: all 0.15s;
}
.day-trip-link-anchor:hover {
  background: #4f7cff;
  color: #fff;
}
.day-trip-link-empty {
  font-size: 12px;
  color: var(--tt-text-secondary, #717171);
  background: var(--tt-surface);
  border: 1px dashed var(--tt-border, #ebebeb);
  border-radius: 999px;
  padding: 5px 12px;
}
.day-trip-full-btn {
  font-size: 12px;
  font-weight: 600;
  color: #5e35b1;
  background: rgba(179, 157, 219, 0.18);
  border: 1px solid rgba(179, 157, 219, 0.5);
  border-radius: 999px;
  padding: 5px 12px;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s;
}
.day-trip-full-btn:hover {
  background: rgba(179, 157, 219, 0.32);
}

/* 当日总览：类别计数芯片 */
.day-overview {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  padding-bottom: 14px;
  border-bottom: 1px dashed var(--tt-border, #ebebeb);
}
.day-overview-chip {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 20px;
  background: var(--tt-surface-soft, #f7f7f7);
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
  background: var(--tt-surface-soft, #f7f7f7);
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
  background: var(--tt-surface-soft, #f7f7f8);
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
  color: #d92b3a;
  background: rgba(217, 43, 58, 0.1);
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
  /* 页面头部 */
  .page-head {
    margin-bottom: 16px;
  }
  .page-head h2 {
    font-size: 20px;
  }
  .page-head p {
    font-size: 12px;
  }

  /* 卡片间距 */
  .tt-card {
    margin-bottom: 14px !important;
    padding: 14px;
  }

  /* 成员卡片 */
  .tt-card h3 {
    font-size: 16px !important;
  }
  .tt-grid {
    grid-template-columns: repeat(auto-fill, minmax(100px, 1fr));
    gap: 8px;
  }

  /* 邀请码卡片：左右 → 上下 */
  .invite-card {
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }
  .invite-left {
    min-width: 0;
    width: 100%;
  }
  .invite-left h3 {
    font-size: 16px !important;
  }
  .invite-left p {
    font-size: 12px !important;
  }
  .invite-right {
    width: 100%;
    justify-content: space-between;
  }
  .invite-code {
    font-size: 22px;
    letter-spacing: 0.15em;
  }

  /* 旅行提案区块标题 */
  .proposal-list {
    gap: 12px;
    margin-top: 12px;
  }
  .proposal-card {
    padding: 14px;
  }
  .proposal-head {
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }
  .proposal-dest {
    font-size: 15px;
  }
  .proposal-head > div:last-child {
    width: 100%;
    justify-content: flex-end;
  }
  .proposal-meta {
    gap: 8px;
    font-size: 12px;
  }
  .proposal-footer {
    flex-direction: column;
    align-items: flex-start;
    gap: 8px 12px;
  }
  .proposal-stats {
    gap: 8px;
    font-size: 11px;
  }
  .proposal-actions {
    width: 100%;
  }
  .proposal-actions .el-button {
    flex: 1;
  }

  /* 图例 */
  .legend {
    flex-wrap: wrap;
    gap: 6px 10px;
    font-size: 11px;
  }

  /* 月历导航 */
  .cal-nav {
    gap: 6px;
    margin: 8px 0 10px;
  }
  .nav-btn {
    width: 30px;
    height: 30px;
    font-size: 16px;
  }
  .nav-label {
    font-size: 14px;
    min-width: 90px;
  }
  .today-btn {
    padding: 5px 10px;
    font-size: 12px;
  }

  /* 月历网格 */
  .cal-grid {
    gap: 2px;
  }
  .cal-header .head {
    font-size: 10px;
    padding: 3px 0;
  }
  .cal-cell.day-cell {
    min-height: 48px;
    border-radius: 8px;
    padding: 3px 2px 2px;
    gap: 2px;
  }
  .day-num {
    font-size: 12px;
  }
  .day-all-free {
    font-size: 7px;
  }
  .day-act-range {
    font-size: 7px;
  }
  .day-act-name {
    font-size: 7px;
  }
  .trip-icon {
    font-size: 11px;
  }
  .trip-dest-text {
    font-size: 7px;
  }

  /* 拖拽提示条 */
  .drag-hint-bar {
    padding: 8px 10px;
    gap: 8px;
  }
  .drag-hint-text {
    font-size: 12px;
  }
  .clear-select-mini {
    width: 26px;
    height: 26px;
    font-size: 13px;
  }

  /* Google 日历风格（移动端） */
  .group-calendar-card {
    padding: 12px;
  }
  .group-calendar-card .cal-nav {
    gap: 6px;
    margin: 8px 0 10px;
  }
  .group-calendar-card .nav-btn {
    width: 28px;
    height: 28px;
    font-size: 16px;
  }
  .group-calendar-card .nav-label {
    font-size: 14px;
    min-width: auto;
  }
  .group-calendar-card .today-btn {
    padding: 6px 12px;
    font-size: 12px;
  }
  .group-calendar-card .cal-header .head {
    font-size: 9px;
    padding: 5px 0;
  }
  .group-calendar-card .cal-cell.day-cell {
    min-height: 56px;
    border-radius: 0;
    padding: 3px 3px 2px;
    gap: 2px;
  }
  .group-calendar-card .day-num {
    font-size: 11px;
    padding: 2px 3px;
  }
  .group-calendar-card .cal-cell.day-cell.today .day-num {
    width: 22px;
    height: 22px;
    font-size: 11px;
  }
  .group-calendar-card .day-all-free {
    font-size: 8px;
    padding: 1px 3px;
  }
  .group-calendar-card .day-act-range {
    font-size: 8px;
  }
  .group-calendar-card .day-act-name {
    font-size: 8px;
  }
  .group-calendar-card .trip-icon {
    font-size: 9px;
  }
  .group-calendar-card .trip-dest-text {
    font-size: 8px;
  }

  /* 大行程信息条（移动端） */
  .day-trip-bar {
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 12px;
  }
  .day-trip-bar-dest {
    font-size: 14px;
  }
  .day-trip-bar-link {
    width: 100%;
  }
  .day-trip-link-anchor,
  .day-trip-link-empty {
    max-width: 100%;
  }

  /* 行程弹窗 */
  .iti-meta {
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
  }
  .memory-preview img {
    max-height: 180px;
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

  /* 旅行提案弹窗：日期选择器垂直排列 */
  .proposal-date-range {
    flex-direction: column;
    gap: 8px;
  }
  .date-separator {
    display: none;
  }
}
</style>

<!-- 全局样式：ElMessage 挂载在 body 上，需要非 scoped 样式 -->
<style>
.add-success-msg {
  background: var(--tt-success) !important;
  color: #fff !important;
  border: none !important;
  border-radius: 10px !important;
  padding: 10px 18px !important;
  font-size: 14px !important;
  font-weight: 600 !important;
  box-shadow: 0 6px 20px rgba(43, 182, 115, 0.3) !important;
  top: 24px !important;
}
.add-success-msg .el-message__content {
  color: #fff !important;
}
</style>

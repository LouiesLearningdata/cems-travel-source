<script setup lang="ts">
import { t, locale, formatDate, registerMessages } from '@/i18n'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { calendarImportDate, useScheduleStore, isTripSchedule } from '@/stores/schedule'
import { useGroupStore } from '@/stores/group'
import { useAuthStore } from '@/stores/auth'
import type { ScheduleItem } from '@/stores/schedule'
import {
  deleteCalendarSubscription,
  fetchCalendarByUrl,
  listCalendarSubscriptions,
  type CalendarSubscription,
} from '@/utils/agentApi'
import {
  WEEKDAYS,
  MINUTES_PER_DAY,
  FULL_DAY_LABEL,
  formatRange,
  hhmmToMinutes,
  minutesToHHMM,
  normalizeRange,
  getCalendarDays,
  type CalendarDay,
} from '@/constants'
import { parseScheduleXlsx, rangeFromEndTime, type ParsedActivity } from '@/utils/parseXlsx'
import { parseIcsFile, parseIcsText, rangeFromTimeRange, type IcsActivity } from '@/utils/parseIcs'
import {
  buildCsv,
  buildIcs,
  buildXlsx,
  downloadText,
  downloadBlob,
  minuteRangeToTimeRange,
  type CalendarEvent,
  type ExportFormat,
  type DateFormat,
} from '@/utils/exportCalendar'

const store = useScheduleStore()
const group = useGroupStore()
const router = useRouter()
const route = useRoute()

/** 某天是否有旅行提案覆盖（我发起的或我已接受的） */
function tripForDay(day: CalendarDay): { proposal: any; status: string } | null {
  return group.myTripDateMap[day.dateString] || null
}

function tripPlanPath(schedule: ScheduleItem): string | undefined {
  const proposalId = schedule.source_id
  if (!isTripSchedule(schedule) || typeof proposalId !== 'number' || !Number.isSafeInteger(proposalId) || proposalId <= 0) return
  const proposal = group.myTrips.find(p => p.id === proposalId)
  const path = proposal?.group_id ? `/group/${proposal.group_id}/trip/${proposalId}` : `/trip/${proposalId}`
  return `${path}?tab=plan`
}

// ---- 日历(.ics)/Excel 导入 ----
const uploadRef = ref<HTMLInputElement | null>(null)
const importing = ref(false)
type PreviewRow = ParsedActivity &
  Partial<Pick<IcsActivity, 'start_time' | 'all_day' | 'description'>> & {
    start_min: number
    end_min: number
    all_day: boolean
    weekday: number
  }
const previewList = ref<PreviewRow[]>([])
const previewVisible = computed(() => previewList.value.length > 0)

function triggerUpload() {
  uploadRef.value?.click()
}

/* ---------------- 我的旅行：创建个人提案（一人成团）/ 凭邀请码加入 ---------------- */

const tripVisible = ref(false)
const tripCreating = ref(false)
const tripJoining = ref(false)
const joinCode = ref('')
const tripForm = ref({ destination: '', note: '' })
const tripDates = ref<string[] | null>(null)

function openTripDialog() {
  tripForm.value = { destination: '', note: '' }
  tripDates.value = null
  joinCode.value = ''
  tripVisible.value = true
}

/** 展开 [start, end] 为逐日日期串（YYYY-MM-DD） */
function eachDay(start: string, end: string): string[] {
  const out: string[] = []
  const e = new Date(`${end}T12:00:00`)
  for (let d = new Date(`${start}T12:00:00`); d <= e && out.length < 366; d.setDate(d.getDate() + 1)) {
    out.push(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
    )
  }
  return out
}

/** 所选区间内已有日程的天数：只提示，不阻断（用户有权「就是要这几天走」） */
const tripConflictDays = computed(() => {
  const d = tripDates.value
  if (!d || d.length !== 2 || !d[0] || !d[1]) return 0
  return eachDay(d[0], d[1]).filter((day) => store.items.some((it) => it.schedule_date === day)).length
})

const tripDayCount = computed(() => {
  const d = tripDates.value
  if (!d || d.length !== 2 || !d[0] || !d[1]) return 0
  return eachDay(d[0], d[1]).length
})

async function createMyTrip() {
  const d = tripDates.value
  if (!tripForm.value.destination.trim()) return ElMessage.warning(t('请填写目的地', 'Enter a destination'))
  if (!d || !d[0] || !d[1]) return ElMessage.warning(t('请选择旅行时间', 'Select travel dates'))
  tripCreating.value = true
  try {
    const p = await group.createPersonalProposal({
      destination: tripForm.value.destination,
      startDate: d[0],
      endDate: d[1],
      note: tripForm.value.note,
    })
    tripVisible.value = false
    ElMessage.success(t('已创建，开始规划吧', 'Trip created. Start planning.'))
    router.push(`/trip/${p.id}`)
  } catch (e: any) {
    ElMessage.error(e?.message ? t(e.message) : t('创建失败，请稍后重试', 'Could not create the trip. Please try again.'))
  } finally {
    tripCreating.value = false
  }
}

async function joinTrip() {
  const code = joinCode.value.trim()
  if (code.length !== 6) return ElMessage.warning(t('请输入 6 位邀请码', 'Enter the six-character invitation code'))
  tripJoining.value = true
  try {
    const { proposalId, already } = await group.joinProposalByCode(code)
    tripVisible.value = false
    ElMessage.success(already ? t('你已经在这趟旅行里了', 'You have already joined this trip') : t('已加入这趟旅行', 'You have joined this trip'))
    router.push(`/trip/${proposalId}`)
  } catch (e: any) {
    ElMessage.error(e?.message ? t(e.message) : t('加入失败，请稍后重试', 'Could not join. Please try again.'))
  } finally {
    tripJoining.value = false
  }
}

/**
 * 把解析结果（本地 .ics 文件 / Excel / 服务端抓取的订阅链接）统一映射为预览行：
 * 补齐星期与忙碌区间，后续「导入预览 → 确认导入」流程三者共用。
 */
function toPreviewRows(parsed: (ParsedActivity | IcsActivity)[]): PreviewRow[] {
  return parsed.map((p) => {
    const [y, m, d] = p.schedule_date.split('-').map(Number)
    const dt = new Date(y, m - 1, d)
    const row = p as PreviewRow
    // 日历文件给出精确起止时间；Excel 通常只有结束时间；都没有则按整天
    const range = row.all_day
      ? { start: 0, end: MINUTES_PER_DAY }
      : row.start_time
        ? rangeFromTimeRange(row.start_time, row.end_time)
        : rangeFromEndTime(row.end_time || p.end_time)
    return {
      ...p,
      start_min: range.start,
      end_min: range.end,
      all_day: !!row.all_day,
      weekday: dt.getDay(),
    }
  })
}

async function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // 允许重复选择同一文件
  if (!file) return
  importing.value = true
  previewList.value = []
  try {
    // .ics/.ical → 日历导入；.xlsx/.xls → 保留 Excel 兼容
    const isIcs = /\.(ics|ical|ifb)$/i.test(file.name)
    const parsed = (isIcs ? await parseIcsFile(file) : await parseScheduleXlsx(file)) as (
      | ParsedActivity
      | IcsActivity
    )[]
    const mapped = toPreviewRows(parsed)
    previewList.value = mapped
    ElMessage.success(t(`解析成功，共 ${mapped.length} 条记录，请确认后导入`, `${mapped.length} events read. Review them before importing.`))
  } catch (err: any) {
    ElMessage.error(err?.message ? t(err.message) : t('解析失败，请检查文件格式', 'Could not read the file. Check its format.'))
  } finally {
    importing.value = false
  }
}

// ---- 链接导入（服务端代理抓取订阅 .ics，浏览器直连会被 CORS 拦截）----
const auth = useAuthStore()
const linkVisible = ref(false)
const linkUrl = ref('')
const linkImporting = ref(false)
/** 后台已登记的订阅链接 */
const subscriptions = ref<CalendarSubscription[]>([])
const subsLoading = ref(false)

function openLinkImport() {
  linkUrl.value = ''
  linkVisible.value = true
  void loadSubscriptions()
}

async function loadSubscriptions() {
  const uid = auth.uid
  if (!uid) return
  subsLoading.value = true
  try {
    const { items } = await listCalendarSubscriptions(uid)
    subscriptions.value = items
  } catch {
    // 订阅列表拿不到不影响链接导入本身
    subscriptions.value = []
  } finally {
    subsLoading.value = false
  }
}

/** 抓取链接 → 解析 → 复用导入预览弹窗（确认后才写入日历） */
async function importFromLink() {
  const url = linkUrl.value.trim()
  if (!url) {
    ElMessage.warning(t('请填写日历订阅链接', 'Enter a calendar subscription link'))
    return
  }
  if (!/^https?:\/\//i.test(url)) {
    ElMessage.warning(t('链接需以 http:// 或 https:// 开头', 'The link must start with http:// or https://'))
    return
  }
  linkImporting.value = true
  try {
    const res = await fetchCalendarByUrl(url, auth.uid)
    const rows = toPreviewRows(parseIcsText(res.ics))
    previewList.value = rows
    linkVisible.value = false
    void loadSubscriptions()
    ElMessage.success(t(`已抓取「${res.calendarName}」，共 ${rows.length} 条记录，请确认后导入`, `Retrieved ${rows.length} events from ${res.calendarName}. Review before importing.`))
  } catch (err: any) {
    ElMessage.error(err?.message ? t(err.message) : t('链接抓取失败，请确认链接可公开访问', 'Could not fetch the link. Check that it is publicly accessible.'))
  } finally {
    linkImporting.value = false
  }
}

/** 用已登记的链接重新抓取 */
function resyncSubscription(sub: CalendarSubscription) {
  linkUrl.value = sub.url
  void importFromLink()
}

async function removeSubscription(sub: CalendarSubscription) {
  const uid = auth.uid
  if (!uid) return
  try {
    await deleteCalendarSubscription(uid, sub.id)
    subscriptions.value = subscriptions.value.filter((s) => s.id !== sub.id)
    ElMessage.success(t('已移除订阅记录', 'Subscription removed'))
  } catch (err: any) {
    ElMessage.error(err?.message ? t(err.message) : t('移除失败', 'Could not remove'))
  }
}

/** 订阅卡片的同步时间展示 */
function formatSyncTime(iso: string): string {
  return formatDate(iso, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** 预览时间列：全天 / 起止时间（精确到分钟） */
function previewTime(row: PreviewRow): string {
  if (row.all_day) return t(FULL_DAY_LABEL, 'All day')
  return formatRange(row.start_min, row.end_min)
}

async function confirmImport() {
  if (!previewList.value.length) return
  importing.value = true
  try {
    const payloads: Omit<ScheduleItem, 'id' | 'user_id'>[] = previewList.value.map((p) => {
      // 单一数据源：weekday 一律由 schedule_date 推算，不信任 Excel 中可能存在的 "weekday" 列，
      // 避免 9/4 被误标成"周四"之类导致日期与星期矛盾。
      const [y, m, d] = p.schedule_date.split('-').map(Number)
      const realWeekday = new Date(y, m - 1, d).getDay()
      return {
        activity_name: (p.activity_name || t('活动', 'Activity')).slice(0, 255),
        remark: [p.location, p.type, p.description].filter(Boolean).join(' · ').slice(0, 200),
        week_list: [1],
        weekday: realWeekday,
        start_min: p.start_min,
        end_min: p.end_min,
        schedule_date: p.schedule_date,
      }
    })
    const count = await store.importBatch(payloads)
    ElMessage.success(count?t(`已保存 ${count} 条日程`,`Saved ${count} events`):t('所选日程已在日历里','These events are already in your calendar'))
    previewList.value = []
    const date=calendarImportDate(payloads)
    if(date){
      if(route.query.date===date)openCalendarDate(date)
      else await router.replace({query:{...route.query,date}})
    }
  } catch (err: any) {
    ElMessage.error(err?.message ? t(err.message) : t('导入失败', 'Could not import'))
  } finally {
    importing.value = false
  }
}

function cancelImport() {
  previewList.value = []
}

// ---- 月历状态 ----
const today = new Date()
const viewYear = ref(today.getFullYear())
const viewMonth = ref(today.getMonth() + 1) // 1-based，与 getCalendarDays 约定一致

const calendarDays = computed(() => getCalendarDays(viewYear.value, viewMonth.value))

/** 每个日期格子下的活动列表（含合并后的时间区间文本） */
const dayActivityMap = computed(() => {
  const map: Record<string, { name: string; range: string }[]> = {}
  for (const [dateStr, list] of Object.entries(store.byDate)) {
    // 旅程日程已由格子上的 🧳 徽标呈现，这里排除，避免同一天重复占位
    map[dateStr] = list
      .filter((s) => !isTripSchedule(s))
      .map((s) => ({
        name: s.activity_name || t('忙碌', 'Busy'),
        range: formatRange(s.start_min, s.end_min),
      }))
  }
  return map
})

/** 当天活动预览文本（最多显示 3 条） */
function dayActivities(dateStr: string) {
  return dayActivityMap.value[dateStr] || []
}

const yearMonthLabel = computed(() => formatDate(new Date(viewYear.value, viewMonth.value - 1, 15), { year: 'numeric', month: 'long' }))

function prevMonth() {
  if (viewMonth.value === 1) {
    viewYear.value--
    viewMonth.value = 12
  } else {
    viewMonth.value--
  }
}

function nextMonth() {
  if (viewMonth.value === 12) {
    viewYear.value++
    viewMonth.value = 1
  } else {
    viewMonth.value++
  }
}

function openCalendarDate(value:unknown){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return
  const [year,month]=value.split('-').map(Number)
  const day=getCalendarDays(year,month).find(candidate=>candidate.dateString===value&&candidate.isCurrentMonth)
  if(!day)return
  viewYear.value=year
  viewMonth.value=month
  lastClickPos=null
  selectDate(day)
}

const PHONE_QUERY = '(max-width: 760px)'
/** Header ••• menu (R4): the import, export and trip actions that used to be four buttons. */
function onHeadCommand(command: string) {
  if (command === 'import') triggerUpload()
  else if (command === 'link') openLinkImport()
  else if (command === 'export') openExport()
  else if (command === 'trips') openTripDialog()
}
function goToday() {
  const t = new Date()
  viewYear.value = t.getFullYear()
  viewMonth.value = t.getMonth() + 1
  // 从当前月历格子中找到今天
  const days = getCalendarDays(viewYear.value, viewMonth.value)
  const todayCell = days.find((d) => d.isToday)
  // 「今天」按钮无点击坐标，面板居中显示
  lastClickPos = null
  if (todayCell) selectDate(todayCell)
}

// ---- 选中日期 & 详情面板 ----
const selectedDay = ref<CalendarDay | null>(null)
const panelOpen = ref(false)
const panelRef = ref<HTMLElement | null>(null)
const panelPos = ref<{ top: number; left: number } | null>(null)
/** 最近一次点击格子的屏幕坐标（用于详情面板定位） */
let lastClickPos: { x: number; y: number } | null = null
/** 当前面板的定位锚点（selectDate 时的快照，供 resize 重算） */
let panelAnchor: { x: number; y: number } | null = null

/** 某天的日程 */
const daySchedules = computed(() => {
  if (!selectedDay.value?.dateString) return []
  return store.byDate[selectedDay.value.dateString] || []
})

/** 选中日期所属的旅行提案（如有），用于在详情面板展示整体安排链接 */
const selectedTrip = computed(() => {
  if (!selectedDay.value) return null
  return tripForDay(selectedDay.value)
})

function selectDate(day: CalendarDay) {
  selectedDay.value = day
  store.selectedDate = day.dateString
  panelOpen.value = true
  // 重置表单
  formAllDay.value = false
  formStart.value = '09:00'
  formEnd.value = '18:00'
  activity.value = ''
  remark.value = ''
  // 面板定位到点击的格子旁边
  panelAnchor = lastClickPos
  nextTick(() => positionPanel())
}

/** 将详情面板定位到点击位置旁边（自动避让视口边缘） */
function positionPanel() {
  const el = panelRef.value
  if (!el) return
  const pw = el.offsetWidth
  const ph = el.offsetHeight
  const vw = window.innerWidth
  const vh = window.innerHeight
  const margin = 12
  let left: number
  let top: number
  if (panelAnchor) {
    // 优先出现在点击位置右侧
    left = panelAnchor.x + 18
    top = panelAnchor.y - 8
    // 右侧放不下 → 放到点击位置左侧
    if (left + pw > vw - margin) left = panelAnchor.x - pw - 18
    // 下方放不下 → 限制在视口内
    if (top + ph > vh - margin) top = Math.max(margin, vh - ph - margin)
    if (top < margin) top = margin
    if (left < margin) left = margin
  } else {
    // 无点击坐标（如「今天」按钮）→ 视口内居中偏上
    left = Math.max(margin, (vw - pw) / 2)
    top = Math.max(margin, (vh - ph) / 4)
  }
  panelPos.value = { top, left }
}

function onWindowResize() {
  if (panelOpen.value) positionPanel()
}

function closePanel() {
  panelOpen.value = false
}

// ---- 添加日程表单 ----
const weekday = ref(1)
/** 是否整天忙碌（00:00–24:00） */
const formAllDay = ref(false)
/** 开始 / 结束时间，HH:mm 文本（24 小时制，精确到分钟） */
const formStart = ref('09:00')
const formEnd = ref('18:00')
const activity = ref('')
const remark = ref('')
const saving = ref(false)

/** 当前生效的忙碌区间（分钟） */
const effectiveRange = computed(() => {
  if (formAllDay.value) return { start: 0, end: MINUTES_PER_DAY }
  const s = hhmmToMinutes(formStart.value) ?? 0
  const e = hhmmToMinutes(formEnd.value) ?? MINUTES_PER_DAY
  return normalizeRange(s, e)
})

/** 结束时间不晚于开始时间时自动顺延一小时，避免出现非法区间 */
function onFormEndChange() {
  const s = hhmmToMinutes(formStart.value)
  const e = hhmmToMinutes(formEnd.value)
  if (s == null || e == null) return
  if (e <= s) formEnd.value = minutesToHHMM(Math.min(MINUTES_PER_DAY, s + 60))
}

async function addSchedule() {
  if (!selectedDay.value) return
  saving.value = true
  try {
    const range = effectiveRange.value
    await store.add({
      activity_name: activity.value || t('忙碌', 'Busy'),
      remark: remark.value,
      week_list: [1],
      weekday: selectedDay.value.date.getDay(),
      start_min: range.start,
      end_min: range.end,
      schedule_date: selectedDay.value.dateString,
    })
    ElMessage.success(t('已添加', 'Added'))
    activity.value = ''
    remark.value = ''
  } catch (e: any) {
    ElMessage.error(e?.message ? t(e.message) : t('添加失败', 'Could not add'))
  } finally {
    saving.value = false
  }
}

async function delSchedule(id?: number) {
  if (id == null) return
  try {
    await store.remove(id)
    ElMessage.success(t('已删除', 'Deleted'))
  } catch (e: any) {
    ElMessage.warning(e?.message ? t(e.message) : t('删除失败', 'Could not delete'))
  }
}

// ---- 编辑已有日程 ----
const editingId = ref<number | null>(null)
const editName = ref('')
const editRemark = ref('')
const editAllDay = ref(false)
const editStart = ref('09:00')
const editEnd = ref('18:00')
const editSaving = ref(false)

function startEdit(s: ScheduleItem) {
  // 旅程派生的日程归群组管，个人日历里不允许改
  if (isTripSchedule(s)) {
    ElMessage.warning(t('这是群组旅程自动生成的日程，请在对应群里修改', 'This entry comes from a group trip. Edit it in that group.'))
    return
  }
  editingId.value = s.id ?? null
  editName.value = s.activity_name || ''
  editRemark.value = s.remark || ''
  const start = Number.isFinite(s.start_min) ? Number(s.start_min) : 0
  const end = Number.isFinite(s.end_min) ? Number(s.end_min) : MINUTES_PER_DAY
  editAllDay.value = start <= 0 && end >= MINUTES_PER_DAY
  editStart.value = minutesToHHMM(start)
  editEnd.value = minutesToHHMM(end)
}
function cancelEdit() {
  editingId.value = null
}
const editEffective = computed(() => {
  if (editAllDay.value) return { start: 0, end: MINUTES_PER_DAY }
  const s = hhmmToMinutes(editStart.value) ?? 0
  const e = hhmmToMinutes(editEnd.value) ?? MINUTES_PER_DAY
  return normalizeRange(s, e)
})
function onEditEndChange() {
  const s = hhmmToMinutes(editStart.value)
  const e = hhmmToMinutes(editEnd.value)
  if (s == null || e == null) return
  if (e <= s) editEnd.value = minutesToHHMM(Math.min(MINUTES_PER_DAY, s + 60))
}
async function saveEdit() {
  if (editingId.value == null) return
  editSaving.value = true
  try {
    const range = editEffective.value
    await store.update(editingId.value, {
      activity_name: editName.value.trim() || t('忙碌', 'Busy'),
      remark: editRemark.value,
      start_min: range.start,
      end_min: range.end,
      weekday: new Date(selectedDay.value!.dateString).getDay(),
    })
    ElMessage.success(t('已更新', 'Updated'))
    editingId.value = null
  } catch (e: any) {
    ElMessage.error(e?.message ? t(e.message) : t('更新失败', 'Could not update'))
  } finally {
    editSaving.value = false
  }
}

// ---- 拖拽多选日期区间 ----
const dragging = ref(false)
const dragAnchor = ref<string | null>(null) // 起点 dateString
const dragRange = ref<Set<string>>(new Set()) // 当前选区（用于高亮）

function dateIndexInCalendar(dateStr: string): number {
  return calendarDays.value.findIndex((d) => d.dateString === dateStr)
}

function startDrag(day: CalendarDay, e?: MouseEvent) {
  dragging.value = true
  dragAnchor.value = day.dateString
  dragRange.value = new Set([day.dateString])
  // 记录点击坐标，供详情面板在格子旁定位
  if (e) lastClickPos = { x: e.clientX, y: e.clientY }
}

function extendDrag(day: CalendarDay) {
  if (!dragging.value || !dragAnchor.value) return
  const a = dateIndexInCalendar(dragAnchor.value)
  const b = dateIndexInCalendar(day.dateString)
  if (a < 0 || b < 0) return
  const [lo, hi] = a <= b ? [a, b] : [b, a]
  const set = new Set<string>()
  for (let i = lo; i <= hi; i++) set.add(calendarDays.value[i].dateString)
  dragRange.value = set
}

function endDrag() {
  if (!dragging.value) return
  dragging.value = false
  const range = [...dragRange.value]
  const anchor = dragAnchor.value
  dragAnchor.value = null
  if (range.length <= 1) {
    // 仅选中一天 -> 等同单击
    const only = anchor ? calendarDays.value.find((d) => d.dateString === anchor) : null
    dragRange.value = new Set()
    if (only) selectDate(only)
    return
  }
  // 多日 -> 打开批量表单
  openBatchDialog(range)
}

// ---- 批量区间表单 ----
const batchVisible = ref(false)
const batchDates = ref<string[]>([])
const batchReason = ref('')
// 起始日：整天 或 具体起止时间（00:00–24:00，精确到分钟）
const batchStartAllDay = ref(true)
const batchStartFrom = ref('00:00')
const batchStartTo = ref('23:59')
// 结束日：同上
const batchEndAllDay = ref(true)
const batchEndFrom = ref('00:00')
const batchEndTo = ref('23:59')
const batchSaving = ref(false)

function batchStartEffective() {
  if (batchStartAllDay.value) return { start: 0, end: MINUTES_PER_DAY }
  const s = hhmmToMinutes(batchStartFrom.value) ?? 0
  const e = hhmmToMinutes(batchStartTo.value) ?? MINUTES_PER_DAY
  return normalizeRange(s, e)
}
function batchEndEffective() {
  if (batchEndAllDay.value) return { start: 0, end: MINUTES_PER_DAY }
  const s = hhmmToMinutes(batchEndFrom.value) ?? 0
  const e = hhmmToMinutes(batchEndTo.value) ?? MINUTES_PER_DAY
  return normalizeRange(s, e)
}
function onBatchStartToChange() {
  const s = hhmmToMinutes(batchStartFrom.value)
  const e = hhmmToMinutes(batchStartTo.value)
  if (s == null || e == null) return
  if (e <= s) batchStartTo.value = minutesToHHMM(Math.min(MINUTES_PER_DAY, s + 60))
}
function onBatchEndToChange() {
  const s = hhmmToMinutes(batchEndFrom.value)
  const e = hhmmToMinutes(batchEndTo.value)
  if (s == null || e == null) return
  if (e <= s) batchEndTo.value = minutesToHHMM(Math.min(MINUTES_PER_DAY, s + 60))
}

function openBatchDialog(dates: string[]) {
  batchDates.value = dates
  batchReason.value = ''
  batchStartAllDay.value = true
  batchStartFrom.value = '00:00'
  batchStartTo.value = '23:59'
  batchEndAllDay.value = true
  batchEndFrom.value = '00:00'
  batchEndTo.value = '23:59'
  batchVisible.value = true
}

async function confirmBatch() {
  if (!batchReason.value.trim()) {
    ElMessage.warning(t('请填写原因', 'Enter a reason'))
    return
  }
  if (!batchDates.value.length) return
  const startRange = batchStartEffective()
  const endRange = batchEndEffective()
  batchSaving.value = true
  try {
    const sorted = [...batchDates.value].sort()
    const first = sorted[0]
    const last = sorted[sorted.length - 1]
    const payloads: Omit<ScheduleItem, 'id' | 'user_id'>[] = sorted.map((dateStr) => {
      const dt = new Date(dateStr)
      let range: { start: number; end: number }
      if (dateStr === first) range = startRange
      else if (dateStr === last) range = endRange
      else range = { start: 0, end: MINUTES_PER_DAY } // 中间日期 = 全天
      return {
        activity_name: batchReason.value.trim().slice(0, 255),
        remark: '',
        week_list: [1],
        weekday: dt.getDay(),
        start_min: range.start,
        end_min: range.end,
        schedule_date: dateStr,
      }
    })
    const count = await store.importBatch(payloads,{deduplicate:false})
    ElMessage.success(t(`已成功添加 ${count} 天日程`, `Added events for ${count} days`))
    batchVisible.value = false
    dragRange.value = new Set()
  } catch (err: any) {
    ElMessage.error(err?.message ? t(err.message) : t('添加失败', 'Could not add'))
  } finally {
    batchSaving.value = false
  }
}

function cancelBatch() {
  batchVisible.value = false
  dragRange.value = new Set()
}

// ---- 导出日历 ----
const exportVisible = ref(false)
const exportRange = ref<[string, string]>(['', ''])
const exportFormat = ref<ExportFormat>('csv')
const exportDateFormat = ref<DateFormat>('ymd')
const exportManual = ref(true)
const exportTrip = ref(true)

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function fmtYmd(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/** 当前查看月份的首/末日 */
function currentMonthRange(): [string, string] {
  const last = new Date(viewYear.value, viewMonth.value, 0).getDate()
  return [`${viewYear.value}-${pad2(viewMonth.value)}-01`, `${viewYear.value}-${pad2(viewMonth.value)}-${pad2(last)}`]
}

function openExport() {
  exportRange.value = currentMonthRange()
  exportFormat.value = 'csv'
  exportDateFormat.value = 'ymd'
  exportManual.value = true
  exportTrip.value = true
  exportVisible.value = true
}

/** 快捷日期范围：本月 / 未来 3 个月 / 今年 / 全部（按数据实际跨度） */
function setExportRange(kind: 'month' | 'next3' | 'year' | 'all') {
  const t = new Date()
  if (kind === 'month') {
    exportRange.value = currentMonthRange()
  } else if (kind === 'next3') {
    exportRange.value = [fmtYmd(t), fmtYmd(new Date(t.getFullYear(), t.getMonth() + 3, t.getDate()))]
  } else if (kind === 'year') {
    exportRange.value = [`${t.getFullYear()}-01-01`, `${t.getFullYear()}-12-31`]
  } else {
    const all = [...store.items.map((s) => (s.schedule_date || '').slice(0, 10)), ...group.myTrips.flatMap((p) => [(p.start_date || '').slice(0, 10), (p.end_date || '').slice(0, 10)])].filter(Boolean)
    if (!all.length) {
      exportRange.value = [`${t.getFullYear()}-01-01`, `${t.getFullYear()}-12-31`]
    } else {
      exportRange.value = [all.slice().sort()[0], all.slice().sort().at(-1)!]
    }
  }
}

/** 导出预览：所选范围内、按勾选内容生成的事件列表 */
const exportEvents = computed<CalendarEvent[]>(() => {
  const [from, to] = exportRange.value
  if (!from || !to) return []
  const events: CalendarEvent[] = []

  if (exportManual.value) {
    for (const s of store.items) {
      // 旅行派生的日程由「群组旅行」统一导出，避免重复
      if (isTripSchedule(s)) continue
      const d = (s.schedule_date || '').slice(0, 10)
      if (!d || d < from || d > to) continue
      const seg = minuteRangeToTimeRange(s.start_min, s.end_min)
      events.push({
        title: s.activity_name || t('忙碌', 'Busy'),
        date: d,
        endDate: d,
        startTime: seg.start,
        endTime: seg.end,
        allDay: seg.allDay,
        description: s.remark || '',
      })
    }
  }

  if (exportTrip.value) {
    for (const p of group.myTrips) {
      const ps = (p.start_date || '').slice(0, 10)
      const pe = (p.end_date || '').slice(0, 10)
      if (!ps || !pe) continue
      if (pe < from || ps > to) continue
      // 跨越范围边界的旅程裁剪到所选区间内
      const date = ps < from ? from : ps
      const endDate = pe > to ? to : pe
      events.push({
        title: `🧳 ${p.destination}`,
        date,
        endDate,
        startTime: '',
        endTime: '',
        allDay: true,
        description: [
          t(`状态：${p.status === 'confirmed' ? '已成团' : '待定'}`, `Status: ${p.status === 'confirmed' ? 'Confirmed' : 'Pending'}`),
          t(`完整区间：${ps} ~ ${pe}`, `Full date range: ${ps} – ${pe}`),
          p.note,
          p.share_link ? t(`整体安排：${p.share_link}`, `Shared plan: ${p.share_link}`) : '',
        ]
          .filter(Boolean)
          .join('\n'),
        url: p.share_link || '',
      })
    }
  }

  return events.sort((a, b) =>
    a.date === b.date ? (a.startTime || '').localeCompare(b.startTime || '') : a.date.localeCompare(b.date),
  )
})

function confirmExport() {
  if (!exportRange.value[0] || !exportRange.value[1]) {
    ElMessage.warning(t('请选择导出日期范围', 'Select a date range to export'))
    return
  }
  const events = exportEvents.value
  if (!events.length) {
    ElMessage.warning(t('所选范围内没有可导出的日程', 'No events to export in the selected range'))
    return
  }
  const base = t(`我的日历_${exportRange.value[0]}_${exportRange.value[1]}`, `My_calendar_${exportRange.value[0]}_${exportRange.value[1]}`)
  try {
    if (exportFormat.value === 'ics') {
      downloadText(buildIcs(events), `${base}.ics`, 'text/calendar;charset=utf-8')
    } else if (exportFormat.value === 'xlsx') {
      downloadBlob(buildXlsx(events, exportDateFormat.value), `${base}.xlsx`)
    } else {
      downloadText(buildCsv(events, exportDateFormat.value), `${base}.csv`, 'text/csv;charset=utf-8')
    }
    ElMessage.success(t(`已导出 ${events.length} 条日程`, `Exported ${events.length} events`))
    exportVisible.value = false
  } catch (e: any) {
    ElMessage.error(e?.message ? t(e.message) : t('导出失败', 'Could not export'))
  }
}

watch(()=>route.query.date,openCalendarDate)
onMounted(async () => {
  openCalendarDate(route.query.date)
  // Phones (R4): the agenda sits under the month, so open on today when no date was asked for.
  if (!panelOpen.value && window.matchMedia(PHONE_QUERY).matches) goToday()
  void store.load()
  // 加载我参与的旅行提案（我发起的 + 我已接受的），用于日历覆盖层
  try {
    await group.loadHomeData()
  } catch {
    // 旅行数据加载失败不影响个人日程功能
  }
  window.addEventListener('mouseup', endDrag)
  window.addEventListener('resize', onWindowResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('mouseup', endDrag)
  window.removeEventListener('resize', onWindowResize)
})

// Keep stable source labels; translate them when rendered.
registerMessages({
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
  <div class="calendar-page">
    <!-- 头部：标题 + 年月导航 -->
    <div class="page-head">
      <h2>{{ t('日历', 'Calendar') }}</h2>
      <input ref="uploadRef" type="file" accept=".ics,.ical" style="display: none" @change="onFileChange" />
      <el-dropdown trigger="click" placement="bottom-end" @command="onHeadCommand">
        <button type="button" class="more-btn" :aria-label="t('更多操作', 'More actions')" :disabled="importing || linkImporting"><span aria-hidden="true">•••</span></button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="import">{{ importing ? t('解析中…', 'Reading…') : t('导入日历', 'Import calendar') }}</el-dropdown-item>
            <el-dropdown-item command="link">{{ t('链接导入', 'Import from link') }}</el-dropdown-item>
            <el-dropdown-item command="export">{{ t('导出日历', 'Export calendar') }}</el-dropdown-item>
            <el-dropdown-item command="trips" divided>{{ t('新建旅行或加入旅行', 'New or join a trip') }}</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>

    <!-- 我的旅行：创建个人提案（一人也能成团）或凭邀请码加入他人旅行 -->
    <el-dialog v-model="tripVisible" :title="t('我的旅行', 'My trips')" width="min(520px, 92vw)">
      <el-form label-position="top">
        <el-form-item :label="t('去哪里', 'Where')">
          <el-input v-model="tripForm.destination" :placeholder="t('例如：土耳其', 'e.g. Türkiye')" maxlength="100" />
        </el-form-item>
        <el-form-item :label="t('什么时候', 'When')">
          <el-date-picker
            v-model="tripDates"
            type="daterange"
            value-format="YYYY-MM-DD"
            range-separator="—"
            :start-placeholder="t('开始日期', 'Start date')"
            :end-placeholder="t('结束日期', 'End date')"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item :label="t('备注（可选）', 'Notes (optional)')">
          <el-input v-model="tripForm.note" :placeholder="t('例如：想去卡帕多奇亚看热气球', 'e.g. Hot-air balloons in Cappadocia')" maxlength="300" />
        </el-form-item>
      </el-form>

      <el-alert
        v-if="tripConflictDays > 0"
        type="warning"
        :closable="false"
        show-icon
        :title="t(`这段 ${tripDayCount} 天里，有 ${tripConflictDays} 天已有日程安排`, `${tripConflictDays} of these ${tripDayCount} days already have commitments`)"
        :description="t('仍可继续创建；旅行期间会整天占用你的日历。', 'You can continue. This trip reserves full days on your calendar.')"
      />
      <el-alert
        v-else-if="tripDayCount > 0"
        type="success"
        :closable="false"
        show-icon
        :title="t(`共 ${tripDayCount} 天，这段时间你的日程是空的`, `No commitments recorded during these ${tripDayCount} days`)"
      />

      <el-divider>{{ t('或者，加入别人的旅行', 'Or join someone else\'s trip') }}</el-divider>
      <div class="trip-join" :style="{ display: 'flex', gap: '8px' }">
        <el-input v-model="joinCode" :placeholder="t('输入 6 位邀请码', 'Six-character invitation code')" maxlength="6" @keyup.enter="joinTrip" />
        <el-button :loading="tripJoining" @click="joinTrip">{{ t('加入', 'Join') }}</el-button>
      </div>

      <template #footer>
        <el-button @click="tripVisible = false">{{ t('取消', 'Cancel') }}</el-button>
        <el-button type="primary" :loading="tripCreating" @click="createMyTrip">{{ t('创建并开始规划', 'Create and start planning') }}</el-button>
      </template>
    </el-dialog>

    <!-- 导入预览 -->
    <el-dialog v-model="previewVisible" :title="t('导入预览', 'Import preview')" width="720px" @close="cancelImport">
      <template #header>
        <span>{{ t('导入预览（共', 'Import preview (') }} {{ previewList.length }} {{ t('条）', 'events)') }}</span>
      </template>
      <el-table :data="previewList" max-height="420" size="small" stripe>
        <el-table-column prop="activity_name" :label="t('活动名', 'Activity')" min-width="160" show-overflow-tooltip />
        <el-table-column prop="schedule_date" :label="t('日期', 'Date')" width="120" />
        <el-table-column :label="t('时间', 'Time')" min-width="160">
          <template #default="{ row }">{{ previewTime(row) }}</template>
        </el-table-column>
        <el-table-column prop="location" :label="t('位置', 'Location')" width="90" />
        <el-table-column prop="type" :label="t('类型', 'Type')" width="80" />
      </el-table>
      <template #footer>
        <el-button @click="cancelImport">{{ t('取消', 'Cancel') }}</el-button>
        <el-button type="primary" :loading="importing" @click="confirmImport">{{ t('确认导入', 'Confirm import') }}</el-button>
      </template>
    </el-dialog>

    <!-- 链接导入：粘贴订阅链接，由服务端抓取并登记 -->
    <el-dialog v-model="linkVisible" :title="t('链接导入日历', 'Import calendar from a link')" width="640px">
      <div class="link-form">
        <p class="link-tip"> {{ t('粘贴日历的', 'Paste a calendar ') }}<strong>{{ t('订阅 / 导出链接', 'subscription or export link') }}</strong>{{ t('（.ics 或 Google / Apple 日历订阅地址）， 由服务端自动抓取并记录，无需先下载文件再上传。高校课表订阅、Outlook「发布日历」链接均适用。', ' (.ics, Google or Apple calendar). The service retrieves it directly. University timetable subscriptions and published Outlook calendars are supported.') }} </p>
        <el-input
          v-model="linkUrl"
          placeholder="https://example.com/calendar.ics"
          clearable
          @keyup.enter="importFromLink"
        >
          <template #prepend>{{ t('链接', 'Link') }}</template>
        </el-input>
        <p class="link-tip link-tip-sub"> {{ t('抓取成功后进入「导入预览」，确认无误再写入日历；同一链接会登记到后台，可一键重新同步。', 'Review the retrieved events before importing them. Saved links can be refreshed later.') }} </p>

        <div class="subs-block">
          <div class="subs-head">
            <span>{{ t('后台已记录的订阅链接', 'Saved subscriptions') }}</span>
            <el-button text size="small" :loading="subsLoading" @click="loadSubscriptions"> {{ t('刷新', 'Refresh') }} </el-button>
          </div>
          <div v-if="subscriptions.length" class="subs-list">
            <div v-for="sub in subscriptions" :key="sub.id" class="subs-item">
              <div class="subs-info">
                <div class="subs-name">{{ sub.calendarName }}</div>
                <div class="subs-url" :title="sub.url">{{ sub.url }}</div>
                <div class="subs-meta"> {{ t('最近同步', 'Last synced') }} {{ formatSyncTime(sub.lastFetchedAt) }} {{ t('· 抓取', '· fetched') }} {{ sub.fetchCount }} {{ t('次 ·', 'times ·') }} {{ sub.lastEventCount }} {{ t('条事件', 'events') }} </div>
              </div>
              <div class="subs-ops">
                <el-button text size="small" @click="resyncSubscription(sub)">{{ t('重新同步', 'Sync again') }}</el-button>
                <el-button text type="danger" size="small" @click="removeSubscription(sub)"> {{ t('移除', 'Remove') }} </el-button>
              </div>
            </div>
          </div>
          <div v-else class="subs-empty">{{ t('暂无记录，成功抓取一次后会出现在这里', 'Successful calendar subscriptions will appear here.') }}</div>
        </div>
      </div>
      <template #footer>
        <el-button @click="linkVisible = false">{{ t('取消', 'Cancel') }}</el-button>
        <el-button type="primary" :loading="linkImporting" @click="importFromLink"> {{ t('抓取并预览', 'Fetch and preview') }} </el-button>
      </template>
    </el-dialog>

    <!-- 批量区间表单 -->
    <el-dialog v-model="batchVisible" :title="t('批量添加区间日程', 'Add a date range')" width="520px" @close="cancelBatch">
      <div class="batch-form">
        <p class="batch-tip"> {{ t('已选择', 'Selected') }} <strong>{{ batchDates.length }}</strong> {{ t('天：', 'days:') }} <span class="batch-range">{{ batchDates.slice().sort()[0] }}</span>
          ~
          <span class="batch-range">{{ batchDates.slice().sort().at(-1) }}</span>
          <br /> {{ t('起始日与结束日可分别设置时段（多选或连续区间），', 'Choose separate time ranges for the first and last days; ') }}<strong>{{ t('中间日期将标记为「全天」', 'days in between are marked all day') }}</strong>。
        </p>

        <el-form label-width="84px" size="small">
          <el-form-item :label="t('原因', 'Reason')">
            <el-input v-model="batchReason" :placeholder="t('如：欧洲旅行（所有人可见范围）', 'e.g. European trip (shared busy periods only)')" style="width: 100%" />
          </el-form-item>
          <el-form-item :label="t('起始日', 'First day')">
            <el-checkbox v-model="batchStartAllDay" style="margin-right: 12px">{{ t('整天', 'All day') }}</el-checkbox>
            <template v-if="!batchStartAllDay">
              <el-time-picker
                v-model="batchStartFrom"
                format="HH:mm"
                value-format="HH:mm"
                :placeholder="t('开始', 'Start')"
                size="small"
                style="width: 118px"
                :clearable="false"
              />
              <span class="range-sep">~</span>
              <el-time-picker
                v-model="batchStartTo"
                format="HH:mm"
                value-format="HH:mm"
                :placeholder="t('结束', 'End')"
                size="small"
                style="width: 118px"
                :clearable="false"
                @change="onBatchStartToChange"
              />
            </template>
          </el-form-item>

          <el-form-item :label="t('结束日', 'Last day')">
            <el-checkbox v-model="batchEndAllDay" style="margin-right: 12px">{{ t('整天', 'All day') }}</el-checkbox>
            <template v-if="!batchEndAllDay">
              <el-time-picker
                v-model="batchEndFrom"
                format="HH:mm"
                value-format="HH:mm"
                :placeholder="t('开始', 'Start')"
                size="small"
                style="width: 118px"
                :clearable="false"
              />
              <span class="range-sep">~</span>
              <el-time-picker
                v-model="batchEndTo"
                format="HH:mm"
                value-format="HH:mm"
                :placeholder="t('结束', 'End')"
                size="small"
                style="width: 118px"
                :clearable="false"
                @change="onBatchEndToChange"
              />
            </template>
          </el-form-item>
        </el-form>
      </div>
      <template #footer>
        <el-button @click="cancelBatch">{{ t('取消', 'Cancel') }}</el-button>
        <el-button type="primary" :loading="batchSaving" @click="confirmBatch">{{ t('确认添加', 'Add events') }}</el-button>
      </template>
    </el-dialog>

    <!-- 导出日历 -->
    <el-dialog v-model="exportVisible" :title="t('导出日历', 'Export calendar')" width="580px">
      <div class="export-form">
        <el-form label-width="92px" size="small">
          <el-form-item :label="t('导出日期', 'Export dates')">
            <el-date-picker
              v-model="exportRange"
              type="daterange"
              value-format="YYYY-MM-DD"
              range-separator="~"
              :start-placeholder="t('开始日期', 'Start date')"
              :end-placeholder="t('结束日期', 'End date')"
              style="width: 100%"
            />
          </el-form-item>
          <el-form-item :label="t('快捷选择', 'Quick selection')">
            <div class="quick-range">
              <el-button size="small" @click="setExportRange('month')">{{ t('本月', 'This month') }}</el-button>
              <el-button size="small" @click="setExportRange('next3')">{{ t('未来 3 个月', 'Next 3 months') }}</el-button>
              <el-button size="small" @click="setExportRange('year')">{{ t('今年', 'This year') }}</el-button>
              <el-button size="small" @click="setExportRange('all')">{{ t('全部', 'All') }}</el-button>
            </div>
          </el-form-item>
          <el-form-item :label="t('导出内容', 'Include')">
            <el-checkbox v-model="exportManual">{{ t('个人日程', 'Personal events') }}</el-checkbox>
            <el-checkbox v-model="exportTrip">{{ t('群组旅行（🧳）', 'Group trips (🧳)') }}</el-checkbox>
          </el-form-item>
          <el-form-item :label="t('文件格式', 'File format')">
            <el-radio-group v-model="exportFormat">
              <el-radio value="csv">{{ t('CSV（Apple 日历 / Excel）', 'CSV (Apple Calendar / Excel)') }}</el-radio>
              <el-radio value="ics">{{ t('ICS（Apple 日历推荐）', 'ICS (recommended for Apple Calendar)') }}</el-radio>
              <el-radio value="xlsx">XLSX（Excel）</el-radio>
            </el-radio-group>
          </el-form-item>
          <el-form-item v-if="exportFormat !== 'ics'" :label="t('日期写法', 'Date format')">
            <el-radio-group v-model="exportDateFormat">
              <el-radio value="ymd">{{ t('2026/09/03（中文系统）', '2026/09/03 (year/month/day)') }}</el-radio>
              <el-radio value="mdy">{{ t('09/03/2026（英文系统）', '09/03/2026 (month/day/year)') }}</el-radio>
            </el-radio-group>
          </el-form-item>
        </el-form>

        <p class="export-count"> {{ t('共', 'Total') }} <strong>{{ exportEvents.length }}</strong> {{ t('条事件', 'events') }} </p>
        <p class="export-tip">
          <template v-if="exportFormat === 'ics'"> {{ t('双击导出的 .ics 文件，或在 Apple 日历中选择「文件 → 导入」即可批量加入日程。', 'Open the exported .ics file, or choose File → Import in Apple Calendar.') }} </template>
          <template v-else-if="exportFormat === 'xlsx'"> {{ t('XLSX 仅用于 Excel 查看与编辑；Apple 日历不支持该格式，请在 Excel 中「另存为 CSV」后再导入。', 'XLSX is for Excel. For Apple Calendar, save it as CSV in Excel before importing.') }} </template>
          <template v-else> {{ t('在 Apple 日历中选择「文件 → 导入」，选中导出的 CSV 即可；CSV 也可直接用 Excel 打开。 若日期识别有误，请切换「日期写法」后重新导出。', 'Choose File → Import in Apple Calendar, or open the CSV in Excel. If dates are misread, choose another date format and export again.') }} </template>
        </p>
      </div>
      <template #footer>
        <el-button @click="exportVisible = false">{{ t('取消', 'Cancel') }}</el-button>
        <el-button type="primary" :disabled="!exportEvents.length" @click="confirmExport"> {{ t('导出文件', 'Export file') }} </el-button>
      </template>
    </el-dialog>

    <!-- 月历主体 -->
    <div class="tt-card calendar-container">
      <!-- 导航栏 -->
      <div class="cal-nav">
        <span class="nav-label">{{ yearMonthLabel }}</span>
        <div class="nav-group">
          <button class="nav-btn" :aria-label="t('上个月', 'Previous month')" @click="prevMonth">&lsaquo;</button>
          <button class="today-btn" @click="goToday">{{ t('今天', 'Today') }}</button>
          <button class="nav-btn" :aria-label="t('下个月', 'Next month')" @click="nextMonth">&rsaquo;</button>
        </div>
      </div>

      <!-- 图例 -->
      <div class="cal-legend">
        <span class="legend-item"><span class="legend-dot dot-trip-confirmed"></span>{{ t('旅行', 'Trips') }}</span>
        <span class="legend-item"><span class="legend-dot dot-trip-pending"></span>{{ t('待定旅行', 'Proposed trips') }}</span>
        <span class="legend-item"><span class="legend-dot dot-busy"></span>{{ t('忙碌时段', 'Commitments') }}</span>
      </div>

      <!-- 星期头 -->
      <div class="cal-grid cal-header">
        <div v-for="(d, i) in WEEKDAYS" :key="i" class="cal-cell head">{{ t(d) }}</div>
      </div>

      <!-- 日期格子 -->
      <div class="cal-grid cal-body">
        <div
          v-for="(day, idx) in calendarDays"
          :key="idx"
          class="cal-cell day-cell"
          :class="{
            'other-month': !day.isCurrentMonth,
            today: day.isToday,
            selected: selectedDay?.dateString === day.dateString,
            'has-schedule': store.datesWithSchedules.has(day.dateString),
            'has-trip-pending': tripForDay(day)?.status === 'pending',
            'has-trip-confirmed': tripForDay(day)?.status === 'confirmed',
            'in-range': dragRange.has(day.dateString),
            'drag-anchor': dragAnchor === day.dateString && dragging,
          }"
          @mousedown.prevent="startDrag(day, $event)"
          @mouseenter="extendDrag(day)"
        >
          <span class="day-num" :class="{ 'today-num': day.isToday }">
            {{ day.dayNum }}
          </span>
          <span class="day-dots" aria-hidden="true">
            <i v-if="tripForDay(day)?.status === 'confirmed'" class="dot-trip-confirmed"></i>
            <i v-if="tripForDay(day)?.status === 'pending'" class="dot-trip-pending"></i>
            <i v-if="store.datesWithSchedules.has(day.dateString)" class="dot-busy"></i>
          </span>
          <div v-if="tripForDay(day)" class="day-trip-badge" :class="tripForDay(day)?.status">
            <span class="trip-badge-text">🧳 {{ tripForDay(day)?.proposal.destination }}</span>
            <a
              v-if="tripForDay(day)?.proposal.share_link"
              class="trip-link-icon"
              :href="tripForDay(day)!.proposal.share_link"
              target="_blank"
              rel="noopener noreferrer"
              :title="t('打开整体安排链接', 'Open shared travel plan')"
              @click.stop
              @mousedown.stop
            >🔗</a>
          </div>
          <div v-if="dayActivities(day.dateString).length" class="day-activities">
            <div
              v-for="(act, i) in dayActivities(day.dateString).slice(0, 3)"
              :key="i"
              class="day-act"
            >
              <span class="day-act-range">{{ act.range }}</span>
              <span class="day-act-name">{{ act.name }}</span>
            </div>
            <div
              v-if="dayActivities(day.dateString).length > 3"
              class="day-act-more"
            >
              +{{ dayActivities(day.dateString).length - 3 }}
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 详情面板（跟随点击的格子定位） -->
    <Transition name="slide">
      <div
        v-if="panelOpen && selectedDay"
        ref="panelRef"
        class="detail-panel"
        :style="panelPos ? { top: `${panelPos.top}px`, left: `${panelPos.left}px` } : undefined"
      >
        <div class="panel-header">
          <div>
            <strong>{{ formatDate(selectedDay.date, { weekday: 'short', day: 'numeric', month: 'short' }) }}</strong>
            <span class="panel-weekday"> · {{ t(`${daySchedules.length} 项`, `${daySchedules.length} ${daySchedules.length === 1 ? 'item' : 'items'}`) }}</span>
          </div>
          <button class="close-btn" @click="closePanel">&times;</button>
        </div>

        <!-- 当天所属旅行：整体安排链接 -->
        <div v-if="selectedTrip" class="panel-trip-bar">
          <div class="panel-trip-main">
            <span class="panel-trip-icon">🧳</span>
            <div class="panel-trip-text">
              <div class="panel-trip-dest">
                {{ selectedTrip.proposal.destination }}
                <span class="panel-trip-status" :class="selectedTrip.status">
                  {{ selectedTrip.status === 'confirmed' ? t('已成团', 'Group confirmed') : t('待定', 'Pending') }}
                </span>
              </div>
              <div class="panel-trip-range">
                {{ selectedTrip.proposal.start_date }} ~ {{ selectedTrip.proposal.end_date }}
              </div>
            </div>
          </div>
          <a
            v-if="selectedTrip.proposal.share_link"
            :href="selectedTrip.proposal.share_link"
            target="_blank"
            rel="noopener noreferrer"
            class="panel-trip-link"
            :title="selectedTrip.proposal.share_link"
          >🔗 {{ selectedTrip.proposal.share_link }}</a>
          <span v-else class="panel-trip-link is-empty">{{ t('🔗 暂无共享计划链接', '🔗 No shared plan link') }}</span>
        </div>

        <!-- 该天已有日程列表 -->
        <div v-if="daySchedules.length" class="schedule-list">
          <component
            v-for="s in daySchedules"
            :key="s.id"
            :is="tripPlanPath(s) ? RouterLink : 'div'"
            :to="tripPlanPath(s)"
            class="sched-item"
            :class="{ 'sched-trip-link': tripPlanPath(s) }"
            :aria-label="tripPlanPath(s) ? t(`打开${s.activity_name || '群组旅程'}的旅程规划`, `Open the plan for ${s.activity_name || 'Group trip'}`) : undefined"
          >
            <!-- 编辑态 -->
            <div v-if="editingId === s.id" class="sched-edit">
              <el-input v-model="editName" size="small" :placeholder="t('活动名称', 'Activity name')" />
              <el-input v-model="editRemark" size="small" :placeholder="t('备注', 'Notes')" />
              <div class="range-row">
                <el-checkbox v-model="editAllDay" size="small" style="margin-right: 10px"> {{ t('全天', 'All day') }} </el-checkbox>
                <template v-if="!editAllDay">
                  <el-time-picker
                    v-model="editStart"
                    format="HH:mm"
                    value-format="HH:mm"
                    :placeholder="t('开始', 'Start')"
                    size="small"
                    style="width: 118px"
                    :clearable="false"
                  />
                  <span class="range-sep">~</span>
                  <el-time-picker
                    v-model="editEnd"
                    format="HH:mm"
                    value-format="HH:mm"
                    :placeholder="t('结束', 'End')"
                    size="small"
                    style="width: 118px"
                    :clearable="false"
                    @change="onEditEndChange"
                  />
                </template>
              </div>
              <div class="sched-edit-actions">
                <el-button size="small" :loading="editSaving" type="primary" @click="saveEdit">{{ t('保存', 'Save') }}</el-button>
                <el-button size="small" text @click="cancelEdit">{{ t('取消', 'Cancel') }}</el-button>
              </div>
            </div>
            <!-- 展示态 -->
            <template v-else>
              <div class="sched-info">
                <span class="sched-name">
                  {{ s.activity_name || t('忙碌', 'Busy') }}
                  <em v-if="isTripSchedule(s)" class="sched-trip-badge">{{ t('群组旅程', 'Group trip') }}</em>
                </span>
                <span class="sched-sections">
                  <em>{{ formatRange(s.start_min, s.end_min) }}</em>
                </span>
                <span v-if="s.remark" class="sched-remark">{{ s.remark }}</span>
              </div>
              <div class="sched-ops">
                <span v-if="isTripSchedule(s)" class="sched-trip-tip">{{ tripPlanPath(s) ? t('查看旅程规划 ›', 'Open trip plan ›') : t('旅程关联信息缺失', 'Trip link is missing') }}</span>
                <template v-else>
                  <el-button text size="small" @click="startEdit(s)">{{ t('编辑', 'Edit') }}</el-button>
                  <el-button text type="danger" size="small" @click="delSchedule(s.id)">{{ t('删除', 'Delete') }}</el-button>
                </template>
              </div>
            </template>
          </component>
        </div>
        <div v-else class="empty-hint">{{ t('当天暂无安排', 'No plans for this day') }}</div>

        <!-- 添加新日程表单 -->
        <div class="add-form">
          <h4>{{ t('添加忙碌时段', 'Add a busy period') }}</h4>
          <el-form :inline="true" size="small">
            <el-form-item :label="t('忙碌时间', 'Busy time')">
              <el-checkbox v-model="formAllDay" style="margin-right: 12px">{{ t('全天', 'All day') }}</el-checkbox>
              <template v-if="!formAllDay">
                <el-time-picker
                  v-model="formStart"
                  format="HH:mm"
                  value-format="HH:mm"
                  :placeholder="t('开始', 'Start')"
                  size="small"
                  style="width: 118px"
                  :clearable="false"
                />
                <span class="range-sep">~</span>
                <el-time-picker
                  v-model="formEnd"
                  format="HH:mm"
                  value-format="HH:mm"
                  :placeholder="t('结束', 'End')"
                  size="small"
                  style="width: 118px"
                  :clearable="false"
                  @change="onFormEndChange"
                />
              </template>
            </el-form-item>
          </el-form>
          <el-form :inline="true" size="small">
            <el-form-item :label="t('活动', 'Activity')">
              <el-input v-model="activity" :placeholder="t('如：上课（仅自己可见）', 'e.g. Class (visible only to you)')" style="width: 220px" />
            </el-form-item>
            <el-form-item :label="t('备注', 'Notes')">
              <el-input v-model="remark" :placeholder="t('可选', 'Optional')" style="width: 160px" />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :loading="saving" @click="addSchedule">{{ t('添加', 'Add') }}</el-button>
            </el-form-item>
          </el-form>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.calendar-page {
  position: relative;
  min-height: 600px;
}

/* ---- 月历容器 ---- */
.calendar-container {
  max-width: 900px;
  background: var(--tt-surface);
  border: 1px solid var(--tt-border);
  border-radius: 16px;
  padding: 16px 20px 20px;
  box-shadow: 0 1px 2px 0 rgba(60, 64, 67, 0.05);
}

.page-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 20px;
}
.page-head h2 {
  margin: 0 0 4px;
}
.page-head p {
  margin: 0;
  color: var(--tt-text-secondary);
  font-size: 13px;
}
.head-actions {
  flex-shrink: 0;
  padding-top: 4px;
  display: flex;
  gap: 8px;
}

.cal-nav {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
  padding: 0 4px;
}

.today-btn {
  padding: 8px 16px;
  border-radius: 999px;
  border: 1px solid var(--tt-border);
  background: var(--tt-surface);
  color: var(--tt-ink);
  font-weight: 500;
  font-size: 13px;
  cursor: pointer;
  transition: all 0.15s ease;
}
.today-btn:hover {
  background: var(--tt-surface-hover);
}

.nav-btn {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: none;
  background: transparent;
  font-size: 18px;
  cursor: pointer;
  color: var(--tt-text-secondary);
  transition: all 0.15s ease;
  display: flex;
  align-items: center;
  justify-content: center;
}
.nav-btn:hover {
  background: var(--tt-surface-hover);
}

.nav-label {
  font-size: 18px;
  font-weight: 500;
  color: var(--tt-ink);
  letter-spacing: 0;
  margin: 0 8px;
}

/* ---- 网格 ---- */
.cal-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 0;
  border-left: 1px solid var(--tt-border);
}

.cal-header .cal-cell {
  text-align: center;
  padding: 8px 0;
  font-size: 11px;
  font-weight: 500;
  color: #70757a;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  border-bottom: 1px solid var(--tt-border);
  border-right: 1px solid var(--tt-border);
}

.cal-body {
  border-top: 1px solid var(--tt-border);
}

.cal-cell.day-cell {
  min-height: 100px;
  border-right: 1px solid var(--tt-border);
  border-bottom: 1px solid var(--tt-border);
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  cursor: pointer;
  position: relative;
  background: var(--tt-surface);
  transition: background 0.15s ease;
  padding: 8px 6px 4px;
  gap: 3px;
  overflow: hidden;
  border-radius: 0;
  aspect-ratio: auto;
}

.day-num {
  font-size: 12px;
  font-weight: 500;
  color: var(--tt-ink);
  line-height: 1;
  align-self: flex-start;
  padding: 4px 6px;
  border-radius: 50%;
}

.day-activities {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-top: 2px;
}
.day-act {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
  background: #e8f0fe;
  border-radius: 4px;
  padding: 3px 6px;
  overflow: hidden;
}
.day-act-range {
  font-size: 10px;
  font-weight: 600;
  color: #1967d2;
  white-space: nowrap;
}
.day-act-name {
  font-size: 11px;
  color: var(--tt-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.day-act-more {
  font-size: 10px;
  color: var(--tt-text-secondary);
  text-align: center;
  font-weight: 500;
}

/* 旅程派生的日程：个人日历只读 */
.sched-trip-badge {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 6px;
  font-size: 10px;
  font-style: normal;
  font-weight: 700;
  color: #5e35b1;
  background: rgba(179, 157, 219, 0.18);
  vertical-align: middle;
}
.sched-trip-tip {
  font-size: 11px;
  color: var(--tt-text-secondary);
  white-space: nowrap;
}
.cal-cell.day-cell:hover {
  background: var(--tt-surface-hover);
}
.cal-cell.day-cell.other-month .day-num {
  color: #70757a;
}
.cal-cell.day-cell.selected:not(.has-schedule) {
  background: #e8f0fe;
  border-color: #8ab4f8;
}

/* 今天高亮 —— Google Blue 圆圈 */
.cal-cell.day-cell.today {
  background: transparent;
}
.cal-cell.day-cell.today .today-num {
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

/* 有日程的日期 —— 不再整体变红，仅通过活动条显示 */
.cal-cell.day-cell.has-schedule {
  background: var(--tt-surface);
  border-color: var(--tt-border);
}
.cal-cell.day-cell.has-schedule .day-num {
  color: var(--tt-ink);
}
.cal-cell.day-cell.has-schedule:hover {
  background: var(--tt-surface-hover);
}
.cal-cell.day-cell.other-month.has-schedule {
  background: var(--tt-surface);
}
.cal-cell.day-cell.other-month.has-schedule .day-num {
  color: #70757a;
}

/* 拖拽选区高亮 */
.cal-cell.day-cell.in-range {
  background: #e8f0fe;
  border-color: #8ab4f8;
}
.cal-cell.day-cell.in-range .day-num {
  color: #1967d2;
}
.cal-cell.day-cell.drag-anchor {
  background: #d2e3fc;
  border-color: #1967d2;
  box-shadow: inset 0 0 0 2px #8ab4f8;
}

/* ---- 旅行提案覆盖层 ---- */
/* 待定旅行（黄色） */
.cal-cell.day-cell.has-trip-pending:not(.has-schedule) {
  background: var(--tt-surface);
}
.cal-cell.day-cell.has-trip-pending.has-schedule {
  box-shadow: none;
}
/* 已成团旅行（浅紫色） */
.cal-cell.day-cell.has-trip-confirmed:not(.has-schedule) {
  background: var(--tt-surface);
}
.cal-cell.day-cell.has-trip-confirmed.has-schedule {
  box-shadow: none;
}
/* 旅行标记徽章 */
.day-trip-badge {
  font-size: 11px;
  line-height: 1.3;
  padding: 3px 6px;
  border-radius: 4px;
  margin-top: 2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.day-trip-badge.pending {
  background: #fef3c7;
  color: #b45309;
}
.day-trip-badge.confirmed {
  background: #ede7f6;
  color: #5e35b1;
  font-weight: 500;
}

/* ---- 图例 ---- */
.cal-legend {
  display: flex;
  gap: 16px;
  padding: 4px 4px 12px;
  font-size: 12px;
  color: var(--tt-text-secondary);
  flex-wrap: wrap;
}
.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.legend-dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
  border: none;
}
.legend-dot.dot-busy {
  background: var(--tt-success);
}
.legend-dot.dot-trip-pending {
  background: var(--tt-accent);
}
.legend-dot.dot-trip-confirmed {
  background: var(--tt-primary);
}

/* ---- 批量表单 ---- */
.batch-form {
  font-size: 13px;
}
.batch-tip {
  margin: 0 0 16px;
  padding: 12px 14px;
  background: var(--tt-surface-soft);
  border-radius: var(--tt-radius-md);
  line-height: 1.6;
  color: var(--tt-text-secondary);
}
.batch-tip strong {
  color: var(--tt-ink);
}
.batch-range {
  font-weight: 700;
  color: var(--tt-ink);
}

/* ---- 导出表单 ---- */
.export-form {
  font-size: 13px;
}
.quick-range {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.export-form .el-checkbox {
  margin-right: 16px;
}
.export-count {
  margin: 4px 0 10px;
  padding: 10px 14px;
  background: var(--tt-surface-soft);
  border-radius: var(--tt-radius-md);
  color: var(--tt-text-secondary);
}
.export-count strong {
  color: var(--tt-ink);
  font-size: 15px;
}
.export-tip {
  margin: 0;
  line-height: 1.7;
  color: var(--tt-text-secondary);
  font-size: 12px;
}

/* ---- 链接导入 ---- */
.link-form {
  font-size: 13px;
}
.link-tip {
  margin: 0 0 12px;
  padding: 12px 14px;
  background: var(--tt-surface-soft);
  border-radius: var(--tt-radius-md);
  line-height: 1.7;
  color: var(--tt-text-secondary);
}
.link-tip strong {
  color: var(--tt-ink);
}
.link-tip-sub {
  margin: 10px 0 16px;
  padding: 10px 14px;
  font-size: 12px;
}

.subs-block {
  border-top: 1px solid var(--tt-border);
  padding-top: 12px;
}
.subs-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-weight: 600;
  color: var(--tt-ink);
  margin-bottom: 8px;
}
.subs-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 240px;
  overflow-y: auto;
}
.subs-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  background: var(--tt-surface-soft);
  border-radius: var(--tt-radius-md);
}
.subs-info {
  min-width: 0;
}
.subs-name {
  font-weight: 600;
  color: var(--tt-ink);
  font-size: 13px;
}
.subs-url {
  margin-top: 2px;
  font-size: 12px;
  color: var(--tt-ink);
  word-break: break-all;
}
.subs-meta {
  margin-top: 4px;
  font-size: 11px;
  color: var(--tt-text-secondary);
}
.subs-ops {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  flex-shrink: 0;
}
.subs-empty {
  padding: 16px 0;
  text-align: center;
  font-size: 12px;
  color: var(--tt-text-secondary);
}

/* ---- 详情面板（fixed，跟随点击格子定位） ---- */
.detail-panel {
  position: fixed;
  width: 400px;
  max-height: calc(100vh - 120px);
  overflow-y: auto;
  background: var(--tt-surface);
  border: none;
  border-radius: var(--tt-radius-lg);
  padding: 24px;
  box-shadow: var(--tt-shadow-float);
  z-index: 1000;
}

.panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--tt-border);
}
.panel-header strong {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--tt-ink);
}
.panel-weekday {
  color: var(--tt-text-secondary);
  font-size: 13px;
  margin-left: 6px;
  font-weight: 500;
}
.close-btn {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: none;
  background: var(--tt-surface-soft);
  font-size: 20px;
  cursor: pointer;
  color: var(--tt-ink);
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s ease;
}
.close-btn:hover {
  background: var(--tt-primary-light);
  color: var(--tt-ink);
}

.schedule-list {
  margin-bottom: 20px;
}
.sched-item {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  padding: 14px;
  background: var(--tt-surface-soft);
  border-radius: var(--tt-radius-md);
  margin-bottom: 8px;
  border: none;
}
.sched-trip-link {
  color: inherit;
  text-decoration: none;
  cursor: pointer;
}
.sched-trip-link:hover {
  background: var(--tt-primary-light);
}
.sched-trip-link .sched-trip-tip {
  color: var(--tt-ink);
  font-weight: 600;
}
.sched-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.sched-name {
  font-weight: 600;
  font-size: 14px;
  color: var(--tt-ink);
}
.sched-sections em {
  font-style: normal;
  font-size: 12px;
  color: var(--tt-text-secondary);
  margin-right: 6px;
  font-weight: 500;
}
.sched-remark {
  font-size: 12px;
  color: var(--tt-text-secondary);
}

.sched-ops {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex-shrink: 0;
}

/* 编辑态 */
.sched-edit {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
}
.sched-edit .range-row {
  display: flex;
  align-items: center;
  gap: 4%;
}
/* 起止时间之间的分隔符：编辑态、新增表单、批量表单共用 */
.range-sep {
  margin: 0 6px;
  color: var(--tt-text-secondary);
  font-weight: 600;
}
.sched-edit-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}

.empty-hint {
  text-align: center;
  color: var(--tt-text-secondary);
  padding: 28px 0;
  font-size: 14px;
  font-weight: 500;
}

.add-form {
  border-top: 1px solid var(--tt-border);
  padding-top: 18px;
}
.add-form h4 {
  margin: 0 0 14px;
  font-size: 15px;
  font-weight: 700;
  color: var(--tt-ink);
  letter-spacing: -0.01em;
}

/* ---- 面板滑入动画 ---- */
.slide-enter-active,
.slide-leave-active {
  transition: all 0.28s cubic-bezier(0.4, 0, 0.2, 1);
}
.slide-enter-from,
.slide-leave-to {
  opacity: 0;
  transform: translateX(24px);
}

/* ============================================================
   移动端适配（≤ 768px）
   ============================================================ */
@media (max-width: 768px) {
  .calendar-page {
    min-height: auto;
  }

  /* 页面头部 */
  .page-head {
    gap: 12px;
  }
  .page-head p {
    font-size: 12px;
  }
  .head-actions {
    width: 100%;
  }
  .head-actions .el-button {
    flex: 1;
  }
  .export-form .el-form-item__label {
    width: 76px !important;
    font-size: 12px;
  }
  .export-form .el-radio-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
    align-items: flex-start;
  }

  /* 月历容器 */
  .calendar-container {
    max-width: 100%;
    padding: 12px;
  }

  /* 月历导航 */
  .cal-nav {
    gap: 6px;
    margin-bottom: 12px;
  }
  .nav-btn {
    width: 28px;
    height: 28px;
    font-size: 16px;
  }
  .nav-label {
    font-size: 16px;
  }
  .today-btn {
    padding: 6px 12px;
    font-size: 12px;
  }

  /* 图例 */
  .cal-legend {
    gap: 10px;
    font-size: 11px;
    padding: 4px 0 10px;
  }

  /* 月历网格 */
  .cal-grid {
    gap: 0;
  }
  .cal-header .cal-cell {
    padding: 5px 0;
    font-size: 9px;
    letter-spacing: 0;
  }
  .cal-cell.day-cell {
    min-height: 56px;
    border-radius: 0;
    padding: 3px 3px 2px;
    gap: 2px;
  }
  .day-num {
    font-size: 11px;
    padding: 2px 3px;
  }
  .cal-cell.day-cell.today .today-num {
    width: 22px;
    height: 22px;
    font-size: 11px;
  }

  /* 日期格子内活动 */
  .day-act {
    padding: 2px 4px;
  }
  .day-act-range {
    font-size: 8px;
  }
  .day-act-name {
    font-size: 8px;
  }
  .day-act-more {
    font-size: 8px;
  }
  .day-trip-badge {
    font-size: 8px;
    padding: 2px 3px;
  }

  /* 详情面板 → 全屏覆盖（!important 覆盖 JS 内联定位） */
  .detail-panel {
    position: fixed;
    top: 0 !important;
    left: 0 !important;
    right: 0;
    bottom: 0;
    width: 100%;
    max-height: 100vh;
    border-radius: 0;
    padding: 16px;
    z-index: 2000;
    overflow-y: auto;
  }

  .panel-header {
    margin-bottom: 14px;
    padding-bottom: 12px;
  }
  .panel-header strong {
    font-size: 16px;
  }

  /* 日程列表 */
  .sched-item {
    padding: 10px;
    flex-direction: column;
    gap: 8px;
  }
  .sched-ops {
    flex-direction: row;
    align-self: flex-end;
  }

  /* 添加表单 */
  .add-form {
    padding-top: 14px;
  }
  .add-form h4 {
    font-size: 14px;
    margin-bottom: 10px;
  }

  /* 批量表单提示 */
  .batch-tip {
    font-size: 12px;
    padding: 10px 12px;
    margin-bottom: 12px;
  }

  /* 弹窗表格移动端适配 */
  .el-dialog .el-table {
    max-height: 50vh !important;
    font-size: 12px;
  }

  /* 批量表单 label 宽度适配 */
  .batch-form .el-form-item__label {
    width: 72px !important;
    font-size: 12px;
  }
}

.calendar-container{max-width:none;background:var(--tt-surface);border:1px solid var(--tt-border);border-radius:10px;box-shadow:none;padding:22px 24px}.page-head{padding:5px 0 8px;margin-bottom:26px}.page-head h2{font-size:31px;font-weight:750;letter-spacing:-.03em}.page-head p{font-size:12px;line-height:1.9;margin-top:10px}.head-actions{gap:8px;flex-wrap:wrap;justify-content:flex-end}.head-actions .el-button{font-size:11px}.nav-label{font-family:'DM Sans',var(--tt-font-sans);font-size:24px;font-weight:600;color:var(--tt-ink)}.today-btn{border-radius:6px;background:var(--tt-surface);font-size:11px}.cal-nav{margin-bottom:24px}.nav-btn{color:var(--tt-text-secondary)}.calendar-page :deep(.el-tabs__item){font-size:12px}
@media(max-width:760px){.calendar-container{padding:15px 9px;border-radius:8px}.page-head h2{font-size:27px}.page-head p{font-size:11px}.head-actions{justify-content:flex-start}.head-actions .el-button+.el-button{margin-left:0}.nav-label{font-size:21px}.cal-nav{padding:0 4px;gap:5px;flex-wrap:wrap}.today-btn{padding:8px 10px}}

/* R4 (Figma 147:1387): one header row, one nav row, dots on phones */
.more-btn{display:grid;place-items:center;width:44px;height:44px;border:1px solid var(--tt-border);border-radius:var(--tt-radius-full);background:var(--tt-surface);color:var(--tt-ink);font-size:14px;letter-spacing:.08em;cursor:pointer}
.more-btn:disabled{opacity:.5;cursor:default}
.cal-nav{justify-content:space-between}
.nav-group{display:flex;align-items:center;gap:var(--tt-space-sm)}
.nav-group .nav-btn{display:grid;place-items:center;width:36px;height:36px;padding:0;border:1px solid var(--tt-border);border-radius:var(--tt-radius-full);background:var(--tt-surface);font-size:20px;line-height:1}
.legend-dot{border-radius:var(--tt-radius-full)}
.day-dots{display:none}
@media(max-width:760px){
  .calendar-container .cal-nav{flex-wrap:nowrap;padding:0 4px}
  .calendar-container .nav-label{font-size:19px;white-space:nowrap}
  .calendar-container .cal-cell,.calendar-container .cal-grid{border:0;box-shadow:none}
  .calendar-container .cal-cell.head{background:transparent;font-size:11px;color:var(--tt-text-muted)}
  .calendar-container .cal-cell.day-cell{min-height:52px;padding:4px 0;display:flex;flex-direction:column;align-items:center;gap:4px;background:transparent;border-color:transparent}
  .calendar-container .cal-cell.day-cell .day-trip-badge,.calendar-container .cal-cell.day-cell .day-activities{display:none}
  .calendar-container .cal-cell.day-cell .day-num{display:grid;place-items:center;width:32px;height:32px;margin:0;border-radius:var(--tt-radius-full);font-size:15px;font-weight:500;color:var(--tt-ink);background:transparent}
  .calendar-container .cal-cell.day-cell.other-month .day-num{color:var(--tt-text-muted)}
  .calendar-container .cal-cell.day-cell.today .day-num{box-shadow:inset 0 0 0 2px var(--tt-primary);color:var(--tt-ink)}
  .calendar-container .cal-cell.day-cell.selected .day-num{background:var(--tt-ink);color:var(--tt-bg);box-shadow:none}
  .calendar-container .cal-cell.day-cell[class],.calendar-container .cal-cell.day-cell[class]:hover{background:transparent;box-shadow:none}
  .day-dots{display:flex;gap:3px;height:5px}
  .day-dots i{width:5px;height:5px;border-radius:var(--tt-radius-full)}
  .day-dots .dot-trip-confirmed{background:var(--tt-primary)}
  .day-dots .dot-trip-pending{background:var(--tt-accent)}
  .day-dots .dot-busy{background:var(--tt-success)}
  .detail-panel{position:static;width:auto;max-height:none;margin-top:var(--tt-space-lg);padding:var(--tt-space-base);box-shadow:none;border:1px solid var(--tt-border)}
}
</style>

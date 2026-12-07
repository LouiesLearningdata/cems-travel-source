import { t } from './i18n/index'

export const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

/** 一天的分钟总数：00:00 = 0，24:00 = 1440。时段可选范围为 00:00 ~ 24:00，精确到分钟 */
export const MINUTES_PER_DAY = 1440

export const FULL_DAY_LABEL = '全天'

/** 一个时间区间（单位：分钟，0 = 00:00，1440 = 24:00） */
export interface TimeRange {
  start: number
  end: number
}

/** 分钟 → HH:mm（1440 显示为 24:00） */
export function minutesToHHMM(m: number): string {
  const v = clampMinute(m)
  const h = Math.floor(v / 60)
  const mm = v % 60
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

/** HH:mm → 分钟；格式非法或超出一天范围返回 null */
export function hhmmToMinutes(t: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec((t || '').trim())
  if (!m) return null
  const v = Number(m[1]) * 60 + Number(m[2])
  return v >= 0 && v <= MINUTES_PER_DAY ? v : null
}

function clampMinute(m: number): number {
  if (!Number.isFinite(m)) return 0
  return Math.max(0, Math.min(MINUTES_PER_DAY, Math.round(m)))
}

/** 是否覆盖一整天（00:00–24:00） */
export function isFullDay(start: number, end: number): boolean {
  return start <= 0 && end >= MINUTES_PER_DAY
}

/**
 * 区间文本：全天显示「全天」/ All day（随界面语言），否则 "09:15–13:40"。
 * 结束为 24:00 时也视为全天，避免出现「00:00–24:00」这种冗余写法。
 */
export function formatRange(start: number, end: number): string {
  if (isFullDay(start, end)) return t(FULL_DAY_LABEL, 'All day')
  return `${minutesToHHMM(start)}–${minutesToHHMM(end)}`
}

/**
 * 归一化区间：裁剪到 [0, 1440]，并保证 end > start。
 * 两端相等时向后顺延 1 分钟（避免出现 0 长度的日程）。
 */
export function normalizeRange(start: number, end: number): TimeRange {
  let s = clampMinute(start)
  let e = clampMinute(end)
  if (e < s) [s, e] = [e, s]
  if (e === s) e = Math.min(MINUTES_PER_DAY, s + 1)
  return { start: s, end: e }
}

/** 合并重叠或首尾相接的区间（输入无需有序） */
export function mergeRanges(ranges: TimeRange[]): TimeRange[] {
  const valid = (ranges || [])
    .map((r) => normalizeRange(r.start, r.end))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start)
  if (!valid.length) return []
  const out: TimeRange[] = [{ ...valid[0] }]
  for (let i = 1; i < valid.length; i++) {
    const cur = valid[i]
    const last = out[out.length - 1]
    if (cur.start <= last.end) {
      last.end = Math.max(last.end, cur.end)
    } else {
      out.push({ ...cur })
    }
  }
  return out
}

/**
 * 从 base 区间集合中挖去 cuts，返回剩余的空闲区间。
 * 用于「一天 24 小时」减去所有人的忙碌并集 = 全员共同空闲。
 */
export function subtractRanges(base: TimeRange[], cuts: TimeRange[]): TimeRange[] {
  const merged = mergeRanges(cuts || [])
  if (!merged.length) return mergeRanges(base || [])
  const out: TimeRange[] = []
  for (const seg of mergeRanges(base || [])) {
    let cursor = seg.start
    for (const cut of merged) {
      if (cut.end <= cursor) continue
      if (cut.start >= seg.end) break
      if (cut.start > cursor) out.push({ start: cursor, end: Math.min(cut.start, seg.end) })
      cursor = Math.max(cursor, cut.end)
      if (cursor >= seg.end) break
    }
    if (cursor < seg.end) out.push({ start: cursor, end: seg.end })
  }
  return out.filter((r) => r.end > r.start)
}

/** 一天中除去忙碌区间后的共同空闲时段 */
export function freeRangesOfDay(busy: TimeRange[]): TimeRange[] {
  return subtractRanges([{ start: 0, end: MINUTES_PER_DAY }], busy)
}

// ---- 月历工具 ----

export interface CalendarDay {
  date: Date
  dayNum: number
  isCurrentMonth: boolean
  isToday: boolean
  dateString: string // 'YYYY-MM-DD'
}

/** 获取某年某月的日历格子（含上月/下月填充）
 *  参数约定：year 公历年，month 为 1-based 月份（1=1月, 12=12月）。
 *  内部转 0-based 喂给 Date，避免调用方错位。
 */
export function getCalendarDays(year: number, month: number): CalendarDay[] {
  const monthIndex0 = month - 1 // 转为 0-based
  const first = new Date(year, monthIndex0, 1)
  const last = new Date(year, monthIndex0 + 1, 0)
  const startPad = first.getDay() // 周日=0
  const endPad = 6 - last.getDay()
  const today = new Date()
  const todayStr = fmtDate(today)

  const days: CalendarDay[] = []

  // 上月填充
  const prevLast = new Date(year, monthIndex0, 0)
  for (let i = startPad - 1; i >= 0; i--) {
    const d = new Date(year, monthIndex0 - 1, prevLast.getDate() - i)
    days.push({ date: d, dayNum: d.getDate(), isCurrentMonth: false, isToday: false, dateString: fmtDate(d) })
  }

  // 当月
  for (let d = 1; d <= last.getDate(); d++) {
    const dd = new Date(year, monthIndex0, d)
    const ds = fmtDate(dd)
    days.push({ date: dd, dayNum: d, isCurrentMonth: true, isToday: ds === todayStr, dateString: ds })
  }

  // 下月填充
  for (let d = 1; d <= endPad; d++) {
    const dd = new Date(year, monthIndex0 + 1, d)
    days.push({ date: dd, dayNum: d, isCurrentMonth: false, isToday: false, dateString: fmtDate(dd) })
  }

  return days
}

function fmtDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/* ============================================================
   旅程规划（Trip Planning）
   ============================================================ */

/** 旅行风格（单选；与 server/src/agent/styleAgent.ts 的 TRIP_STYLES 保持一致） */
export interface TripStyleDef {
  key: string
  label: string
  desc: string
  /** 每日地点数 */
  dailyPoiCount: number
  /** 典型作息 */
  activeHours: [string, string]
}

export const TRIP_STYLES: TripStyleDef[] = [
  { key: 'intensive', label: '🔥 特种兵', desc: '高强度、地标全覆盖、早出晚归', dailyPoiCount: 6, activeHours: ['07:00', '23:00'] },
  { key: 'relaxed', label: '🌿 休闲出游', desc: '低强度、小众慢游、留白多', dailyPoiCount: 3, activeHours: ['10:00', '20:00'] },
  { key: 'couple', label: '💑 情侣出游', desc: '浪漫观景、私密餐厅、拍照点', dailyPoiCount: 3, activeHours: ['11:00', '22:00'] },
  { key: 'family', label: '👨‍👩‍👧 家庭旅行', desc: '亲子、少步行、含午休', dailyPoiCount: 3, activeHours: ['09:30', '19:00'] },
  { key: 'friends', label: '🎒 朋友结伴', desc: '社交、夜生活、户外、美食', dailyPoiCount: 4, activeHours: ['10:00', '23:00'] },
  { key: 'photography', label: '📸 摄影打卡', desc: '机位、黄金时段、日出日落', dailyPoiCount: 4, activeHours: ['06:00', '20:00'] },
  { key: 'culture', label: '🏛️ 深度文化', desc: '博物馆、历史、本地体验', dailyPoiCount: 4, activeHours: ['10:00', '19:00'] },
]

/** 费用类别 */
export const EXPENSE_CATEGORIES: { key: string; label: string }[] = [
  { key: 'food', label: '🍽️ 餐饮' },
  { key: 'transport', label: '🚆 交通' },
  { key: 'accommodation', label: '🏨 住宿' },
  { key: 'ticket', label: '🎫 门票' },
  { key: 'activity', label: '🎡 活动' },
  { key: 'shopping', label: '🛍️ 购物' },
  { key: 'other', label: '📝 其他' },
]

/** 预订类型 */
export const BOOKING_TYPES: { key: string; label: string }[] = [
  { key: 'flight', label: '✈️ 机票' },
  { key: 'hotel', label: '🏨 酒店' },
  { key: 'train', label: '🚆 火车' },
  { key: 'bus', label: '🚌 大巴' },
  { key: 'car', label: '🚗 自驾' },
  { key: 'other', label: '📌 其他' },
]

/** 预订来源 */
export const BOOKING_SOURCE = { manual: 'manual', ai: 'ai', ctrip: 'ctrip' } as const

/** 预订类型图标（label 开头的 emoji） */
export function bookingTypeIcon(key: string): string {
  return BOOKING_TYPES.find((b) => b.key === key)?.label.split(' ')[0] || '📌'
}
/** 预订类型名称（随界面语言） */
export function bookingTypeLabel(key: string): string {
  return t(BOOKING_TYPES.find((b) => b.key === key)?.label || key)
}
/** 旅伴昵称；不在成员列表里时显示「旅人」（随界面语言） */
export function memberNickname(members: { uid: string; nickname: string }[], uid: string): string {
  return members.find((m) => m.uid === uid)?.nickname || t('旅人')
}

/**
 * 固定汇率（2026-09-14 人民币汇率中间价快照）。
 * 结算统一折算为 CNY 基准；长期固定，不随市场波动。
 */
export const FIXED_RATES: Record<string, number> = {
  EUR: 7.8367,
  GBP: 9.121,
  CNY: 1.0,
}

/** 记账/预订可选币种 */
export const CURRENCY_OPTIONS = ['EUR', 'GBP', 'CNY', 'USD'] as const

/** 地图服务商偏好（localStorage key） */
export const MAP_PROVIDER_KEY = 'tt:map-provider'

/** 行程地图底图偏好（localStorage key） */
export const BASE_MAP_KEY = 'tt:base-map'

/** Google 底图 Map Tiles session 缓存（localStorage key） */
export const GOOGLE_TILE_SESSION_KEY = 'tt:google-tile-session:en-US:v1'


/** 浅色/深色外观偏好（localStorage key，值为 light | dark） */
export const THEME_KEY = 'tt-theme'

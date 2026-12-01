// ICS (iCalendar, RFC 5545) 解析工具 —— 纯 JS 实现，无需第三方依赖。
// 兼容 Apple 日历 / Google 日历 / Outlook 导出的 .ics 文件。
// 支持：全天/定时事件、多日事件、重复事件(RRULE: DAILY/WEEKLY/MONTHLY/YEARLY)、
//       EXDATE 排除、取消事件过滤、DURATION 时长、UTC 时间转本地。
// 可传入目标时区，用于把 UTC / TZID 课程时间换算到交换地；原有调用保持浏览器本地时间。

import { MINUTES_PER_DAY } from '@/constants'

export interface IcsActivity {
  activity_name: string
  /** YYYY-MM-DD */
  schedule_date: string
  /** HH:mm（全天事件为空） */
  start_time?: string
  /** HH:mm（全天事件为空） */
  end_time?: string
  all_day: boolean
  location?: string
  type?: string
  description?: string
}

const MAX_OCCURRENCES = 366 // 单个重复事件最多展开天数
const MAX_ACTIVITIES = 1000 // 单个文件最多产出条目，防止误导入超大日历

// ---- 基础解析 ----

/** 展开折行（RFC 5545：以空格/Tab 开头的行是上一行的续行） */
function unfold(text: string): string[] {
  const raw = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  const lines: string[] = []
  for (const line of raw) {
    if (!line) continue
    if ((line.startsWith(' ') || line.startsWith('\t')) && lines.length) {
      lines[lines.length - 1] += line.slice(1)
    } else {
      lines.push(line)
    }
  }
  return lines
}

interface RawProp {
  name: string
  params: Record<string, string>
  value: string
}

/** 解析属性行：NAME;PARAM=V;PARAM="V":value（引号内的冒号/分号不切分） */
function parseProp(line: string): RawProp | null {
  let inQuote = false
  let colonIdx = -1
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') inQuote = !inQuote
    else if (c === ':' && !inQuote) {
      colonIdx = i
      break
    }
  }
  if (colonIdx < 0) return null
  const head = line.slice(0, colonIdx)
  const value = line.slice(colonIdx + 1)
  const segs = splitSafe(head, ';')
  const name = (segs.shift() || '').toUpperCase()
  const params: Record<string, string> = {}
  for (const seg of segs) {
    const eq = seg.indexOf('=')
    if (eq > 0) params[seg.slice(0, eq).toUpperCase()] = unquote(seg.slice(eq + 1))
  }
  return { name, params, value }
}

/** 按分隔符切分（跳过引号内） */
function splitSafe(s: string, sep: string): string[] {
  const out: string[] = []
  let cur = ''
  let inQuote = false
  for (const c of s) {
    if (c === '"') inQuote = !inQuote
    if (c === sep && !inQuote) {
      out.push(cur)
      cur = ''
    } else cur += c
  }
  out.push(cur)
  return out
}

function unquote(s: string): string {
  return s.startsWith('"') && s.endsWith('"') && s.length >= 2 ? s.slice(1, -1) : s
}

/** 反转义 ICS 文本 */
function unescapeIcs(s: string): string {
  return (s || '')
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
}

// ---- 日期时间 ----

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function fmtYMD(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function fmtHM(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function fromYMD(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '')
  if (!m) return null
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

interface IcsDate {
  date: Date
  ymd: string
  time?: string
  allDay: boolean
}

function zonedWallDate(instant:Date,timeZone:string):Date {
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(instant)
  const value=(name:string)=>Number(parts.find(part=>part.type===name)?.value)
  return new Date(value('year'),value('month')-1,value('day'),value('hour'),value('minute'),value('second'))
}
function namedZoneInstant(y:number,mo:number,d:number,h:number,mi:number,sec:number,zone:string):Date {
  const wanted=Date.UTC(y,mo-1,d,h,mi,sec);let guess=wanted
  for(let i=0;i<4;i++){const wall=zonedWallDate(new Date(guess),zone),actual=Date.UTC(wall.getFullYear(),wall.getMonth(),wall.getDate(),wall.getHours(),wall.getMinutes(),wall.getSeconds());if(actual===wanted)return new Date(guess);guess+=wanted-actual}
  throw new Error('日历时间与标注时区不匹配，请核对课程原始时间')
}

/** 解析 DTSTART/DTEND/EXDATE 的值（VALUE=DATE 全天、末尾 Z 为 UTC、TZID 视为本地） */
function parseIcsDate(prop: RawProp, timeZone?:string): IcsDate | null {
  const v = (prop.value || '').trim()
  if (!v) return null
  const isDateOnly = prop.params.VALUE === 'DATE' || /^\d{8}$/.test(v)
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(v)
  if (!m) return null
  const [, y, mo, d, hh, mi, ss, zulu] = m
  if (isDateOnly) {
    const date = new Date(Number(y), Number(mo) - 1, Number(d))
    return { date, ymd: fmtYMD(date), allDay: true }
  }
  if (zulu) {
    // UTC → 本地时区
    const instant = new Date(Date.UTC(Number(y), Number(mo)-1, Number(d), Number(hh), Number(mi), Number(ss)))
    const date = timeZone ? zonedWallDate(instant,timeZone) : instant
    return { date, ymd: fmtYMD(date), time: fmtHM(date), allDay: false }
  }
  const date = timeZone && prop.params.TZID
    ? zonedWallDate(namedZoneInstant(Number(y),Number(mo),Number(d),Number(hh),Number(mi),Number(ss),prop.params.TZID),timeZone)
    : new Date(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mi), Number(ss))
  return { date, ymd: fmtYMD(date), time: fmtHM(date), allDay: false }
}

/** 解析 DURATION：P1W / P2DT3H / PT1H30M 等 */
function parseIcsDuration(v: string): number | null {
  const m = /^([+-]?)P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec((v || '').trim())
  if (!m) return null
  const sign = m[1] === '-' ? -1 : 1
  const ms =
    ((Number(m[2]) || 0) * 7 * 24 * 60 +
      (Number(m[3]) || 0) * 24 * 60 +
      (Number(m[4]) || 0) * 60 +
      (Number(m[5]) || 0) +
      (Number(m[6]) || 0) / 60) *
    60 *
    1000
  return sign * ms
}

// ---- RRULE 展开 ----

const BYDAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] // 下标 = getDay()

/** UNTIL 值 → 截止时刻（含当天；纯日期按当日 23:59:59） */
function untilToDate(v: string): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec((v || '').trim())
  if (!m) return null
  const [, y, mo, d, hh, mi, ss, zulu] = m
  if (zulu) {
    return new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mi), Number(ss)))
  }
  if (hh) return new Date(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mi), Number(ss))
  return new Date(Number(y), Number(mo) - 1, Number(d), 23, 59, 59)
}

/** 以周一为一周起点 */
function weekStart(d: Date): number {
  const c = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const dow = (c.getDay() + 6) % 7 // 周一=0
  c.setDate(c.getDate() - dow)
  return c.getTime()
}

function expandRrule(start: Date, rruleStr: string, exdates: Set<string>): Date[] {
  const rule: Record<string, string> = {}
  for (const part of splitSafe(rruleStr, ';')) {
    const eq = part.indexOf('=')
    if (eq > 0) rule[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1)
  }
  const freq = (rule.FREQ || '').toUpperCase()
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return [start]

  const interval = Math.max(1, parseInt(rule.INTERVAL || '1', 10) || 1)
  const count = rule.COUNT ? parseInt(rule.COUNT, 10) : Infinity
  const until = rule.UNTIL ? untilToDate(rule.UNTIL) : null
  const byday = (rule.BYDAY || '')
    .split(',')
    .map((s) => s.trim().slice(-2).toUpperCase())
    .filter((s) => BYDAY_CODES.includes(s))
    .map((s) => BYDAY_CODES.indexOf(s))

  const out: Date[] = []
  const cur = new Date(start.getTime())
  const startWeek = weekStart(cur)
  let guard = 0
  while (out.length < count && out.length < MAX_OCCURRENCES && guard++ < 20000) {
    if (until && cur.getTime() > until.getTime()) break
    if (freq === 'WEEKLY' && byday.length) {
      // 带_BYDAY 的周重复：逐天推进，仅命中指定星期、且落在第 interval 周内
      const inWeek = Math.floor((weekStart(cur) - startWeek) / (7 * 86400000)) % interval === 0
      if (inWeek && byday.includes(cur.getDay()) && !exdates.has(fmtYMD(cur))) {
        out.push(new Date(cur.getTime()))
      }
    } else if (!exdates.has(fmtYMD(cur))) {
      out.push(new Date(cur.getTime()))
    }
    switch (freq) {
      case 'DAILY':
        cur.setDate(cur.getDate() + interval)
        break
      case 'WEEKLY':
        cur.setDate(cur.getDate() + (byday.length ? 1 : 7 * interval))
        break
      case 'MONTHLY':
        cur.setMonth(cur.getMonth() + interval)
        break
      case 'YEARLY':
        cur.setFullYear(cur.getFullYear() + interval)
        break
    }
  }
  return out.length ? out : [start]
}

// ---- 主入口 ----

/** 解析 .ics 文本为活动列表 */
export function parseIcsText(text: string, timeZone?:string): IcsActivity[] {
  if(timeZone)new Intl.DateTimeFormat('en',{timeZone}).format()
  const lines = unfold(text)
  const activities: IcsActivity[] = []

  // 切分 VEVENT 块
  const events: RawProp[][] = []
  let cur: RawProp[] | null = null
  for (const line of lines) {
    const prop = parseProp(line)
    if (!prop) continue
    if (prop.name === 'BEGIN' && prop.value.trim().toUpperCase() === 'VEVENT') {
      cur = []
    } else if (prop.name === 'END' && prop.value.trim().toUpperCase() === 'VEVENT') {
      if (cur) events.push(cur)
      cur = null
    } else if (cur) {
      cur.push(prop)
    }
  }

  for (const props of events) {
    // 取第一个同名属性（简化处理）
    const get = (name: string) => props.find((p) => p.name === name)

    // 已取消的事件跳过
    const status = get('STATUS')
    if (status && status.value.trim().toUpperCase() === 'CANCELLED') continue

    const dtstartProp = get('DTSTART')
    if (!dtstartProp) continue
    const dtstart = parseIcsDate(dtstartProp,timeZone)
    if (!dtstart) continue

    // 结束：DTEND 优先，其次 DURATION，缺省为开始后 1 小时
    let endDate: Date | null = null
    const dtendProp = get('DTEND')
    if (dtendProp) {
      endDate = parseIcsDate(dtendProp,timeZone)?.date ?? null
    }
    if (!endDate) {
      const durProp = get('DURATION')
      const durMs = durProp ? parseIcsDuration(durProp.value) : null
      endDate = new Date(dtstart.date.getTime() + (durMs ?? 60 * 60 * 1000))
    }

    const summary = unescapeIcs(get('SUMMARY')?.value || '').trim()
    const location = unescapeIcs(get('LOCATION')?.value || '').trim()
    const description = unescapeIcs(get('DESCRIPTION')?.value || '').trim()
    const type = unescapeIcs(get('CATEGORIES')?.value || '').trim()

    // EXDATE 排除日期集合
    const exdates = new Set<string>()
    for (const p of props.filter((x) => x.name === 'EXDATE')) {
      for (const v of splitSafe(p.value, ',')) {
        const parsed = parseIcsDate({ name: 'EXDATE', params: p.params, value: v },timeZone)
        if (parsed) exdates.add(parsed.ymd)
      }
    }

    // 定时事件的结束钟点（重复事件各场次沿用同一钟点；跨午夜由时段推算兜底）
    const endClock =
      !dtstart.allDay && endDate && endDate > dtstart.date ? fmtHM(endDate) : undefined

    // 重复事件展开
    const rruleProp = get('RRULE')
    const occurrences = rruleProp
      ? expandRrule(dtstart.date, rruleProp.value, exdates)
      : exdates.has(dtstart.ymd)
        ? []
        : [dtstart.date]

    // 全天多日事件的跨度（DTEND 为排他端点）
    const allDaySpan =
      dtstart.allDay && endDate
        ? Math.round((endDate.getTime() - dtstart.date.getTime()) / 86400000)
        : 0

    for (const occ of occurrences) {
      if (activities.length >= MAX_ACTIVITIES) return activities
      if (dtstart.allDay) {
        // 全天（含多日）：逐天生成
        const days = Math.max(1, Math.min(allDaySpan || 1, MAX_OCCURRENCES))
        for (let i = 0; i < days; i++) {
          if (activities.length >= MAX_ACTIVITIES) break
          const d = new Date(occ.getFullYear(), occ.getMonth(), occ.getDate() + i)
          activities.push({
            activity_name: summary || '忙碌',
            schedule_date: fmtYMD(d),
            all_day: true,
            location: location || undefined,
            type: type || undefined,
            description: description || undefined,
          })
        }
      } else {
        // 定时事件（各场次沿用同一结束钟点；跨午夜由时段推算按当天末尾截断）
        activities.push({
          activity_name: summary || '忙碌',
          schedule_date: fmtYMD(occ),
          start_time: dtstart.time || fmtHM(occ),
          end_time: endClock,
          all_day: false,
          location: location || undefined,
          type: type || undefined,
          description: description || undefined,
        })
      }
    }
  }

  if (!activities.length) throw new Error('日历文件中没有可导入的事件')
  // 按日期排序，方便预览确认
  activities.sort((a, b) => (a.schedule_date < b.schedule_date ? -1 : a.schedule_date > b.schedule_date ? 1 : 0))
  return activities
}

/** 读取并解析 .ics 文件 */
export async function parseIcsFile(file: File, timeZone?:string): Promise<IcsActivity[]> {
  const text = await file.text()
  if (!/BEGIN:VCALENDAR/i.test(text)) {
    throw new Error('不是有效的日历(.ics)文件：缺少 BEGIN:VCALENDAR')
  }
  return parseIcsText(text,timeZone)
}

/**
 * 由起止时间(HH:mm)得到忙碌区间（分钟，精确到分钟）。
 * 全天 00:00–24:00 均可表达；跨午夜或缺失结束时间时记到当天 24:00。
 */
export function rangeFromTimeRange(
  startTime?: string,
  endTime?: string,
): { start: number; end: number } {
  const toMin = (t?: string) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(t || '')
    return m ? Number(m[1]) * 60 + Number(m[2]) : null
  }
  const s = toMin(startTime)
  const e = toMin(endTime)

  // 完全没有时间信息 → 整天
  if (s == null && e == null) return { start: 0, end: MINUTES_PER_DAY }
  // 只有结束时间 → 从 00:00 忙到该时刻
  if (s == null) return { start: 0, end: Math.max(1, Math.min(MINUTES_PER_DAY, e as number)) }
  // 只有开始时间，或跨午夜/结束早于开始 → 从开始忙到当天末尾
  if (e == null || e <= s) return { start: Math.min(s, MINUTES_PER_DAY), end: MINUTES_PER_DAY }
  return { start: s, end: Math.min(MINUTES_PER_DAY, e) }
}

/** 供类型引用：日期字符串转 Date（导出给调用方推算星期） */
export function icsDateToDate(ymd: string): Date | null {
  return fromYMD(ymd)
}

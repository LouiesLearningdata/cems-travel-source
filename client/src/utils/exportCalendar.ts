// 日历导出工具：生成 Apple 日历 / Excel 通用的 CSV、ICS 与原生 XLSX。
// 全程纯前端、零第三方依赖（XLSX 通过 utils/zip.ts 打包生成）。

import { isFullDay, minutesToHHMM } from '@/constants'
import { makeZip } from './zip'

/** 导出格式：csv = Apple 日历 / Excel 通用；ics = Apple 日历首选；xlsx = 原生 Excel */
export type ExportFormat = 'csv' | 'ics' | 'xlsx'
/** CSV 日期写法：ymd = 2026/09/03（中文系统），mdy = 09/03/2026（英文系统） */
export type DateFormat = 'ymd' | 'mdy'

/** 一条待导出的日历事件 */
export interface CalendarEvent {
  title: string
  /** 开始日期 YYYY-MM-DD */
  date: string
  /** 结束日期 YYYY-MM-DD（含当天） */
  endDate: string
  /** 开始时间 HH:mm，全天事件为空 */
  startTime: string
  /** 结束时间 HH:mm，全天事件为空 */
  endTime: string
  allDay: boolean
  description?: string
  location?: string
  url?: string
}

export interface TimeRange {
  start: string
  end: string
  allDay: boolean
}

/**
 * 分钟区间 → 导出用的时间区间。
 * 覆盖整天（00:00–24:00）时按全天事件导出，否则输出 HH:mm 起止。
 */
export function minuteRangeToTimeRange(start: number, end: number): TimeRange {
  if (isFullDay(start, end)) return { start: '', end: '', allDay: true }
  return { start: minutesToHHMM(start), end: minutesToHHMM(end), allDay: false }
}

// ---- 日期工具 ----

function parseYMD(dateStr: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr || '')
  if (!m) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return isNaN(d.getTime()) ? null : d
}

function fmtYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 日期加减天数，返回 YYYY-MM-DD */
export function shiftDate(dateStr: string, days: number): string {
  const d = parseYMD(dateStr)
  if (!d) return dateStr
  d.setDate(d.getDate() + days)
  return fmtYMD(d)
}

/** YYYY-MM-DD → CSV 所需日期文本（默认 YYYY/MM/DD，英文系统可切 MM/DD/YYYY） */
function formatCsvDate(dateStr: string, fmt: DateFormat): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr || '')
  if (!m) return dateStr
  const [, y, mo, d] = m
  return fmt === 'mdy' ? `${mo}/${d}/${y}` : `${y}/${mo}/${d}`
}

// ---- CSV（Apple 日历官方模板字段，Excel 亦可直接打开）----

export const CSV_HEADERS = [
  'Subject',
  'Start Date',
  'Start Time',
  'End Date',
  'End Time',
  'All Day Event',
  'Description',
  'Location',
  'URL',
  'Private',
]

function csvCell(value: string): string {
  const v = value ?? ''
  if (/[",\r\n]/.test(v)) return `"${v.replace(/"/g, '""')}"`
  return v
}

function toCsvRow(cells: string[]): string {
  return cells.map(csvCell).join(',')
}

/** 事件 → CSV 行（Apple 日历全天事件的 End Date 含当天，无需 +1） */
function eventToCsvRow(e: CalendarEvent, fmt: DateFormat): string {
  return toCsvRow([
    e.title || '忙碌',
    formatCsvDate(e.date, fmt),
    e.allDay ? '' : e.startTime,
    formatCsvDate(e.endDate || e.date, fmt),
    e.allDay ? '' : e.endTime,
    e.allDay ? 'True' : 'False',
    e.description || '',
    e.location || '',
    e.url || '',
    'False',
  ])
}

/** 生成 Apple 日历 / Excel 通用 CSV（UTF-8 BOM，保证 Excel 打开中文不乱码） */
export function buildCsv(events: CalendarEvent[], fmt: DateFormat = 'ymd'): string {
  const lines = [toCsvRow(CSV_HEADERS)]
  for (const e of events) lines.push(eventToCsvRow(e, fmt))
  return '﻿' + lines.join('\r\n')
}

// ---- ICS（Apple 日历 / Google 日历原生格式）----

function escapeIcsText(text: string): string {
  return (text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n')
}

/** RFC 5545 折行：单行不超过 75 字节，续行以空格开头 */
function foldLine(line: string): string {
  const enc = new TextEncoder()
  if (enc.encode(line).length <= 75) return line
  const out: string[] = []
  let cur = ''
  let bytes = 0
  for (const ch of line) {
    const size = enc.encode(ch).length
    if (bytes + size > 73) {
      out.push(cur)
      cur = ' '
      bytes = 1
    }
    cur += ch
    bytes += size
  }
  out.push(cur)
  return out.join('\r\n')
}

function icsStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
  )
}

function icsDate(dateStr: string): string {
  return /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr)?.[0].replace(/-/g, '') || ''
}

function icsLocalDateTime(dateStr: string, timeStr: string): string {
  const hm = (timeStr || '00:00').replace(':', '')
  return `${icsDate(dateStr)}T${hm.padEnd(4, '0').slice(0, 4)}00`
}

/**
 * 生成 ICS 文本。
 * 全天事件按 RFC 标准：DTEND 为结束日的次日（Apple 日历据此显示为最后一天）。
 */
export function buildIcs(events: CalendarEvent[], calendarName = '我的日历'): string {
  const now = new Date()
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//WonderTravel//Calendar Export//ZH',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ]
  events.forEach((e, i) => {
    lines.push('BEGIN:VEVENT')
    lines.push(`UID:ttm-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 8)}`)
    lines.push(`DTSTAMP:${icsStamp(now)}`)
    if (e.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${icsDate(e.date)}`)
      lines.push(`DTEND;VALUE=DATE:${icsDate(shiftDate(e.endDate || e.date, 1))}`)
    } else {
      lines.push(`DTSTART:${icsLocalDateTime(e.date, e.startTime)}`)
      lines.push(`DTEND:${icsLocalDateTime(e.endDate || e.date, e.endTime)}`)
    }
    lines.push(`SUMMARY:${escapeIcsText(e.title || '忙碌')}`)
    if (e.description) lines.push(`DESCRIPTION:${escapeIcsText(e.description)}`)
    if (e.location) lines.push(`LOCATION:${escapeIcsText(e.location)}`)
    if (e.url) lines.push(`URL:${escapeIcsText(e.url)}`)
    lines.push('END:VEVENT')
  })
  lines.push('END:VCALENDAR')
  return lines.map(foldLine).join('\r\n') + '\r\n'
}

// ---- XLSX（原生 Excel，纯 JS 生成）----

function escapeXml(s: string): string {
  return (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 列序号(0-based) → A、B…AA */
function colName(idx: number): string {
  let s = ''
  let n = idx
  do {
    s = String.fromCharCode(65 + (n % 26)) + s
    n = Math.floor(n / 26) - 1
  } while (n >= 0)
  return s
}

function sheetXml(rows: string[][]): string {
  const body = rows
    .map((row, r) => {
      const cells = row
        .map((val, c) => {
          const ref = `${colName(c)}${r + 1}`
          if (!val) return `<c r="${ref}"/>`
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(val)}</t></is></c>`
        })
        .join('')
      return `<row r="${r + 1}">${cells}</row>`
    })
    .join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** 生成原生 .xlsx（内容与 CSV 一致，便于在 Excel 中查看后再另存导入 Apple 日历） */
export function buildXlsx(events: CalendarEvent[], fmt: DateFormat = 'ymd'): Blob {
  const rows: string[][] = [CSV_HEADERS]
  for (const e of events) {
    rows.push([
      e.title || '忙碌',
      formatCsvDate(e.date, fmt),
      e.allDay ? '' : e.startTime,
      formatCsvDate(e.endDate || e.date, fmt),
      e.allDay ? '' : e.endTime,
      e.allDay ? 'True' : 'False',
      e.description || '',
      e.location || '',
      e.url || '',
      'False',
    ])
  }

  const enc = new TextEncoder()
  const u8 = (s: string) => enc.encode(s)

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="日历导出" sheetId="1" r:id="rId1"/></sheets></workbook>`

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`

  return makeZip(
    [
      { name: '[Content_Types].xml', data: u8(contentTypes) },
      { name: '_rels/.rels', data: u8(rootRels) },
      { name: 'xl/workbook.xml', data: u8(workbook) },
      { name: 'xl/_rels/workbook.xml.rels', data: u8(workbookRels) },
      { name: 'xl/worksheets/sheet1.xml', data: u8(sheetXml(rows)) },
    ],
    XLSX_MIME,
  )
}

// ---- 下载 ----

export function downloadText(text: string, filename: string, mime: string) {
  const blob = new Blob([text], { type: mime })
  triggerDownload(blob, filename)
}

export function downloadBlob(blob: Blob, filename: string) {
  triggerDownload(blob, filename)
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  // 交给浏览器完成下载后再释放
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

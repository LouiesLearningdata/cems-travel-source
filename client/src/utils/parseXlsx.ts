// 轻量 XLSX (.xlsx) 解析工具 —— 纯 JS 实现，无需第三方依赖。
// 仅支持解析「共享字符串 + 内联字符串 + 数值」的常规工作簿，
// 足以应对「课程/活动安排」这类简单表格。

import { MINUTES_PER_DAY } from '@/constants'
import { unzip, strFromU8 } from './unzip'

function colToIndex(letters: string): number {
  let idx = 0
  for (const c of letters) idx = idx * 26 + (c.charCodeAt(0) - 64)
  return idx // 1-based
}

async function readText(file: File, path: string): Promise<string> {
  const z = await unzip(await file.arrayBuffer())
  const data = z[path]
  if (!data) throw new Error(`找不到工作簿内容：${path}`)
  return strFromU8(data)
}

function parseSharedStrings(xml: string): string[] {
  const result: string[] = []
  const re = /<si>([\s\S]*?)<\/si>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(xml))) {
    // 拼接该 <si> 下所有 <t> 文本（忽略富文本格式）
    const inner = m[1]
    let text = ''
    const tre = /<t[^>]*>([\s\S]*?)<\/t>/g
    let tm: RegExpExecArray | null
    while ((tm = tre.exec(inner))) text += tm[1]
    result.push(text)
  }
  return result
}

function escapeXml(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)))
}

/** 解析单个工作表 XML，返回二维数组（行 x 单元格文本） */
function parseSheet(xml: string, shared: string[]): string[][] {
  const rows: string[][] = []
  const rowRe = /<row[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g
  let rm: RegExpExecArray | null
  while ((rm = rowRe.exec(xml))) {
    const cellsXml = rm[2]
    const cells: string[] = []
    const cellRe = /<c r="([A-Z]+\d+)"([^>]*)>([\s\S]*?)<\/c>/g
    let cm: RegExpExecArray | null
    // 跟踪最大列，保证二维数组对齐
    let maxCol = 0
    const rowCells: { col: number; val: string }[] = []
    while ((cm = cellRe.exec(cellsXml))) {
      const ref = cm[1]
      const attrs = cm[2]
      const body = cm[3]
      const col = colToIndex(ref.match(/[A-Z]+/)![0])
      let val = ''
      if (attrs.includes('t="s"')) {
        const v = body.match(/<v>([\s\S]*?)<\/v>/)
        if (v) val = shared[Number(v[1])] ?? ''
      } else if (attrs.includes('t="inlineStr"') || attrs.includes('t="str"')) {
        const t = body.match(/<t[^>]*>([\s\S]*?)<\/t>/)
        val = t ? escapeXml(t[1]) : ''
      } else {
        const v = body.match(/<v>([\s\S]*?)<\/v>/)
        val = v ? v[1] : ''
      }
      rowCells.push({ col, val })
      if (col > maxCol) maxCol = col
    }
    for (let i = 0; i <= maxCol; i++) {
      const found = rowCells.find((c) => c.col === i)
      cells.push(found ? found.val : '')
    }
    rows.push(cells)
  }
  return rows
}

/** 找出实际数据的工作表（取第一个非空且无错误的工作表） */
async function pickSheet(file: File): Promise<string[][]> {
  const z = await unzip(await file.arrayBuffer())
  // 工作簿中声明的 sheet 顺序
  const wbXml = strFromU8(z['xl/workbook.xml'])
  const sheetOrder: string[] = []
  const shRe = /<sheet[^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g
  let m: RegExpExecArray | null
  while ((m = shRe.exec(wbXml))) sheetOrder.push(m[2])

  const relsXml = strFromU8(z['xl/_rels/workbook.xml.rels'])
  const relMap: Record<string, string> = {}
  const relRe = /<Relationship[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g
  while ((m = relRe.exec(relsXml))) relMap[m[1]] = m[2]

  const shared = 'xl/sharedStrings.xml' in z ? parseSharedStrings(strFromU8(z['xl/sharedStrings.xml'])) : []

  // 优先按 workbook 声明的顺序找有数据的工作表
  for (const rid of sheetOrder) {
    let target = relMap[rid] || ''
    if (!target) continue
    if (!target.startsWith('/')) target = 'xl/' + target.replace(/^\.\//, '')
    else target = target.slice(1)
    if (!target.endsWith('.xml')) continue
    if (!z[target]) continue
    const rows = parseSheet(strFromU8(z[target]), shared)
    if (rows.length > 1) return rows
  }
  // 兜底：遍历所有 worksheet
  for (const path of Object.keys(z)) {
    if (/xl\/worksheets\/sheet\d+\.xml$/.test(path)) {
      const rows = parseSheet(strFromU8(z[path]), shared)
      if (rows.length > 1) return rows
    }
  }
  throw new Error('工作簿中没有可解析的数据')
}

/** 将二维数组解析为对象数组（首行为表头） */
export function rowsToRecords(rows: string[][]): Record<string, string>[] {
  if (!rows.length) return []
  const header = rows[0].map((h) => h.trim())
  const records: Record<string, string>[] = []
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i]
    if (row.every((c) => !c.trim())) continue // 跳过空行
    const obj: Record<string, string> = {}
    header.forEach((h, idx) => {
      obj[h] = (row[idx] ?? '').trim()
    })
    records.push(obj)
  }
  return records
}

export interface ParsedActivity {
  activity_name: string
  schedule_date: string // YYYY-MM-DD
  /** 结束时间（HH:mm），用于推算时段 */
  end_time?: string
  location?: string
  type?: string
}

/**
 * 解析「课程/活动安排」Excel。
 * 期望表头含：活动名、日期、结束时间、位置、类型（字段名容错匹配）。
 */
export async function parseScheduleXlsx(file: File): Promise<ParsedActivity[]> {
  const rows = await pickSheet(file)
  const records = rowsToRecords(rows)
  if (!records.length) throw new Error('Excel 中没有数据行')

  // 表头映射（容错中文/英文/空白）
  const findKey = (...candidates: string[]) => {
    const keys = Object.keys(records[0])
    for (const cand of candidates) {
      const hit = keys.find((k) => k && k.toLowerCase().includes(cand.toLowerCase()))
      if (hit) return hit
    }
    return ''
  }
  const kName = findKey('活动名', '活动', '名称', 'name', 'title')
  const kDate = findKey('日期', 'date', 'day')
  const kEnd = findKey('结束时间', '结束', 'end', 'time')
  const kLoc = findKey('位置', '地点', 'location', 'place', 'room')
  const kType = findKey('类型', 'type', 'category', 'kind')

  const result: ParsedActivity[] = []
  for (const r of records) {
    const name = (kName ? r[kName] : '') || ''
    const dateRaw = (kDate ? r[kDate] : '') || ''
    const date = normalizeDate(dateRaw)
    if (!date) continue // 没有有效日期则跳过
    // 结束时间：可能是 Excel 时间序数字符串，也可能是 HH:mm 文本
    let endTime: string | undefined
    const endRaw = kEnd ? r[kEnd] : ''
    if (endRaw) {
      if (/^\d+(\.\d+)?$/.test(endRaw.trim())) {
        endTime = timeFromSerial(Number(endRaw.trim())) ?? undefined
      } else {
        const tm = endRaw.trim().match(/(\d{1,2}):(\d{2})/)
        endTime = tm ? `${tm[1].padStart(2, '0')}:${tm[2]}` : undefined
      }
    }
    result.push({
      activity_name: name || '活动',
      schedule_date: date,
      end_time: endTime,
      location: kLoc ? r[kLoc] : undefined,
      type: kType ? r[kType] : undefined,
    })
  }
  if (!result.length) throw new Error('未能解析出任何有效日期，请检查「日期」列格式（如 2026-09-01）')
  return result
}

/** 将多种日期写法归一化为 YYYY-MM-DD（兼容 Excel 序列号、文本日期） */
export function normalizeDate(raw: string): string {
  if (!raw) return ''
  const s = raw.trim()

  // 1) Excel 序列号（纯数字，可能含小数点表示时间）
  if (/^\d{4,6}(\.\d+)?$/.test(s)) {
    const serial = Number(s)
    const date = serialToDate(serial)
    if (date) return formatYMD(date)
  }

  // 2) 文本日期：2026-09-01 / 2026/9/1 / 2026年9月1日
  let t = s.split(/[（(]/)[0].trim()
  t = t.replace(/[/.年]/g, '-').replace(/月/g, '-').replace(/日/g, '')
  const m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) {
    const y = Number(m[1])
    const mo = Number(m[2])
    const d = Number(m[3])
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }
  return ''
}

/** Excel 序列号转 Date（基准 1899-12-30，含时间小数） */
export function serialToDate(serial: number): Date | null {
  if (!isFinite(serial) || serial < 1) return null
  // 1900 年闰年 bug：序列号 > 59 时减 1 天
  const adj = serial > 59 ? serial - 1 : serial
  const ms = (adj - 25569) * 86400 * 1000
  const d = new Date(ms)
  return isNaN(d.getTime()) ? null : d
}

/** 从 Excel 时间序数的小数部分提取 HH:mm */
export function timeFromSerial(serial: number): string | undefined {
  const frac = serial - Math.floor(serial)
  if (frac <= 0) return undefined
  const totalMin = Math.round(frac * 24 * 60)
  const hh = Math.floor(totalMin / 60)
  const mm = totalMin % 60
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

function formatYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 由结束时间推算忙碌区间：无结束时间时视为整天 00:00–24:00，
 *  有结束时间时按「当天开始到该时刻」处理（Excel 模板通常只给结束时间）。 */
export function rangeFromEndTime(endTime?: string): { start: number; end: number } {
  const m = (endTime || '').match(/(\d{1,2}):?(\d{2})?/)
  if (!m) return { start: 0, end: MINUTES_PER_DAY }
  const v = Number(m[1]) * 60 + Number(m[2] ?? '0')
  if (!Number.isFinite(v) || v <= 0) return { start: 0, end: MINUTES_PER_DAY }
  return { start: 0, end: Math.min(MINUTES_PER_DAY, v) }
}

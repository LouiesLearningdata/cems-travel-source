/**
 * Assistant batch edits of a formal itinerary (travel_itinerary rows of one proposal).
 *
 * The model proposes a list of steps; `planItineraryEdit` replays them on the live rows without
 * touching the database, so the traveller sees the complete result before anything is saved.
 * `saveItineraryEdit` then writes the difference. Every write is guarded by the values that were
 * shown in the review, so a stop changed by a companion in the meantime is never overwritten.
 */
import type { ItineraryEditPatch, ItineraryCategoryName } from '../../../server/shared/assistant'

export interface ItineraryRow {
  id: number
  itinerary_date: string
  category: string
  content: string
  sort_order: number
  detail?: Record<string, unknown> | null
}
export interface TripDates { start_date: string; end_date: string }
export interface PlannedStop {
  /** Existing row id, or a negative placeholder for a new stop. */
  id: number
  itinerary_date: string
  category: string
  content: string
  sort_order: number
  visit_duration?: string | null
  tips?: string | null
}
export interface ItineraryPlan {
  dates: TripDates
  datesChanged: boolean
  inserts: PlannedStop[]
  deletes: ItineraryRow[]
  updates: { before: ItineraryRow; after: PlannedStop; fields: string[] }[]
  lines: { label: string; before: string; after: string }[]
}

const categoryNames: Record<string, string> = { attraction: '景点', food: '餐饮', accommodation: '住宿', transport: '交通', note: '备注' }
const detailText = (row: { detail?: Record<string, unknown> | null }, key: string) => {
  const value = row.detail?.[key]
  return typeof value === 'string' ? value : ''
}
const shortDate = (date: string) => date.slice(5)

/** Replays the steps on the live rows. Throws a traveller-readable message when a step cannot apply. */
export function planItineraryEdit(rows: ItineraryRow[], current: TripDates, patch: ItineraryEditPatch): ItineraryPlan {
  const dates = patch.trip_dates ?? current
  const datesChanged = dates.start_date !== current.start_date || dates.end_date !== current.end_date
  const inRange = (date: string) => date >= dates.start_date && date <= dates.end_date
  const byId = new Map(rows.map(row => [row.id, row]))
  const deleted = new Set<number>()
  // Working state: each stop with its current date and order inside that date.
  const stops = new Map<number, PlannedStop>()
  for (const row of rows) stops.set(row.id, { id: row.id, itinerary_date: row.itinerary_date, category: row.category, content: row.content, sort_order: row.sort_order, visit_duration: detailText(row, 'visit_duration'), tips: detailText(row, 'tips') })
  const days = new Map<string, number[]>()
  const dayOf = (date: string) => { let list = days.get(date); if (!list) { list = []; days.set(date, list) } return list }
  for (const row of [...rows].sort((a, b) => a.itinerary_date.localeCompare(b.itinerary_date) || a.sort_order - b.sort_order || a.id - b.id)) dayOf(row.itinerary_date).push(row.id)
  const place = (id: number, date: string, position?: number) => {
    const list = dayOf(date)
    const index = position === undefined ? list.length : Math.min(Math.max(position - 1, 0), list.length)
    list.splice(index, 0, id)
  }
  const unplace = (id: number, date: string) => { const list = dayOf(date); const index = list.indexOf(id); if (index >= 0) list.splice(index, 1) }
  const name = (id: number) => stops.get(id)?.content || byId.get(id)?.content || `#${id}`
  let nextNew = -1
  for (const op of patch.ops ?? []) {
    if (op.op === 'delete') {
      if (!byId.has(op.itemId)) throw new Error('要删除的条目已不存在，请重新读取行程')
      if (deleted.has(op.itemId)) continue
      const stop = stops.get(op.itemId)!
      unplace(op.itemId, stop.itinerary_date)
      deleted.add(op.itemId)
      continue
    }
    if (op.op === 'add') {
      if (!inRange(op.date)) throw new Error(`「${op.content}」的日期 ${op.date} 不在旅行日期 ${dates.start_date} 至 ${dates.end_date} 内；需要的话请同时延长旅行日期`)
      const id = nextNew--
      stops.set(id, { id, itinerary_date: op.date, category: op.category ?? 'attraction', content: op.content.trim(), sort_order: 0, visit_duration: op.visit_duration?.trim() || null, tips: op.tips?.trim() || null })
      place(id, op.date, op.position)
      continue
    }
    const stop = stops.get(op.itemId)
    if (!stop || !byId.has(op.itemId)) throw new Error('要修改的条目已不存在，请重新读取行程')
    if (deleted.has(op.itemId)) throw new Error(`「${name(op.itemId)}」已在本次修改中删除，不能再修改`)
    const date = op.itinerary_date ?? stop.itinerary_date
    if (!inRange(date)) throw new Error(`「${stop.content}」不能移到 ${date}：不在旅行日期 ${dates.start_date} 至 ${dates.end_date} 内；需要的话请同时延长旅行日期`)
    if (op.content !== undefined) stop.content = op.content.trim()
    if (op.category !== undefined) stop.category = op.category
    if (op.visit_duration !== undefined) stop.visit_duration = op.visit_duration.trim() || null
    if (op.tips !== undefined) stop.tips = op.tips.trim() || null
    if (date !== stop.itinerary_date || op.position !== undefined) {
      unplace(op.itemId, stop.itinerary_date)
      stop.itinerary_date = date
      place(op.itemId, date, op.position)
    }
  }
  // Stops left outside a shortened trip would silently disappear from the day list.
  const outside = [...stops.values()].filter(stop => !deleted.has(stop.id) && !inRange(stop.itinerary_date))
  if (outside.length) throw new Error(`修改旅行日期后，${outside.slice(0, 4).map(stop => `「${stop.content}」(${stop.itinerary_date})`).join('、')}${outside.length > 4 ? ` 等 ${outside.length} 项` : ''} 会落在旅行日期之外；请把它们移到旅行日期内或删除`)
  for (const [, list] of days) list.forEach((id, index) => { stops.get(id)!.sort_order = index })

  const inserts: PlannedStop[] = [], updates: ItineraryPlan['updates'] = [], deletes = rows.filter(row => deleted.has(row.id))
  for (const stop of stops.values()) {
    if (deleted.has(stop.id)) continue
    if (stop.id < 0) { inserts.push(stop); continue }
    const before = byId.get(stop.id)!
    const fields: string[] = []
    if (stop.content !== before.content) fields.push('content')
    if (stop.category !== before.category) fields.push('category')
    if (stop.itinerary_date !== before.itinerary_date) fields.push('itinerary_date')
    if (stop.sort_order !== before.sort_order) fields.push('sort_order')
    if ((stop.visit_duration || '') !== detailText(before, 'visit_duration')) fields.push('visit_duration')
    if ((stop.tips || '') !== detailText(before, 'tips')) fields.push('tips')
    if (fields.length) updates.push({ before, after: stop, fields })
  }
  inserts.sort((a, b) => a.itinerary_date.localeCompare(b.itinerary_date) || a.sort_order - b.sort_order)

  const lines: ItineraryPlan['lines'] = []
  if (datesChanged) lines.push({ label: '旅行日期', before: `${current.start_date} 至 ${current.end_date}`, after: `${dates.start_date} 至 ${dates.end_date}` })
  for (const row of deletes) lines.push({ label: '删除', before: `${shortDate(row.itinerary_date)} · ${row.content}`, after: '从行程中移除' })
  for (const stop of inserts) lines.push({ label: '新增', before: '—', after: `${shortDate(stop.itinerary_date)} 第 ${stop.sort_order + 1} 项 · ${stop.content}${stop.visit_duration ? `（${stop.visit_duration}）` : ''}` })
  let reordered = 0
  for (const { before, after, fields } of updates) {
    const visible = fields.filter(field => field !== 'sort_order')
    if (!visible.length) { reordered++; continue }
    const parts: string[] = []
    if (fields.includes('content')) parts.push(after.content)
    if (fields.includes('itinerary_date')) parts.push(`移到 ${shortDate(after.itinerary_date)} 第 ${after.sort_order + 1} 项`)
    if (fields.includes('category')) parts.push(`类别：${categoryNames[after.category] || after.category}`)
    if (fields.includes('visit_duration')) parts.push(`时长：${after.visit_duration || '未填写'}`)
    if (fields.includes('tips')) parts.push(`提示：${after.tips || '已清空'}`)
    lines.push({ label: '修改', before: `${shortDate(before.itinerary_date)} · ${before.content}`, after: parts.join('；') })
  }
  if (reordered) lines.push({ label: '顺序', before: '—', after: `同一天内调整 ${reordered} 项的先后顺序` })
  return { dates, datesChanged, inserts, deletes, updates, lines }
}

/** Fields written to an existing row. A renamed stop loses its old map point, photo and directions. */
export function rowPatch(before: ItineraryRow, after: PlannedStop, fields: string[]): Record<string, unknown> {
  const patch: Record<string, unknown> = {}
  for (const field of ['content', 'category', 'itinerary_date', 'sort_order'] as const) if (fields.includes(field)) patch[field] = after[field]
  if (fields.some(field => ['content', 'visit_duration', 'tips', 'itinerary_date', 'sort_order'].includes(field))) {
    const detail: Record<string, unknown> = { ...(before.detail ?? {}) }
    if (fields.includes('content')) for (const key of ['lat', 'lon', 'image_url', 'description', 'address', 'search_query', 'intro', 'intro_sources']) delete detail[key]
    // The route to the next stop depends on the order; it is recalculated, never kept stale.
    if (fields.some(field => ['content', 'itinerary_date', 'sort_order'].includes(field))) { delete detail.transport_to_next; delete detail.day_transport }
    if (fields.includes('visit_duration')) { if (after.visit_duration) detail.visit_duration = after.visit_duration; else delete detail.visit_duration }
    if (fields.includes('tips')) { if (after.tips) detail.tips = after.tips; else delete detail.tips }
    if (JSON.stringify(detail) !== JSON.stringify(before.detail ?? {})) patch.detail = Object.keys(detail).length ? detail : null
  }
  return patch
}

export function insertRow(proposalId: number, stop: PlannedStop): Record<string, unknown> {
  const detail: Record<string, unknown> = {}
  if (stop.visit_duration) detail.visit_duration = stop.visit_duration
  if (stop.tips) detail.tips = stop.tips
  return { proposal_id: proposalId, itinerary_date: stop.itinerary_date, category: stop.category as ItineraryCategoryName, content: stop.content, sort_order: stop.sort_order, ...(Object.keys(detail).length ? { detail } : {}) }
}

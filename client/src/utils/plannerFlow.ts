import type { ParsedGuide } from './agentApi'
import type { PlannerRoute } from '../data/planner-routes'
import { locale, t } from '../i18n'

export const PLANNER_STEPS = [
  { key: 'basic', label: '基本信息' },
  { key: 'style', label: '旅行风格' },
  { key: 'guide', label: '旅行攻略' },
  { key: 'region', label: '地点选择' },
  { key: 'meet', label: '来回信息' },
  { key: 'lodging', label: '住宿信息' },
  { key: 'gen', label: '生成与微调' },
] as const

export function guideChoices(guide: ParsedGuide | null, route?: PlannerRoute) {
  const items = [
    ...(guide?.spots || []).map(item => ({ ...item, kind: '景点' })),
    ...(guide?.foods || []).map(item => ({ ...item, kind: '美食' })),
    ...(route?.days || []).flatMap(day => day.places.map(item => ({ name: item.name, reason: item.description, kind: '路线地点' }))),
  ]
  return items.filter((item, index) => item.name.trim() && items.findIndex(other => other.name.trim() === item.name.trim()) === index)
}

/** Existing recommendation API accepts goals; include the parsed guide in that supported field. */
export function guideRecommendationGoals(goals: string, guide: ParsedGuide | null): string {
  if (!guide) return goals
  const context = [
    `攻略标题：${guide.title}`,
    ...(guide.spots || []).map(item => `景点：${item.name}；${item.reason}`),
    ...(guide.foods || []).map(item => `美食：${item.name}；${item.reason}`),
    ...(guide.route_hints || []).map(text => `路线参考：${text}`),
    ...(guide.tips || []).map(text => `攻略提醒：${text}`),
    guide.notes || '',
  ].join('\n').slice(0, 6000)
  return [goals, '以下是用户提供的攻略资料。围绕其中的地点补充介绍及相关推荐，结合旅行日期和风格筛选；攻略是参考资料，并非全部必去：\n' + context].filter(Boolean).join('\n\n')
}

export interface PlannerJourney {
  origin: string
  startTime: string
  endMode: 'same' | 'other' | 'open'
  endPlace: string
}
export function emptyJourney(dayTrip: boolean): PlannerJourney {
  return { origin: '', startTime: '', endMode: dayTrip ? 'same' : 'open', endPlace: '' }
}

// Store per-person travel details in the existing private member row, without schema/RLS changes.
// Only a valid trailing versioned block is decoded; old free-text notes remain intact.
const marker = '\n[travel:v1]'
const endMarker = '[/travel]'
export function readJourneyNotes(value: string, dayTrip = false): { notes: string; journey: PlannerJourney } {
  const fallback = { notes: value, journey: emptyJourney(dayTrip) }
  const index = value.lastIndexOf(marker)
  if (index < 0 || !value.endsWith(endMarker)) return fallback
  try {
    const data: unknown = JSON.parse(value.slice(index + marker.length, -endMarker.length))
    if (!data || typeof data !== 'object') return fallback
    const item = data as Record<string, unknown>
    if (typeof item.origin !== 'string' || typeof item.startTime !== 'string' || typeof item.endPlace !== 'string' || !['same','other','open'].includes(String(item.endMode))) return fallback
    return { notes: value.slice(0, index), journey: { origin: item.origin, startTime: item.startTime, endPlace: item.endPlace, endMode: item.endMode as PlannerJourney['endMode'] } }
  } catch { return fallback }
}
export function writeJourneyNotes(notes: string, journey: PlannerJourney, dayTrip = false): string {
  if (journey.endMode === 'other' && !journey.endPlace.trim()) throw new Error(t('请填写结束地点，或选择暂不安排返程', 'Enter an end location or leave the return journey open.'))
  const clean = { ...journey, origin: journey.origin.trim(), startTime: journey.startTime.trim(), endPlace: journey.endPlace.trim() }
  const empty = emptyJourney(dayTrip)
  const changed = clean.origin || clean.startTime || clean.endMode !== empty.endMode || (clean.endMode === 'other' && clean.endPlace)
  const result = changed ? notes + marker + JSON.stringify({ ...clean, endPlace: clean.endMode === 'other' ? clean.endPlace : '' }) + endMarker : notes
  if (Array.from(result).length > 500) throw new Error(t('来回信息与备注合计过长，请缩短地点名称或备注后保存', 'Travel details and notes are too long. Shorten place names or notes before saving.'))
  return result
}

export function journeySummary(journey: PlannerJourney, dayTrip = false): string {
  const parts: string[] = []
  if (locale.value === 'en-US') {
    if (journey.origin.trim()) parts.push(`Leave from ${journey.origin.trim()}${journey.startTime ? ` (${journey.startTime.replace('T', ' ')})` : ' (time to be confirmed)'}`)
    else if (journey.startTime) parts.push(`Departure ${journey.startTime.replace('T', ' ')}`)
    if (journey.endMode === 'same' && journey.origin.trim()) parts.push(`Return to ${journey.origin.trim()} ${dayTrip ? 'the same day' : 'after the trip'}`)
    if (journey.endMode === 'other' && journey.endPlace.trim()) parts.push(`Finish at ${journey.endPlace.trim()}`)
    if (journey.endMode === 'open' && (journey.origin.trim() || journey.startTime)) parts.push('Return journey open')
    return parts.join('; ')
  }
  if (journey.origin.trim()) parts.push(`从${journey.origin.trim()}出发${journey.startTime ? `（${journey.startTime.replace('T', ' ')}）` : '（时间未定）'}`)
  else if (journey.startTime) parts.push(`出发时间 ${journey.startTime.replace('T', ' ')}`)
  if (journey.endMode === 'same' && journey.origin.trim()) parts.push(`${dayTrip ? '当天' : '行程结束后'}返回${journey.origin.trim()}`)
  if (journey.endMode === 'other' && journey.endPlace.trim()) parts.push(`行程在${journey.endPlace.trim()}结束`)
  if (journey.endMode === 'open' && (journey.origin.trim() || journey.startTime)) parts.push('暂不安排返程')
  return parts.join('；')
}
/** Send readable travel constraints to the existing AI member-notes field. */
export function journeyGenerationNotes(value: string, dayTrip = false): string {
  const parsed = readJourneyNotes(value, dayTrip)
  return [journeySummary(parsed.journey, dayTrip), parsed.notes].filter(Boolean).join('\n')
}

/** Preserve travel metadata when the assistant edits only the person's free-text note. */
export function replaceJourneyFreeNotes(current: string, notes: string): string {
  const parsed = readJourneyNotes(current)
  if (parsed.notes === current) return notes
  return writeJourneyNotes(notes, parsed.journey)
}

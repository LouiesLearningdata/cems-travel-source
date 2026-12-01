/**
 * One read-only query over the four CEMS knowledge bases (transport, seasonal travel, emergency,
 * exchange school), so agents can consult them in any conversation — not only inside trip research.
 * Pure and local: it runs in the browser tool executor without a network call.
 */
import { MODE_RULE, busPunctualityFor, punctualityBriefs, punctualityFor, type PunctualityBrief } from './punctuality.js'
import { seasonalAdviceFor, seasonalBriefs, tripMonths, type SeasonalBrief } from './seasonalAdvice.js'
import { cityAppsFor, railAppsFor, ticketAppBriefs, type TicketAppBrief } from './ticketApps.js'
import { EMERGENCY_PLAYBOOKS, detectEmergencies, emergencyBriefs, type EmergencyBrief, type EmergencyId } from './emergencyPlaybooks.js'
import { campusBriefs, campusKnowledgeFor, type CampusBrief } from './campusKnowledge.js'

export const knowledgeTopics = ['transport', 'seasonal', 'emergency', 'campus'] as const
export type KnowledgeTopic = typeof knowledgeTopics[number]
export interface KnowledgeArgs {
  topics?: KnowledgeTopic[]
  /** Public place names: cities, regions, mountains, stations. */
  places?: string[]
  months?: number[]
  startDate?: string
  endDate?: string
  /** For transport: the leg's endpoints and mode. */
  from?: string
  to?: string
  mode?: 'train' | 'bus'
  /** For emergency: a scenario id, or the traveller's own words to classify. */
  scenario?: EmergencyId
  situation?: string
  /** For campus: the exchange school's name. */
  school?: string
}
export interface KnowledgeResult {
  kind: 'knowledge'
  transport?: { ticketApps: TicketAppBrief[]; punctuality: PunctualityBrief[]; rule: string }
  seasonal?: SeasonalBrief[]
  emergency?: EmergencyBrief[]
  campus?: CampusBrief[]
  /** Topics asked for that had no matching entry — coverage gaps, not evidence of absence. */
  notCovered: KnowledgeTopic[]
  note: string
}

const KEYS = ['topics', 'places', 'months', 'startDate', 'endDate', 'from', 'to', 'mode', 'scenario', 'situation', 'school']
const invalid = (message: string): never => { throw new Error(message) }
const shortText = (value: unknown, max: number, label: string): string =>
  typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : invalid(`${label}无效`)
const isoDate = (value: unknown, label: string): string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00Z')) ? value : invalid(`${label}无效`)

export function parseKnowledgeArgs(value: unknown): KnowledgeArgs {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('知识库查询参数无效')
  const data = value as Record<string, unknown>
  if (Object.keys(data).some(key => !KEYS.includes(key))) invalid('知识库查询只接受公开地点、月份、日期、交通方式、应急场景和学校名')
  const out: KnowledgeArgs = {}
  if (data.topics !== undefined) {
    if (!Array.isArray(data.topics) || !data.topics.length || data.topics.some(t => !knowledgeTopics.includes(t as KnowledgeTopic))) invalid('topics 只能是 transport/seasonal/emergency/campus')
    out.topics = [...new Set(data.topics as KnowledgeTopic[])]
  }
  if (data.places !== undefined) {
    if (!Array.isArray(data.places) || data.places.length > 12) invalid('places 最多 12 个')
    out.places = (data.places as unknown[]).map(p => shortText(p, 120, '地点'))
  }
  if (data.months !== undefined) {
    if (!Array.isArray(data.months) || data.months.length > 12 || data.months.some(m => !Number.isInteger(m) || (m as number) < 1 || (m as number) > 12)) invalid('月份无效')
    out.months = [...new Set(data.months as number[])]
  }
  if (data.startDate !== undefined) out.startDate = isoDate(data.startDate, '开始日期')
  if (data.endDate !== undefined) out.endDate = isoDate(data.endDate, '结束日期')
  if (out.startDate && out.endDate && out.endDate < out.startDate) invalid('结束日期早于开始日期')
  if (data.from !== undefined) out.from = shortText(data.from, 120, '出发地')
  if (data.to !== undefined) out.to = shortText(data.to, 120, '目的地')
  if (data.mode !== undefined) out.mode = data.mode === 'train' || data.mode === 'bus' ? data.mode : invalid('mode 只能是 train 或 bus')
  if (data.scenario !== undefined) out.scenario = EMERGENCY_PLAYBOOKS.some(p => p.id === data.scenario) ? data.scenario as EmergencyId : invalid('未知的应急场景')
  if (data.situation !== undefined) out.situation = shortText(data.situation, 600, '情况描述')
  if (data.school !== undefined) out.school = shortText(data.school, 160, '学校名')
  return out
}

function unique<T>(rows: T[], key: (row: T) => string): T[] {
  return [...new Map(rows.map(row => [key(row), row])).values()]
}

export function queryKnowledge(args: KnowledgeArgs, lang: 'zh' | 'en' = 'zh'): KnowledgeResult {
  const places = [...(args.places ?? []), ...(args.from ? [args.from] : []), ...(args.to ? [args.to] : [])]
  const wants = (topic: KnowledgeTopic) => args.topics ? args.topics.includes(topic)
    : topic === 'transport' ? places.length > 0
    : topic === 'seasonal' ? places.length > 0
    : topic === 'emergency' ? !!(args.scenario || args.situation)
    : !!args.school
  const result: KnowledgeResult = { kind: 'knowledge', notCovered: [], note: '' }

  if (wants('transport')) {
    const rail = args.from && args.to ? railAppsFor(args.from, args.to) : places.flatMap(p => railAppsFor(p, p))
    const apps = unique([...rail, ...cityAppsFor(places)], a => a.app.id + a.role)
    const legs = args.from && args.to
      ? punctualityFor({ mode: args.mode ?? 'train', from: args.from, to: args.to })
      : [...places.flatMap(p => punctualityFor({ mode: 'train', from: p, to: p })), ...busPunctualityFor(places)]
    const punctuality = unique(legs, e => e.id)
    if (apps.length || punctuality.length) result.transport = { ticketApps: ticketAppBriefs(apps, lang), punctuality: punctualityBriefs(punctuality, lang), rule: MODE_RULE[lang] }
    else result.notCovered.push('transport')
  }
  if (wants('seasonal')) {
    const rows = seasonalAdviceFor(places, tripMonths(args))
    if (rows.length) result.seasonal = seasonalBriefs(rows, lang)
    else result.notCovered.push('seasonal')
  }
  if (wants('emergency')) {
    const rows = args.scenario ? EMERGENCY_PLAYBOOKS.filter(p => p.id === args.scenario) : detectEmergencies(args.situation ?? '')
    if (rows.length) result.emergency = emergencyBriefs(rows, lang)
    else result.notCovered.push('emergency')
  }
  if (wants('campus')) {
    const rows = campusKnowledgeFor(args.school ?? '')
    if (rows.length) result.campus = campusBriefs(rows, lang)
    else result.notCovered.push('campus')
  }
  result.note = lang === 'en'
    ? 'CEMS curated knowledge with sources and check dates. Restate it faithfully; topics in notCovered have no entry yet — use search_travel_info instead of guessing.'
    : 'CEMS 整理的知识库条目，带来源和核实日期，照实复述。notCovered 里的主题还没有条目，改用 search_travel_info 检索，不要凭常识补充。'
  return result
}

export const KNOWLEDGE_TOOL_PROMPT = '- query_knowledge，args:{topics?:["transport","seasonal","emergency","campus"],places?:[公开地点],months?:[1-12],startDate?,endDate?,from?,to?,mode?:"train"|"bus",scenario?:"flight-delay"|"flight-cancelled"|"denied-boarding"|"rail-disruption"|"tour-cancelled",situation?:"用户描述的突发情况",school?:"交换学校名"}：查 CEMS 四个知识库（本地、即时、无需联网）。凡是涉及去哪个 App 买票、能否刷卡、换乘要留多久、某地某月适不适合去、航班或火车出问题怎么办、交换学校排课和出勤，都先调用它再回答；它比网络搜索优先。只复述返回内容；notCovered 表示知识库还没覆盖，再用 search_travel_info。'

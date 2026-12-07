import type { TravellerContext } from './travellerContext.js'
import {parseTripResearchArgs} from './tripResearch.js'
import {parseKnowledgeArgs} from './knowledgeQuery.js'
import {parsePartnerSearch} from './partnerSearch.js'
import {parseDidaSearch} from './didaSearch.js'
import {parseDayTourArgs} from './dayTours.js';
/** The same capability boundary is enforced before model output and browser execution. */
import { parsePlanningIntent, parsePlanningOptionsArgs, type PlanningDraft, type PlanningIntent } from './assistantPlanning.js'
import { parseTravelSearchArgs } from './travelSearch.js'
import { parsePeerRouteArgs } from './routeStories.js'
export interface PageContext {
  route: string
  recommendationOnly?:boolean
  scheduleRequest?:boolean
  semesterId?:string
  wishId?:string
  proposalId?: number
  /** Current workspace UUID; never interchangeable with the legacy proposal id. */
  tripId?: string
  groupId?: number
  proposalDestination?: string
  destinationId?: 'swiss' | 'barcelona' | 'vienna' | 'custom'
  planningDraft?: PlanningDraft
  currentDate?: string
}
export const plannerSteps = ['basic', 'style', 'guide', 'region', 'meet', 'lodging', 'gen'] as const
export const tripTabs = ['itinerary', 'plan', 'booking', 'expense', 'team', 'memory'] as const
export const workspaceTabs = ['overview', 'places', 'stays', 'plan', 'today', 'expenses', 'memories', 'members'] as const
export function workspaceTripId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}
export function assistantContextKey(context: PageContext): string {
  return context.semesterId?'semester:'+context.semesterId+':'+(context.wishId||'overview'):context.tripId ? 'travel:' + context.tripId : context.proposalId ? 'proposal:' + context.proposalId : 'page:' + context.route.split('?')[0]
}
export type PlannerStep = typeof plannerSteps[number]
export type TripTab = typeof tripTabs[number]
export const assistantTools = ['get_current_trip', 'get_itinerary', 'get_my_groups', 'get_my_schedule', 'show_trip_section', 'search_library', 'search_peer_routes', 'get_my_trips', 'search_travel_info', 'search_dida', 'search_partner', 'get_planning_options', 'search_day_tours','research_trip_plan','query_knowledge'] as const
export type ToolName = typeof assistantTools[number]
export interface ToolCall { tool: ToolName; args: Record<string, unknown> }
export interface ToolResult { tool: ToolName; args?: Record<string, unknown>; ok: boolean; data?: unknown; error?: string }
export interface PlanPatch { goals?: string; customArea?: string; areas?: string[]; constraints?: string; memberCount?: number }
/** One stay to add (no index) or change (index = its number, from 1). The address is located on the map before saving. */
export interface LodgingPatch { index?: number; address?: string; name?: string; check_in?: string; check_out?: string; notes?: string }
export interface MemberPatch {
  arrival_time?: string; arrival_method?: 'flight' | 'train' | 'bus' | 'car' | 'other'; arrival_place?: string
  departure_time?: string; departure_method?: 'flight' | 'train' | 'bus' | 'car' | 'other'; departure_place?: string
  interests?: string[]; notes?: string
}
export const itineraryCategories = ['attraction', 'food', 'accommodation', 'transport', 'note'] as const
export type ItineraryCategoryName = typeof itineraryCategories[number]
/** One step of a formal-itinerary edit. `position` is 1-based within the target day after the step. */
export type ItineraryOp =
  | { op: 'add'; date: string; content: string; category?: ItineraryCategoryName; visit_duration?: string; tips?: string; position?: number }
  | { op: 'update'; itemId: number; content?: string; itinerary_date?: string; category?: ItineraryCategoryName; visit_duration?: string; tips?: string; position?: number }
  | { op: 'delete'; itemId: number }
/** A whole batch of formal-itinerary changes, reviewed as one card and saved together. */
export interface ItineraryEditPatch { trip_dates?: { start_date: string; end_date: string }; ops?: ItineraryOp[] }
export const MAX_ITINERARY_OPS = 80
export type AssistantAction =
  | { type: 'update_plan'; proposalId: number; patch: PlanPatch }
  | { type: 'update_my_info'; proposalId: number; patch: MemberPatch }
  | { type: 'update_itinerary'; proposalId: number; itemId: number; patch: { content?: string; itinerary_date?: string } }
  | { type: 'update_lodging'; proposalId: number; patch: LodgingPatch }
  /** Rewrite the latest AI draft by instruction; saves a new draft version that still has to be applied. */
  | { type: 'revise_draft'; proposalId: number; patch: { instruction: string } }
  /** Add, edit, move, reorder or delete formal itinerary stops, optionally changing the trip dates. */
  | { type: 'edit_itinerary'; proposalId: number; patch: ItineraryEditPatch }
export interface AssistantResult { reply: string; actions: AssistantAction[]; tool_calls: ToolCall[]; planning?: PlanningIntent }
export interface AssistantPayload {
  locale?: 'zh-CN' | 'en-US'
  message: string; pageContext: PageContext
  history: { role: 'user' | 'assistant'; content: string }[]
  tool_results?: ToolResult[]
  traveller?: TravellerContext
}
export function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}
export function mergePlanPatch(before: Record<string, unknown>, patch: PlanPatch): Record<string, unknown> {
  const style = record(before.style), planner = { ...record(style.planner) }
  for (const [key,value] of Object.entries(patch)) if (key !== 'goals') planner[key] = value
  return { ...before, ...(patch.goals !== undefined ? { goals:patch.goals } : {}), ...(Object.keys(patch).some(key => key !== 'goals') ? { style:{ ...style, planner } } : {}) }
}
export function positiveId(value: unknown): value is number { return Number.isSafeInteger(value) && Number(value) > 0 }
function text(value: unknown, max: number): value is string { return typeof value === 'string' && value.length <= max }
export function validDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}
function list(value: unknown, max: number, length: number): value is string[] {
  return Array.isArray(value) && value.length <= max && value.every(item => text(item, length))
}
function only(value: Record<string, unknown>, keys: string[]): boolean { return Object.keys(value).every(key => keys.includes(key)) }
export function validateAction(value: unknown, proposalId?: number): AssistantAction {
  const action = record(value), patch = record(action.patch)
  if (!positiveId(proposalId) || action.proposalId !== proposalId || !Object.keys(patch).length) throw new Error('修改只能应用到当前旅行')
  if (action.type === 'edit_itinerary') {
    if (!only(action, ['type', 'proposalId', 'patch']) || !only(patch, ['trip_dates', 'ops'])) throw new Error('不支持的修改参数')
    return { type: 'edit_itinerary', proposalId, patch: validateItineraryEdit(patch) }
  }
  if (!only(action, ['type', 'proposalId', 'patch', ...(action.type === 'update_itinerary' ? ['itemId'] : [])])) throw new Error('不支持的修改参数')
  const checks: Record<string, (v: unknown) => boolean> = action.type === 'update_plan' ? {
    goals: v => text(v, 500), customArea: v => text(v, 160), areas: v => list(v, 12, 80), constraints: v => text(v, 200), memberCount: v => positiveId(v) && v <= 99,
  } : action.type === 'update_my_info' ? {
    arrival_time: v => text(v, 30) && (!v || /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(v) && validDate(v.slice(0,10))),
    departure_time: v => text(v, 30) && (!v || /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(v) && validDate(v.slice(0,10))),
    arrival_method: v => ['flight','train','bus','car','other'].includes(String(v)), departure_method: v => ['flight','train','bus','car','other'].includes(String(v)),
    arrival_place: v => text(v, 100), departure_place: v => text(v, 100), interests: v => list(v, 20, 80), notes: v => text(v, 500),
  } : action.type === 'revise_draft' ? {
    instruction: v => text(v, 500) && v.trim().length > 0,
  } : action.type === 'update_lodging' ? {
    index: v => positiveId(v) && v <= 30, address: v => text(v, 300) && v.trim().length > 0, name: v => text(v, 120), notes: v => text(v, 300),
    check_in: v => v === '' || validDate(v), check_out: v => v === '' || validDate(v),
  } : action.type === 'update_itinerary' && positiveId(action.itemId) ? {
    content: v => text(v, 200) && v.trim().length > 0, itinerary_date: validDate,
  } : {}
  if (Object.entries(patch).some(([key, v]) => !checks[key]?.(v))) throw new Error('修改字段或内容不符合要求')
  if (action.type === 'update_lodging' && patch.index === undefined && typeof patch.address !== 'string') throw new Error('新增住宿需要地址')
  if (action.type === 'update_lodging' && typeof patch.check_in === 'string' && typeof patch.check_out === 'string' && patch.check_in && patch.check_out && patch.check_out < patch.check_in) throw new Error('退房日期不能早于入住日期')
  return action as unknown as AssistantAction
}
const opText = (v: unknown, max: number) => text(v, max) && v.trim().length > 0
function validPosition(v: unknown) { return positiveId(v) && v <= 200 }
/** Shape check only; whether item ids exist and dates fit the trip is checked against live data in the browser. */
export function validateItineraryEdit(patch: Record<string, unknown>): ItineraryEditPatch {
  const out: ItineraryEditPatch = {}
  if (patch.trip_dates !== undefined) {
    const dates = record(patch.trip_dates)
    if (!only(dates, ['start_date', 'end_date']) || !validDate(dates.start_date) || !validDate(dates.end_date) || dates.end_date < dates.start_date) throw new Error('旅行日期格式不正确')
    if ((Date.parse(dates.end_date) - Date.parse(dates.start_date)) / 86400000 > 90) throw new Error('旅行最长 90 天')
    out.trip_dates = { start_date: dates.start_date, end_date: dates.end_date }
  }
  if (patch.ops !== undefined) {
    if (!Array.isArray(patch.ops) || patch.ops.length > MAX_ITINERARY_OPS) throw new Error(`一次最多调整 ${MAX_ITINERARY_OPS} 个条目`)
    const deleted = new Set<number>()
    out.ops = patch.ops.map((value): ItineraryOp => {
      const op = record(value)
      const optional = (key: string, check: (v: unknown) => boolean) => op[key] === undefined || check(op[key])
      const common = optional('category', v => itineraryCategories.includes(v as ItineraryCategoryName)) && optional('visit_duration', v => text(v, 80)) && optional('tips', v => text(v, 1000)) && optional('position', validPosition)
      if (op.op === 'add') {
        if (!only(op, ['op', 'date', 'content', 'category', 'visit_duration', 'tips', 'position']) || !validDate(op.date) || !opText(op.content, 200) || !common) throw new Error('新增条目需要日期和名称')
        return op as unknown as ItineraryOp
      }
      if (op.op === 'update') {
        const fields = Object.keys(op).filter(key => key !== 'op' && key !== 'itemId')
        if (!only(op, ['op', 'itemId', 'content', 'itinerary_date', 'category', 'visit_duration', 'tips', 'position']) || !positiveId(op.itemId) || !fields.length || !optional('content', v => opText(v, 200)) || !optional('itinerary_date', validDate) || !common) throw new Error('修改条目需要条目编号和要改的内容')
        return op as unknown as ItineraryOp
      }
      if (op.op === 'delete') {
        if (!only(op, ['op', 'itemId']) || !positiveId(op.itemId)) throw new Error('删除条目需要条目编号')
        if (deleted.has(op.itemId)) throw new Error('同一个条目不能重复删除')
        deleted.add(op.itemId)
        return { op: 'delete', itemId: op.itemId }
      }
      throw new Error('不支持的行程操作')
    })
  }
  if (!out.trip_dates && !out.ops?.length) throw new Error('没有要修改的内容')
  return out
}
export function validateTool(value: unknown): ToolCall {
  const call = record(value), args = record(call.args)
  if (!assistantTools.includes(call.tool as ToolName) || !only(call, ['tool','args'])) throw new Error('不支持的工具')
  if (call.tool === 'show_trip_section') {
    if (!only(args, ['tab','step']) || ![...tripTabs, ...workspaceTabs].some(tab => tab === args.tab) || (args.step !== undefined && (!plannerSteps.includes(args.step as PlannerStep) || args.tab !== 'plan'))) throw new Error('不支持的页面位置')
  } else if(call.tool==='get_planning_options'){parsePlanningOptionsArgs(args)
  } else if (call.tool === 'search_travel_info') {
    parseTravelSearchArgs(args)
  } else if (call.tool === 'search_dida') {
    parseDidaSearch(args)
  } else if (call.tool === 'search_partner') {
    parsePartnerSearch(args)
  } else if(call.tool==='research_trip_plan'){parseTripResearchArgs(args)
  } else if(call.tool==='query_knowledge'){parseKnowledgeArgs(args)
  } else if (call.tool === 'search_day_tours') {
    parseDayTourArgs(args)
  } else if (call.tool === 'search_peer_routes') {
    parsePeerRouteArgs(args)
  } else if (call.tool === 'search_library') {
    if (!only(args, ['query','region']) || !text(args.query, 100) || !args.query.trim() || (args.region !== undefined && !text(args.region, 50))) throw new Error('不支持的资料库检索参数')
  } else if (Object.keys(args).length) throw new Error('读取工具不接受其他旅行或账号参数')
  return { tool: call.tool as ToolName, args }
}
export function parseAssistantResult(value: unknown, scope?: number | PageContext): AssistantResult {
  const result = record(value)
  const context:Partial<PageContext> = typeof scope === 'number' ? { proposalId: scope } : scope || {}
  const actions = result.actions ?? [], calls = result.tool_calls ?? []
  if(context.recommendationOnly && (Array.isArray(actions)&&actions.length || result.planning))throw new Error('本轮只提供推荐，不执行保存或创建旅行')
  if (typeof result.reply !== 'string' || result.reply.length > 12000 || !Array.isArray(actions) || !Array.isArray(calls) || actions.length > 3 || calls.length > 3) throw new Error('助手返回格式不正确，请重试')
  if (!result.reply.trim() && !actions.length && !calls.length && !result.planning) throw new Error('助手没有返回内容，请重试')
  if (result.planning && (actions.length || calls.length)) throw new Error('读取、旧版修改和规划操作不能混合执行')
  return { reply: result.reply, actions: actions.map(action => validateAction(action, context.proposalId)), tool_calls:calls.map(value => {
    const call = record(value)
    // Some model providers serialize a tool's identifier as `name`. Normalize
    // only this exact shape; the same tool and argument allowlists still apply.
    return validateTool(call.tool === undefined && typeof call.name === 'string' && only(call,['name','args']) ? {tool:call.name,args:call.args} : value)
  }), ...(result.planning ? { planning: parsePlanningIntent(result.planning, context) } : {}) }
}

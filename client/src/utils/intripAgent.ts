import {runAgentTask,taskEvidenceSummary} from '../../../server/shared/agentTask'
import {sessionHeaders} from './sessionHeaders'
import {searchDayTours} from './travelSearch'
import {parseDayTourArgs} from '../../../server/shared/dayTours'
import { inTripActionSchema, type InTripAction, type InTripPlanContext, type InTripPlanStop } from '../../../server/shared/intripPlan'
import { validCoordinates } from './navigation'
/**
 * 旅行中随行助手的工具循环（端侧编排）。
 *
 * 协议与后端的 `assistantAgent` 完全一致：
 *   ① 前端把用户问题 + 上下文发给服务端 LLM
 *   ② 服务端返回 `tool_calls`（要查什么地图数据）
 *   ③ **前端执行**（同源 /api/places → Netlify Function → Google；容器访问不到 Google）
 *   ④ 带着 `tool_results` 重发，直到取得结果或进入阶段收尾
 *
 * 为什么要放在前端执行：Google 的请求必须走 Netlify Function，而云托管容器访问不到 Google。
 * LLM 只负责「决定查什么、怎么回答」，不负责联网——这也是它能读到真实数据而非幻觉的原因。
 */

import { searchNearby, searchPlace, fetchPoiDetail, type NearbyPoi } from '@/utils/places'
import { distanceMeters, type LatLon } from '@/utils/geoLocation'
import { planTripOptions, type TripOption } from '@/utils/route'

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || ''
/** 工具循环上限：防止模型陷入无限调用 */
// Execution budgets and finalization are managed by the shared task controller.

export interface InTripAgentContext {
  destination: string
  date: string
  dayIndex: number
  here: LatLon | null
  todayPlan: InTripPlanStop[]
  plan?: InTripPlanContext
  progress: { done: number; total: number }
  city?: string
}

export type AgentAction = InTripAction

export interface AgentRunResult {
  reply: string
  actions: AgentAction[]
  /** 本轮实际调用过的工具与成败，用于在 UI 上展示「已查询真实地图」 */
  toolLog: { tool: string; ok: boolean }[]
}

export class InTripAgentError extends Error {
  constructor(message: string, public httpStatus?: number) {
    super(message)
  }
}

type ToolResult = { tool: string; args: Record<string, unknown>; ok: boolean; data?: unknown; error?: string }

/** POI 结果做瘦身后再回灌给 LLM：原结构里带 photoName/googleMapsUri 等无用长字段，白白吃掉上下文 */
function slimPoi(p: NearbyPoi) {
  return {
    name: p.name,
    lat: p.lat,
    lon: p.lon,
    address: p.address ?? '',
    rating: p.rating ?? null,
    openNow: p.openNow ?? null,
    placeId: p.placeId,
  }
}

function slimOption(o: TripOption) {
  return {
    id: o.id,
    label: o.label,
    distanceMeters: Math.round(o.distanceMeters),
    durationMinutes: Math.round(o.durationSeconds / 60),
    costText: o.costText,
    lines: o.lines,
    summary: o.summary,
    source: o.source,
  }
}

/** 工具执行器登记表：名字必须与服务端 `INTRIP_TOOLS` 对齐 */
function buildExecutors(here: LatLon | null, city?: string, signal?:AbortSignal) {
  return {
    async search_day_tours(args:Record<string,unknown>):Promise<unknown>{return searchDayTours(parseDayTourArgs(args),signal)},
    async maps_search_place(args: Record<string, unknown>): Promise<unknown> {
      const text = String(args.text ?? '').trim()
      if (!text) throw new Error('缺少地点名称')
      const res = await searchPlace({
        text,
        lat: here?.lat,
        lon: here?.lon,
        limit: Math.min(Number(args.limit) || 5, 8),
      })
      if (res.source === 'none') throw new Error(res.reason ?? '地图服务不可用')
      return res.items.slice(0, 5).map(slimPoi)
    },

    async maps_nearby(args: Record<string, unknown>): Promise<unknown> {
      if (!here) throw new Error('还没有位置，无法搜索附近')
      const res = await searchNearby({
        lat: here.lat,
        lon: here.lon,
        kind: (args.kind as never) ?? 'top_sights',
        radius: Number(args.radius) || 1000,
        openNow: Boolean(args.openNow),
        limit: Math.min(Number(args.limit) || 10, 20),
      })
      if (res.source === 'none') throw new Error(res.reason ?? '地图服务不可用')
      const items = res.items.slice(0, 10).map(slimPoi)
      // 附上到当前位置的距离：让模型能说「最近的 XX 在 300 米外」，而不是自己猜
      return items.map((p) => ({ ...p, distanceMeters: Math.round(distanceMeters(here, p)) }))
    },

    async maps_place_details(args: Record<string, unknown>): Promise<unknown> {
      const placeId = String(args.placeId ?? '').trim()
      if (!placeId) throw new Error('缺少 placeId')
      const detail = await fetchPoiDetail(placeId)
      if (!detail) throw new Error('查不到该地点详情')
      return {
        name: detail.name,
        openingHoursText: detail.openingHoursText.slice(0, 7),
        websiteUri: detail.websiteUri,
        phone: detail.phone,
      }
    },

    async maps_directions(args: Record<string, unknown>): Promise<unknown> {
      if (!here) throw new Error('还没有位置，无法规划路线')
      const to = (args.to ?? {}) as { lat?: number; lon?: number; name?: string }
      const target = { lat: Number(to.lat), lon: Number(to.lon) }
      if (!Number.isFinite(target.lat) || !Number.isFinite(target.lon)) {
        throw new Error('缺少目的地坐标，请先用 maps_search_place 搜索')
      }
      const options = await planTripOptions(here, target, { city })
      if (!options.length) throw new Error('没有算出行程方案')
      return options.slice(0, 3).map(slimOption)
    },
  } satisfies Record<string, (args: Record<string, unknown>) => Promise<unknown>>
}

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  if (!BASE) {
    throw new InTripAgentError('AI 服务未配置（缺少 VITE_API_URL），随行助手暂不可用')
  }
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...await sessionHeaders() },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal,AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000),
  })
  const payload = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = (payload as { error?: { message?: string } })?.error
    throw new InTripAgentError(err?.message ?? `随行助手请求失败 (${res.status})`, res.status)
  }
  return payload as T
}

interface StepResponse {
  reply: string
  tool_calls: { tool: string; args: Record<string, unknown> }[]
  actions: AgentAction[]
}

/**
 * 跑一次「用户提问 → LLM → 查地图 → LLM → 回答」的完整循环。
 * @throws InTripAgentError：LLM 未配置或请求格式异常
 */
export async function runInTripAgent(
  message: string,
  ctx: InTripAgentContext,
  history: { role: 'user' | 'assistant'; content: string }[] = [],
  signal?: AbortSignal
): Promise<AgentRunResult> {
  const toolLog: { tool: string; ok: boolean }[] = []

  type KnownPlace = { name: string; lat: number; lon: number; placeId: string }
  const searched: KnownPlace[] = []
  const planned = ctx.todayPlan.flatMap(point => validCoordinates(point.lat, point.lon)
    ? [{ name: point.name, lat: point.lat!, lon: point.lon!, placeId: '' }]
    : [])
  const groundedActions = (actions: AgentAction[]): AgentAction[] => actions.slice(0, 8).flatMap((value): AgentAction[] => {
    const parsed = inTripActionSchema.safeParse(value)
    if (!parsed.success) return []
    const action = parsed.data
    const isMapAction = action.type === 'focus_place' || action.type === 'suggest_next_step'
    if (!isMapAction && !ctx.plan?.editable) return []
    if ('itemId' in action) {
      const stop = ctx.todayPlan.find(item => item.id === action.itemId)
      if (!stop) return []
      const status = stop.status ?? (stop.visited ? 'visited' : 'pending')
      if (action.type === 'set_visit_status') {
        if (status === action.status || (status !== 'pending' && action.status !== 'pending')) return []
      } else if (status !== 'pending') return []
      if (action.type === 'move_stop' && (action.date <= ctx.date || action.date > ctx.plan!.endDate)) return []
    }
    if (!('name' in action)) return [action]
    if (action.type === 'suggest_next_step' && action.lat === undefined && action.lon === undefined
      && ctx.todayPlan.some(stop => stop.name === action.name)) return [action]
    const candidates = isMapAction ? [...searched, ...planned] : searched
    const hit = candidates.find(point => point.name === action.name
      && Math.abs(point.lat - (action.lat ?? point.lat)) < 0.0001
      && Math.abs(point.lon - (action.lon ?? point.lon)) < 0.0001
      && (!action.placeId || !point.placeId || point.placeId === action.placeId))
    return hit ? [{ ...action, ...hit }] : []
  })
  const taskSignal=signal??new AbortController().signal
  const result=await runAgentTask<StepResponse['tool_calls'][number],StepResponse>({
    request:async(observations,finalize,requestSignal)=>{
      const value=await post<StepResponse>('/api/intrip/chat',{message:message+(finalize?'\n请用已有地图与查询资料完成本阶段答复，不再调用工具；给出有依据的建议和待核实项，不声称已保存。':''),context:ctx,history,tool_results:observations.map(({call,ok,data,error})=>({...call,ok,...(ok?{data}:{error})}))},requestSignal)
      if(typeof value.reply!=='string'||!Array.isArray(value.tool_calls)||!Array.isArray(value.actions))throw new InTripAgentError('随行助手返回格式异常，请重试')
      return value
    },
    calls:result=>result.tool_calls.slice(0,2),key:call=>JSON.stringify([call.tool,call.args]),
    execute:async(call,toolSignal)=>{
      const activeExecutors=buildExecutors(ctx.here,ctx.city,toolSignal)
      const executor=Object.hasOwn(activeExecutors,call.tool)?activeExecutors[call.tool as keyof typeof activeExecutors]:undefined
      if(!executor){toolLog.push({tool:call.tool,ok:false});throw new Error('未知工具')}
      try {
        const data=await executor(call.args??{});taskSignal.throwIfAborted()
        if((call.tool==='maps_search_place'||call.tool==='maps_nearby')&&Array.isArray(data))for(const point of data)if(point&&typeof point.name==='string'&&validCoordinates(point.lat,point.lon))searched.push({name:point.name,lat:point.lat,lon:point.lon,placeId:typeof point.placeId==='string'?point.placeId:''})
        toolLog.push({tool:call.tool,ok:true});return data
      }catch(error){toolLog.push({tool:call.tool,ok:false});throw error}
    },
    partial:observations=>({reply:'已保留本阶段地图与资料查询结果，部分信息仍需核实。今天的行程尚未改动。'+(taskEvidenceSummary(observations)?'\n\n'+taskEvidenceSummary(observations):''),tool_calls:[],actions:[]}),
  },taskSignal)
  return{reply:result.reply,actions:groundedActions(result.actions),toolLog}
}

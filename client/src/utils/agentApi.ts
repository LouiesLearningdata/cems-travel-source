import { auth } from './cloudbase'
import { sessionHeaders } from './sessionHeaders'
import { locale } from '@/i18n'
import { travellerContext } from '@/onboarding/service'
import { parseAssistantResult, record, type AssistantResult, type AssistantPayload } from '../../../server/shared/assistant'
/**
 * Agent 服务 HTTP 客户端。
 * BASE 来自 VITE_API_URL（未配置时新功能禁用并给出明确提示）。
 * 通用短请求超时 300s；行程生成为「后台任务 + 轮询」，对应接口不设前端超时（见 request 的 opts.timeout）。
 */

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || ''
const TIMEOUT_MS = 300_000
/**
 * 地区推荐：轻量流式任务（后端 90s 兜底 + 一次快模型重试），单独设更短的超时，
 * 避免用户对着「推荐生成中…」干等 5 分钟。
 */
const RECOMMEND_TIMEOUT_MS = 150_000

/** 区分「超时中断」与普通网络错误，给出可读提示 */
function isTimeoutError(e: unknown): boolean {
  const name = (e as { name?: string } | null | undefined)?.name
  return name === 'TimeoutError' || name === 'AbortError'
}

export class AgentApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public httpStatus?: number
  ) {
    super(message)
  }
}

/** Agent 服务是否已配置（未配置时 UI 显示引导提示） */
export function isAgentConfigured(): boolean {
  return Boolean(BASE)
}

async function request<T>(
  path: string,
  init?: RequestInit,
  opts?: { timeout?: boolean }
): Promise<T> {
  if (!BASE) {
    throw new AgentApiError('agent_not_configured', 'AI 服务未配置（缺少 VITE_API_URL），请联系管理员')
  }
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    // 长耗时场景（后台生成任务的创建/轮询/取消）不设前端超时，避免误掐断
    ...(opts?.timeout === false ? {} : { signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS) }),
    headers: { 'Content-Type': 'application/json', 'Accept-Language': locale.value, ...(init?.headers ?? {}) },
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = (body as any)?.error
    throw new AgentApiError(err?.code ?? 'http_error', err?.message ?? `请求失败 (${res.status})`, res.status)
  }
  return body as T
}

/* ---------- 类型（与服务端 Schema 对应） ---------- */

export interface DailyWeather {
  date: string
  weatherCode: number | null
  tempMax: number | null
  tempMin: number | null
  precipitation: number | null
}

export interface WeatherResult {
  place: string
  latitude: number | null
  longitude: number | null
  source: 'forecast' | 'climate' | 'unavailable'
  days: DailyWeather[]
  note: string
}

export interface GuideItem {
  name: string
  reason: string
}

export interface ParsedGuide {
  title: string
  spots: GuideItem[]
  foods: GuideItem[]
  route_hints: string[]
  tips: string[]
  notes: string
}

export type GuideParseResult =
  | { success: true; guide: ParsedGuide }
  | { success: false; reason: string; fallback_hint: string }

export interface OutlinePlace {
  /** Optional classification retained when present in a saved outline. */
  category?: 'attraction' | 'food' | 'transport' | 'accommodation' | 'note'
  name: string
  search_query: string
  description: string
  visit_duration: string
  tips: string
  image_url: string | null
  /** WGS84 坐标（新增；用于地图链接与行程地图） */
  lat?: number | null
  lon?: number | null
  address?: string
  /** 关联的瑞士山区徒步路线 id（来自 swiss-mountains 知识库） */
  mountain_trail_id?: string | null
}

/** 地点之间的当地交通方式（当日出行方案的一段） */
export interface TransportSegment {
  /** 起点地点名（与当日 places 的 name 一致） */
  from: string
  /** 终点地点名（与当日 places 的 name 一致） */
  to: string
  /** 当地交通工具：步行/地铁/有轨电车/公交/轮渡/缆车/出租车/包车… */
  mode: string
  /** 线路或编号（如 M2 / T1 / 轮渡） */
  line: string
  duration: string
  fare: string
  tip: string
}

/** 当日当地交通出行方案 */
export interface DayTransport {
  city: string
  summary: string
  modes: string[]
  segments: TransportSegment[]
}

/** 城市当地交通概览（该城市有哪些交通工具可用） */
export interface CityTransportMode {
  name: string
  detail: string
  fare: string
}

export interface CityTransport {
  city: string
  modes: CityTransportMode[]
  pass: string
  apps: string[]
}

export interface OutlineDay {
  date: string
  theme: string
  weather: { summary: string; source: 'forecast' | 'climate' | 'unavailable' }
  /** 当日当地交通出行方案（旧数据可能缺失） */
  transport?: DayTransport
  places: OutlinePlace[]
  notes: string
}

export interface Outline {
  research?:import('../../../server/shared/tripResearch').TripResearch
  title: string
  destination: string
  summary: string
  /** 各城市当地交通出行方案（旧数据可能缺失） */
  city_transport?: CityTransport[]
  days: OutlineDay[]
  meeting_plan: {
    summary: string
    members: { name: string; arrival: string; departure: string; interests: string[] }[]
    route_hint: string
  }
  generated_at: string
  model: string
}

/** 住宿信息（一段入住 = 一条；members 为空表示全体成员） */
export interface LodgingStay {
  /** 酒店/民宿名称 */
  name: string
  /** 位置（城市 / 区域 / 地址） */
  address: string
  /** 入住日期 YYYY-MM-DD（可含时间） */
  check_in: string
  /** 退房日期 YYYY-MM-DD（可含时间） */
  check_out: string
  /** 入住成员名（空 = 全体成员） */
  members: string[]
  /** 备注 */
  notes: string
  /** 地址定位后的坐标；改了地址就清空，重新定位 */
  lat?: number | null
  lon?: number | null
}

export interface GenerateOutlinePayload {
  destination: string
  startDate: string
  endDate: string
  goals: string
  guide: ParsedGuide | null
  members: {
    name: string
    arrival_time: string
    arrival_method: string
    arrival_place: string
    departure_time: string
    departure_method: string
    departure_place: string
    interests: string[]
    notes: string
  }[]
  /** 旅行风格（新增，可空；单选） */
  style?: { key: string; label: string; desc: string; daily_poi_count?: number } | null
  /** 用户勾选的必含地点（新增，可空） */
  selectedPois?: string[]
  /** 住宿安排（新增，可空；Agent 会结合住宿位置编排每日出发/返回与换城衔接） */
  lodging?: LodgingStay[] | null
}

export interface AdjustOutlineResult {
  reply: string
  outline: Outline | null
}



/* ---------- API ---------- */

export function fetchWeather(place: string, start: string, end: string): Promise<WeatherResult> {
  return request<WeatherResult>(
    `/api/weather?place=${encodeURIComponent(place)}&start=${start}&end=${end}`
  )
}

export function parseGuide(payload: {
  source_type: 'link' | 'screenshot' | 'text'
  url?: string
  text?: string
  screenshots?: { base64: string; mimeType: string }[]
}): Promise<GuideParseResult> {
  return request<GuideParseResult>('/api/guide/parse', { method: 'POST', body: JSON.stringify(payload) })
}

export function generateOutline(payload: GenerateOutlinePayload): Promise<Outline> {
  return request<Outline>('/api/itinerary/generate', { method: 'POST', body: JSON.stringify(payload) })
}

export function adjustOutline(payload: {
  outline: Outline
  instruction: string
  history: string[]
}): Promise<AdjustOutlineResult> {
  return request<AdjustOutlineResult>('/api/itinerary/chat', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/* ---------- 日历订阅链接导入 ---------- */

/** 后台登记的一条日历订阅（同一 uid + url 唯一，重复抓取累加 fetchCount） */
export interface CalendarSubscription {
  id: string
  uid: string
  url: string
  calendarName: string
  /** 首次登记时间（ISO） */
  firstSeenAt: string
  /** 最近一次抓取时间（ISO） */
  lastFetchedAt: string
  fetchCount: number
  lastEventCount: number
}

export interface CalendarLinkResult {
  /** 跟随重定向后的最终地址 */
  url: string
  calendarName: string
  /** 服务端粗算的 VEVENT 条数（精确条数由前端解析后给出） */
  eventCount: number
  /** 日历原文（.ics），前端用 parseIcsText 解析 */
  ics: string
  subscription: CalendarSubscription | null
}

/**
 * 服务端代理抓取日历订阅链接（浏览器直连第三方 .ics 会被 CORS 拦截），
 * 同时把链接自动登记到后台订阅表，便于后续一键重新同步。
 */
export function fetchCalendarByUrl(url: string, uid: string, signal?: AbortSignal): Promise<CalendarLinkResult> {
  // Presentation imports never register an account subscription. Read the link
  // on the same hosting service so this demo does not depend on the Agent host.
  if (!uid && import.meta.env.PROD) return fetch('/.netlify/functions/calendar', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000),
  }).then(async response => {
    const body: unknown = await response.json()
    if (!response.ok) {
      const error = record(record(body)?.error)
      throw new AgentApiError('calendar_read_failed', typeof error?.message === 'string' ? error.message : 'The calendar could not be read.', response.status)
    }
    return body as CalendarLinkResult
  })
  return request<CalendarLinkResult>('/api/calendar/fetch-url', {
    method: 'POST',
    body: JSON.stringify({ url, uid }),
    signal,
  })
}

/** 已登记的订阅链接列表 */
export function listCalendarSubscriptions(uid: string): Promise<{ items: CalendarSubscription[] }> {
  return request<{ items: CalendarSubscription[] }>(
    `/api/calendar/subscriptions?uid=${encodeURIComponent(uid)}`
  )
}

/** 移除一条订阅登记（不影响已导入到日历里的日程） */
export function deleteCalendarSubscription(uid: string, id: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(
    `/api/calendar/subscriptions/${encodeURIComponent(id)}?uid=${encodeURIComponent(uid)}`,
    { method: 'DELETE' }
  )
}

/* ---------- 行程生成：后台任务（创建 / 轮询 / 取消） ----------
 *
 * 生成一份行程需要十几分钟（逐城市设计当地交通），不能让前端挂长连接等待：
 * 改为「创建任务立刻返回 jobId + 前端短轮询」，
 * 用户切页面 / 刷新 / 关掉再回来都能凭 jobId 继续取阶段与结果。
 * 模型思考过程只在服务端内部使用，不对外暴露。
 */

export type OutlineJobStatus = 'running' | 'done' | 'error' | 'cancelled'

export interface OutlineJob {
  id: string
  /** 归属提案 */
  proposalId: number | null
  status: OutlineJobStatus
  /** 当前阶段标识（weather / planning / images / geo / done…） */
  stage: string
  /** 当前阶段的中文说明（直接展示给用户，不含模型思考原文） */
  message: string
  /** 生成完成时的完整大纲 */
  outline: Outline | null
  /** 失败原因 */
  error: string | null
  createdAt: string
  updatedAt: string
}

/** POST /api/itinerary/jobs —— 创建后台生成任务（立即返回，不等待生成结束） */
export async function startOutlineJob(
  payload: GenerateOutlinePayload & { proposalId: number | null }
): Promise<OutlineJob> {
  return request<OutlineJob>(
    '/api/itinerary/jobs',
    { method: 'POST', headers: await sessionHeaders(), body: JSON.stringify(payload) },
    { timeout: false }
  )
}

/** GET /api/itinerary/jobs/:id —— 查询任务阶段 / 取最终结果 */
export async function getOutlineJob(id: string): Promise<OutlineJob | null> {
  return request<OutlineJob | null>(
    `/api/itinerary/jobs/${encodeURIComponent(id)}`,
    { headers: await sessionHeaders() },
    { timeout: false }
  )
}

/** GET /api/itinerary/jobs?proposalId=x —— 该提案最近一次任务（本地 jobId 丢失时兜底找回） */
export async function findLatestOutlineJob(proposalId: number): Promise<OutlineJob | null> {
  return request<OutlineJob | null>(
    `/api/itinerary/jobs?proposalId=${proposalId}`,
    { headers: await sessionHeaders() },
    { timeout: false }
  )
}

/** POST /api/itinerary/jobs/:id/cancel —— 用户主动取消生成 */
export async function cancelOutlineJob(id: string): Promise<OutlineJob | null> {
  return request<OutlineJob | null>(
    `/api/itinerary/jobs/${encodeURIComponent(id)}/cancel`,
    { method: 'POST', headers: await sessionHeaders() },
    { timeout: false }
  )
}

/* ---------- 项目内 PI 助手：认证、可取消、白名单协议 ---------- */
export type { AssistantAction, ToolCall, ToolResult, AssistantResult } from '../../../server/shared/assistant'
export interface AssistantStreamHandlers {
  onDone?: (result: AssistantResult) => void
  onError?: (message: string) => void
}
/** The introductory travel interview remains a conversation-only endpoint, without account tools. */
export async function chatWithAssistant(payload: AssistantPayload): Promise<AssistantResult & { truncated?: boolean }> {
  const traveller = payload.traveller ?? await travellerContext()
  return request('/api/assistant/chat', { method:'POST', body:JSON.stringify(traveller ? { ...payload, traveller } : payload) })
}
export async function chatWithAssistantStream(payload: AssistantPayload, handlers: AssistantStreamHandlers, signal?: AbortSignal): Promise<void> {
  if (!BASE) throw new Error('AI 服务尚未配置')
  const session = await auth.getSession()
  if (session.error || !session.data?.session) throw new AgentApiError('assistant_login_required', '登录已失效，请重新登录', 401)
  const headers = await sessionHeaders()
  const traveller = payload.traveller ?? await travellerContext()
  if (traveller) payload = { ...payload, traveller }
  const controller = new AbortController()
  const abort = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', abort, { once:true })
  if (signal?.aborted) abort()
  const timeout = setTimeout(() => controller.abort(new DOMException('助手回复超时，请重试', 'TimeoutError')), 120000)
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  try {
    const res = await fetch(BASE + '/api/assistant/chat-stream', {
      method:'POST', headers:{ ...headers, 'Content-Type':'application/json' }, body:JSON.stringify(payload), signal:controller.signal,
    })
    if (res.status === 401 || res.status === 403) throw new AgentApiError('assistant_login_required', '登录已失效，请重新登录', res.status)
    if (!res.ok || !res.body) throw new Error('助手暂时不可用，请稍后重试')
    reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) throw new Error('连接中断，请重试；尚未应用的修改不会保存')
      buffer += decoder.decode(value, { stream:true })
      const frames = buffer.split('\n\n'); buffer = frames.pop() || ''
      for (const frame of frames) {
        const event = frame.split('\n').find(line => line.startsWith('event:'))?.slice(6).trim()
        const data = frame.split('\n').find(line => line.startsWith('data:'))?.slice(5)
        if (!data || !event) continue
        const parsed: unknown = JSON.parse(data)
        if (event === 'done') { handlers.onDone?.(parseAssistantResult(parsed, payload.pageContext)); return }
        if (event === 'error') throw new Error(String(record(parsed).message || '助手回复失败'))
      }
    }
  } finally {
    clearTimeout(timeout); signal?.removeEventListener('abort', abort)
    await reader?.cancel().catch(() => {}); reader?.releaseLock()
  }
}

/* ============================================================
   旅程规划：风格反问 / 地区推荐 / 凭证解析 / 携程查询 / 地理编码
   ============================================================ */

/* ---------- 风格反问 ---------- */

export interface TripStyleOption {
  key: string
  label: string
  desc: string
}
export interface AskStyleResult {
  prompt: string
  style_options: TripStyleOption[]
  followups: string[]
}

export function askStyle(payload: {
  destination: string
  goals?: string
  memberCount?: number
}): Promise<AskStyleResult> {
  return request<AskStyleResult>('/api/itinerary/ask-style', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/* ---------- 地区推荐（SSE） ---------- */

export interface RecommendedPoi {
  name: string
  reason: string
  category: string
  lat: number | null
  lon: number | null
  image_url: string | null
  visit_duration: string
}
export interface RegionRecommendation {
  /** The saved planning inputs this recommendation was generated for. */
  input_key?: string
  destination: string
  best_season: string
  climate_tip: string
  festivals: { name: string; month: string; note: string }[]
  warnings: string[]
  spots: RecommendedPoi[]
  foods: RecommendedPoi[]
  activities: RecommendedPoi[]
}

export interface RecommendPayload {
  destination: string
  startDate: string
  endDate: string
  goals: string
  style: { key: string; label: string; desc: string; daily_poi_count?: number } | null
  memberCount?: number
}

export interface RecommendStreamHandlers {
  onThinking?: (delta: string) => void
  onProgress?: (stage: string, message: string) => void
  onDone?: (rec: RegionRecommendation) => void
  onError?: (message: string) => void
}

/** POST /api/itinerary/recommend（SSE）：流式地区推荐 */
export async function recommendRegionStream(
  payload: RecommendPayload,
  handlers: RecommendStreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  if (!BASE) {
    handlers.onError?.('AI 服务未配置（缺少 VITE_API_URL）')
    return
  }
  let res: Response
  try {
    res = await fetch(`${BASE}/api/itinerary/recommend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept-Language': locale.value },
      body: JSON.stringify(payload),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(RECOMMEND_TIMEOUT_MS)]) : AbortSignal.timeout(RECOMMEND_TIMEOUT_MS),
    })
  } catch (e) {
    if (signal?.aborted) return
    handlers.onError?.(
      isTimeoutError(e) ? `生成超时（超过 ${RECOMMEND_TIMEOUT_MS / 1000} 秒），请稍后重试` : '无法连接推荐服务，请重试；若持续失败，请联系管理员检查网站域名配置。'
    )
    return
  }
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({}))
    handlers.onError?.((body as any)?.error?.message || `请求失败 (${res.status})`)
    return
  }
  let completed = false
  try {
    await consumeSse(res.body, (event, data) => {
      if (event === 'done' || event === 'error') completed = true
      if (event === 'thinking') handlers.onThinking?.(String(data.delta ?? ''))
      else if (event === 'progress') handlers.onProgress?.(String(data.stage ?? ''), String(data.message ?? ''))
      else if (event === 'done') handlers.onDone?.(data as RegionRecommendation)
      else if (event === 'error') handlers.onError?.(String(data.message ?? '推荐失败'))
    })
    if (!completed) handlers.onError?.('推荐连接已结束，但未收到完整结果，请重试')
  } catch (e) {
    if (signal?.aborted) return
    handlers.onError?.(
      isTimeoutError(e) ? `生成超时（超过 ${RECOMMEND_TIMEOUT_MS / 1000} 秒），请稍后重试` : '连接中断，请稍后重试'
    )
  }
}

/* ---------- 机票/酒店凭证解析 ---------- */

export interface ParsedBooking {
  type: string
  title: string
  start_time: string
  end_time: string
  location: string
  amount: number | null
  currency: string
  detail: Record<string, unknown>
}
export type BookingParseResult =
  | { success: true; booking: ParsedBooking }
  | { success: false; reason: string; fallback_hint: string }

export function parseBookingVoucher(payload: {
  type: 'flight' | 'hotel'
  source_type: 'screenshot' | 'text'
  screenshots?: { base64: string; mimeType: string }[]
  text?: string
}): Promise<BookingParseResult> {
  return request<BookingParseResult>('/api/booking/parse-voucher', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/* ---------- 携程问道查询 ---------- */

export interface BookingSearchResult {
  available: boolean
  markdown: string
  message: string
}

export async function searchBooking(payload: {
  kind:'flight'|'hotel';query:string;access?:import('./passFlightSearch').FlightAccessRequest
}):Promise<BookingSearchResult> {
  const run=(query:string)=>request<BookingSearchResult>('/api/booking/search',{method:'POST',body:JSON.stringify({kind:payload.kind,query})})
  if(payload.kind!=='flight')return run(payload.query)
  const {airportSearches,inferFlightAccess}=await import('./passFlightSearch')
  const trip=payload.access??inferFlightAccess(payload.query)
  if(!trip)return run(payload.query)
  const {useAuthStore}=await import('@/stores/auth')
  const uid=useAuthStore().uid
  if(!uid)return run(payload.query)
  const {walletFor}=await import('@/profile/passService')
  const queries=airportSearches(payload.query,trip,await walletFor(uid))
  if(!queries.length)return run(payload.query)
  const searches=[{code:trip.origin,query:payload.query},...queries]
  const answers=await Promise.allSettled(searches.map(s=>run(s.query)))
  if(useAuthStore().uid!==uid)throw new Error('登录账号已更改')
  const available=answers.some(r=>r.status==='fulfilled'&&r.value.available&&r.value.markdown.trim())
  return {available,markdown:answers.map((r,i)=>'## '+searches[i].code+'\n\n'+(r.status==='fulfilled'&&r.value.available&&r.value.markdown.trim()?r.value.markdown:'本次未取得报价 / Quote unavailable')).join('\n\n'),message:available?'':'没有取得可用的航班报价'}
}

/* ---------- 地理编码 ---------- */

export interface GeoPlace {
  name: string
  lat: number
  lon: number
  address: string
  /** 命中的地理编码服务：google（Places/Geocoding）| nominatim（免 key 兜底） */
  source?: 'google' | 'nominatim'
}

/**
 * 地理编码走「同源」请求，不走 VITE_API_URL：
 * - 线上：由 Netlify Function（境外节点）代理 Google，因云托管容器访问不到 Google；
 * - 本地开发：由 vite dev server proxy 转发到本地后端（见 vite.config.ts）。
 */
export async function searchGeo(q: string, limit = 5): Promise<{ items: GeoPlace[] }> {
  const res = await fetch(`/api/geo/search?q=${encodeURIComponent(q)}&limit=${limit}`, {
    headers: { 'Content-Type': 'application/json', 'Accept-Language': locale.value },
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) {
    throw new AgentApiError('http_error', `地理编码请求失败 (${res.status})`, res.status)
  }
  return (await res.json()) as { items: GeoPlace[] }
}

/* ---------- SSE 通用消费 ---------- */

async function consumeSse(
  stream: ReadableStream<Uint8Array>,
  onEvent: (event: string, data: any) => void
): Promise<void> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let finished = false
  while (!finished) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const frames = buffer.split('\n\n')
    buffer = frames.pop() ?? ''
    for (const frame of frames) {
      const eventLine = frame.split('\n').find((l) => l.startsWith('event: '))
      const dataLine = frame.split('\n').find((l) => l.startsWith('data: '))
      if (!eventLine || !dataLine) continue
      const event = eventLine.slice(7).trim()
      let data: any
      try {
        data = JSON.parse(dataLine.slice(6))
      } catch {
        continue
      }
      if (event === 'done' || event === 'error') finished = true
      onEvent(event, data)
    }
  }
}

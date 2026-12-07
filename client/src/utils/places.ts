import { t } from '../i18n'

/**
 * 周边 POI 搜索客户端。
 *
 * 请求走同源 `/api/places`（线上由 Netlify Function 代理、本地由 vite proxy 转发到本地后端），
 * 因此**不含任何 Google key**——这个约束来自 docs/archive/SPEC-InTripMode.md D2，不要改回前端直连。
 *
 * 失败语义：服务端无论成功失败都返回 200 + `{ items, source, reason? }`，
 * 所以网络异常之外的场景都能拿到明确的 reason，前端据此给不同的提示文案。
 */

export type PoiKind =
  | 'top_sights'
  | 'museum'
  | 'food'
  | 'nightlife'
  | 'shopping'
  | 'nature'
  | 'transport'
  | 'hotel'
  | 'essential'

export interface NearbyPoi {
  placeId: string
  name: string
  lat: number
  lon: number
  kind: PoiKind
  address?: string
  rating?: number
  userRatingCount?: number
  /** 0 未标注 → 4 极贵，对应 $ - $$$$ */
  priceLevel?: number
  openNow?: boolean | null
  primaryType?: string
  googleMapsUri?: string
  photoName?: string
  photoMapsUri?: string
  photoAttributions?: { displayName: string; uri: string }[]
  /** 建议停留时长（分钟） */
  suggestDurationMin?: number
}

export type NearbyReason = 'not_configured' | 'upstream_failed' | 'invalid_coordinate' | 'unknown_action'

export interface NearbyResult {
  items: NearbyPoi[]
  source: 'google' | 'none'
  reason?: NearbyReason
}

export interface PoiDetail {
  placeId: string
  name: string
  openingHoursText: string[]
  websiteUri: string
  phone: string
  googleMapsUri: string
}

export interface PoiKindMeta {
  key: PoiKind
  label: string
  emoji: string
  /** 落到行程条目时的 ItineraryCategory（5 类，不扩展既有枚举） */
  category: 'attraction' | 'food' | 'accommodation' | 'transport' | 'note'
}

/** 9 类分类的展示元数据 + 行程分类映射。必须与 server/src/tools/places.ts 的 POI_KIND_META 一致 */
export const POI_KIND_META: PoiKindMeta[] = [
  { key: 'top_sights', label: '必看景点', emoji: '🏛', category: 'attraction' },
  { key: 'museum', label: '博物馆', emoji: '🖼', category: 'attraction' },
  { key: 'food', label: '餐厅美食', emoji: '🍽', category: 'food' },
  { key: 'nightlife', label: '夜生活', emoji: '🍸', category: 'food' },
  { key: 'shopping', label: '购物', emoji: '🛍', category: 'attraction' },
  { key: 'nature', label: '户外自然', emoji: '🌳', category: 'attraction' },
  { key: 'transport', label: '交通枢纽', emoji: '🚇', category: 'transport' },
  { key: 'hotel', label: '住宿', emoji: '🏨', category: 'accommodation' },
  { key: 'essential', label: '生活必需', emoji: '🏪', category: 'note' },
]

export const RADIUS_OPTIONS = [
  { value: 500, label: '500 m' },
  { value: 1000, label: '1 km' },
  { value: 3000, label: '3 km' },
  { value: 10000, label: '10 km' },
]

export function kindMeta(kind: PoiKind): PoiKindMeta {
  return POI_KIND_META.find((k) => k.key === kind) ?? POI_KIND_META[0]
}

/** 口味提示：$ - $$$$ */
export function priceLabel(level?: number): string {
  if (!level && level !== 0) return ''
  return level === 0 ? t('免费') : '€'.repeat(level)
}

const REASON_TEXT: Record<NearbyReason, string> = {
  not_configured: '尚未配置 Google Places 密钥，暂时无法搜索周边。请联系管理员配置后重试。',
  upstream_failed: '周边服务暂时不可用，请稍后重试。',
  invalid_coordinate: '当前坐标无效，请重新定位或手动选点。',
  unknown_action: '请求参数有误。',
}

export function reasonText(reason?: string): string {
  if (!reason) return t('没有找到附近的地点，试试放大搜索半径。')
  return t(REASON_TEXT[reason as NearbyReason] ?? '周边搜索失败，请稍后重试。')
}

/** 照片走同源代理，避免把 Google key 暴露在 img src 里 */
export function photoUrl(photoName?: string, width = 400): string {
  if (!photoName) return ''
  return `/api/places?action=photo&name=${encodeURIComponent(photoName)}&w=${width}`
}

async function get<T>(params: Record<string, string | number | boolean>, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted()
  const search = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) search.set(k, String(v))
  const controller = new AbortController()
  const abort = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) abort()
  const timer = setTimeout(() => controller.abort(new DOMException('地点查询超时', 'TimeoutError')), 15_000)
  try {
    const res = await fetch(`/api/places?${search.toString()}`, {
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
    })
    if (!res.ok) throw new Error(`周边服务返回 ${res.status}`)
    const result = await res.json()
    controller.signal.throwIfAborted()
    return result as T
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

/** 周边搜索。失败不抛错，返回结构化的 source/reason 交给 UI 处理 */
export async function searchNearby(params: {
  lat: number
  lon: number
  radius?: number
  kind?: PoiKind
  openNow?: boolean
  limit?: number
}): Promise<NearbyResult> {
  try {
    return await get<NearbyResult>({
      action: 'nearby',
      lat: params.lat,
      lon: params.lon,
      radius: params.radius ?? 1000,
      kind: params.kind ?? 'top_sights',
      openNow: params.openNow ? 1 : 0,
      limit: params.limit ?? 20,
    })
  } catch (error) {
    console.error('[places] 搜索失败:', (error as Error).message)
    return { items: [], source: 'none', reason: 'upstream_failed' }
  }
}

/**
 * 文本检索地点（LLM 的「我想去 XX」入口）。
 * 带位置偏置：让「莎士比亚书店」命中身边那家，而不是地球另一侧的同名店。
 */
export async function searchPlace(params: {
  text: string
  lat?: number
  lon?: number
  biasRadius?: number
  limit?: number
}, signal?: AbortSignal): Promise<NearbyResult> {
  try {
    const args: Record<string, string | number | boolean> = {
      action: 'search',
      text: params.text,
      limit: params.limit ?? 5,
    }
    if (Number.isFinite(params.lat) && Number.isFinite(params.lon)) {
      args.lat = params.lat as number
      args.lon = params.lon as number
      args.biasRadius = params.biasRadius ?? 20_000
    }
    return await get<NearbyResult>(args, signal)
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof Error && error.name === 'AbortError') throw error
    console.error('[places] 文本检索失败:', (error as Error).message)
    return { items: [], source: 'none', reason: 'upstream_failed' }
  }
}

/** POI 详情（营业时间全文 / 官网 / 电话）。失败返回 null */
export async function fetchPoiDetail(placeId: string): Promise<PoiDetail | null> {
  if (!placeId) return null
  try {
    const res = await get<{ detail: PoiDetail | null }>({ action: 'details', placeId })
    return res.detail
  } catch (error) {
    console.error('[places] 详情失败:', (error as Error).message)
    return null
  }
}

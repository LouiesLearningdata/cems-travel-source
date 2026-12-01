/**
 * 路线规划统一入口（「分析路上的行程」的数据源）。
 *
 * 使用 Google Directions；服务不可用时由调用方明确标记为估算。
 */
import {
  fetchGoogleRoute,
  fetchGoogleTransit,
  googleModeFor,
  hasGoogleKey,
  type GoogleTravelMode,
} from '@/utils/googlemaps'
import { estimateTaxiFare } from '@/constants/taxi'

export interface LatLon {
  lat: number
  lon: number
}

export type RouteSource = 'google'
/** 归一化后的出行方式：walking / cycling 用虚线，driving 用实线；transit 为本次新增 */
export type NormalizedMode = 'walking' | 'cycling' | 'driving' | 'transit'

export interface PlannedRoute {
  geometry: [number, number][]
  distanceMeters: number
  durationSeconds: number
  source: RouteSource
  mode: NormalizedMode
}

export const ROUTE_SOURCE_LABEL: Record<RouteSource, string> = {
  google: 'Google 路线',
}

/** 是否有任一可用的路线服务（否则整体走直线估算） */
export function hasRouteProvider(): boolean {
  return hasGoogleKey()
}

/** Google 的 bicycling ↔ 统一口径的 cycling */
function fromGoogle(mode: GoogleTravelMode): NormalizedMode {
  return mode === 'bicycling' ? 'cycling' : mode
}

/** 规划两点间的真实路线；全部服务不可用/失败时返回 null */
export async function planRoute(
  from: LatLon,
  to: LatLon,
  transportMode: string
): Promise<PlannedRoute | null> {
  if (hasGoogleKey()) {
    const mode = googleModeFor(transportMode)
    const hit = await fetchGoogleRoute(from, to, mode)
    if (hit) {
      return {
        geometry: hit.geometry,
        distanceMeters: hit.distanceMeters,
        durationSeconds: hit.durationSeconds,
        source: 'google',
        mode: fromGoogle(hit.mode),
      }
    }
  }


  return null
}

/* ---------------- 旅行中：多方案对比 ---------------- */

/** 「怎么去」的一个候选方案 */
export interface TripOption {
  id: 'walk' | 'transit' | 'car'
  label: string
  emoji: string
  mode: NormalizedMode
  geometry: [number, number][] | null
  distanceMeters: number
  durationSeconds: number
  /** 费用文案：步行/骑车为空，公交为票价（拿不到则空），驾车为打车估算区间 */
  costText: string
  /** 公交乘坐的线路名 */
  lines: string[]
  summary: string
  source: 'google' | 'estimate'
}

/**
 * 同时给出「另外两种前往方式」的完整候选集。
 *
 * 为什么一次给三种：需求要求用户说出想去的地方后，除了地图定位还要给出替代的交通方式；
 * 逐次点击再请求会让用户在路边多等好几秒，这里并行请求后一次返回。
 *
 * 退化策略：
 *   · 起点/终点缺失 → 空数组（调用方给出明确提示，不给假数据）
 *   · transit 无覆盖（欧洲小镇常见）→ 只返回 walk + car，并在 summary 里说明原因
 *   · 全部真实服务失败 → 退回直线估算（source='estimate'），并显式标注
 */
export async function planTripOptions(
  from: LatLon,
  to: LatLon,
  opts?: { city?: string; includeWalk?: boolean }
): Promise<TripOption[]> {
  if (!Number.isFinite(from.lat) || !Number.isFinite(from.lon)) return []
  if (!Number.isFinite(to.lat) || !Number.isFinite(to.lon)) return []

  const includeWalk = opts?.includeWalk !== false
  const tasks: Promise<TripOption | null>[] = []
  if (includeWalk) tasks.push(walkOption(from, to))
  tasks.push(transitOption(from, to))
  tasks.push(carOption(from, to, opts?.city))

  const settled = await Promise.all(tasks)
  const options = settled.filter((o): o is TripOption => Boolean(o))

  // 真实服务全部失败时：至少给出直线估算的步行与驾车，避免功能整体不可用
  if (!options.length) return estimateOptions(from, to, opts?.city)

  return options.sort((a, b) => {
    // 步行在前（旅行中默认先看能否走过去），其余按时长升序
    if (a.id === 'walk') return -1
    if (b.id === 'walk') return 1
    return a.durationSeconds - b.durationSeconds
  })
}

async function walkOption(from: LatLon, to: LatLon): Promise<TripOption | null> {
  const route = await planRoute(from, to, '步行')
  if (!route) return null
  if (route.distanceMeters > 6000) return null // 超过 6km 就不建议走过去了
  return {
    id: 'walk',
    label: '步行',
    emoji: '🚶',
    mode: 'walking',
    geometry: route.geometry,
    distanceMeters: route.distanceMeters,
    durationSeconds: route.durationSeconds,
    costText: '免费',
    lines: [],
    summary: '沿途可以顺便看看街景',
    source: route.source,
  }
}

async function transitOption(from: LatLon, to: LatLon): Promise<TripOption | null> {
  const transit = await fetchGoogleTransit(from, to)
  if (!transit) return null
  return {
    id: 'transit',
    label: '公共交通',
    emoji: '🚇',
    mode: 'transit',
    geometry: transit.geometry,
    distanceMeters: transit.distanceMeters,
    durationSeconds: transit.durationSeconds,
    costText: transit.fareText || '',
    lines: transit.lines,
    summary: transit.lines.length ? `乘坐 ${transit.lines.join(' → ')}` : transit.summary,
    source: 'google',
  }
}

async function carOption(from: LatLon, to: LatLon, city?: string): Promise<TripOption | null> {
  const route = await planRoute(from, to, '车')
  if (!route) return null
  return {
    id: 'car',
    label: '打车/驾车',
    emoji: '🚕',
    mode: 'driving',
    geometry: route.geometry,
    distanceMeters: route.distanceMeters,
    durationSeconds: route.durationSeconds,
    costText: estimateTaxiFare(route.distanceMeters, city),
    lines: [],
    summary: '含等车与上下客的大致时长',
    source: route.source,
  }
}

/** 道路系数：直线距离 × 1.25 ≈ 实际路面里程（与 TripMapView 的估算口径一致） */
const ROAD_FACTOR = 1.25

function straightMeters(from: LatLon, to: LatLon): number {
  const toRad = Math.PI / 180
  const dLat = (to.lat - from.lat) * toRad
  const dLon = (to.lon - from.lon) * toRad
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.sin(dLon / 2) ** 2 * Math.cos(from.lat * toRad) * Math.cos(to.lat * toRad)
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** 兜底估算：直线距离 + 各方式平均速度。source 会标成 estimate，UI 必须照实显示 */
function estimateOptions(from: LatLon, to: LatLon, city?: string): TripOption[] {
  const meters = straightMeters(from, to) * ROAD_FACTOR
  const walkMinutes = meters / 1.2 / 60
  const carSeconds = meters / 8.3
  const list: TripOption[] = [
    {
      id: 'car',
      label: '打车/驾车',
      emoji: '🚕',
      mode: 'driving',
      geometry: null,
      distanceMeters: meters,
      durationSeconds: carSeconds,
      costText: estimateTaxiFare(meters, city),
      lines: [],
      summary: '直线估算，未取到真实路况',
      source: 'estimate',
    },
  ]
  if (walkMinutes <= 45) {
    list.push({
      id: 'walk',
      label: '步行',
      emoji: '🚶',
      mode: 'walking',
      geometry: null,
      distanceMeters: meters,
      durationSeconds: walkMinutes * 60,
      costText: '免费',
      lines: [],
      summary: '直线估算，未取到真实路况',
      source: 'estimate',
    })
  }
  return list
}

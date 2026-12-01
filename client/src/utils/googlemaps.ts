/**
 * Google Maps Platform 封装：Map Tiles 官方底图 + Directions 路线规划。
 *
 * key 通过 `client/.env` 的 `VITE_GOOGLE_MAPS_KEY` 注入，需在 Google Cloud 控制台启用：
 *   · Map Tiles API（底图）
 *   · Directions API（路上行程分析）
 * 未配置 / 配额不足时全部降级：底图明确提示不可用，路线退回直线估算。
 *
 * 底图必须走官方 Map Tiles API：先用 key 换取 session（官方有效期约两周），
 * 再把 session 拼进瓦片 URL。session 缓存在 localStorage，避免每次开页面都重新创建。
 */
import { GOOGLE_TILE_SESSION_KEY } from '@/constants'

export const GOOGLE_KEY = String(import.meta.env.VITE_GOOGLE_MAPS_KEY ?? '').trim()

export function hasGoogleKey(): boolean {
  return GOOGLE_KEY.length > 0
}

export type GoogleMapType = 'roadmap' | 'satellite'

export interface LatLon {
  lat: number
  lon: number
}

/* ---------------- 底图 session ---------------- */

interface TileSession {
  session: string
  /** 官方返回的过期时间（Unix 秒） */
  expiry: number
  language: 'en-US'
}

type SessionCache = Partial<Record<GoogleMapType, TileSession>>

const MAP_LANGUAGE = 'en-US' as const
const memorySessions = new Map<GoogleMapType, TileSession>()
/** 过期前多久就续期（秒） */
const SESSION_RENEW_AHEAD = 24 * 60 * 60

function readStoredSessions(): SessionCache {
  try {
    localStorage.removeItem('tt:google-tile-session') // Retire the old Chinese sessions.
    const stored:unknown=JSON.parse(localStorage.getItem(GOOGLE_TILE_SESSION_KEY) || '{}')
    return stored && typeof stored==='object' && !Array.isArray(stored) ? stored as SessionCache : {}
  } catch {
    return {}
  }
}

function writeStoredSessions(cache: SessionCache): void {
  try {
    localStorage.setItem(GOOGLE_TILE_SESSION_KEY, JSON.stringify(cache))
  } catch {
    /* ignore */
  }
}

function isValid(s: TileSession | undefined): s is TileSession {
  if (!s?.session || s.language !== MAP_LANGUAGE) return false
  return s.expiry * 1000 - Date.now() > SESSION_RENEW_AHEAD * 1000
}

async function createTileSession(mapType: GoogleMapType): Promise<TileSession | null> {
  try {
    const res = await fetch(`https://tile.googleapis.com/v1/createSession?key=${GOOGLE_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Map labels remain English regardless of the interface language.
      body: JSON.stringify({ mapType, language: MAP_LANGUAGE }),
    })
    if (!res.ok) throw new Error(`createSession ${res.status}`)
    const data = (await res.json()) as { session?: string; expiry?: string | number }
    if (!data.session) throw new Error('createSession 未返回 session')
    return { session: data.session, expiry: Number(data.expiry) || 0, language: MAP_LANGUAGE }
  } catch (error) {
    console.warn('[google] 底图 session 获取失败:', (error as Error).message)
    return null
  }
}

/** 取底图 session（内存 → localStorage → 新建）；失败返回 null 由调用方降级 */
export async function getTileSession(mapType: GoogleMapType): Promise<string | null> {
  if (!hasGoogleKey()) return null

  const cached = memorySessions.get(mapType) ?? readStoredSessions()[mapType]
  if (isValid(cached)) {
    memorySessions.set(mapType, cached)
    return cached.session
  }

  const fresh = await createTileSession(mapType)
  if (!fresh) return null
  memorySessions.set(mapType, fresh)
  writeStoredSessions({ ...readStoredSessions(), [mapType]: fresh })
  return fresh.session
}

/* ---------------- Directions 路线规划 ---------------- */

export type GoogleTravelMode = 'driving' | 'walking' | 'bicycling'

export interface GoogleRoute {
  /** 路线折线（[lat, lon]） */
  geometry: [number, number][]
  distanceMeters: number
  durationSeconds: number
  mode: GoogleTravelMode
}

/** 行程里的出行方式 → Google Directions 的 mode */
export function googleModeFor(mode = ''): GoogleTravelMode {
  if (/步行|走路|walk/i.test(mode)) return 'walking'
  if (/自行车|单车|骑行|bike|cycl/i.test(mode)) return 'bicycling'
  return 'driving'
}

const routeCache = new Map<string, { route:GoogleRoute; at:number }>()

function cacheKey(from: LatLon, to: LatLon, mode: GoogleTravelMode): string {
  const r = (n: number) => n.toFixed(5)
  return `${mode}:${r(from.lat)},${r(from.lon)};${r(to.lat)},${r(to.lon)}`
}

/** 两点间真实道路路线（失败返回 null，由上层降级） */
export async function fetchGoogleRoute(
  from: LatLon,
  to: LatLon,
  mode: GoogleTravelMode = 'driving'
): Promise<GoogleRoute | null> {
  if (!hasGoogleKey()) return null
  const key = cacheKey(from, to, mode)
  const cached=routeCache.get(key)
  if(cached&&Date.now()-cached.at<60000)return cached.route

  const hit = await requestRoute(from, to, mode)
  if(hit){routeCache.set(key,{route:hit,at:Date.now()});if(routeCache.size>100)routeCache.delete(routeCache.keys().next().value as string)}
  return hit
}

async function requestRoute(
  from: LatLon,
  to: LatLon,
  mode: GoogleTravelMode
): Promise<GoogleRoute | null> {
  try {
    const res = await fetch('/api/directions', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({from,to,mode}),signal:AbortSignal.timeout(25000)})
    if (!res.ok) throw new Error(`Directions ${res.status}`)
    const data = (await res.json()) as {
      status?: string
      routes?: {
        overview_polyline?: { points?: string }
        legs?: { distance?: { value: number }; duration?: { value: number } }[]
      }[]
    }
    // ZERO_RESULTS / 限行等场景：交给调用方降级（如圣家堂→桂尔公园驾车无解）
    if (data.status !== 'OK') throw new Error(`Directions status=${data.status ?? 'unknown'}`)

    const route = data.routes?.[0]
    const leg = route?.legs?.[0]
    const line = route?.overview_polyline?.points
    if (!route || !leg || !line) throw new Error('Directions 无可用路线')

    return {
      geometry: decodePolyline(line),
      distanceMeters: leg.distance?.value ?? 0,
      durationSeconds: leg.duration?.value ?? 0,
      mode,
    }
  } catch (error) {
    console.warn(`[google] ${mode} 路线规划失败:`, (error as Error).message)
    return null
  }
}

export interface TransitRoute {
  geometry: [number, number][]
  distanceMeters: number
  durationSeconds: number
  /** 概览名，如「地铁 1 号线」 */
  summary: string
  /** 乘坐的线路（去重命名），如 ['地铁 1 号线', '地铁 7 号线'] */
  lines: string[]
  /** 票价文案（Google 在部分城市返回票价，没有则为 ''） */
  fareText: string
  departAt?: string
  arriveAt?: string
}

/**
 * 公共交通路线（transit）。
 *
 * 单独一个函数而不是复用 `fetchGoogleRoute`：后者在请求模式失败时会兜底到 walking，
 * transit 一旦失败必须明确就是「没有公共交通方案」，静默降级成步行会让用户以为要走去机场。
 */
export async function fetchGoogleTransit(from: LatLon, to: LatLon): Promise<TransitRoute | null> {
  if (!hasGoogleKey()) return null

  try {
    const res = await fetch('/api/directions', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({from,to,mode:'transit'}),signal:AbortSignal.timeout(25000)})
    if (!res.ok) throw new Error(`Directions ${res.status}`)
    const data = (await res.json()) as {
      status?: string
      routes?: {
        overview_polyline?: { points?: string }
        legs?: {
          distance?: { value: number }
          duration?: { value: number }
          departure_time?: { text?: string }
          arrival_time?: { text?: string }
          steps?: {
            travel_mode?: string
            html_instructions?: string
            transit_details?: {
              line?: { name?: string; short_name?: string; vehicle?: { name?: string } }
              headsign?: string
            }
          }[]
        }[]
      }[]
    }
    // ZERO_RESULTS 在欧洲小镇很常见（无公共交通覆盖）：必须如实返回 null
    if (data.status !== 'OK') throw new Error(`Directions transit status=${data.status ?? 'unknown'}`)

    const route = data.routes?.[0]
    const leg = route?.legs?.[0]
    const line = route?.overview_polyline?.points
    if (!route || !leg || !line) throw new Error('Directions transit 无可用路线')

    const lines: string[] = []
    let fareText = ''
    for (const step of leg.steps ?? []) {
      if (step.travel_mode !== 'TRANSIT') continue
      const detail = step.transit_details?.line
      const name = detail?.short_name || detail?.name || ''
      if (name && !lines.includes(name)) lines.push(name)
    }

    return {
      geometry: decodePolyline(line),
      distanceMeters: leg.distance?.value ?? 0,
      durationSeconds: leg.duration?.value ?? 0,
      summary: (route as { summary?: string }).summary ?? '',
      lines,
      fareText,
      departAt: leg.departure_time?.text,
      arriveAt: leg.arrival_time?.text,
    }
  } catch (error) {
    console.warn('[google] transit 路线规划失败:', (error as Error).message)
    return null
  }
}

/**
 * 解码 Google encoded polyline 为 [lat, lon][]。
 * 算法见 https://developers.google.com/maps/documentation/utilities/polylinealgorithm
 */
export function decodePolyline(encoded: string): [number, number][] {
  const points: [number, number][] = []
  let index = 0
  let lat = 0
  let lon = 0

  while (index < encoded.length) {
    let shift = 0
    let result = 0
    let byte: number
    do {
      byte = encoded.charCodeAt(index++) - 63
      result |= (byte & 0x1f) << shift
      shift += 5
    } while (byte >= 0x20)
    lat += result & 1 ? ~(result >> 1) : result >> 1

    shift = 0
    result = 0
    do {
      byte = encoded.charCodeAt(index++) - 63
      result |= (byte & 0x1f) << shift
      shift += 5
    } while (byte >= 0x20)
    lon += result & 1 ? ~(result >> 1) : result >> 1

    points.push([lat * 1e-5, lon * 1e-5])
  }
  return points
}

/**
 * 浏览器定位单例。
 *
 * 为什么抽出来：原先 `TripMapView.locateMe()` 把定位逻辑写在组件里（只用一次就不写了），
 * 「旅行中」模式需要在页面级反复用（进入自动定位 / 跟随 / 手动选点），两份实现会导致
 * 行为不一致（缓存、节流、失败降级各不相同）。这里统一出口：
 *   once（单次） / watch（持续，节流） / cache（10 分钟内复用） / manual（定位失败后手动取点）
 *
 * 隐私约束：定位结果不落库；旅行中页面不保存位置缓存。
 * 用户开启后可用于地图和附近查询；仅在允许共享时随提问发送给随行助手。
 * 唯一例外：用户点「加入今天」时，被加入的 POI 坐标会随行程条目写入数据库——那是计划的一部分。
 */

export interface GeoFix {
  lat: number
  lon: number
  /** 精度半径（米）；手动选点为 0 */
  accuracy: number
  /** 定位时刻 epoch ms */
  timestamp: number
  source: 'once' | 'watch' | 'cache' | 'manual'
}

export interface LatLon {
  lat: number
  lon: number
}

const CACHE_KEY = 'tt:intrip:fix'
/** 缓存有效期：10 分钟。市区步行 10 分钟位移有限，足够避免反复弹权限框 */
const CACHE_TTL_MS = 10 * 60 * 1000
/** 跟随模式下两次回调的最小间隔 */
const WATCH_MIN_INTERVAL_MS = 30_000
/** 跟随模式下触发回调的最小位移（米） */
const WATCH_MIN_DISTANCE_M = 100

export class GeoLocationError extends Error {
  constructor(
    public code: 'unsupported' | 'denied' | 'unavailable' | 'timeout',
    message: string,
    public detail = ''
  ) {
    super(message)
  }
}

/** 浏览器是否支持定位 API */
export function isSupported(): boolean {
  return typeof navigator !== 'undefined' && Boolean(navigator.geolocation)
}

function readCache(): GeoFix | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const fix = JSON.parse(raw) as GeoFix
    if (
      !Number.isFinite(fix?.lat) ||
      !Number.isFinite(fix?.lon) ||
      Date.now() - Number(fix?.timestamp) > CACHE_TTL_MS
    ) {
      localStorage.removeItem(CACHE_KEY)
      return null
    }
    return { ...fix, source: 'cache' }
  } catch {
    return null
  }
}

export function writeCache(fix: GeoFix): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(fix))
  } catch {
    /* 隐私模式下 localStorage 不可写：忽略，仅影响下次进入是否需要重新定位 */
  }
}

/** 读缓存（不触发任何定位请求），过期返回 null */
export function getCachedFix(): GeoFix | null {
  return readCache()
}

/** 清缓存（用户切换城市/想重新定位时用） */
export function clearFixCache(): void {
  try {
    localStorage.removeItem(CACHE_KEY)
  } catch {
    /* 同上 */
  }
}

function toError(err: GeolocationPositionError): GeoLocationError {
  switch (err.code) {
    case 1:
      return new GeoLocationError('denied', '定位权限被拒绝，请检查网站与系统的位置权限。', err.message)
    case 2:
      return new GeoLocationError('unavailable', '浏览器的位置服务暂不可用，请检查系统定位与网络。', err.message)
    default:
      return new GeoLocationError('timeout', '定位等待超时，浏览器未能及时取得位置。', err.message)
  }
}

/**
 * 单次定位。
 * @param opts.useFresh 为 true 时忽略缓存强制重新请求
 * @param opts.persist 为 false 时不读写本机缓存，仅供本页临时使用
 */
export function locateOnce(opts?: { useFresh?: boolean; persist?: boolean }): Promise<GeoFix> {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return Promise.reject(new GeoLocationError('unsupported', '当前连接不能使用定位，请使用网站的 HTTPS 地址，或手动填写出发地。'))
  }
  if (!isSupported()) {
    return Promise.reject(new GeoLocationError('unsupported', '当前浏览器不支持定位'))
  }
  if (!opts?.useFresh && opts?.persist !== false) {
    const cached = readCache()
    if (cached) return Promise.resolve(cached)
  }
  return new Promise<GeoFix>((resolve, reject) => {
    // Some embedded browsers never invoke either callback. Bound the loading state.
    let settled = false
    const timer = setTimeout(() => finish(() => reject(new GeoLocationError('timeout', '定位超时，请重试或手动填写出发地。'))), 15_000)
    function finish(done: () => void) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      done()
    }
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (!Number.isFinite(pos.coords.latitude) || Math.abs(pos.coords.latitude) > 90
            || !Number.isFinite(pos.coords.longitude) || Math.abs(pos.coords.longitude) > 180) {
            finish(() => reject(new GeoLocationError('unavailable', '定位没有返回有效坐标，请重试或手动填写出发地。')))
            return
          }
          const fix: GeoFix = {
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            accuracy: Number.isFinite(pos.coords.accuracy) && pos.coords.accuracy >= 0 ? pos.coords.accuracy : 0,
            timestamp: Number.isFinite(pos.timestamp) ? pos.timestamp : Date.now(),
            source: 'once',
          }
          finish(() => {
            if (opts?.persist !== false) writeCache(fix)
            resolve(fix)
          })
        },
        (err) => finish(() => reject(toError(err))),
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: opts?.useFresh ? 0 : 60_000 }
      )
    } catch {
      finish(() => reject(new GeoLocationError('unavailable', '浏览器未能发起定位，请检查位置权限或手动填写出发地。')))
    }
  })
}

/**
 * 持续定位。`watchPosition` 在移动端很费电，因此按「时间间隔 + 位移」双条件节流。
 * @returns 取消跟随的函数（必须调用，否则 watch 常驻）
 */
export function watchLocation(onFix: (fix: GeoFix) => void, onError?: (e: GeoLocationError) => void, opts?: { persist?: boolean }): () => void {
  if (!isSupported()) {
    onError?.(new GeoLocationError('unsupported', '当前浏览器不支持定位'))
    return () => {}
  }
  let lastFix: GeoFix | null = null
  let stopped=false
  const watchId = navigator.geolocation.watchPosition(
    (pos) => {
      if(stopped)return
      if(!Number.isFinite(pos.coords.latitude)||Math.abs(pos.coords.latitude)>90||!Number.isFinite(pos.coords.longitude)||Math.abs(pos.coords.longitude)>180){onError?.(new GeoLocationError('unavailable','定位没有返回有效坐标'));return}
      const next: GeoFix = {
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        accuracy: Number(pos.coords.accuracy) || 0,
        timestamp: Date.now(),
        source: 'watch',
      }
      if (
        lastFix &&
        next.timestamp - lastFix.timestamp < WATCH_MIN_INTERVAL_MS &&
        distanceMeters(lastFix, next) < WATCH_MIN_DISTANCE_M
      ) {
        return
      }
      lastFix = next
      if (opts?.persist !== false) writeCache(next)
      onFix(next)
    },
    (err) => {if(!stopped)onError?.(toError(err))},
    { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 }
  )
  return () => {stopped=true;navigator.geolocation.clearWatch(watchId)}
}

/** 手动选点（定位失败兜底）：坐标来自地图中心，精度按 0 处理 */
export function manualFix(lat: number, lon: number, opts?: { persist?: boolean }): GeoFix {
  const fix: GeoFix = { lat, lon, accuracy: 0, timestamp: Date.now(), source: 'manual' }
  if (opts?.persist !== false) writeCache(fix)
  return fix
}

const EARTH_RADIUS_M = 6_371_008.8

/** 球面距离（Haversine）。欧洲范围内把地球当正球体的误差远小于 GPS 本身的误差 */
export function distanceMeters(a: LatLon, b: LatLon): number {
  const toRad = Math.PI / 180
  const dLat = (b.lat - a.lat) * toRad
  const dLon = (b.lon - a.lon) * toRad
  const lat1 = a.lat * toRad
  const lat2 = b.lat * toRad
  const h =
    Math.sin(dLat / 2) ** 2 + Math.sin(dLon / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2)
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** 距离的人类可读形式：950m 以下用米 */
export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters)) return ''
  if (meters < 950) return `${Math.round(meters / 10) * 10} m`
  return `${(meters / 1000).toFixed(1)} km`
}

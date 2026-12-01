/**
 * 地图链接生成（对应 PRD §5.1）。
 * 依据用户偏好的地图服务商生成「单点标记」与「导航」链接；
 * 坐标缺失时降级为「地名搜索」链接。
 * 海外默认 Google Maps，国内默认高德。
 */
import { MAP_PROVIDER_KEY } from '@/constants'

export type MapProvider = 'google' | 'amap' | 'baidu'

export interface PlacePoint {
  lat?: number | null
  lon?: number | null
  name?: string
}

/** 读取用户偏好的地图服务商（海外默认 Google） */
export function getMapProvider(): MapProvider {
  try {
    const v = localStorage.getItem(MAP_PROVIDER_KEY) as MapProvider | null
    if (v === 'google' || v === 'amap' || v === 'baidu') return v
  } catch {
    /* ignore */
  }
  return 'google'
}

export function setMapProvider(provider: MapProvider): void {
  try {
    localStorage.setItem(MAP_PROVIDER_KEY, provider)
  } catch {
    /* ignore */
  }
}

function hasCoord(p: PlacePoint): boolean {
  return typeof p.lat === 'number' && Number.isFinite(p.lat) && typeof p.lon === 'number' && Number.isFinite(p.lon)
}

/** 单点标记链接 */
export function mapMarkerUrl(place: PlacePoint, provider: MapProvider = getMapProvider()): string {
  const name = (place.name || '').trim()
  if (!hasCoord(place)) {
    // 无坐标：降级为地名搜索
    const q = encodeURIComponent(name || '')
    if (provider === 'amap') return `https://uri.amap.com/search?keyword=${q}`
    if (provider === 'baidu') return `https://api.map.baidu.com/geocoder?address=${q}&output=html`
    return `https://www.google.com/maps/search/?api=1&query=${q}`
  }
  const lat = place.lat as number
  const lon = place.lon as number
  if (provider === 'amap') {
    return `https://uri.amap.com/marker?position=${lon},${lat}&name=${encodeURIComponent(name)}`
  }
  if (provider === 'baidu') {
    return `https://api.map.baidu.com/marker?location=${lat},${lon}&title=${encodeURIComponent(name)}&content=${encodeURIComponent(name)}&output=html`
  }
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`
}

/** 导航（目的地）链接 */
export function mapDirUrl(place: PlacePoint, provider: MapProvider = getMapProvider()): string {
  const name = (place.name || '').trim()
  if (!hasCoord(place)) return mapMarkerUrl(place, provider)
  const lat = place.lat as number
  const lon = place.lon as number
  if (provider === 'amap') return `https://uri.amap.com/navigation?to=${lon},${lat},${encodeURIComponent(name)}`
  if (provider === 'baidu') {
    return `https://api.map.baidu.com/direction?destination=${lat},${lon}&mode=driving&output=html`
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`
}

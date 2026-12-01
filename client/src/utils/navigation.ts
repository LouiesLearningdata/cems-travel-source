export type TravelMode = 'transit' | 'walking' | 'driving'

export interface NavigationTarget {
  name: string
  latitude?: number | null
  longitude?: number | null
  placeId?: string
}

export interface NavigationOrigin {
  lat: number
  lon: number
}

export const travelModes: { value: TravelMode; label: string }[] = [
  { value: 'transit', label: '公共交通' },
  { value: 'walking', label: '步行' },
  { value: 'driving', label: '驾车' },
]

export function validCoordinates(lat: unknown, lon: unknown): boolean {
  return typeof lat === 'number' && Number.isFinite(lat) && Math.abs(lat) <= 90
    && typeof lon === 'number' && Number.isFinite(lon) && Math.abs(lon) <= 180
}

/** Destination only: never put a user's current position in app routes/history. */
export function navigationPath(target: NavigationTarget): string {
  const query = new URLSearchParams({ name: target.name.trim().slice(0, 400) })
  if (validCoordinates(target.latitude, target.longitude)) {
    query.set('lat', String(target.latitude))
    query.set('lon', String(target.longitude))
  }
  return '/navigate?' + query
}

export function readNavigationTarget(query: Record<string, unknown>): NavigationTarget {
  const name = typeof query.name === 'string' ? query.name.trim().slice(0, 400) : ''
  const hasLat = query.lat !== undefined && query.lat !== null
  const hasLon = query.lon !== undefined && query.lon !== null
  if (hasLat || hasLon) {
    const latitude = typeof query.lat === 'string' && query.lat.trim() ? Number(query.lat) : NaN
    const longitude = typeof query.lon === 'string' && query.lon.trim() ? Number(query.lon) : NaN
    if (!validCoordinates(latitude, longitude)) throw new Error('目的地坐标无效，请返回地点卡片重新选择。')
    return { name: name || '目标地点', latitude, longitude }
  }
  if (!name) throw new Error('还没有选择目的地，请先从地点或行程中选择一站。')
  return { name, latitude: null, longitude: null }
}

/** With no explicit origin, Google Maps can start from the device's current location. */
export function directionsUrl(target: NavigationTarget, origin: NavigationOrigin | string | null, mode?: TravelMode): string {
  const from = typeof origin === 'string' ? origin.trim() : origin && validCoordinates(origin.lat, origin.lon) ? `${origin.lat},${origin.lon}` : ''
  const to = validCoordinates(target.latitude, target.longitude) ? `${target.latitude},${target.longitude}` : target.name.trim()
  if ((origin !== null && !from) || from.length > 400) throw new Error('请先获取当前位置，或填写有效的出发地。')
  if (!to || to.length > 400) throw new Error('请先选择有效的目的地。')
  if (mode && !travelModes.some(m => m.value === mode)) throw new Error('请选择有效的出行方式。')
  const url = new URL('https://www.google.com/maps/dir/')
  const query = new URLSearchParams({ api: '1', destination: to, dir_action: 'navigate' })
  if (from) query.set('origin', from)
  if (mode) query.set('travelmode', mode)
  if (target.placeId) query.set('destination_place_id', target.placeId)
  url.search = query.toString()
  return url.href
}

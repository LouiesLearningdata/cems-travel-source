import { searchGeo, type OutlineDay, type WeatherResult } from './agentApi'

interface WeatherPoint { name: string; latitude: number; longitude: number }
export interface RouteWeatherReading {
  place: string
  source: WeatherResult['source']
  summary: string
}
const cache = new Map<string, { expires: number; pending: Promise<WeatherResult> }>()
let active = 0
const waiting: (() => void)[] = []
async function limited<T>(work: () => Promise<T>): Promise<T> {
  if (active >= 3) await new Promise<void>(resolve => waiting.push(resolve))
  else active++
  try { return await work() } finally { const next = waiting.shift(); if (next) next(); else active-- }
}
function isPoint(lat: unknown, lon: unknown): lat is number {
  return typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0)
}
function distance(a: WeatherPoint, b: WeatherPoint): number {
  const rad = Math.PI / 180
  const x = Math.sin((a.latitude - b.latitude) * rad / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin((a.longitude - b.longitude) * rad / 2) ** 2
  return 12742 * Math.asin(Math.min(1, Math.sqrt(x)))
}

/** Route POIs and the day's city only; no preferences or traveler origin enter geocoding. */
export async function routeWeatherPoints(day: OutlineDay, destination: string): Promise<WeatherPoint[]> {
  const known = day.places.filter(place => isPoint(place.lat, place.lon)).map(place => ({ name: place.name, latitude: place.lat as number, longitude: place.lon as number }))
  const points: WeatherPoint[] = []
  // A short mountain route can have a valley lift and an alpine trail only a few km apart.
  // Anchor its weather on the outdoor activity, rather than letting the transport stop win.
  const outdoor = known.find(point => /徒步|步道|登山|山峰|湖|trail|hike|lake|seealpsee|wildsee/i.test(point.name))
  const candidates = outdoor ? [outdoor, ...known.filter(point => point !== outdoor)] : known
  for (const point of candidates) {
    if (points.every(other => distance(other, point) >= 8)) points.push(point)
    if (points.length >= 3) break
  }
  if (points.length) return points.sort((a,b) => known.indexOf(a) - known.indexOf(b))
  // Old outlines may have no coordinates. Use the actual first stop and city, never the prose brief.
  const city = day.transport?.city?.trim() || destination.trim()
  const first = day.places.find(place => place.name.trim())
  const query = [first?.search_query?.trim() || first?.name.trim(), city].filter(Boolean).join(' ')
  if (!query) return []
  const result = await limited(() => searchGeo(query, 1))
  const hit = result.items.find(item => isPoint(item.lat, item.lon))
  return hit ? [{ name: first?.name || city, latitude: hit.lat, longitude: hit.lon }] : []
}

const conditions: Record<number, readonly [string, string]> = {
  0: ['晴', 'Clear'], 1: ['大致晴朗', 'Mostly clear'], 2: ['局部多云', 'Partly cloudy'], 3: ['阴', 'Overcast'],
  45: ['雾', 'Fog'], 48: ['冻雾', 'Freezing fog'],
  51: ['小毛毛雨', 'Light drizzle'], 53: ['毛毛雨', 'Drizzle'], 55: ['强毛毛雨', 'Heavy drizzle'],
  56: ['冻毛毛雨', 'Freezing drizzle'], 57: ['冻毛毛雨', 'Freezing drizzle'],
  61: ['小雨', 'Light rain'], 63: ['中雨', 'Moderate rain'], 65: ['大雨', 'Heavy rain'], 66: ['冻雨', 'Freezing rain'], 67: ['冻雨', 'Freezing rain'],
  71: ['小雪', 'Light snow'], 73: ['中雪', 'Moderate snow'], 75: ['大雪', 'Heavy snow'], 77: ['雪粒', 'Snow grains'],
  80: ['阵雨', 'Rain showers'], 81: ['阵雨', 'Rain showers'], 82: ['强阵雨', 'Heavy rain showers'],
  85: ['阵雪', 'Snow showers'], 86: ['强阵雪', 'Heavy snow showers'],
  95: ['雷暴', 'Thunderstorm'], 96: ['雷暴伴冰雹', 'Thunderstorm with hail'], 99: ['雷暴伴冰雹', 'Thunderstorm with hail'],
}
export function forecastCondition(code: number | null | undefined) {
  return code != null ? conditions[code] : undefined
}
export function weatherReading(place: string, date: string, result: WeatherResult): RouteWeatherReading {
  const day = result.days.find(item => item.date === date)
  const numeric = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
  if (result.source === 'unavailable' || !day || (!numeric(day.tempMin) && !numeric(day.tempMax))) return { place, source:'unavailable', summary:'天气待更新' }
  const temperature = `${numeric(day.tempMin) ? day.tempMin : '—'}–${numeric(day.tempMax) ? day.tempMax : '—'}°C`
  const rain = numeric(day.precipitation) ? `${result.source === 'climate' ? '历史平均降水' : '降水'} ${day.precipitation} mm` : ''
  return { place, source:result.source, summary:[result.source === 'climate' ? '历史同期均温 '+temperature : [forecastCondition(day.weatherCode)?.[0],temperature].filter(Boolean).join(' · '),rain].filter(Boolean).join(' · ') }
}
export async function loadPointWeather(point: Pick<WeatherPoint, 'latitude' | 'longitude'>, date: string, refresh = false): Promise<WeatherResult> {
  const params = new URLSearchParams({ lat:String(point.latitude), lon:String(point.longitude), date })
  const key = params.toString()
  const hit = cache.get(key)
  if (!refresh && hit && hit.expires > Date.now()) return hit.pending
  const pending = limited(async () => {
    const response = await fetch('/api/route-weather?' + params, { signal:AbortSignal.timeout(25000) })
    if (!response.ok) throw new Error('路线天气暂不可用')
    const result: WeatherResult = await response.json()
    if (!Array.isArray(result.days) || !['forecast','climate','unavailable'].includes(result.source)) throw new Error('天气结果不可用')
    return result
  })
  const entry = { expires:Date.now() + 15 * 60000, pending }
  cache.set(key,entry)
  try {
    const result = await pending
    if (result.source === 'unavailable') entry.expires = Date.now() + 30000
    return result
  } catch (error) {
    if (cache.get(key) === entry) cache.delete(key)
    throw error
  }
}
export async function loadRouteWeather(day: OutlineDay, destination: string, refresh = false): Promise<RouteWeatherReading[]> {
  const points = await routeWeatherPoints(day,destination)
  return Promise.all(points.map(async point => {
    try { return weatherReading(point.name,day.date,await loadPointWeather(point,day.date,refresh)) }
    catch { return { place:point.name,source:'unavailable' as const,summary:'天气待更新' } }
  }))
}

import { starterPlaces } from '../../../server/shared/catalog'
import { destinationInfo, localDate, type TripData } from '../../../server/shared/travel'
import { validDate } from '../../../server/shared/assistant'
import { locateOnce } from './geoLocation'
import { searchPlace, type NearbyResult } from './places'
import { directionsUrl, travelModes, validCoordinates, type NavigationOrigin, type TravelMode } from './navigation'

export type CompanionOrigin = string | NavigationOrigin | { latitude: number; longitude: number }
export interface CompanionLocation { latitude: number; longitude: number; accuracy: number; timestamp: number }
export interface CompanionTarget {
  id: string
  name: string
  latitude: number | null
  longitude: number | null
  source: 'itinerary' | 'catalog' | 'google' | 'manual'
  verified: boolean
  placeId?: string
  address?: string
  sourceUrl?: string
}
export interface CompanionTargetResult { targets: CompanionTarget[]; source: CompanionTarget['source']; note: string }
export interface CompanionRouteLink { mode: TravelMode; label: string; url: string }
export interface CompanionWeatherReading {
  place: string; date: string; latitude: number; longitude: number
  kind: 'forecast' | 'climate' | 'unavailable'
  source: string; sourceUrl: string; fetchedAt: string; summary: string
  tempMin: number | null; tempMax: number | null; precipitation: number | null; weatherCode: number | null; note: string
}
export interface CompanionWeatherResult { date: string; fetchedAt: string; readings: CompanionWeatherReading[]; note: string }

const normalized = (value: string) => value.toLocaleLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')
function check(signal?: AbortSignal): void { signal?.throwIfAborted() }
function safeSource(value: string | undefined): string | undefined {
  try { const url = new URL(value || ''); return ['http:', 'https:'].includes(url.protocol) ? url.href : undefined } catch { return undefined }
}
function originCoordinates(origin?: CompanionOrigin | null): NavigationOrigin | undefined {
  if (!origin || typeof origin === 'string') return undefined
  const point = 'lat' in origin ? origin : { lat:origin.latitude, lon:origin.longitude }
  return validCoordinates(point.lat, point.lon) ? point : undefined
}

/** Invoked only by an explicit location action; no position cache or trajectory is written. */
export async function requestCompanionLocation(signal?: AbortSignal): Promise<CompanionLocation> {
  check(signal)
  const lookup = locateOnce({ useFresh:true, persist:false })
  const fix = signal ? await new Promise<Awaited<ReturnType<typeof locateOnce>>>((resolve,reject) => {
    const abort = () => { signal.removeEventListener('abort',abort); reject(signal.reason) }
    signal.addEventListener('abort',abort,{once:true})
    lookup.then(value => { signal.removeEventListener('abort',abort); resolve(value) },error => { signal.removeEventListener('abort',abort); reject(error) })
    if (signal.aborted) abort()
  }) : await lookup
  check(signal)
  return { latitude:fix.lat, longitude:fix.lon, accuracy:fix.accuracy, timestamp:fix.timestamp }
}

/** Recognize an explicit navigation request without paying for a model round. */
export function extractCompanionRouteQuery(message: string, trip?: TripData, now = new Date()): string | null {
  const text = message.trim().slice(0, 1000)
  if (!text || /调整|改成|改到|取消|删掉|替换|天气|下雨|大雨|下雪/.test(text)) return null
  // Timetables, tickets and comparisons need researched evidence, even if phrased as "how to get there".
  if (/班次|时刻|票价|通票|运营|营业|预订|预约|对比|比较|接驳|末班|首班|timetable|fare|ticket|rail\s*pass|first\s+(?:train|bus)|last\s+(?:train|bus)|airport\s+transfer|compare/i.test(text)) return null
  const navigationIntent = /怎么(?:走|去|到)|如何(?:去|到|前往)|路线|导航|带我去|我(?:现在)?想去|我要去|前往|^(?:去|到).{2,}|how (?:do i |to )?(?:get|go)|directions? to|take me to/i
  if (!navigationIntent.test(text)) return null
  if (/^(?:请问|请)?下一站(?:该)?(?:怎么走|怎么去|怎么到|如何前往|路线|导航)[？?。.!！]*$/.test(text)) {
    if (!trip || !Number.isFinite(now.getTime())) return null
    try {
      const date = localDate(now,trip.timeZone)
      if (date < trip.startDate || date > trip.endDate) return null
      const clock = new Intl.DateTimeFormat('en-GB',{timeZone:trip.timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now)
      const minute = Number(clock.find(part=>part.type==='hour')?.value) * 60 + Number(clock.find(part=>part.type==='minute')?.value)
      const remaining = trip.itinerary.filter(item=>item.date===date).flatMap(item=> {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(item.start) || !Number.isFinite(item.durationMinutes) || item.durationMinutes <= 0) return []
        const [hour,minutes] = item.start.split(':').map(Number), start = hour*60+minutes
        return start+item.durationMinutes > minute ? [{item,start}] : []
      }).sort((a,b)=>a.start-b.start)
      const next = remaining[0]
      if (!next || remaining.filter(row=>row.start<=minute).length>1 || remaining[1]?.start===next.start) return null
      if (!validCoordinates(next.item.latitude,next.item.longitude)) return null
      const matches = findLocalCompanionTargets(next.item.name,trip)
      return matches.length===1 ? next.item.name : null
    } catch { return null }
  }
  // Prefer an exact saved/catalog name inside the request, including foreign names.
  const local = trip ? findLocalCompanionTargets(text, trip) : []
  if (local.length === 1) return local[0].name
  const query = text
    .replace(/^(?:请|麻烦|能否|可以|帮我|我现在|我|想|要|一下|现在|带我|导航|前往|去|到|怎么|如何|路线|请问|找|一条|看|看看|查询|的|开车|步行|坐公交|坐车|乘车|公共交通|Google|google|导航到|我要|我想)+/u, '')
    .replace(/^(?:how (?:do i |to )?(?:get|go)(?: to)?|directions? to|take me to)\s*/i, '')
    .replace(/(?:怎么(?:走|去|到)|如何(?:去|到|前往)|的?(?:路线|导航)|[？?！!。.]|谢谢|呢|吧)+$/gu, '').trim()
  if (/^(?:这里|这儿|那里|这个|那个|下一站|目的地|附近|酒店|住宿|here|there|next stop)$/i.test(query)) return null
  return query && query.length <= 200 ? query : null
}

/** Current itinerary and destination catalog resolve immediately, retaining genuine ambiguity. */
export function findLocalCompanionTargets(query: string, trip: TripData, limit = 5): CompanionTarget[] {
  const needle = normalized(query)
  if (!needle) return []
  const matches = (name: string) => {
    const candidate = normalized(name)
    return candidate.length >= 2 && (candidate === needle || candidate.includes(needle) || needle.includes(candidate))
  }
  const rows: { target: CompanionTarget; score: number; entity: string }[] = []
  for (const item of trip.itinerary) {
    if (!matches(item.name)) continue
    const coordinates = validCoordinates(item.latitude, item.longitude)
    rows.push({ target:{ id:'itinerary:' + item.id, name:item.name, latitude:coordinates ? item.latitude : null, longitude:coordinates ? item.longitude : null, source:'itinerary', verified:coordinates, sourceUrl:safeSource(item.source?.url) }, score:normalized(item.name) === needle ? 100 : 80, entity:item.placeId || '' })
  }
  for (const place of starterPlaces) {
    if (place.destination !== trip.destination || (!matches(place.name) && !matches(place.localName))) continue
    const coordinates = validCoordinates(place.latitude, place.longitude)
    rows.push({ target:{ id:'catalog:' + place.id, name:place.name, latitude:coordinates ? place.latitude : null, longitude:coordinates ? place.longitude : null, address:place.base, source:'catalog', verified:coordinates && place.coordinateStatus === 'verified', sourceUrl:safeSource(place.source.url) }, score:[place.name, place.localName].some(name => normalized(name) === needle) ? 90 : 60, entity:place.id })
  }
  rows.sort((a,b) => b.score - a.score)
  const seen = new Set<string>(), entities = new Set<string>(), targets: CompanionTarget[] = []
  for (const {target,entity} of rows) {
    const key = normalized(target.name) + ':' + target.latitude + ':' + target.longitude
    if (seen.has(key) || entity && entities.has(entity)) continue
    seen.add(key); if (entity) entities.add(entity)
    targets.push(target)
    if (targets.length >= Math.max(1, Math.min(5, limit))) break
  }
  return targets
}

/** No model or coordinates are invented when Google is unavailable: the user can confirm a name in Maps. */
export async function resolveCompanionTargets(
  query: string, trip: TripData, origin?: CompanionOrigin | null, signal?: AbortSignal,
  search: (params: Parameters<typeof searchPlace>[0], signal?: AbortSignal) => Promise<NearbyResult> = searchPlace,
): Promise<CompanionTargetResult> {
  check(signal)
  const name = query.trim()
  if (!name || name.length > 200) throw new Error('请提供 200 字以内的目标地点名称')
  const local = findLocalCompanionTargets(name, trip)
  if (local.length) return { targets:local, source:local[0].source, note:local.length > 1 ? '找到多个相关地点，请先选择你要去的那一处。' : '已找到当前旅行中的地点；路线和交通时刻请在 Google 中确认。' }
  const point = originCoordinates(origin)
  const result = await search({ text:[name, destinationInfo[trip.destination].name].join(' '), ...(point ? { lat:point.lat, lon:point.lon } : {}), limit:5 }, signal)
  check(signal)
  const seen = new Set<string>()
  const targets: CompanionTarget[] = result.source === 'google' && Array.isArray(result.items) ? result.items.flatMap(item => {
    if (typeof item.name !== 'string' || !item.name.trim() || !validCoordinates(item.lat,item.lon)) return []
    const id = item.placeId || item.name + ':' + item.lat + ':' + item.lon
    if (seen.has(id)) return []
    seen.add(id)
    const url = new URL('https://www.google.com/maps/search/')
    url.search = new URLSearchParams({ api:'1', query:item.name, ...(item.placeId ? { query_place_id:item.placeId } : {}) }).toString()
    return [{ id:'google:' + id, name:item.name, latitude:item.lat, longitude:item.lon, address:item.address, source:'google' as const, verified:true, placeId:item.placeId || undefined, sourceUrl:url.href }]
  }).slice(0,5) : []
  if (targets.length) return { targets, source:'google', note:targets.length > 1 ? 'Google 找到多个地点，请先选定目标，再选择交通方式。' : '地点来自 Google；由你选择交通方式并在 Google 确认路线。' }
  return { targets:[{ id:'manual:' + name, name:[name, destinationInfo[trip.destination].name].join(' '), latitude:null, longitude:null, source:'manual', verified:false }], source:'manual', note:'未能核实目标坐标。你可以按地点名称打开 Google，先确认地点和路线；这里没有提供已核实的路程或时长。' }
}

/** Construct official cross-platform URLs only. Opening them is always a user action. */
export function companionRouteLinks(target: CompanionTarget, origin: CompanionOrigin): CompanionRouteLink[] {
  const point = typeof origin === 'string' ? origin : originCoordinates(origin)
  if (!point) throw new Error('请先获取当前位置，或手动填写出发地')
  return travelModes.map(({value,label}) => {
    const url = new URL(directionsUrl(target,point,value))
    if (target.source === 'google' && target.placeId) url.searchParams.set('destination_place_id',target.placeId)
    return { mode:value, label, url:url.href }
  })
}

function record(value: unknown): Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {} }
const numberOrNull = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null
const conditionNames: Record<number,string> = {0:'晴',1:'大致晴朗',2:'局部多云',3:'阴',45:'雾',48:'冻雾',51:'毛毛雨',53:'毛毛雨',55:'毛毛雨',56:'冻雨',57:'冻雨',61:'小雨',63:'中雨',65:'大雨',66:'冻雨',67:'冻雨',71:'小雪',73:'中雪',75:'大雪',77:'雪粒',80:'阵雨',81:'阵雨',82:'强阵雨',85:'阵雪',86:'阵雪',95:'雷暴',96:'雷暴伴冰雹',99:'雷暴伴冰雹'}

/** Weather requests contain public itinerary points, never the traveler's precise current position. */
export async function loadCompanionWeather(
  trip: TripData, date: string, _location?: CompanionOrigin | null, signal?: AbortSignal,
  fetchWeather: typeof fetch = fetch,
): Promise<CompanionWeatherResult> {
  check(signal)
  if (!validDate(date) || date < trip.startDate || date > trip.endDate) throw new Error('天气查询日期必须在本次旅行范围内')
  const points = trip.itinerary.filter(item => item.date === date && validCoordinates(item.latitude,item.longitude))
  const unique = points.filter((item,index) => points.findIndex(other => other.latitude === item.latitude && other.longitude === item.longitude) === index).slice(0,3)
  const fetchedAt = new Date().toISOString()
  if (!unique.length) return { date,fetchedAt,readings:[],note:'当天行程没有可核实的地点坐标，暂不能判断目的地天气。请先在正式行程中补充地点；这里不会用国家参考点代替实际行程天气。' }
  const readings = await Promise.all(unique.map(async (point): Promise<CompanionWeatherReading> => {
    const latitude = point.latitude as number, longitude = point.longitude as number
    const base: CompanionWeatherReading = { place:point.name,date,latitude,longitude,kind:'unavailable',source:'暂无可用天气数据',sourceUrl:'',fetchedAt,summary:'天气待核实',tempMin:null,tempMax:null,precipitation:null,weatherCode:null,note:'未取得对应地点和日期的天气资料。' }
    const controller = new AbortController()
    const abort = () => controller.abort(signal?.reason)
    signal?.addEventListener('abort',abort,{once:true})
    const timeout = setTimeout(() => controller.abort(new Error('天气查询超时')),25000)
    try {
      check(signal)
      const params = new URLSearchParams({ lat:String(latitude),lon:String(longitude),date })
      const response = await fetchWeather('/api/route-weather?' + params,{signal:controller.signal,cache:'no-store'})
      if (!response.ok) return base
      const result = record(await response.json())
      check(signal)
      const day = Array.isArray(result.days) ? result.days.map(record).find(item => item.date === date) : undefined
      if (!day || !['forecast','climate'].includes(String(result.source))) return base
      const min = numberOrNull(day.tempMin), max = numberOrNull(day.tempMax)
      if (min === null && max === null) return base
      const kind = result.source === 'forecast' ? 'forecast' : 'climate'
      const rain = numberOrNull(day.precipitation), code = numberOrNull(day.weatherCode)
      const summary = kind === 'climate' ? `历史同期参考 ${min ?? '—'}–${max ?? '—'}°C` : [conditionNames[code ?? -1],`${min ?? '—'}–${max ?? '—'}°C`,rain === null ? '' : `降水 ${rain} mm`].filter(Boolean).join(' · ')
      return { ...base,kind,source:kind === 'forecast' ? 'Open-Meteo 天气预报' : 'Open-Meteo 历史同期参考',sourceUrl:kind === 'forecast' ? 'https://open-meteo.com/en/docs' : 'https://open-meteo.com/en/docs/historical-weather-api',summary,tempMin:min,tempMax:max,precipitation:rain,weatherCode:kind === 'forecast' ? code : null,note:typeof result.note === 'string' ? result.note.slice(0,1500) : kind === 'climate' ? '历史同期参考不是目标日期的天气预报，不能据此确认当天晴雨。' : '具体景点海拔和山区运营状态仍需另行核实。' }
    } catch {
      check(signal)
      return base
    } finally { clearTimeout(timeout);signal?.removeEventListener('abort',abort) }
  }))
  check(signal)
  return { date,fetchedAt,readings,note:'天气依据为当天行程中的实际地点；预报与历史参考分别标注。天气变化只用于提出建议，不自动改动已保存安排。' }
}

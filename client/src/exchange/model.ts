import { airportByCode, exchangeCities, flightMarketName, nearbyAirports, publishedFlights, type IndexedAirport } from '../../../server/shared/exchangeCatalog'
import { flightMinutesByTier, type IdeaPoint, type IdeaTier } from '../../../server/shared/exchangeIdeas'
import { kmBetween } from '../../../server/shared/travel'
import { routeCountries, type RouteRelease } from '../../../server/shared/routeStories'
import { seasonalAdviceFor } from '../../../server/shared/seasonalAdvice'
import type { TravelPlace } from '@/utils/worldTravel'

export type Circle = IdeaTier | 'unassigned'
export type SeasonStatus = 'best' | 'caution' | 'unknown'
export interface ExchangePlace extends IdeaPoint {
  id: string
  name: string
  zh?: string
  country: string
}
export const europeCountries = new Set(routeCountries)
const regions = ['zh-CN', 'en', 'de', 'fr', 'es', 'it', 'pt'].map(locale => new Intl.DisplayNames([locale], { type: 'region' }))
const normalize = (text: string) => text.normalize('NFKD').toLowerCase().replace(/[\p{M}\p{P}\s]/gu, '')
const regionCodes = new Map(routeCountries.flatMap(code => [code, ...regions.map(names => names.of(code) || '')]
  .map(name => [normalize(name), code] as const)))
for (const name of ['苏格兰', '英格兰', '威尔士', 'United Kingdom', 'UK']) regionCodes.set(normalize(name), 'GB')
regionCodes.set(normalize('捷克共和国'), 'CZ')

export function countryCode(name: string) {
  return regionCodes.get(normalize(name)) || ''
}

export function sameName(a: string, b: string) {
  return normalize(a) === normalize(b)
}

export const exchangeBaseExample = exchangeCities.find(city => city.name === 'St. Gallen')!
const flightOrigins = new Set(publishedFlights.map(flight => flight.from))
export function preferredAirports(base: IdeaPoint | null) {
  if (!base) return []
  const options = nearbyAirports(base)
  const ranked = kmBetween(base, exchangeBaseExample) < 18
    ? [airportByCode.get('ZRH')!, ...options.filter(airport => airport.code !== 'ZRH')]
    : [...options].sort((a, b) => Number(b.large) - Number(a.large))
  // Only offer airports we have published routes for; an airport without data would leave the map empty.
  const withFlights = ranked.filter(airport => flightOrigins.has(airport.code))
  return withFlights.length ? withFlights : ranked.slice(0, 1)
}

const nordic = ['TOS', 'KEF', 'OSL', 'ARN', 'CPH']
const nordicCityNames: Record<string, string> = { TOS: '特罗姆瑟', KEF: '雷克雅未克', OSL: '奥斯陆', ARN: '斯德哥尔摩', CPH: '哥本哈根' }
const airportCityNames: Record<string, string> = { ...nordicCityNames, ZRH: '苏黎世', GVA: '日内瓦', VIE: '维也纳', CDG: '巴黎', ORY: '巴黎', HND: '东京', NRT: '东京' }
/** Chinese city name for an airport, if known. */
export function airportCityZh(airport: IndexedAirport) {
  return airportCityNames[airport.code]
    || exchangeCities.find(city => city.country === airport.country && sameName(city.name, airport.city))?.zh
}
export function flightReferences(origin: IndexedAirport | null) {
  if (!origin) return []
  return publishedFlights.filter(flight => flight.from === origin.code && flight.minutes <= flightMinutesByTier.long_flight[1])
    .flatMap(flight => {
      const airport = airportByCode.get(flight.to)
      if (!airport) return []
      const name = flight.city || flightMarketName(airport)
      const city = exchangeCities.find(item => sameName(item.name, name) && item.country === airport.country)
      return [{ ...flight, airport, name, zh: city?.zh || airportCityZh(airport), tier: (flight.minutes <= flightMinutesByTier.short_flight[1] ? 'short_flight' : 'long_flight') as IdeaTier }]
    }).sort((a, b) => (nordic.includes(a.to) ? nordic.indexOf(a.to) : 99) - (nordic.includes(b.to) ? nordic.indexOf(b.to) : 99))
}
export type FlightReference = ReturnType<typeof flightReferences>[number]

export function monthsIn(text: string): Set<number> {
  if (/全年|全季/.test(text)) return new Set(Array.from({ length: 12 }, (_, i) => i + 1))
  const months = new Set<number>()
  const ranges = /(?:^|[^0-9])(1[0-2]|[1-9])\s*(?:月\s*(?:上旬|中旬|下旬)?)?\s*[-–—至~～]\s*(?:次年\s*)?(1[0-2]|[1-9])\s*月/g
  const remainder = text.replace(ranges, (_, first, last) => {
    const low = Number(first), high = Number(last)
    for (let month = 1; month <= 12; month++) {
      if (low <= high ? month >= low && month <= high : month >= low || month <= high) months.add(month)
    }
    return ' '
  })
  for (const match of remainder.matchAll(/\b(1[0-2]|[1-9])\s*月/g)) months.add(Number(match[1]))
  return months
}

export function seasonFor(place: ExchangePlace, rows: TravelPlace[], month: number) {
  const matches = rows.filter(row => countryCode(row.country) === place.country
    && [row.name, row.city].some(name => [place.name, place.zh || ''].some(label => label && sameName(name, label))))
  const cityRows = matches.filter(row => row.category === '城市' || sameName(row.name, row.city))
  const relevant = place.id.startsWith('city:') && cityRows.length ? cityRows : matches
  const advice = seasonalAdviceFor([place.name, place.zh || ''], [month])
  const warnings = relevant.filter(row => monthsIn(row.avoidPeriod).has(month) && row.avoidReason)
  const best = relevant.filter(row => monthsIn(row.best).has(month))
  const status: SeasonStatus = warnings.length || advice.some(item => item.kind !== 'best') ? 'caution'
    : best.length || advice.length ? 'best' : 'unknown'
  return { status, advice, warnings, best }
}

export function knowledgePlaces(rows: TravelPlace[]): ExchangePlace[] {
  const seen = new Set<string>()
  const pointRows = rows.filter(row => row.continent === '欧洲' && row.lat !== null && row.lon !== null && !row.approx)
  return [...exchangeCities.filter(city => europeCountries.has(city.country))
    .map(city => ({ ...city, id: 'city:' + city.country + ':' + normalize(city.name) })),
    ...pointRows.flatMap(row => {
      const code = countryCode(row.country)
      if (!code) return []
      const city = exchangeCities.find(item => item.country === code && [item.name, item.zh].some(name => name && sameName(name, row.city)))
      if (city) return []
      const name = row.name.startsWith(row.city + ' ') ? row.name.slice(row.city.length).trim() : row.city
      return [{ id: 'city:' + code + ':' + normalize(row.city), name, zh: row.city, country: code, latitude: row.lat!, longitude: row.lon! }]
    })].filter(place => {
    if (seen.has(place.id)) return false
    seen.add(place.id)
    return true
  })
}

export function matchingPlace(name: string, places: ExchangePlace[], country = '') {
  return places.find(place => (!country || place.country === country)
    && [place.name, place.zh].some(label => label && sameName(label, name)))
}
export function releasePoints(release: RouteRelease) {
  return release.data.points.flatMap((point, index): ExchangePlace[] => point.latitude !== null && point.longitude !== null
    ? [{ ...point, id: 'peer:' + release.id + ':' + index, country: point.countryCode, latitude: point.latitude, longitude: point.longitude }]
    : [])
}
export function flightPath(start: IdeaPoint, end: IdeaPoint): IdeaPoint[] {
  const radians = Math.PI / 180
  const unit = ({ latitude, longitude }: IdeaPoint) => {
    const lat = latitude * radians, lon = longitude * radians
    return [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)]
  }
  const a = unit(start), b = unit(end)
  const angle = Math.acos(Math.min(1, Math.max(-1, a.reduce((dot, value, index) => dot + value * b[index], 0))))
  if (angle < 0.000001 || Math.PI - angle < 0.000001) return [start, end]
  return Array.from({ length: 24 }, (_, index) => {
    const ratio = index / 23
    const p = Math.sin((1 - ratio) * angle) / Math.sin(angle)
    const q = Math.sin(ratio * angle) / Math.sin(angle)
    const [x, y, z] = a.map((value, axis) => p * value + q * b[axis])
    return { latitude: Math.atan2(z, Math.hypot(x, y)) / radians, longitude: Math.atan2(y, x) / radians }
  })
}

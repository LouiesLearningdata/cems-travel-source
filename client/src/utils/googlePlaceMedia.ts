import { photoUrl, searchPlace, type NearbyPoi } from './places'
import type { TravelMedia } from './travelMedia'

export interface PlacePhotoInput {
  name: string
  destination: string
  lat?: number | null
  lon?: number | null
  food?: boolean
}
type Point = { lat: number; lon: number }

function point(lat: unknown, lon: unknown): Point | null {
  return typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon)
    && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0) ? { lat, lon } : null
}

function distance(a: Point, b: Point): number {
  const radians = Math.PI / 180
  const h = Math.sin((b.lat - a.lat) * radians / 2) ** 2
    + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin((b.lon - a.lon) * radians / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)))
}

/** Only link Google Maps source pages; never trust provider links as arbitrary HTML or URLs. */
export function googleMapsSource(value: unknown): string {
  if (typeof value !== 'string') return ''
  try {
    const url = new URL(value.startsWith('//') ? 'https:' + value : value)
    return url.protocol === 'https:' && ['maps.google.com', 'www.google.com', 'google.com'].includes(url.hostname)
      && (url.pathname.startsWith('/maps') || url.hostname === 'maps.google.com') ? url.href : ''
  } catch { return '' }
}

function normalized(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

export function placePhotoQuery(name: string, destination: string): string {
  return [name.replace(/(?:徒步|漫步|湖畔野餐|野餐|体验|\s+cruise)$/iu, '').trim(), destination.trim()].filter(Boolean).join(' ').slice(0, 300)
}

/** Reject distant namesakes and ambiguous results. Coordinates also resolve translated place names. */
export function matchPhotoPlace(input: PlacePhotoInput, items: NearbyPoi[], center: Point | null): NearbyPoi | null {
  const target = point(input.lat, input.lon)
  const candidates = items.filter(item => {
    const location = point(item.lat, item.lon)
    return location && item.placeId && item.photoName
      && /^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/.test(item.photoName)
      && Boolean(googleMapsSource(item.photoMapsUri || item.googleMapsUri))
      && (!target || distance(target, location) <= 5)
      && (!center || distance(center, location) <= 100)
  })
  const name = normalized(input.name)
  const foreign = normalized(input.name.match(/[（(]([^）)]+)[）)]/)?.[1] || '')
  const named = candidates.filter(item => {
    const candidate = normalized(item.name)
    return candidate.length >= 3 && (name.includes(candidate) || candidate.includes(name)
      || (foreign.length >= 3 && candidate.includes(foreign)))
  })
  if (named.length === 1) return named[0]
  // A unique result near the requested coordinates/destination can be a translated name.
  if (candidates.length === 1 && (target || center) && items.length === 1) return candidates[0]
  return null
}

// Share only concurrent work. Photo references are neither persisted nor retained in a lookup cache.
const centerRequests = new Map<string, Promise<Point | null>>()
function destinationCenter(destination: string): Promise<Point | null> {
  const existing = centerRequests.get(destination)
  if (existing) return existing
  const request = searchPlace({ text: destination, limit: 1 }).then(result => {
    const place = result.source === 'google' ? result.items[0] : undefined
    if (!place || ['country', 'administrative_area_level_1'].includes(place.primaryType || '')) return null
    return point(place.lat, place.lon)
  }).finally(() => { centerRequests.delete(destination) })
  centerRequests.set(destination, request)
  return request
}

export async function getGooglePlaceMedia(input: PlacePhotoInput): Promise<TravelMedia | null> {
  if (!input.name.trim() || !input.destination.trim()) return null
  // A generic dish is not a restaurant. Do not present a shop exterior as a dish photograph.
  if (input.food && !point(input.lat, input.lon)) return null
  const center = await destinationCenter(input.destination)
  const target = point(input.lat, input.lon)
  const result = await searchPlace({ text: placePhotoQuery(input.name, input.destination), ...(target || center || {}), limit: 3, biasRadius: 50_000 })
  if (result.source !== 'google') return null
  const place = matchPhotoPlace(input, result.items, center)
  if (!place) return null
  return {
    url: photoUrl(place.photoName, 800),
    page: googleMapsSource(place.photoMapsUri || place.googleMapsUri),
    title: place.name,
    source: 'google',
    authors: (place.photoAttributions || []).map(author => ({ name: author.displayName, url: googleMapsSource(author.uri) }))
      .filter(author => author.name && author.url),
  }
}

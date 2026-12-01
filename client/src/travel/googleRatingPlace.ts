import { kmBetween, type Place } from '../../../server/shared/travel'
import { GOOGLE_KEY } from '@/utils/googlemaps'
import { searchPlace, type NearbyPoi } from '@/utils/places'

export const ratingWidgetTag = 'gmp-advanced-place-details-compact'

type RatingPlace = Pick<Place, 'id' | 'name' | 'localName' | 'latitude' | 'longitude' | 'googlePlaceId'>
const placeIdPattern = /^[A-Za-z0-9_-]{5,250}$/

function normalizeName(value: string): string {
  return value.normalize('NFKD').toLowerCase().replace(/\p{M}|[^\p{L}\p{N}]/gu, '')
}

function nameVariants(value: string): string[] {
  return [value, value.split(',')[0] || ''].map(normalizeName).filter(Boolean)
}

/** A catalog match needs its name and location, or a verified Google place ID. */
export function matchGoogleRatingPlace(place: RatingPlace, destination: string, results: NearbyPoi[]): string | null {
  const aliases = new Set([place.name, place.localName].flatMap(nameVariants))
  const region = normalizeName(destination)
  const matches = results.filter(result => {
    if (!placeIdPattern.test(result.placeId) || !nameVariants(result.name).some(name => aliases.has(name))) return false
    if (place.latitude === null || place.longitude === null) return !!region && normalizeName(result.address || '').includes(region)
    if (!Number.isFinite(result.lat) || !Number.isFinite(result.lon)) return false
    return kmBetween({ latitude: place.latitude, longitude: place.longitude }, { latitude: result.lat, longitude: result.lon }) <= 3
  })
  const ids = new Set(matches.map(result => result.placeId))
  return ids.size === 1 ? matches[0]!.placeId : null
}

export async function googleRatingPlaceId(place: RatingPlace, destination: string, signal: AbortSignal): Promise<string | null> {
  const known = place.id.startsWith('google:') ? place.id.slice(7) : place.googlePlaceId
  if (known && placeIdPattern.test(known)) return known
  const text = [place.localName || place.name, destination].filter(Boolean).join(' ').slice(0, 300)
  const result = await searchPlace({ text, lat: place.latitude ?? undefined, lon: place.longitude ?? undefined, limit: 4 }, signal)
  return result.source === 'google' ? matchGoogleRatingPlace(place, destination, result.items) : null
}

interface MapsWindow extends Window {
  google?: { maps?: { importLibrary?: (library: 'places') => Promise<unknown> } }
  cemsGoogleRatingsReady?: () => void
}

let widgetLibrary: Promise<void> | undefined
export function loadGoogleRatingWidgets(): Promise<void> {
  if (widgetLibrary) return widgetLibrary
  const view = window as MapsWindow
  widgetLibrary = new Promise<void>((resolve, reject) => {
    const loadPlaces = async () => {
      await view.google?.maps?.importLibrary?.('places')
      if (!customElements.get(ratingWidgetTag)) throw new Error('Google places display unavailable')
    }
    if (view.google?.maps?.importLibrary) {
      void loadPlaces().then(resolve, reject)
      return
    }
    if (!GOOGLE_KEY) {
      reject(new Error('Google maps is unavailable'))
      return
    }
    const script = document.createElement('script')
    const params = new URLSearchParams({ key: GOOGLE_KEY, loading: 'async', v: 'weekly', callback: 'cemsGoogleRatingsReady' })
    script.src = 'https://maps.googleapis.com/maps/api/js?' + params
    script.async = true
    const fail = () => {
      cleanup()
      script.remove()
      reject(new Error('Google places display unavailable'))
    }
    const timer = window.setTimeout(fail, 15000)
    function cleanup() {
      window.clearTimeout(timer)
      script.onerror = null
      delete view.cemsGoogleRatingsReady
    }
    script.onerror = fail
    view.cemsGoogleRatingsReady = () => {
      void loadPlaces().then(() => { cleanup(); resolve() }, fail)
    }
    document.head.append(script)
  })
  return widgetLibrary
}

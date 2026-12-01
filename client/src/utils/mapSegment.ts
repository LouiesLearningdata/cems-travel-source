import { directionsUrl, type TravelMode } from './navigation'

export interface SegmentPoint { name: string; lat: number; lon: number }

/** Both ends are itinerary stops. Opening a segment never requests the device location. */
export function segmentDirectionsUrl(from: SegmentPoint, to: SegmentPoint, mode = ''): string {
  const travelMode: TravelMode | null = /walk|hike|foot|步行|徒步/i.test(mode) ? 'walking'
    : /driv|car\b|taxi|自驾|驾车|打车/i.test(mode) ? 'driving'
    : /transit|train|bus|rail|tram|metro|subway|coach|火车|公交|铁路|地铁|大巴|电车/i.test(mode) ? 'transit' : null
  const url = new URL(directionsUrl({ name: to.name, latitude: to.lat, longitude: to.lon }, { lat: from.lat, lon: from.lon }, travelMode || 'driving'))
  // Google chooses relevant modes when the saved plan has no supported mode (e.g. a cable car).
  if (!travelMode) url.searchParams.delete('travelmode')
  return url.href
}

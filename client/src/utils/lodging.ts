import type { LodgingStay } from './agentApi'
import { searchPlace } from './places'

/**
 * A stay is a free-form place to sleep: a hotel, a rental, someone's flat. Only the
 * address matters for planning; once located, its coordinates become each day's
 * start and end point.
 */
export function normalizeStay(value: unknown): LodgingStay {
  const s = (value && typeof value === 'object' ? value : {}) as Partial<LodgingStay>
  const coord = (n: unknown, max: number) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= max ? n : null
  const lat = coord(s.lat, 90), lon = coord(s.lon, 180)
  return {
    name: typeof s.name === 'string' ? s.name : '',
    address: typeof s.address === 'string' ? s.address : '',
    check_in: typeof s.check_in === 'string' ? s.check_in : '',
    check_out: typeof s.check_out === 'string' ? s.check_out : '',
    members: Array.isArray(s.members) ? s.members.filter((m): m is string => typeof m === 'string') : [],
    notes: typeof s.notes === 'string' ? s.notes : '',
    lat: lat !== null && lon !== null ? lat : null,
    lon: lat !== null && lon !== null ? lon : null,
  }
}

export function stayLocated(stay: Pick<LodgingStay, 'lat' | 'lon'>): boolean {
  return Number.isFinite(stay.lat) && Number.isFinite(stay.lon)
}

/** What to call a stay on the map and in lists: its name, else the street part of its address. */
export function stayLabel(stay: Pick<LodgingStay, 'name' | 'address'>): string {
  return stay.name.trim() || stay.address.split(',')[0]!.trim() || stay.address.trim()
}

/** Look the address up; returns null when nothing matches. */
export async function locateAddress(address: string, signal?: AbortSignal): Promise<{ lat: number; lon: number } | null> {
  const text = address.trim()
  if (text.length < 4) return null
  const result = await searchPlace({ text, limit: 1 }, signal)
  const hit = result.items[0]
  return hit && Number.isFinite(hit.lat) && Number.isFinite(hit.lon) ? { lat: hit.lat, lon: hit.lon } : null
}

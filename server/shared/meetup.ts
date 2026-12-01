/**
 * Location maths for two travel-assistant features, shared by server and client:
 *  - where to stay: worked back from the places the traveller chose (stayAreas)
 *  - where a group should meet and how each person gets there (meetingOptions, estimateLegs)
 * Everything here is a transparent estimate from straight-line distance; live times and fares come from Ctrip Wendao.
 */
export interface GeoPoint { lat: number; lon: number }
export interface StopPoint extends GeoPoint { name: string; weight?: number; date?: string }

export function kmBetween(a: GeoPoint, b: GeoPoint): number {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)))
}
const valid = (p: GeoPoint) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180

/** Door-to-door minutes inside a city: walk under ~1.2 km, otherwise public transport incl. waiting. */
export function cityMinutes(km: number): number {
  return km <= 1.2 ? Math.max(3, Math.round(km * 13)) : Math.round(8 + km * 3.2)
}

/** Weighted geometric median (Weiszfeld): the point with the least total weighted distance to every stop. */
export function geometricMedian(points: StopPoint[]): GeoPoint {
  let lat = 0, lon = 0, total = 0
  for (const p of points) { const w = p.weight ?? 1; lat += p.lat * w; lon += p.lon * w; total += w }
  let current = { lat: lat / total, lon: lon / total }
  for (let i = 0; i < 60; i++) {
    let nl = 0, no = 0, nw = 0
    for (const p of points) {
      const d = Math.max(0.05, kmBetween(current, p)), w = (p.weight ?? 1) / d
      nl += p.lat * w; no += p.lon * w; nw += w
    }
    const next = { lat: nl / nw, lon: no / nw }
    if (kmBetween(next, current) < 0.005) return next
    current = next
  }
  return current
}

export interface StayCandidate extends GeoPoint {
  /** Weighted average door-to-door minutes to the stops of this segment. */
  averageMinutes: number
  places: { name: string; minutes: number; km: number }[]
}
export interface StaySegment { from: string | null; to: string | null; stops: string[]; candidates: StayCandidate[] }

function score(point: GeoPoint, stops: StopPoint[]): StayCandidate {
  let sum = 0, weights = 0
  const places = stops.map(stop => {
    const km = kmBetween(point, stop), minutes = cityMinutes(km), w = stop.weight ?? 1
    sum += minutes * w; weights += w
    return { name: stop.name, minutes, km: Math.round(km * 10) / 10 }
  })
  return { ...point, averageMinutes: Math.round(sum / Math.max(1, weights)), places }
}

/**
 * Where to stay, worked back from the chosen stops. Days whose stops are far apart (> 40 km) form separate segments
 * (e.g. a Swiss trip with a change of base). Each segment gets the best point plus up to two alternatives ≥ 1.2 km apart.
 */
export function stayAreas(input: StopPoint[]): StaySegment[] {
  const stops = input.filter(valid).slice(0, 60)
  if (!stops.length) return []
  // Group consecutive dates into segments when the day's centre jumps more than 40 km.
  const dated = stops.some(stop => stop.date)
  const groups: StopPoint[][] = []
  if (dated) {
    const days = [...new Set(stops.map(stop => stop.date || ''))].sort()
    let group: StopPoint[] = [], centre: GeoPoint | null = null
    for (const day of days) {
      const dayStops = stops.filter(stop => (stop.date || '') === day), dayCentre = geometricMedian(dayStops)
      if (centre && kmBetween(centre, dayCentre) > 40) { groups.push(group); group = [] }
      group.push(...dayStops); centre = geometricMedian(group)
    }
    if (group.length) groups.push(group)
  } else groups.push(stops)

  return groups.map(group => {
    const median = geometricMedian(group)
    // Candidate points: the median, each stop, and midpoints between the median and each stop.
    const pool: GeoPoint[] = [median, ...group, ...group.map(stop => ({ lat: (stop.lat + median.lat) / 2, lon: (stop.lon + median.lon) / 2 }))]
    const ranked = pool.map(point => score(point, group)).sort((a, b) => a.averageMinutes - b.averageMinutes)
    const chosen: StayCandidate[] = []
    // Alternatives must stay reasonable: at most ~1.6× the best average (drops e.g. a mountain summit that is close to one stop only).
    const limit = (ranked[0]?.averageMinutes ?? 0) * 1.6 + 5
    for (const candidate of ranked) {
      if (candidate.averageMinutes > limit) break
      if (chosen.every(other => kmBetween(other, candidate) >= 1.2)) chosen.push(candidate)
      if (chosen.length === 3) break
    }
    const dates = group.map(stop => stop.date).filter((d): d is string => Boolean(d)).sort()
    return { from: dates[0] ?? null, to: dates.at(-1) ?? null, stops: [...new Set(group.map(stop => stop.name))], candidates: chosen }
  })
}

/* ------------------------------------------------------------------ meeting point */

export interface Hub { city: string; station: string; stationAt: GeoPoint; airport?: { code: string; name: string; at: GeoPoint } }
/** Major European rail hubs with their main station and main airport (approximate coordinates). */
export const HUBS: Hub[] = [
  { city: 'Zürich', station: 'Zürich HB', stationAt: { lat: 47.3779, lon: 8.5403 }, airport: { code: 'ZRH', name: 'Zürich Airport', at: { lat: 47.4582, lon: 8.5555 } } },
  { city: 'Genève', station: 'Genève Cornavin', stationAt: { lat: 46.2102, lon: 6.1424 }, airport: { code: 'GVA', name: 'Geneva Airport', at: { lat: 46.2381, lon: 6.109 } } },
  { city: 'Basel', station: 'Basel SBB', stationAt: { lat: 47.5476, lon: 7.5897 }, airport: { code: 'BSL', name: 'EuroAirport Basel', at: { lat: 47.5896, lon: 7.5299 } } },
  { city: 'Bern', station: 'Bern', stationAt: { lat: 46.949, lon: 7.4391 } },
  { city: 'Luzern', station: 'Luzern', stationAt: { lat: 47.0502, lon: 8.3102 } },
  { city: 'Lausanne', station: 'Lausanne', stationAt: { lat: 46.5167, lon: 6.6291 } },
  { city: 'St. Gallen', station: 'St. Gallen', stationAt: { lat: 47.4233, lon: 9.3696 } },
  { city: 'Milano', station: 'Milano Centrale', stationAt: { lat: 45.4862, lon: 9.2045 }, airport: { code: 'MXP', name: 'Milano Malpensa', at: { lat: 45.6301, lon: 8.7231 } } },
  { city: 'Torino', station: 'Torino Porta Nuova', stationAt: { lat: 45.0625, lon: 7.6789 }, airport: { code: 'TRN', name: 'Torino Airport', at: { lat: 45.2008, lon: 7.6496 } } },
  { city: 'Venezia', station: 'Venezia Santa Lucia', stationAt: { lat: 45.441, lon: 12.321 }, airport: { code: 'VCE', name: 'Venezia Marco Polo', at: { lat: 45.5053, lon: 12.3519 } } },
  { city: 'Bologna', station: 'Bologna Centrale', stationAt: { lat: 44.5058, lon: 11.3431 }, airport: { code: 'BLQ', name: 'Bologna Airport', at: { lat: 44.5354, lon: 11.2887 } } },
  { city: 'Firenze', station: 'Firenze Santa Maria Novella', stationAt: { lat: 43.7765, lon: 11.248 }, airport: { code: 'FLR', name: 'Firenze Airport', at: { lat: 43.81, lon: 11.2051 } } },
  { city: 'Roma', station: 'Roma Termini', stationAt: { lat: 41.901, lon: 12.5016 }, airport: { code: 'FCO', name: 'Roma Fiumicino', at: { lat: 41.8003, lon: 12.2389 } } },
  { city: 'München', station: 'München Hbf', stationAt: { lat: 48.1402, lon: 11.56 }, airport: { code: 'MUC', name: 'Munich Airport', at: { lat: 48.3538, lon: 11.7861 } } },
  { city: 'Stuttgart', station: 'Stuttgart Hbf', stationAt: { lat: 48.784, lon: 9.1817 }, airport: { code: 'STR', name: 'Stuttgart Airport', at: { lat: 48.6899, lon: 9.222 } } },
  { city: 'Frankfurt', station: 'Frankfurt (Main) Hbf', stationAt: { lat: 50.1071, lon: 8.6638 }, airport: { code: 'FRA', name: 'Frankfurt Airport', at: { lat: 50.0379, lon: 8.5622 } } },
  { city: 'Köln', station: 'Köln Hbf', stationAt: { lat: 50.943, lon: 6.9589 }, airport: { code: 'CGN', name: 'Cologne Bonn Airport', at: { lat: 50.8659, lon: 7.1427 } } },
  { city: 'Berlin', station: 'Berlin Hbf', stationAt: { lat: 52.5251, lon: 13.3694 }, airport: { code: 'BER', name: 'Berlin Brandenburg', at: { lat: 52.3667, lon: 13.5033 } } },
  { city: 'Hamburg', station: 'Hamburg Hbf', stationAt: { lat: 53.553, lon: 10.0069 }, airport: { code: 'HAM', name: 'Hamburg Airport', at: { lat: 53.6304, lon: 9.9882 } } },
  { city: 'Nürnberg', station: 'Nürnberg Hbf', stationAt: { lat: 49.446, lon: 11.0827 }, airport: { code: 'NUE', name: 'Nuremberg Airport', at: { lat: 49.4987, lon: 11.0669 } } },
  { city: 'Wien', station: 'Wien Hauptbahnhof', stationAt: { lat: 48.1852, lon: 16.3773 }, airport: { code: 'VIE', name: 'Vienna Airport', at: { lat: 48.1103, lon: 16.5697 } } },
  { city: 'Salzburg', station: 'Salzburg Hbf', stationAt: { lat: 47.8128, lon: 13.0457 }, airport: { code: 'SZG', name: 'Salzburg Airport', at: { lat: 47.7933, lon: 13.0043 } } },
  { city: 'Innsbruck', station: 'Innsbruck Hbf', stationAt: { lat: 47.2632, lon: 11.4006 }, airport: { code: 'INN', name: 'Innsbruck Airport', at: { lat: 47.2602, lon: 11.344 } } },
  { city: 'Praha', station: 'Praha hlavní nádraží', stationAt: { lat: 50.0831, lon: 14.4353 }, airport: { code: 'PRG', name: 'Prague Airport', at: { lat: 50.1008, lon: 14.26 } } },
  { city: 'Budapest', station: 'Budapest Keleti', stationAt: { lat: 47.5003, lon: 19.0838 }, airport: { code: 'BUD', name: 'Budapest Airport', at: { lat: 47.4369, lon: 19.2556 } } },
  { city: 'Ljubljana', station: 'Ljubljana', stationAt: { lat: 46.0581, lon: 14.5106 }, airport: { code: 'LJU', name: 'Ljubljana Airport', at: { lat: 46.2237, lon: 14.4576 } } },
  { city: 'Zagreb', station: 'Zagreb Glavni kolodvor', stationAt: { lat: 45.8044, lon: 15.9789 }, airport: { code: 'ZAG', name: 'Zagreb Airport', at: { lat: 45.7429, lon: 16.0688 } } },
  { city: 'Paris', station: 'Paris Gare de Lyon', stationAt: { lat: 48.8443, lon: 2.3744 }, airport: { code: 'CDG', name: 'Paris Charles de Gaulle', at: { lat: 49.0097, lon: 2.5479 } } },
  { city: 'Lyon', station: 'Lyon Part-Dieu', stationAt: { lat: 45.7606, lon: 4.8597 }, airport: { code: 'LYS', name: 'Lyon Saint-Exupéry', at: { lat: 45.7256, lon: 5.0811 } } },
  { city: 'Strasbourg', station: 'Strasbourg', stationAt: { lat: 48.585, lon: 7.7347 } },
  { city: 'Marseille', station: 'Marseille Saint-Charles', stationAt: { lat: 43.3027, lon: 5.3806 }, airport: { code: 'MRS', name: 'Marseille Provence', at: { lat: 43.4393, lon: 5.2214 } } },
  { city: 'Nice', station: 'Nice Ville', stationAt: { lat: 43.7046, lon: 7.2618 }, airport: { code: 'NCE', name: 'Nice Côte d’Azur', at: { lat: 43.6584, lon: 7.2159 } } },
  { city: 'Barcelona', station: 'Barcelona Sants', stationAt: { lat: 41.379, lon: 2.14 }, airport: { code: 'BCN', name: 'Barcelona El Prat', at: { lat: 41.2974, lon: 2.0833 } } },
  { city: 'Madrid', station: 'Madrid Atocha', stationAt: { lat: 40.4065, lon: -3.6895 }, airport: { code: 'MAD', name: 'Madrid Barajas', at: { lat: 40.4983, lon: -3.5676 } } },
  { city: 'Lisboa', station: 'Lisboa Oriente', stationAt: { lat: 38.7678, lon: -9.099 }, airport: { code: 'LIS', name: 'Lisbon Airport', at: { lat: 38.7742, lon: -9.1342 } } },
  { city: 'Amsterdam', station: 'Amsterdam Centraal', stationAt: { lat: 52.3791, lon: 4.9003 }, airport: { code: 'AMS', name: 'Amsterdam Schiphol', at: { lat: 52.3105, lon: 4.7683 } } },
  { city: 'Bruxelles', station: 'Bruxelles-Midi', stationAt: { lat: 50.8357, lon: 4.3363 }, airport: { code: 'BRU', name: 'Brussels Airport', at: { lat: 50.901, lon: 4.4844 } } },
  { city: 'London', station: 'London St Pancras', stationAt: { lat: 51.5309, lon: -0.126 }, airport: { code: 'LHR', name: 'London Heathrow', at: { lat: 51.47, lon: -0.4543 } } },
  { city: 'Edinburgh', station: 'Edinburgh Waverley', stationAt: { lat: 55.952, lon: -3.19 }, airport: { code: 'EDI', name: 'Edinburgh Airport', at: { lat: 55.95, lon: -3.3725 } } },
  { city: 'Dublin', station: 'Dublin Connolly', stationAt: { lat: 53.3531, lon: -6.2464 }, airport: { code: 'DUB', name: 'Dublin Airport', at: { lat: 53.4213, lon: -6.2701 } } },
  { city: 'København', station: 'København H', stationAt: { lat: 55.6727, lon: 12.5647 }, airport: { code: 'CPH', name: 'Copenhagen Airport', at: { lat: 55.618, lon: 12.6508 } } },
  { city: 'Stockholm', station: 'Stockholm Central', stationAt: { lat: 59.3303, lon: 18.0577 }, airport: { code: 'ARN', name: 'Stockholm Arlanda', at: { lat: 59.6498, lon: 17.9238 } } },
  { city: 'Oslo', station: 'Oslo S', stationAt: { lat: 59.9111, lon: 10.7528 }, airport: { code: 'OSL', name: 'Oslo Gardermoen', at: { lat: 60.1976, lon: 11.1004 } } },
  { city: 'Warszawa', station: 'Warszawa Centralna', stationAt: { lat: 52.2289, lon: 21.0031 }, airport: { code: 'WAW', name: 'Warsaw Chopin', at: { lat: 52.1657, lon: 20.9671 } } },
  { city: 'Kraków', station: 'Kraków Główny', stationAt: { lat: 50.0681, lon: 19.9474 }, airport: { code: 'KRK', name: 'Kraków Airport', at: { lat: 50.0777, lon: 19.7848 } } },
]

export type LegMode = 'flight' | 'train' | 'bus'
export interface LegEstimate { mode: LegMode; minutes: number; euros: number }
function nearestAirport(point: GeoPoint, within = 60): Hub['airport'] | undefined {
  return HUBS.map(hub => hub.airport).filter((a): a is NonNullable<Hub['airport']> => Boolean(a))
    .map(a => ({ a, km: kmBetween(point, a.at) })).filter(x => x.km <= within).sort((x, y) => x.km - y.km)[0]?.a
}
/**
 * Rough door-to-door estimates by mode from straight-line distance (road/rail detour 1.25×).
 * Flights only when both ends have an airport within 60 km and the trip is ≥ 250 km; includes check-in and transfers.
 */
export function estimateLegs(from: GeoPoint, to: GeoPoint): LegEstimate[] {
  const km = kmBetween(from, to), ground = km * 1.25, legs: LegEstimate[] = []
  if (km < 2) return [{ mode: 'train', minutes: cityMinutes(km), euros: 3 }]
  if (ground <= 1600) legs.push({ mode: 'train', minutes: Math.round(25 + ground / 95 * 60), euros: Math.round(8 + ground * 0.14) })
  if (ground <= 1800) legs.push({ mode: 'bus', minutes: Math.round(20 + ground / 68 * 60), euros: Math.round(5 + ground * 0.06) })
  const a = nearestAirport(from), b = nearestAirport(to)
  if (km >= 250 && a && b && a.code !== b.code) {
    const access = cityMinutes(kmBetween(from, a.at)) + cityMinutes(kmBetween(b.at, to))
    legs.push({ mode: 'flight', minutes: Math.round(110 + access + km / 720 * 60), euros: Math.round(45 + km * 0.06) })
  }
  return legs
}

export interface Traveller extends GeoPoint { id: string; origin: string }
export interface MeetingOption {
  kind: 'station' | 'airport' | 'start'
  name: string; city: string; lat: number; lon: number
  /** Minutes and euros from this point to the first stop of the trip, travelled together. */
  onward: { minutes: number; euros: number } | null
  people: { id: string; origin: string; fastest: LegEstimate | null; cheapest: LegEstimate | null }[]
  /** Arrival of the slowest person (minutes from leaving home) and the group's total estimated cost. */
  slowestMinutes: number; totalEuros: number; score: number
}
/**
 * Candidate meeting points: the trip's first stop, plus main stations and airports of hubs within 200 km of it.
 * Score = slowest arrival + 0.3 × everyone's minutes + onward trip, + 0.6 × total euros (all estimates).
 */
export function meetingOptions(travellers: Traveller[], start: StopPoint): MeetingOption[] {
  const people = travellers.filter(valid)
  if (!people.length || !valid(start)) return []
  const candidates: Omit<MeetingOption, 'people' | 'slowestMinutes' | 'totalEuros' | 'score' | 'onward'>[] = [{ kind: 'start', name: start.name, city: start.name, lat: start.lat, lon: start.lon }]
  for (const hub of HUBS) {
    if (kmBetween(hub.stationAt, start) <= 200) candidates.push({ kind: 'station', name: hub.station, city: hub.city, ...hub.stationAt })
    if (hub.airport && kmBetween(hub.airport.at, start) <= 200) candidates.push({ kind: 'airport', name: hub.airport.name, city: hub.city, ...hub.airport.at })
  }
  const options = candidates.map(candidate => {
    const onwardLegs = estimateLegs(candidate, start).filter(leg => leg.mode !== 'flight')
    const onward = kmBetween(candidate, start) < 2 ? null : onwardLegs.sort((a, b) => a.minutes - b.minutes)[0] ?? null
    const rows = people.map(person => {
      const legs = estimateLegs(person, candidate)
      return {
        id: person.id, origin: person.origin,
        fastest: [...legs].sort((a, b) => a.minutes - b.minutes)[0] ?? null,
        cheapest: [...legs].sort((a, b) => a.euros - b.euros)[0] ?? null,
      }
    })
    const minutes = rows.map(row => row.fastest?.minutes ?? 24 * 60)
    const euros = rows.reduce((sum, row) => sum + (row.cheapest?.euros ?? 300), 0) + (onward ? onward.euros * people.length : 0)
    const slowest = Math.max(...minutes)
    const score = slowest + 0.3 * minutes.reduce((a, b) => a + b, 0) + (onward?.minutes ?? 0) + 0.6 * euros
    return { ...candidate, onward: onward ? { minutes: onward.minutes, euros: onward.euros } : null, people: rows, slowestMinutes: slowest, totalEuros: Math.round(euros), score: Math.round(score) }
  })
  // One option per city and kind, best first.
  const seen = new Set<string>()
  return options.sort((a, b) => a.score - b.score).filter(option => { const key = option.kind + option.city; if (seen.has(key)) return false; seen.add(key); return true }).slice(0, 3)
}

/* ------------------------------------------------------------------ origins */

/** The departure city a member saved in the planner (trip_member_info.notes, trailing [travel:v1]{…}[/travel] block). */
export function journeyOrigin(notes: string): string {
  const marker = '\n[travel:v1]', end = '[/travel]', index = notes.lastIndexOf(marker)
  if (index < 0 || !notes.endsWith(end)) return ''
  try {
    const data = JSON.parse(notes.slice(index + marker.length, -end.length)) as { origin?: unknown }
    return typeof data.origin === 'string' ? data.origin.trim().slice(0, 120) : ''
  } catch { return '' }
}

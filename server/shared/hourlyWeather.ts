/** Hourly weather shapes and pure reading rules. Providers supply the numbers; these rules only summarise them. */
export interface HourlyPoint {
  /** Local wall-clock hour in the trip time zone, HH:MM */
  time: string
  temperature: number | null
  precipitation: number | null
  precipitationProbability: number | null
  cloudCover: number | null
  /** Cloud layers: low (< ~2 km), mid (~2–6 km), high (> ~6 km). Mid/high cloud hides alpine summits and kills sunset colour. */
  cloudLow?: number | null
  cloudMid?: number | null
  cloudHigh?: number | null
  visibilityKm: number | null
  windSpeed: number | null
  sunshineMinutes: number | null
}
export interface HourlyWeatherResult {
  latitude: number; longitude: number; date: string; timeZone: string
  /** forecast: live forecast. archived_forecast: forecast as archived by the provider for a past date. */
  source: 'forecast' | 'archived_forecast' | 'unavailable'
  hours: HourlyPoint[]
  day: { precipitation: number | null; sunshineHours: number | null; sunset: string | null }
  sourceUrl: string; fetchedAt: string; note: string
}
export interface HourlyInsights {
  visibility: { min: number; max: number } | null
  rainStopsAt: string | null
  bestWindow: { start: string; end: string; cloudFrom: number; cloudTo: number; upperClear: boolean } | null
  /** First hour the mid-level cloud clearly thins (drop of 15+ points to 40% or less). */
  midThins: { at: string; from: number; to: number } | null
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
const dry = (h: HourlyPoint) => (h.precipitationProbability ?? (h.precipitation === null ? 100 : h.precipitation > 0 ? 100 : 0)) === 0 && (h.precipitation ?? 0) === 0

/** Reads the rest of a day from `from` (HH:MM): visibility range, when rain chance reaches zero for good, and the clearest dry two-hour window up to two hours after sunset. */
export function hourlyInsights(result: HourlyWeatherResult, from = '00:00'): HourlyInsights {
  const ahead = result.hours.filter(h => minutesOf(h.time) >= minutesOf(from))
  const vis = ahead.map(h => h.visibilityKm).filter((v): v is number => v !== null)
  let rainStopsAt: string | null = null
  for (let i = 0; i < ahead.length; i++) if (ahead.slice(i).every(dry)) { rainStopsAt = ahead[i].time; break }
  if (rainStopsAt && rainStopsAt === ahead[0]?.time) rainStopsAt = null
  const limit = result.day.sunset ? minutesOf(result.day.sunset) + 120 : 24 * 60
  let bestWindow: HourlyInsights['bestWindow'] = null, bestScore = Infinity
  for (let i = 0; i + 1 < ahead.length; i++) {
    const a = ahead[i], b = ahead[i + 1]
    if (minutesOf(b.time) > limit || !dry(a) || !dry(b) || a.cloudCover === null || b.cloudCover === null) continue
    const score = (a.cloudCover + b.cloudCover) / 2
    if (score < bestScore) { bestScore = score; bestWindow = { start: a.time, end: b.time, cloudFrom: a.cloudCover, cloudTo: b.cloudCover, upperClear: [a, b].every(h => h.cloudMid === 0 && h.cloudHigh === 0) } }
  }
  let midThins: HourlyInsights['midThins'] = null
  for (let i = 1; i < ahead.length; i++) {
    const before = ahead[i - 1].cloudMid, now = ahead[i].cloudMid
    if (typeof before === 'number' && typeof now === 'number' && before - now >= 15 && now <= 40) { midThins = { at: ahead[i].time, from: before, to: now }; break }
  }
  return { visibility: vis.length ? { min: Math.round(Math.min(...vis)), max: Math.round(Math.max(...vis)) } : null, rainStopsAt, bestWindow, midThins }
}

export type DayVerdict = 'wet' | 'mixed' | 'dry' | 'unknown'
/** A whole-day reading for comparing places. Thresholds are deliberately coarse: they only decide whether to raise a suggestion. */
export function dayVerdict(day: HourlyWeatherResult['day']): DayVerdict {
  if (day.precipitation === null || day.sunshineHours === null) return 'unknown'
  if (day.precipitation >= 1 && day.sunshineHours < 3) return 'wet'
  if (day.precipitation < 1 && day.sunshineHours >= 5) return 'dry'
  return 'mixed'
}
/** True when `other` is clearly the better outdoor day than `here`. */
export function clearlyBetter(here: HourlyWeatherResult['day'], other: HourlyWeatherResult['day']): boolean {
  return dayVerdict(here) === 'wet' && dayVerdict(other) === 'dry' && (other.sunshineHours ?? 0) - (here.sunshineHours ?? 0) >= 3
}

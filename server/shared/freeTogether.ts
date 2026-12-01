/**
 * "Free together": finds times when this trip's day is free AND a classmate's published discovery window is open
 * in the same city, so two groups can plan something together. Uses only what discovery already shows publicly
 * (name, city, window); the classmates' full itineraries stay private.
 */
import { datesBetween, type PlanItem, type TripData } from './travel.js'
import type { DiscoveryWindow } from './coordination.js'

export type FreeActivity = 'dinner' | 'night' | 'day' | 'meetup'
export interface FreeSlot { date: string; start: string; end: string; minutes: number; city: string; country: string; names: string[]; activity: FreeActivity }

const DAY_START = 8 * 60, DAY_END = 23 * 60, MIN_MINUTES = 120
export const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase().trim()
const hhmm = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5))

/** Local date and minute-of-day of an instant in a time zone. */
export function zoned(instant: string | Date, timeZone: string): { date: string; min: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(instant)).map(p => [p.type, p.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, min: Number(parts.hour) * 60 + Number(parts.minute) }
}

/** Free intervals of one trip day between 08:00 and 23:00 (travel time before a stop counts as busy). */
export function freeIntervals(items: PlanItem[], from = DAY_START): [number, number][] {
  const busy = items.map(i => [Math.max(0, toMin(i.start) - (i.transport?.minutes ?? 0)), toMin(i.start) + i.durationMinutes] as [number, number]).sort((a, b) => a[0] - b[0])
  const free: [number, number][] = []
  let cursor = Math.max(DAY_START, from)
  for (const [a, b] of busy) { if (a > cursor) free.push([cursor, Math.min(a, DAY_END)]); cursor = Math.max(cursor, b) }
  if (cursor < DAY_END) free.push([cursor, DAY_END])
  return free.filter(([a, b]) => b - a > 0)
}

/** `freeFrom` is when the traveller's own free time starts: right after the day's plans, up to 21:00, reads as dinner. */
function activityFor(start: number, end: number, freeFrom: number): FreeActivity {
  if (start === freeFrom && start > DAY_START && start >= 17 * 60 && start <= 21 * 60) return 'dinner'
  if (start >= 21 * 60) return 'night'
  if (start >= 17 * 60) return 'dinner'
  if (end - start >= 6 * 60) return 'day'
  return 'meetup'
}

/** Is the classmate's city part of this trip on that date? Stops that day, or the trip's own city when the day has no stops. */
function cityOnDate(trip: TripData, date: string, city: string): boolean {
  const c = fold(city); if (c.length < 3) return false
  const stops = trip.itinerary.filter(i => i.date === date)
  if (stops.some(s => fold(s.name).includes(c))) return true
  return !stops.length && !!trip.customDestination && fold(trip.customDestination.city) === c
}

export function freeTogether(trip: TripData, windows: DiscoveryWindow[], now: Date, viewerUid: string, limit = 3): FreeSlot[] {
  const today = zoned(now, trip.timeZone)
  const others = windows.filter(w => w.uid !== viewerUid && w.active && Date.parse(w.endAt) > now.getTime())
  const slots = new Map<string, FreeSlot>()
  for (const date of datesBetween(trip.startDate, trip.endDate).filter(d => d >= today.date)) {
    const from = date === today.date ? Math.ceil(today.min / 30) * 30 : DAY_START
    // Plans already made from these slots do not hide them, so the card can show them as added.
    const free = freeIntervals(trip.itinerary.filter(i => i.date === date && !i.id.startsWith('together-')), from)
    for (const w of others) {
      if (!cityOnDate(trip, date, w.cityName)) continue
      const s = zoned(w.startAt, trip.timeZone), e = zoned(w.endAt, trip.timeZone)
      if (s.date > date || e.date < date) continue
      const ws = s.date < date ? 0 : s.min, we = e.date > date ? 24 * 60 : e.min
      for (const [a, b] of free) {
        const start = Math.max(a, ws), end = Math.min(b, we)
        if (end - start < MIN_MINUTES) continue
        const key = `${date}|${start}|${end}|${fold(w.cityName)}`
        const slot = slots.get(key) ?? { date, start: hhmm(start), end: hhmm(end), minutes: end - start, city: w.cityName, country: w.countryCode, names: [], activity: activityFor(start, end, a) }
        if (!slot.names.includes(w.displayName)) slot.names.push(w.displayName)
        slots.set(key, slot)
      }
    }
  }
  return [...slots.values()].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).slice(0, limit)
}

/** A plan item for the chosen slot, added to the trip as an unlocked stop. */
export function slotPlanItem(slot: FreeSlot, title: string, checkedAt: string): PlanItem {
  const duration = Math.min(slot.minutes, slot.activity === 'day' ? 8 * 60 : 3 * 60)
  return {
    id: `together-${slot.date}-${slot.start.replace(':', '')}`, placeId: null, name: title, date: slot.date, start: slot.start, durationMinutes: duration,
    latitude: null, longitude: null, locked: false, note: `With ${slot.names.join(', ')} · free together ${slot.start}–${slot.end}`,
    reason: 'Both groups are free in ' + slot.city, source: { name: 'CEMS classmates discovery', url: '', checkedAt, kind: 'cems' },
    transport: { mode: 'public', minutes: null, basis: '', checkedAt: '' },
  }
}

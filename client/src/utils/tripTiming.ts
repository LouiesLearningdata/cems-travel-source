export interface TimedTrip { id: number; start_date: string; end_date: string; status?: string }
export function localDate(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`
}
export function dateOffset(date: string, days: number): string {
  const value = new Date(date+'T12:00:00Z'); value.setUTCDate(value.getUTCDate()+days)
  return value.toISOString().slice(0,10)
}
export function travelDay(trip: TimedTrip, date: string): number {
  if (date < trip.start_date || date > trip.end_date) return 0
  return Math.round((Date.parse(date+'T12:00:00Z')-Date.parse(trip.start_date+'T12:00:00Z'))/86400000)+1
}
export function liveTrips<T extends TimedTrip>(trips: T[], date: string): T[] {
  return trips.filter(trip => !/cancelled|canceled|deleted|rejected/.test(trip.status || '') && travelDay(trip,date)>0).sort((a,b)=>a.start_date.localeCompare(b.start_date)||a.id-b.id)
}
export function tomorrowTrips<T extends TimedTrip>(trips: T[], date: string): T[] {
  return trips.filter(trip=>trip.start_date===dateOffset(date,1) && !/cancelled|canceled|deleted|rejected/.test(trip.status || '')).sort((a,b)=>a.id-b.id)
}

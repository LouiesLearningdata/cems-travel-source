import type { HourlyWeatherResult } from '../../../server/shared/hourlyWeather'
export type { HourlyWeatherResult } from '../../../server/shared/hourlyWeather'

const cache = new Map<string, { expires: number; pending: Promise<HourlyWeatherResult> }>()

/** One route point for one local date. Only public coordinates, the date and the trip time zone leave the browser. */
export function loadHourlyWeather(latitude: number, longitude: number, date: string, timeZone: string, refresh = false, signal?: AbortSignal): Promise<HourlyWeatherResult> {
  const params = new URLSearchParams({ lat: String(latitude), lon: String(longitude), date, hourly: '1', tz: timeZone })
  const key = params.toString(), hit = cache.get(key)
  if (!refresh && hit && hit.expires > Date.now()) return hit.pending
  const pending = (async () => {
    const response = await fetch('/api/route-weather?' + params, { signal: signal ?? AbortSignal.timeout(25000), cache: 'no-store' })
    if (!response.ok) throw new Error('逐小时天气暂不可用')
    const result = await response.json() as HourlyWeatherResult
    if (!Array.isArray(result.hours) || !['forecast', 'archived_forecast', 'unavailable'].includes(result.source)) throw new Error('逐小时天气暂不可用')
    return result
  })()
  cache.set(key, { expires: Date.now() + 15 * 60000, pending })
  pending.catch(() => { if (cache.get(key)?.pending === pending) cache.delete(key) })
  return pending
}

/** HH:MM in the trip time zone. */
export function localTime(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)
}

import { getHourlyWeather, getWeather } from '../../../server/src/tools/weather'

/** Public route POI coordinates only; never the traveler's current location or home address. */
export default async function routeWeather(request: Request): Promise<Response> {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  const send = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers })
  if (request.method !== 'GET') return send({ error: '仅支持 GET' }, 405)
  const params = new URL(request.url).searchParams
  const rawLat = params.get('lat'), rawLon = params.get('lon'), date = params.get('date') || ''
  const latitude = Number(rawLat), longitude = Number(rawLon)
  if (!rawLat?.trim() || !rawLon?.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || !/^20\d{2}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date + 'T00:00:00Z')) || new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date) return send({ error: '请提供有效的路线坐标与日期' }, 400)
  // Labels stay on the client: no preferences, private notes or user-provided URLs reach the provider.
  if (params.get('hourly') === '1') {
    const timeZone = params.get('tz') || ''
    try { new Intl.DateTimeFormat('en', { timeZone }).format() } catch { return send({ error: '请提供有效的时区' }, 400) }
    if (!timeZone) return send({ error: '请提供有效的时区' }, 400)
    return send(await getHourlyWeather(latitude, longitude, date, timeZone))
  }
  return send(await getWeather('路线地点', date, date, { latitude, longitude }))
}

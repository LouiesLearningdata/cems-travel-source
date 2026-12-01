/**
 * 地理编码代理（Netlify Function）。
 *
 * 为什么需要它：后端部署在腾讯云 CloudBase 云托管（上海），容器内无法访问
 * Google Places / Geocoding（fetch failed），导致线上坐标补全全部失败。
 * Netlify Functions 运行在境外节点，可正常访问 Google，因此把这条链路放在这里。
 *
 * 优先级与后端一致：Google Places Text Search (New) → Google Geocoding → OSM Nominatim。
 * 返回结构与后端 /api/geo/search 保持一致：{ items: [{ name, lat, lon, address, source }] }
 */

const GOOGLE_KEY = process.env.GOOGLE_MAPS_KEY || ''
const TIMEOUT_MS = 8000
const UA = 'WonderTravelAgent/1.0 (netlify function)'

const headers = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
}

function ok(items) {
  return { statusCode: 200, headers, body: JSON.stringify({ items }) }
}

async function placesText(q, limit) {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': GOOGLE_KEY,
      'X-Goog-FieldMask': 'places.displayName,places.location,places.formattedAddress',
    },
    body: JSON.stringify({
      textQuery: q,
      languageCode: 'en',
      maxResultCount: Math.min(Math.max(limit, 1), 20),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Places 返回 ${res.status}`)
  const data = await res.json()
  return (data.places ?? [])
    .map((p) => ({
      name: (p.displayName?.text || '').trim() || q,
      lat: Number(p.location?.latitude),
      lon: Number(p.location?.longitude),
      address: p.formattedAddress || '',
      source: 'google',
    }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))
}

async function geocoding(q, limit) {
  const url =
    `https://maps.googleapis.com/maps/api/geocode/json` +
    `?address=${encodeURIComponent(q)}&language=en&key=${GOOGLE_KEY}`
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Geocoding 返回 ${res.status}`)
  const data = await res.json()
  if (data.status === 'ZERO_RESULTS') return []
  if (data.status !== 'OK') throw new Error(`Geocoding status=${data.status ?? 'unknown'}`)
  return (data.results ?? [])
    .slice(0, limit)
    .map((r) => ({
      name: (r.address_components?.[0]?.long_name || r.formatted_address || q).split(',')[0].trim(),
      lat: Number(r.geometry?.location?.lat),
      lon: Number(r.geometry?.location?.lng),
      address: r.formatted_address || '',
      source: 'google',
    }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))
}

async function nominatim(q, limit) {
  const url =
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}` +
    `&format=jsonv2&limit=${limit}&accept-language=en,zh,en`
  const res = await fetch(url, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Nominatim 返回 ${res.status}`)
  const data = await res.json()
  return (data || [])
    .map((d) => ({
      name: String(d.name || d.display_name || '').split(',')[0].trim() || q,
      lat: Number(d.lat),
      lon: Number(d.lon),
      address: String(d.display_name || ''),
      source: 'nominatim',
    }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))
}

export async function handler(event) {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers }
  }
  const params = new URLSearchParams(event.rawQuery || '')
  const q = (params.get('q') || '').trim()
  const limit = Number(params.get('limit') || 5)
  if (!q) return ok([])

  let items = []
  if (GOOGLE_KEY) {
    try {
      items = await placesText(q, limit)
    } catch (error) {
      console.warn('[geo] Places 失败:', error.message)
    }
    if (!items.length) {
      try {
        items = await geocoding(q, limit)
      } catch (error) {
        console.warn('[geo] Geocoding 失败:', error.message)
      }
    }
  }
  if (!items.length) {
    try {
      items = await nominatim(q, limit)
    } catch (error) {
      console.warn('[geo] Nominatim 失败:', error.message)
      return ok([])
    }
  }
  return ok(items.slice(0, limit))
}

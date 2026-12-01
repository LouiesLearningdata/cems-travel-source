/**
 * 周边 POI 搜索代理（Netlify Function）。
 *
 * 存在原因与 `geo.mjs` 完全一致：后端部署在腾讯云 CloudBase 云托管（上海），容器内无法访问
 * Google Places（fetch failed），而 Netlify Functions 运行在境外节点可以。线上由这里承载，
 * 本地 `npm run dev` 由 Express 的 `server/src/routes/places.ts` 承载。
 *
 * ⚠️ 字段掩码、归一化规则、kind 映射必须与 `server/src/tools/places.ts` 保持一致：
 * 两端漂移会导致「本地能跑、线上缺字段」。改动时请同步两个文件。
 */

const GOOGLE_KEY = process.env.GOOGLE_MAPS_KEY || ''
const TIMEOUT_MS = 10_000

const headers = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'no-store',
}

const KIND_TYPES = {
  top_sights: ['tourist_attraction'],
  museum: ['museum', 'art_gallery'],
  food: ['restaurant', 'cafe', 'bakery'],
  nightlife: ['bar', 'night_club'],
  shopping: ['shopping_mall', 'department_store'],
  nature: ['park', 'beach'],
  transport: ['transit_station', 'train_station', 'airport'],
  hotel: ['lodging'],
  essential: ['pharmacy', 'supermarket', 'hospital'],
}
const KIND_DURATION_MIN = {
  top_sights: 90,
  museum: 120,
  food: 75,
  nightlife: 90,
  shopping: 90,
  nature: 60,
  transport: 30,
  hotel: 0,
  essential: 15,
}

const FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.primaryType',
  'places.location',
  'places.rating',
  'places.userRatingCount',
  'places.priceLevel',
  'places.formattedAddress',
  'places.currentOpeningHours.openNow',
  'places.googleMapsUri',
  'places.photos',
].join(',')

const DETAIL_FIELD_MASK = [
  'id',
  'displayName',
  'location',
  'formattedAddress',
  'currentOpeningHours',
  'regularOpeningHours',
  'websiteUri',
  'googleMapsUri',
  'internationalPhoneNumber',
].join(',')

const PRICE_LEVEL_MAP = {
  PRICE_LEVEL_FREE: 0,
  PRICE_LEVEL_INEXPENSIVE: 1,
  PRICE_LEVEL_MODERATE: 2,
  PRICE_LEVEL_EXPENSIVE: 3,
  PRICE_LEVEL_VERY_EXPENSIVE: 4,
}

/** 5 分钟进程内缓存：同一坐标反复切分类不用重复付费 */
const CACHE_TTL_MS = 5 * 60 * 1000
const cache = new Map()

function json(statusCode, body) {
  return { statusCode, headers, body: JSON.stringify(body) }
}

function normalizeKind(value) {
  return Object.prototype.hasOwnProperty.call(KIND_TYPES, String(value)) ? String(value) : 'top_sights'
}

function toPoi(p, kind) {
  const lat = Number(p?.location?.latitude)
  const lon = Number(p?.location?.longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  return {
    placeId: p.id || '',
    name: (p.displayName?.text || '').trim(),
    lat,
    lon,
    kind,
    address: p.formattedAddress || '',
    ...(Number.isFinite(Number(p.rating)) ? { rating: Number(p.rating) } : {}),
    ...(Number.isFinite(Number(p.userRatingCount)) ? { userRatingCount: Number(p.userRatingCount) } : {}),
    ...(p.priceLevel && PRICE_LEVEL_MAP[p.priceLevel] !== undefined
      ? { priceLevel: PRICE_LEVEL_MAP[p.priceLevel] }
      : {}),
    openNow: p.currentOpeningHours?.openNow ?? null,
    primaryType: p.primaryType || '',
    googleMapsUri: p.googleMapsUri || '',
    photoName: p.photos?.[0]?.name || '',
    photoMapsUri: p.photos?.[0]?.googleMapsUri || p.googleMapsUri || '',
    photoAttributions: (p.photos?.[0]?.authorAttributions || []).map(author => ({
      displayName: author.displayName || '',
      uri: author.uri || '',
    })),
    suggestDurationMin: KIND_DURATION_MIN[kind],
  }
}

async function searchNearby({ lat, lon, radius, kind, limit, openNow }) {
  const key = `${lat.toFixed(4)},${lon.toFixed(4)},${radius},${kind},${limit},${openNow ? 1 : 0}`
  const hit = cache.get(key)
  if (hit && hit.expireAt > Date.now()) return hit.value

  let result
  if (!GOOGLE_KEY) {
    result = { items: [], source: 'none', reason: 'not_configured' }
  } else {
    try {
      const res = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': GOOGLE_KEY,
          'X-Goog-FieldMask': FIELD_MASK,
        },
        body: JSON.stringify({
          includedTypes: KIND_TYPES[kind],
          maxResultCount: limit,
          languageCode: 'en',
          locationRestriction: {
            circle: { center: { latitude: lat, longitude: lon }, radius: radius },
          },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (!res.ok) throw new Error(`Places 返回 ${res.status}`)
      const data = await res.json()
      let items = (data.places ?? [])
        .map((p) => toPoi(p, kind))
        .filter((p) => Boolean(p))
      if (openNow) items = items.filter((p) => p.openNow === true)
      result = { items, source: 'google' }
    } catch (error) {
      console.error('[places] 周边搜索失败:', error.message)
      result = { items: [], source: 'none', reason: 'upstream_failed' }
    }
  }

  cache.set(key, { value: result, expireAt: Date.now() + CACHE_TTL_MS })
  return result
}

/**
 * 文本检索（带位置偏置）。
 * 注意 lat/lon 缺失时会得到 0，不能只判 Number.isFinite —— 否则偏置圆落在 (0,0) 几内亚湾。
 */
async function searchPlace({ text, lat, lon, biasRadius, limit }) {
  const query = String(text || '').trim()
  if (!query) return { items: [], source: 'none', reason: 'invalid_coordinate' }
  if (!GOOGLE_KEY) return { items: [], source: 'none', reason: 'not_configured' }
  const hasCenter =
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180 &&
    !(lat === 0 && lon === 0)
  try {
    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': GOOGLE_KEY,
        'X-Goog-FieldMask': FIELD_MASK,
      },
      body: JSON.stringify({
        textQuery: query,
        languageCode: 'en',
        maxResultCount: limit,
        ...(hasCenter
          ? { locationBias: { circle: { center: { latitude: lat, longitude: lon }, radius: biasRadius } } }
          : {}),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`Places 返回 ${res.status}`)
    const data = await res.json()
    const items = (data.places ?? []).map((p) => toPoi(p, 'top_sights')).filter((p) => Boolean(p))
    return { items, source: 'google' }
  } catch (error) {
    console.error('[places] 文本检索失败:', error.message)
    return { items: [], source: 'none', reason: 'upstream_failed' }
  }
}

async function getPlaceDetail(placeId) {
  if (!placeId) return { detail: null, reason: 'missing_place_id' }
  if (!GOOGLE_KEY) return { detail: null, reason: 'not_configured' }
  try {
    const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
      headers: { 'X-Goog-Api-Key': GOOGLE_KEY, 'X-Goog-FieldMask': DETAIL_FIELD_MASK },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`Places 返回 ${res.status}`)
    const d = await res.json()
    return {
      detail: {
        placeId,
        name: (d.displayName?.text || '').trim(),
        openingHoursText:
          d.currentOpeningHours?.weekdayDescriptions ?? d.regularOpeningHours?.weekdayDescriptions ?? [],
        websiteUri: d.websiteUri || '',
        phone: d.internationalPhoneNumber || '',
        googleMapsUri: d.googleMapsUri || '',
      },
    }
  } catch (error) {
    console.error('[places] 详情获取失败:', error.message)
    return { detail: null, reason: 'upstream_failed' }
  }
}

async function fetchPhoto(name, maxWidth) {
  if (!/^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/.test(name) || !GOOGLE_KEY) return null
  const url =
    `https://places.googleapis.com/v1/${name}/media` +
    `?maxWidthPx=${Math.min(Math.max(maxWidth, 64), 1600)}&key=${GOOGLE_KEY}`
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!res.ok) throw new Error(`Photo 返回 ${res.status}`)
    return {
      buffer: Buffer.from(await res.arrayBuffer()),
      contentType: res.headers.get('content-type') || 'image/jpeg',
    }
  } catch (error) {
    console.error('[places] 照片获取失败:', error.message)
    return null
  }
}

export async function handler(event) {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers }
  }
  const params = new URLSearchParams(event.rawQuery || '')
  const action = params.get('action') || 'nearby'

  try {
    if (action === 'details') {
      return json(200, await getPlaceDetail((params.get('placeId') || '').trim()))
    }
    if (action === 'photo') {
      const photo = await fetchPhoto((params.get('name') || '').trim(), Number(params.get('w')) || 400)
      if (!photo) return { statusCode: 404, headers, body: '' }
      return {
        statusCode: 200,
        headers: {
          ...headers,
          'Content-Type': photo.contentType,
          'Cache-Control': 'no-store',
        },
        // Netlify 要求 base64 + isBase64Encoded
        body: photo.buffer.toString('base64'),
        isBase64Encoded: true,
      }
    }
    if (action === 'search') {
      return json(
        200,
        await searchPlace({
          text: params.get('text') || '',
          lat: Number(params.get('lat')),
          lon: Number(params.get('lon')),
          biasRadius: Math.min(Math.max(Number(params.get('biasRadius')) || 20000, 500), 50000),
          limit: Math.min(Math.max(Number(params.get('limit')) || 5, 1), 10),
        })
      )
    }
    if (action === 'nearby') {
      const lat = Number(params.get('lat'))
      const lon = Number(params.get('lon'))
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return json(200, { items: [], source: 'none', reason: 'invalid_coordinate' })
      }
      return json(
        200,
        await searchNearby({
          lat,
          lon,
          radius: Math.min(Math.max(Number(params.get('radius')) || 1000, 100), 50000),
          kind: normalizeKind(params.get('kind')),
          limit: Math.min(Math.max(Number(params.get('limit')) || 20, 1), 20),
          openNow: params.get('openNow') === '1' || params.get('openNow') === 'true',
        })
      )
    }
    return json(404, { items: [], source: 'none', reason: 'unknown_action' })
  } catch (error) {
    console.error('[places] handler 异常:', error.message)
    return json(200, { items: [], source: 'none', reason: 'upstream_failed' })
  }
}

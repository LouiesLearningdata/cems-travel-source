/**
 * 行政区边界代理（Netlify Function）。
 *
 * 「地区板块」需要各国一级行政区（ADM1）的面数据，来源是 geoBoundaries（境外服务）。
 * 云托管容器访问不到境外网络，和 /api/geo/search 一样把这条链路放到 Netlify（境外节点）。
 *
 * 入参：`?iso=FRA`（ISO 3166-1 alpha-3）
 * 出参：FeatureCollection（属性只保留 shapeName / shapeISO，几何为简化版）
 */
const TIMEOUT_MS = 10000

const headers = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  // 边界数据基本不变化，缓存一天
  'Cache-Control': 'public, max-age=86400',
}

function fail(statusCode, message) {
  return { statusCode, headers, body: JSON.stringify({ error: message }) }
}

function strip(props) {
  return {
    shapeName: props?.shapeName ?? '',
    shapeISO: props?.shapeISO ?? '',
  }
}

export async function handler(event) {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers }

  const iso = ((new URLSearchParams(event.rawQuery || '').get('iso')) || '').trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(iso)) return fail(400, 'iso 参数非法')

  try {
    const metaRes = await fetch(`https://www.geoboundaries.org/api/current/gbOpen/${iso}/ADM1/`, {
      headers: { 'User-Agent': 'WonderTravel/1.0 (netlify function)' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!metaRes.ok) throw new Error(`geoBoundaries 元数据 ${metaRes.status}`)
    const meta = await metaRes.json()
    // 简化版几何足够画板块，体积远小于全量
    const url = meta.simplifiedGeometryGeoJSON || meta.gjDownloadURL
    if (!url) throw new Error('geoBoundaries 未返回下载地址')

    const geoRes = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!geoRes.ok) throw new Error(`geoBoundaries 几何 ${geoRes.status}`)
    const geo = await geoRes.json()
    const features = (Array.isArray(geo?.features) ? geo.features : [])
      .filter((f) => f?.geometry && Array.isArray(f.geometry.coordinates))
      .map((f) => ({ type: 'Feature', properties: strip(f.properties), geometry: f.geometry }))
    if (!features.length) throw new Error('geoBoundaries 无行政区数据')

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ type: 'FeatureCollection', features }),
    }
  } catch (error) {
    console.warn('[boundary] 拉取失败:', error.message)
    return fail(502, error.message)
  }
}

/**
 * 瑞士山区天气代理（Netlify Function）。
 *
 * 官方天气页（pizol.com、davos.ch 等）多在境外且部分站点会拒绝云托管容器的请求，
 * 因此和 /api/geo/search 一样把这条链路放到 Netlify（境外节点）。
 *
 * 入参：`?resort=pizol`（度假区 id，见 mountainWeatherPoints.mjs）
 * 出参：{ source: 'official' | 'open-meteo' | 'unavailable', officialUrl, days, note }
 *      —— 无论走哪条链路都返回官方页面链接，便于用户点开核对。
 */
import { getMountainWeather } from '../../src/server/mountainWeatherCore.mjs'

const headers = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  // 天气最多缓存 15 分钟，避免频繁打扰官网
  'Cache-Control': 'public, max-age=900',
}

export async function handler(event) {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers }

  const resort = (new URLSearchParams(event.rawQuery || '').get('resort') || '').trim()
  if (!resort) {
    return { statusCode: 400, headers, body: JSON.stringify({ error: '缺少 resort 参数' }) }
  }

  try {
    const data = await getMountainWeather(resort)
    if (data.error) {
      return { statusCode: 404, headers, body: JSON.stringify(data) }
    }
    return { statusCode: 200, headers, body: JSON.stringify(data) }
  } catch (error) {
    return {
      statusCode: 502,
      headers,
      body: JSON.stringify({ error: error?.message || '山区天气查询失败', source: 'unavailable' }),
    }
  }
}

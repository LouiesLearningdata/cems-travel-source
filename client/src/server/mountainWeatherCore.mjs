/**
 * 瑞士山区天气：官方优先、API 兜底。
 *
 * 链路（与既有 geo/places/boundary 一致：境外抓取放在 Netlify 节点，云托管容器访问不到）：
 *   1. 先抓知识库里登记的「官方天气页」，按站点解析器提取数值
 *   2. 官方页面是 JS 渲染 / 抓取失败 / 解析不到数值时，降级到 Open-Meteo
 *   3. 无论走哪条链路，都把官方页面链接返回，用户可点开核对
 *
 * 该文件同时被 netlify/functions/mountain-weather.mjs（线上）与 vite.config.ts（本地）引用。
 */
import { findMountainPoint } from './mountainWeatherPoints.mjs'

const FETCH_TIMEOUT_MS = 12_000
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36'

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'de,en;q=0.8' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: 'follow',
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.text()
}

const deMonths = {
  januar: 1, februar: 2, märz: 3, april: 4, mai: 5, juni: 6,
  juli: 7, august: 8, september: 9, oktober: 10, november: 11, dezember: 12,
}

/** "Fr, 16. Oktober 2026" -> 2026-10-16 */
function parseGermanDate(text) {
  const m = /(\d{1,2})\.\s*([A-Za-zäÄ]+)\.?\s*(\d{4})/.exec(text || '')
  if (!m) return null
  const month = deMonths[m[2].toLowerCase().replace(/ä/g, 'a')]
  if (!month) return null
  return `${m[3]}-${String(month).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`
}

/** 去掉 script/style 后取纯文本，供文本型解析器使用 */
function toText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
}

/** 缆车开放数：官方页面常见写法 "0 / 11 Anlagen geöffnet" */
function parseLiftsOpen(text) {
  const m = /(\d{1,3})\s*\/\s*(\d{1,3})\s*Anlagen\s*ge(?:ö|oe)ffnet/i.exec(text || '')
  if (!m) return null
  return { open: Number(m[1]), total: Number(m[2]) }
}

/**
 * Pizol 专属解析器：页面是服务端渲染，结构稳定
 * （Laufböden/Pizolhütte 2222m、Furt/Pardiel 1522m 两站，每站 8 天预报 + 逐 3 小时温度）
 */
function parsePizol(html) {
  const stations = []
  const re = /data-weather-location="([^"]+)"/g
  let m
  while ((m = re.exec(html)) !== null) {
    const name = m[1]
    // 站点标题与海拔写在 data-weather-location 之前的标题块里，向前回看
    const before = html.slice(Math.max(0, m.index - 3000), m.index)
    const altMatches = [...before.matchAll(/(\d{3,4})\s*m\s*ü\.\s*M\./g)]
    const altMatch = altMatches.length ? altMatches[altMatches.length - 1] : null
    // 只取到下一个站点块之前，避免把别的站点的日期也算进来
    const nextIdx = html.indexOf('data-weather-location=', m.index + 10)
    const part = html.slice(m.index, nextIdx > 0 ? nextIdx : m.index + 24000)
    // 每天是一个 accordion-item，逐块解析才不会把别的日期的逐小时温度串进来
    const days = []
    for (const chunk of part.split('accordion-item').slice(1)) {
      const h3 = /<h3>([^<]+)<\/h3>/.exec(chunk)
      const max = /<div class="temp-max">Max\.\s*(-?\d+)°C<\/div>/.exec(chunk)
      const min = /<div class="temp-min">Min\.\s*(-?\d+)°C<\/div>/.exec(chunk)
      if (!h3 || !max || !min) continue
      const hourly = []
      const hourRe = /<b>(\d{1,2})\s*Uhr<\/b>[\s\S]{0,900}?<div class="temp-h">(-?\d+)\s*°C<\/div>/g
      let hm
      let guard = 0
      while ((hm = hourRe.exec(chunk)) !== null && guard++ < 24) {
        hourly.push({ hour: Number(hm[1]), temp: Number(hm[2]) })
      }
      days.push({
        date: parseGermanDate(h3[1]),
        label: h3[1].trim(),
        tempMax: Number(max[1]),
        tempMin: Number(min[1]),
        hourly: hourly.slice(0, 6),
      })
    }
    if (days.length) {
      stations.push({
        name,
        altitudeM: altMatch ? Number(altMatch[1]) : null,
        days,
      })
    }
  }
  return stations.length ? stations : null
}

/**
 * Arosa / Lenzerheide 共用模板（arosalenzerheide.swiss）解析器。
 * 正文形如：Arosa Heute 16.10.2026 / Am Berg 7 10 °C min max / Im Tal 7 17 °C min max /
 *           Tagesverlauf 06:00 7 | 15 °C 0 mm ...
 */
function parseArosaFamily(html) {
  const text = toText(html)
  const days = []
  const re = /(\d{2})\.(\d{2})\.(\d{4})/g
  let m
  while ((m = re.exec(text)) !== null) {
    const seg = text.slice(m.index, m.index + 900)
    const berg = /Am Berg\s*(-?\d{1,2})\s*(-?\d{1,2})\s*°C/i.exec(seg)
    const tal = /Im Tal\s*(-?\d{1,2})\s*(-?\d{1,2})\s*°C/i.exec(seg)
    const zero = /Nullgradgrenze\s*(\d{3,4})\s*m/i.exec(seg)
    if (!berg && !tal) continue
    const hourly = []
    const hourRe = /(\d{2}:\d{2})\s*(-?\d{1,2})\s*\|\s*(-?\d{1,2})\s*°C/g
    let hm
    while ((hm = hourRe.exec(seg)) !== null) {
      hourly.push({ time: hm[1], tempMin: Number(hm[2]), tempMax: Number(hm[3]) })
    }
    days.push({
      date: `${m[3]}-${m[2]}-${m[1]}`,
      tempMax: berg ? Number(berg[2]) : Number(tal[2]),
      tempMin: berg ? Number(berg[1]) : Number(tal[1]),
      tempMaxValley: tal ? Number(tal[2]) : null,
      tempMinValley: tal ? Number(tal[1]) : null,
      zeroDegreeM: zero ? Number(zero[1]) : null,
      hourly: hourly.slice(0, 6),
    })
    if (days.length >= 5) break
  }
  if (!days.length) return null
  return [{
    name: 'Berg',
    altitudeM: null,
    days,
    lifts: parseLiftsOpen(text),
  }]
}

/**
 * 通用解析器：针对同样是服务端渲染、但结构各异的其他官方页面。
 * 只提取「最高/最低温 + 相邻日期」这类能稳定识别的组合，抓不到就返回 null 交给兜底。
 */
function parseGeneric(html) {
  const text = toText(html)
  const days = []
  const re = /(?:<h[1-6][^>]*>|<strong>|<b>)([^<>]{4,40}?\d{1,2}\.\s*\d{1,2}\.?[^<>]{0,20})(?:<\/h[1-6]>|<\/strong>|<\/b>)[\s\S]{0,600}?(?:Max\.?|max)[^-\d]{0,12}(-?\d{1,2})\s*°\s*C[\s\S]{0,240}?(?:Min\.?|min)[^-\d]{0,12}(-?\d{1,2})\s*°\s*C/gi
  let m
  while ((m = re.exec(text)) !== null) {
    const date = parseGermanDate(m[1])
    days.push({ date, label: m[1].trim(), tempMax: Number(m[2]), tempMin: Number(m[3]), hourly: [] })
  }
  if (days.length >= 2) return [{ name: null, altitudeM: null, days: days.slice(0, 7) }]

  // 退一步：只认识 "Max. X°C / Min. Y°C" 组合但拿不到日期
  const pairs = []
  const re2 = /(?:Max\.?|max)[^-\d]{0,12}(-?\d{1,2})\s*°\s*C[\s\S]{0,240}?(?:Min\.?|min)[^-\d]{0,12}(-?\d{1,2})\s*°\s*C/g
  let p
  while ((p = re2.exec(text)) !== null) {
    pairs.push({ date: null, tempMax: Number(p[1]), tempMin: Number(p[2]), hourly: [] })
  }
  return pairs.length >= 2 ? [{ name: null, altitudeM: null, days: pairs.slice(0, 7) }] : null
}

/** Open-Meteo 兜底：按度假区坐标查询，带海拔修正 */
async function fetchOpenMeteo(point) {
  if (point.lat == null || point.lon == null) throw new Error('缺少坐标')
  const params = new URLSearchParams({
    latitude: String(point.lat),
    longitude: String(point.lon),
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,weathercode',
    timezone: 'Europe/Zurich',
    forecast_days: '7',
  })
  if (point.altTopM) params.set('elevation', String(point.altTopM))
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`)
  const data = await res.json()
  const daily = data?.daily
  if (!daily?.time?.length) throw new Error('Open-Meteo 无数据')
  return daily.time.map((date, i) => ({
    date,
    tempMax: daily.temperature_2m_max?.[i] ?? null,
    tempMin: daily.temperature_2m_min?.[i] ?? null,
    precipitationMm: daily.precipitation_sum?.[i] ?? null,
    snowfallCm: daily.snowfall_sum?.[i] ?? null,
    weatherCode: daily.weathercode?.[i] ?? null,
  }))
}

/**
 * 查询某度假区的天气。
 * @param {string} resortId
 * @returns {Promise<object>} { source, officialUrl, liftsUrl, days, note, ... }
 */
export async function getMountainWeather(resortId) {
  const point = findMountainPoint(resortId)
  if (!point) return { error: `未登记的度假区：${resortId}`, source: 'unavailable' }

  const base = {
    resortId: point.id,
    nameZh: point.nameZh,
    officialUrl: point.weatherUrl,
    liftsUrl: point.liftsUrl,
    siteUrl: point.siteUrl,
  }

  // 1) 官方页面
  if (point.weatherUrl && point.weatherParseable) {
    try {
      const html = await fetchText(point.weatherUrl)
      let stations = null
      if (/pizol\.com/.test(point.weatherUrl)) stations = parsePizol(html)
      else if (/arosalenzerheide\.swiss/.test(point.weatherUrl)) stations = parseArosaFamily(html)
      else stations = parseGeneric(html)

      if (stations?.length && stations[0].days.length) {
        return {
          ...base,
          source: 'official',
          note: '数据来自该缆车公司官方天气页',
          stations,
          days: stations[0].days,
          lifts: stations[0].lifts || parseLiftsOpen(toText(html)),
        }
      }
      return {
        ...base,
        ...(await fallback(point, '官方页面已抓取但未解析出温度（页面结构可能调整）')),
      }
    } catch (error) {
      return {
        ...base,
        ...(await fallback(point, `官方页面抓取失败：${error.message}`)),
      }
    }
  }

  // 2) 官方页面为 JS 渲染，服务端取不到数值，直接兜底但仍给出官方链接
  const reason = point.weatherUrl
    ? '该官方天气页为前端渲染，服务端取不到数值，以下为气象数据兜底'
    : '该度假区暂无官方天气页，以下为气象数据兜底'
  return { ...base, ...(await fallback(point, reason)) }
}

async function fallback(point, reason) {
  try {
    const days = await fetchOpenMeteo(point)
    return { source: 'open-meteo', note: reason, days, altitudeM: point.altTopM }
  } catch (error) {
    return { source: 'unavailable', note: `${reason}；且兜底失败：${error.message}`, days: [] }
  }
}

export { MOUNTAIN_POINTS } from './mountainWeatherPoints.mjs'

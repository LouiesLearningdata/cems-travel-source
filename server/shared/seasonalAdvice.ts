/**
 * Travel knowledge base: region × month advice — when a place shines and when to avoid it.
 * Static, sourced entries. Recurring patterns are stated as patterns; specific closure dates are
 * stated only with the year they were published for. Re-check when `verifiedAt` is over a month old.
 */
import type { Bilingual } from './ticketApps.js'

export type SeasonalKind = 'best' | 'caution' | 'avoid'
export interface SeasonalAdvice {
  id: string
  region: Bilingual
  /** Matches destination or place names (English, local and Chinese). */
  match: RegExp
  months: number[]
  kind: SeasonalKind
  title: Bilingual
  detail: Bilingual
  /** What to do about it. */
  action: Bilingual
  sources: { title: string; url: string }[]
  verifiedAt: string
}

export const SEASONAL_ADVICE: SeasonalAdvice[] = [
  {
    id: 'iceland-winter-storms', region: { zh: '冰岛', en: 'Iceland' },
    match: /iceland|冰岛|reykjav|雷克雅未克|\bkef\b|keflav|vík|golden circle|黄金圈/i,
    months: [12, 1, 2], kind: 'caution',
    title: { zh: '冬季风暴多发，道路和航班容易受影响', en: 'Winter storms often close roads and disrupt flights' },
    detail: { zh: '12–2 月常有橙色或红色天气预警，曾出现机场到雷克雅未克的公路封闭、凯夫拉维克（KEF）整天停飞的情况。', en: 'December–February regularly bring orange or red weather warnings; the airport road has closed and Keflavík (KEF) flights have been cancelled for whole days.' },
    action: { zh: '每天看 vedur.is 天气和 safetravel.is 路况；返程航班前留一天缓冲；自驾避开预警日。', en: 'Check vedur.is and safetravel.is daily, keep a buffer day before your flight home, and do not drive on warning days.' },
    sources: [
      { title: 'Vegagerðin · Weather warnings', url: 'https://www.vegagerdin.is/en/weather-warnings-and-precautions' },
      { title: 'Safetravel.is', url: 'https://safetravel.is/' },
      { title: 'Iceland Monitor · Flight delays (Jan 2024)', url: 'https://icelandmonitor.mbl.is/news/news/2024/01/25/avalanche_danger_weather_warnings_and_flight_delays' },
    ],
    verifiedAt: '2026-11-21',
  },
  {
    id: 'swiss-lift-revision', region: { zh: '瑞士山区', en: 'Swiss mountains' },
    match: /rigi|titlis|pilatus|säntis|saentis|jungfrau|grindelwald|zermatt|matterhorn|engelberg|interlaken|lucerne|luzern|琉森|卢塞恩|少女峰|铁力士|皮拉图斯|瑞吉|采尔马特|格林德瓦|因特拉肯|swiss alps|瑞士.{0,4}(?:山|雪山|阿尔卑斯)/i,
    months: [11], kind: 'avoid',
    title: { zh: '11 月是缆车检修季，很多山上设施停运', en: 'November is lift-maintenance season — many mountain lifts are closed' },
    detail: { zh: '夏季和冬季雪季之间，瑞士很多缆车和登山铁路停运检修。例如 2026 年：瑞吉山部分线路 11 月工作日停运；铁力士旋转缆车停到 12 月 11 日（期间可乘 TITLIS Connect 上山）。', en: 'Between summer and the ski season many Swiss lifts and mountain railways close for maintenance. In 2026, for example, several Rigi lines close on November weekdays and the TITLIS Rotair is closed until 11 December (TITLIS Connect runs instead).' },
    action: { zh: '以山景为主的行程尽量避开 11 月；一定要去，就先查目标山的官方运营页，改去城市、湖景或温泉。', en: 'Avoid November for mountain-focused trips; if you must go, check each mountain’s operating page and lean on cities, lakes or spas.' },
    sources: [
      { title: 'Rigi · Operating information', url: 'https://www.rigi.ch/en/inform/operating-informations' },
      { title: 'TITLIS · Timetable lifts', url: 'https://www.titlis.ch/en/information/timetable-lifts' },
    ],
    verifiedAt: '2026-11-21',
  },
  {
    id: 'dolomites-shoulder', region: { zh: '多洛米蒂', en: 'Dolomites' },
    match: /dolomit|多洛米蒂|val gardena|gröden|groeden|seiser alm|alpe di siusi|ortisei|st\.? ulrich|brixen|bressanone|布雷萨诺内|cortina|seceda|alta badia/i,
    months: [4, 5, 11], kind: 'avoid',
    title: { zh: '雪季和夏季之间，大部分缆车停运', en: 'Most lifts close between the ski and summer seasons' },
    detail: { zh: 'Val Gardena / Seiser Alm 的雪季一般在 4 月初结束，夏季缆车 5 月中下旬才开（2026 年夏季为 5 月 22 日至 11 月 2 日），11 月到 12 月初也基本停运。', en: 'The Val Gardena / Seiser Alm ski season usually ends in early April and summer lifts open in mid-to-late May (22 May – 2 November in 2026); November to early December is largely closed too.' },
    action: { zh: '想坐缆车上高山步道，选 6–10 月或 12–3 月；4、5、11 月去之前逐条查缆车状态。', en: 'For lifts and high trails pick June–October or December–March; in April, May and November check each lift first.' },
    sources: [
      { title: 'Val Gardena · Lift opening times', url: 'https://www.valgardena.it/en/summer-holidays-dolomites/lifts/' },
      { title: 'Dolomiti Superski · Open lifts', url: 'https://www.dolomitisuperski.com/en/live-info' },
    ],
    verifiedAt: '2026-11-21',
  },
  {
    id: 'venice-acqua-alta', region: { zh: '威尼斯', en: 'Venice' },
    match: /venice|venezia|威尼斯|burano|murano/i,
    months: [10, 11, 12, 1], kind: 'caution',
    title: { zh: '秋冬高潮位（acqua alta）季节，11–12 月最常见', en: 'Acqua alta (high tide) season, most common in November–December' },
    detail: { zh: '秋冬季节天文潮高，加上季风，圣马可广场等低洼处可能被淹；满月、新月前后风险最高。MOSE 防洪闸只在高潮位较严重时升起。', en: 'High autumn and winter tides plus wind can flood low areas such as St Mark’s Square, especially around full and new moons; the MOSE barrier only rises for higher tides.' },
    action: { zh: '出发前看威尼斯市政府的潮位预报，带防水鞋，把低洼景点安排在潮位低的时段。', en: 'Check the City of Venice tide forecast, pack waterproof shoes and visit low-lying sights at low tide.' },
    sources: [
      { title: 'Comune di Venezia · High water', url: 'https://www.comune.venezia.it/en/node/17774' },
    ],
    verifiedAt: '2026-11-21',
  },
  {
    id: 'tromso-aurora', region: { zh: '挪威北部 / 特罗姆瑟', en: 'Northern Norway / Tromsø' },
    match: /troms|特罗姆瑟|lofoten|罗弗敦|narvik|\balta\b|北挪威|挪威北部|northern norway|abisko/i,
    months: [12, 1, 2], kind: 'best',
    title: { zh: '极光高峰季', en: 'Peak northern-lights season' },
    detail: { zh: '极光季大约从 9 月到次年 4 月初，12–2 月是高峰。11 月 27 日到 1 月 15 日是极夜，白天只有几小时蓝调天光，户外活动时间很短。', en: 'The aurora season runs roughly September to early April and peaks December–February. Polar night lasts from 27 November to 15 January, leaving only a few hours of blue twilight for outdoor plans.' },
    action: { zh: '多留几晚提高看到极光的机会；极夜期间把徒步、观鲸安排在中午前后。', en: 'Stay several nights to improve your odds; during polar night schedule hikes and whale trips around midday.' },
    sources: [
      { title: 'Visit Tromsø · Winter', url: 'https://www.visittromso.no/seasons/winter' },
      { title: 'Visit Norway · Polar night', url: 'https://www.visitnorway.com/places-to-go/northern-norway/polar-night' },
    ],
    verifiedAt: '2026-11-21',
  },
]

/** Months touched by a trip, from explicit months or a date range (YYYY-MM-DD). */
export function tripMonths(input: { months?: number[]; startDate?: string; endDate?: string }): number[] {
  if (input.months?.length) return [...new Set(input.months)]
  if (!input.startDate) return []
  const start = new Date(input.startDate + 'T00:00:00Z'), end = new Date((input.endDate || input.startDate) + 'T00:00:00Z')
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end < start) return []
  const months = new Set<number>()
  for (const day = new Date(start); day <= end && months.size < 12; day.setUTCMonth(day.getUTCMonth() + 1, 1)) months.add(day.getUTCMonth() + 1)
  months.add(end.getUTCMonth() + 1)
  return [...months]
}

/** Advice for the places and months of a trip; without months, every entry for the region (for planning). */
export function seasonalAdviceFor(places: string[], months: number[]): SeasonalAdvice[] {
  const text = places.join(' | ')
  return SEASONAL_ADVICE.filter(entry => entry.match.test(text) && (!months.length || entry.months.some(m => months.includes(m))))
}

export interface SeasonalBrief { region: string; months: number[]; kind: SeasonalKind; title: string; detail: string; action: string; sources: string[]; verifiedAt: string }
export function seasonalBriefs(advice: SeasonalAdvice[], lang: 'zh' | 'en' = 'zh'): SeasonalBrief[] {
  return advice.map(entry => ({
    region: entry.region[lang], months: entry.months, kind: entry.kind, title: entry.title[lang], detail: entry.detail[lang],
    action: entry.action[lang], sources: entry.sources.map(s => s.url), verifiedAt: entry.verifiedAt,
  }))
}

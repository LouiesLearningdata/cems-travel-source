/**
 * Punctuality knowledge: how reliable each operator or region is, and how much slack to plan.
 * Statistics come from operators, regulators or press reports quoting them; definitions differ
 * (SBB counts ≤3 min late as on time, DB ≤5:59 min), so levels are only a rough comparison.
 * Buffer minutes are CEMS planning rules derived from those figures, not operator promises.
 */
import { placeRegion, type Bilingual, type TicketCountry } from './ticketApps.js'

export type PunctualityLevel = 'high' | 'medium' | 'low'
export interface PunctualityEntry {
  id: string
  name: Bilingual
  mode: 'rail' | 'bus'
  /** Rail entries match by country; bus entries by region name. */
  country?: TicketCountry
  match?: RegExp
  level: PunctualityLevel
  stat: Bilingual
  /** Minimum transfer time for an ordinary change, in minutes. */
  transferMinutes: number
  /** Slack before something you cannot miss: a flight, the last train, a once-a-day bus, a tour start. */
  criticalMinutes: number
  advice: Bilingual
  sources: { title: string; url: string }[]
  verifiedAt: string
}

export const MODE_RULE: Bilingual = {
  zh: '能选的话，从准点角度优先坐火车，其次才是大巴：火车走专用轨道，不受堵车影响；大巴受路况、山口交通和天气影响更大。例外要看当地情况，例如德国长途火车本身就经常晚点，冰岛长途大巴班次少、受天气影响大。',
  en: 'When you can choose, trains beat buses for punctuality: rail runs on its own tracks, buses face traffic, mountain passes and weather. Local exceptions matter — German long-distance trains are often late, and Iceland’s long-distance buses are sparse and weather-bound.',
}

/** Extra minutes added to the arrival window before the first activity, by reliability. */
export const ARRIVAL_SLACK: Record<PunctualityLevel, number> = { high: 0, medium: 15, low: 30 }

export const PUNCTUALITY: PunctualityEntry[] = [
  {
    id: 'sbb', name: { zh: '瑞士 SBB', en: 'Swiss SBB' }, mode: 'rail', country: 'CH', level: 'high',
    stat: { zh: '2025 年 94.1% 的客运列车准点（晚点 3 分钟以内），创历史新高', en: '94.1% of passenger trains on time in 2025 (within 3 min), a record' },
    transferMinutes: 5, criticalMinutes: 30,
    advice: { zh: '时刻表上的换乘时间基本可以信，正常换乘不用额外预留', en: 'Timetabled connections are dependable; no extra transfer slack needed' },
    sources: [{ title: 'swissinfo · SBB record punctuality 2025', url: 'https://www.swissinfo.ch/eng/swiss-politics/swiss-federal-railways-reports-record-punctuality-in-2025/90842888' }],
    verifiedAt: '2026-11-21',
  },
  {
    id: 'oebb', name: { zh: '奥地利 ÖBB', en: 'Austrian ÖBB' }, mode: 'rail', country: 'AT', level: 'medium',
    stat: { zh: '2025 年整体准点率 94.1%，但长途列车只有 81.6%', en: '94.1% on time overall in 2025, but only 81.6% for long-distance trains' },
    transferMinutes: 10, criticalMinutes: 45,
    advice: { zh: '区域车很可靠；长途车（Railjet、Nightjet）换乘至少留 10 分钟', en: 'Regional trains are reliable; leave at least 10 minutes when changing from long-distance (Railjet, Nightjet)' },
    sources: [
      { title: 'ÖBB · Pünktlichkeit', url: 'https://www.oebb.at/de/rechtliches/puenktlichkeit' },
      { title: 'ÖBB · Zahlentabelle Bilanz 2025', url: 'https://presse.oebb.at/de/dam/jcr:232f71a7-56a4-436f-b6f9-41a31fc2c5e4/%C3%96BB_Zahlentabelle_Bilanz%202025.pdf' },
    ],
    verifiedAt: '2026-11-21',
  },
  {
    id: 'db', name: { zh: '德国 DB 长途', en: 'German DB long-distance' }, mode: 'rail', country: 'DE', level: 'low',
    stat: { zh: '2025 年长途列车准点率 60.1%，2026 年上半年 58.7%（晚点 6 分钟以内算准点）；只有 76% 晚点不超过 15 分钟；上半年约每 12 班就有 1 班全程或部分取消', en: 'Long-distance punctuality was 60.1% in 2025 and 58.7% in H1 2026 (under 6 min late); only 76% were under 15 min late, and about 1 in 12 was fully or partly cancelled in H1 2026' },
    transferMinutes: 20, criticalMinutes: 60,
    advice: { zh: 'ICE/IC 换乘至少留 20 分钟；赶飞机、赶末班车或固定开始时间的团，至少留 60 分钟，或者提前一班出发。预计到站晚点 20 分钟以上（国际车 60 分钟以上）时，Sparpreis 的指定车次限制会取消，可以改坐其他车次。', en: 'Leave at least 20 minutes for ICE/IC changes and 60+ minutes (or an earlier train) before flights, last trains or fixed tour starts. With an expected 20+ min delay at your destination (60+ min internationally), Sparpreis train binding is lifted and you may take another train.' },
    sources: [
      { title: 'DB · Zwischenbericht Januar–Juni 2026', url: 'https://www.deutschebahn.com/resource/blob/13987834/fccf1559001a4eb6d8ff02efed6ec030/Zwischenbericht-zum-Download-data.pdf' },
      { title: 'ORF · DB-Pünktlichkeit 2025', url: 'https://orf.at/stories/3416167/' },
      { title: 'DB · Zugbindung aufgehoben', url: 'https://www.bahn.de/faq/zugbindung-aufgehoben-bedeutung' },
    ],
    verifiedAt: '2026-11-21',
  },
  {
    id: 'renfe', name: { zh: '西班牙 Renfe 高铁 / 长途', en: 'Spanish Renfe high-speed / long-distance' }, mode: 'rail', country: 'ES', level: 'low',
    stat: { zh: '2025 年 6–8 月 AVE 和长途列车准点率 66.8%（Renfe 月报，转引自媒体）', en: 'AVE and long-distance punctuality was 66.8% in June–August 2025 (Renfe monthly figures, as reported)' },
    transferMinutes: 20, criticalMinutes: 60,
    advice: { zh: '高铁换乘留 20 分钟以上；转飞机前留足 60 分钟', en: 'Leave 20+ minutes for high-speed changes and a full 60 minutes before a flight' },
    sources: [{ title: 'Railway News · Renfe punctuality', url: 'https://railwaynews.net/renfes-october-punctuality-spains-rail-performance-insights.html' }],
    verifiedAt: '2026-11-21',
  },
  {
    id: 'sncf', name: { zh: '法国 SNCF', en: 'French SNCF' }, mode: 'rail', country: 'FR', level: 'medium',
    stat: { zh: '法国铁路监管机构 ART：2025 年国内高铁准点率比 2024 年下降近 1 个百分点，国际车有所改善；具体数字待核实', en: 'Regulator ART: domestic high-speed punctuality fell almost a point in 2025 versus 2024 while international trains improved; exact figure to verify' },
    transferMinutes: 15, criticalMinutes: 45,
    advice: { zh: 'TGV 换乘至少留 15 分钟；巴黎换站（例如里昂站到北站）要另算市内交通时间', en: 'Leave at least 15 minutes for TGV changes; switching Paris stations (e.g. Gare de Lyon to Gare du Nord) needs extra city-transit time' },
    sources: [{ title: 'ART · Bilan ferroviaire 2025 (premiers chiffres)', url: 'https://www.autorite-transports.fr/wp-content/uploads/2026/06/art-bilan-ferroviaire-france-premiers-chiffres-2025.pdf' }],
    verifiedAt: '2026-11-21',
  },
  {
    id: 'dolomites-bus', name: { zh: '多洛米蒂山区大巴', en: 'Dolomites mountain buses' }, mode: 'bus',
    match: /dolomit|多洛米蒂|val gardena|gröden|seiser alm|alpe di siusi|ortisei|selva|passo|sella|alta badia|cortina|braies|布拉耶斯/i, level: 'low',
    stat: { zh: '山口路段常因交通晚点 10–15 分钟；山谷之间多为每小时一班的季节性线路，夏季还因司机短缺减班', en: 'Pass roads often add 10–15 min of traffic delay; inter-valley lines are mostly seasonal and hourly, and summer runs were cut for staff shortages' },
    transferMinutes: 30, criticalMinutes: 60,
    advice: { zh: '大巴转大巴或转缆车至少留 30 分钟，提前确认末班车；能选火车的路段优先坐火车', en: 'Leave 30+ minutes between buses or onto lifts, confirm the last bus, and take the train where there is one' },
    sources: [
      { title: 'Südtirol Mobil · Changes to bus timetables', url: 'https://www.suedtirolmobil.info/en/news/details/changes-to-bus-timetables' },
      { title: 'Val Gardena · Bus schedule', url: 'https://www.valgardena.it/en/bus-schedule/' },
    ],
    verifiedAt: '2026-11-21',
  },
  {
    id: 'iceland-bus', name: { zh: '冰岛长途大巴', en: 'Iceland long-distance buses' }, mode: 'bus',
    match: /iceland|冰岛|reykjav|雷克雅未克|akureyri|阿克雷里|vík|westfjords|西峡湾|höfn/i, level: 'low',
    stat: { zh: '没查到准点率数据。真正的风险是班次少：不少长途线一天一班甚至更少，冬季减班，时刻表会因天气变化', en: 'No punctuality data found; the real risk is frequency — many long-distance routes run once a day or less, winter service is cut and timetables change with the weather' },
    transferMinutes: 30, criticalMinutes: 1440,
    advice: { zh: '错过一班可能要等一整天：关键行程（尤其是返程航班前）留一天缓冲；冬季每次出发前看 straeto.is 和路况', en: 'Missing a bus can cost a whole day: keep a buffer day before key plans, especially your flight home, and check straeto.is and road conditions before each winter departure' },
    sources: [
      { title: 'Strætó · Winter schedule for the countryside', url: 'https://www.straeto.is/en/user-information/news/winter-schedule-for-the-country-side' },
      { title: 'Vegagerðin · Public bus service', url: 'https://vegagerdin.is/en/the-transportation-system/public-transport/public-bus-service' },
    ],
    verifiedAt: '2026-11-21',
  },
]

/** Reliability entries for a leg, least reliable first. */
export function punctualityFor(leg: { mode: string; from: string; to: string }): PunctualityEntry[] {
  const rank: Record<PunctualityLevel, number> = { low: 0, medium: 1, high: 2 }
  let rows: PunctualityEntry[] = []
  if (leg.mode === 'train') {
    const countries = new Set([placeRegion(leg.from).country, placeRegion(leg.to).country])
    rows = PUNCTUALITY.filter(e => e.mode === 'rail' && e.country && countries.has(e.country))
  } else if (leg.mode === 'bus') {
    const text = leg.from + ' | ' + leg.to
    rows = PUNCTUALITY.filter(e => e.mode === 'bus' && e.match?.test(text))
  }
  return rows.sort((a, b) => rank[a.level] - rank[b.level])
}

/** Bus regions touched by a trip (for trips where local buses matter), least reliable first. */
export function busPunctualityFor(places: string[]): PunctualityEntry[] {
  const text = places.join(' | ')
  return PUNCTUALITY.filter(e => e.mode === 'bus' && e.match?.test(text))
}

/** Extra arrival slack for a leg, from its least reliable operator. */
export function arrivalSlack(leg: { mode: string; from: string; to: string }): number {
  const worst = punctualityFor(leg)[0]
  return worst ? ARRIVAL_SLACK[worst.level] : 0
}

export interface PunctualityBrief { name: string; mode: string; level: PunctualityLevel; stat: string; transferMinutes: number; criticalMinutes: number; advice: string; sources: string[] }
export function punctualityBriefs(rows: PunctualityEntry[], lang: 'zh' | 'en' = 'zh'): PunctualityBrief[] {
  return rows.map(e => ({ name: e.name[lang], mode: e.mode, level: e.level, stat: e.stat[lang], transferMinutes: e.transferMinutes, criticalMinutes: e.criticalMinutes, advice: e.advice[lang], sources: e.sources.map(s => s.url) }))
}

// 旅行知识库（世界地图）静态数据模型与工具。不依赖 store。

export const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]

export const MONTH_LABELS = [
  '1月', '2月', '3月', '4月', '5月', '6月',
  '7月', '8月', '9月', '10月', '11月', '12月',
]

/** 目的地「最佳月份」文本（如 "5-9月"、"全年"、"3-5月、9-11月"）是否覆盖某个月 */
export function isMonthCovered(text: string | null | undefined, month: number): boolean {
  if (!text) return true
  const t = text.trim()
  if (t === '' || t === '全年' || t === '全季') return true
  const tokens = t.split(/[、，,;；/]/).map((x) => x.trim())
  for (const tok of tokens) {
    if (!tok) continue
    // 5-9月 / 9月-11月 / 10-次年4月
    const m = tok.match(/^(\d{1,2})\s*[-–—至]?\s*(?:次年)?(\d{1,2})?\s*月$/)
    if (m) {
      const lo = Number(m[1])
      const hi = m[2] ? Number(m[2]) : lo
      if (lo <= hi) {
        if (month >= lo && month <= hi) return true
      } else {
        // 跨年区间（如 10-次年4月）
        if (month >= lo || month <= hi) return true
      }
      continue
    }
    if (tok === `${month}月` || tok.includes(`${month}月`)) return true
  }
  return false
}

export const CATEGORY_COLORS: Record<string, string> = {
  城市: '#FF6B6B',
  自然: '#4CB08A',
  古迹: '#C08A3E',
  小镇: '#8E7CC3',
  岛屿: '#2AB7CA',
  海岛: '#2AB7CA',
  海岸: '#4FA8D8',
  街区: '#E8739E',
  地标: '#F58A42',
  路线: '#9A7B6A',
  博物馆: '#6C79C9',
  地区: '#B0967F',
  文化: '#D96C52',
  艺术: '#E05AA5',
  影视: '#8E61C4',
  体验: '#6CB86A',
  历史: '#7C6CC4',
  体育: '#2FA49A',
}
export const CATEGORY_FALLBACK = '#9BA3AF'

export function colorForCategory(category: string): string {
  return CATEGORY_COLORS[category] || CATEGORY_FALLBACK
}

const CONTINENT_COLORS: Record<string, string> = {
  欧洲: '#FF6B6B',
  亚洲: '#F2A93B',
  北美洲: '#4FA8D8',
  南美洲: '#6CB86A',
  非洲: '#E88C4A',
  大洋洲: '#5ABFA8',
}
export function colorForContinent(c: string): string {
  return CONTINENT_COLORS[c] || '#8E8EA0'
}
export const CONTINENT_EMOJI: Record<string, string> = {
  欧洲: '🏰', 亚洲: '🏯', 北美洲: '🗽', 南美洲: '🗿', 非洲: '🦁', 大洋洲: '🦘',
}

export interface DataInfo {
  placeCount: number
  countryCount: number
  festivalCount: number
  loadedAt: string
}

/** 加载 /data/travel 下的静态 JSON（生产环境打包后同样由静态托管提供） */
export async function loadJSON<T>(name: string): Promise<T> {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '')
  const res = await fetch(`${base}/data/travel/${name}.json`, { cache: 'no-cache' })
  if (!res.ok) throw new Error(`数据加载失败(${res.status})：${name}.json`)
  return res.json() as Promise<T>
}

export interface TravelPlace {
  id: string
  continent: string
  country: string
  countryEn: string
  city: string
  name: string
  category: string
  intro: string
  tags: string[]
  best: string
  stay: string
  festivalCount: number
  topFest: string[]
  avoidPeriod: string
  avoidLevel: string
  avoidReason: string
  better: string
  lat: number | null
  lon: number | null
  /** 坐标为近似值（回退到国家中心） */
  approx?: boolean
}

export interface TravelFestival {
  id: string
  continent: string
  country: string
  countryEn: string
  city: string
  national: boolean
  name: string
  type: string
  month: string
  timeText: string
  intro: string
  tags: string[]
  heat: number
  months: number[]
  lat: number | null
  lon: number | null
}

export interface CountryWarning {
  scope: string
  period: string
  level: string
  reason: string
  better: string
}

export interface TravelCountry {
  id: string
  continent: string
  name: string
  nameEn: string
  placeCount: number
  festivalCount: number
  cityCount: number
  cities: string[]
  topTags: string[]
  topFestivals: { name: string; heat: number; month: string; where: string }[]
  bestSeason: string
  highlights: string
  avoidNotes: string
  note: string
  warnings: CountryWarning[]
  lat: number | null
  lon: number | null
}

/**
 * Douglas-Peucker 抽稀（迭代实现，避免长海岸线递归爆栈）。
 * @param pts 经纬度点序列
 * @param eps 容差（单位：度）
 */
function dpSimplify(pts: [number, number][], eps: number): [number, number][] {
  const n = pts.length
  if (n < 3) return pts.slice()
  const keep = new Uint8Array(n)
  keep[0] = 1
  keep[n - 1] = 1
  const stack: number[][] = [[0, n - 1]]
  const eps2 = eps * eps
  while (stack.length) {
    const seg = stack.pop()!
    const lo = seg[0]
    const hi = seg[1]
    if (hi - lo < 2) continue
    const ax = pts[lo][0]
    const ay = pts[lo][1]
    const dx = pts[hi][0] - ax
    const dy = pts[hi][1] - ay
    const len2 = dx * dx + dy * dy
    let maxD = -1
    let idx = -1
    for (let i = lo + 1; i < hi; i++) {
      const px = pts[i][0] - ax
      const py = pts[i][1] - ay
      let d2: number
      if (len2 === 0) {
        d2 = px * px + py * py
      } else {
        let t = (px * dx + py * dy) / len2
        if (t < 0) t = 0
        else if (t > 1) t = 1
        const ex = px - t * dx
        const ey = py - t * dy
        d2 = ex * ex + ey * ey
      }
      if (d2 > maxD) {
        maxD = d2
        idx = i
      }
    }
    if (maxD > eps2 && idx > 0) {
      keep[idx] = 1
      stack.push([lo, idx], [idx, hi])
    }
  }
  const out: [number, number][] = []
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i])
  return out
}

/**
 * 简化世界地图 GeoJSON：坐标按精度取整 + Douglas-Peucker 抽稀。
 *
 * 原始 world.json 约 1MB / 2.6 万个坐标点，ECharts 每次平移缩放、鼠标悬停
 * 都要整层重绘全部国家路径，是地图卡顿的主因之一。抽稀后点数与体积可减少
 * 一半以上，在 20 倍缩放内视觉无差别。
 *
 * @param precision 经纬度保留小数位（3 ≈ 110m）
 * @param epsilon   抽稀容差（度）
 */
export function simplifyGeoJson(geo: any, precision = 3, epsilon = 0.05): any {
  if (!geo || !Array.isArray(geo.features)) return geo
  const pow = 10 ** precision
  const round = (n: number) => Math.round(n * pow) / pow

  function simplifyRing(ring: any): number[][] | null {
    if (!Array.isArray(ring) || ring.length < 4) return null
    const pts: [number, number][] = []
    for (const p of ring) {
      if (!Array.isArray(p) || p.length < 2) continue
      const x = round(p[0])
      const y = round(p[1])
      const last = pts[pts.length - 1]
      if (!last || last[0] !== x || last[1] !== y) pts.push([x, y])
    }
    if (pts.length < 4) return null
    const kept = dpSimplify(pts, epsilon)
    if (kept.length < 4) return null
    // 保证环闭合
    const first = kept[0]
    const last = kept[kept.length - 1]
    if (first[0] !== last[0] || first[1] !== last[1]) kept.push([first[0], first[1]])
    return kept as number[][]
  }

  function simplifyPoly(poly: any): number[][][] | null {
    if (!Array.isArray(poly)) return null
    const rings: number[][][] = []
    for (const ring of poly) {
      const r = simplifyRing(ring)
      if (r) rings.push(r)
    }
    return rings.length ? rings : null
  }

  for (const f of geo.features) {
    const geom = f?.geometry
    if (!geom || !Array.isArray(geom.coordinates)) continue
    if (geom.type === 'Polygon') {
      const poly = simplifyPoly(geom.coordinates)
      if (poly) geom.coordinates = poly
    } else if (geom.type === 'MultiPolygon') {
      const polys: number[][][][] = []
      for (const poly of geom.coordinates) {
        const p = simplifyPoly(poly)
        if (p) polys.push(p)
      }
      if (polys.length) geom.coordinates = polys
    }
  }
  return geo
}

export interface CountryBubble {
  name: string
  nameEn: string
  continent: string
  lat: number
  lon: number
  count: number
  cityCount: number
}

export interface CitySpot {
  country: string
  countryEn: string
  continent: string
  city: string
  lat: number
  lon: number
  count: number
  categories: string[]
}

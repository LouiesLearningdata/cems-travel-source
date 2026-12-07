// 旅行知识库（世界地图）静态数据模型与工具。不依赖 store。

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

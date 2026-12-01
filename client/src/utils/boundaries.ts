/**
 * 地图「地区板块」数据工具：国家边界 + 一级行政区边界。
 *
 * 底图是 Google Map Tiles（栅格瓦片，没有矢量边界），所以要叠加板块必须自带几何数据：
 *   · 世界层级 → `world.json`（Natural Earth 国家面，随站点一起静态托管，离线可用）
 *   · 国家层级 → geoBoundaries 的 ADM1（一级行政区，如法国大区 / 日本都道府县）
 *
 * geoBoundaries 是境外服务，云托管容器访问不到，因此统一走同源 `/api/geo/boundary`：
 * 本地开发由 vite proxy 直连，线上由 Netlify Function 代理（境外节点）。
 * 拉取失败时返回 null，由地图组件降级成原来的点位渲染。
 */
import { loadJSON, simplifyGeoJson } from '@/utils/worldTravel'

/** 统一规范化：大小写、标点、空格都去掉，用于容错匹配国家名 */
export function normName(s: string): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9一-龥]/g, '')
}

/* ---------------- 世界国家边界 ---------------- */

let worldGeo: any = null
let worldGeoPromise: Promise<any> | null = null

/**
 * 世界国家面（已抽稀）。
 *
 * 原始 world.json 约 1MB / 2.6 万点，直接交给 Leaflet 会在每次缩放重绘时明显掉帧；
 * 抽稀后约一半体积，世界视野下肉眼无差别。
 */
export function loadWorldGeo(): Promise<any> {
  if (worldGeo) return Promise.resolve(worldGeo)
  if (worldGeoPromise) return worldGeoPromise
  worldGeoPromise = loadJSON<any>('world')
    .then((geo) => {
      const simplified = simplifyGeoJson(geo, 3, 0.05)
      // 这份数据只有 properties/geometry、没有 type 字段，而 Leaflet 的 GeoJSON 解析要求
      // type === 'Feature'（否则按「裸 geometry」处理，取不到坐标直接抛 Invalid GeoJSON）
      for (const f of simplified?.features ?? []) {
        if (!f.type) f.type = 'Feature'
        if (!f.properties) f.properties = {}
      }
      worldGeo = simplified
      return worldGeo
    })
    .catch((error) => {
      console.warn('[boundaries] 世界边界加载失败:', (error as Error).message)
      worldGeoPromise = null
      return null
    })
  return worldGeoPromise
}

/* ---------------- 国家 → ISO3（行政区数据需要） ---------------- */

interface IsoTable {
  en: Record<string, string>
  zh: Record<string, string>
}

let isoTable: IsoTable | null = null
let isoPromise: Promise<IsoTable> | null = null

function loadIsoTable(): Promise<IsoTable> {
  if (isoTable) return Promise.resolve(isoTable)
  if (isoPromise) return isoPromise
  isoPromise = loadJSON<IsoTable>('country_iso')
    .then((t) => {
      isoTable = t && (t.en || t.zh) ? t : { en: {}, zh: {} }
      return isoTable
    })
    .catch((error) => {
      console.warn('[boundaries] ISO 表加载失败:', (error as Error).message)
      isoPromise = null
      return { en: {}, zh: {} }
    })
  return isoPromise
}

/** 中文名 / 英文名 → ISO 3166-1 alpha-3（查不到返回 null） */
export async function isoForCountry(zhName: string, enName = ''): Promise<string | null> {
  const t = await loadIsoTable()
  if (zhName && t.zh[zhName]) return t.zh[zhName]
  const en = normName(enName)
  if (en && t.en[en]) return t.en[en]
  return null
}

/* ---------------- 一级行政区边界 ---------------- */

export interface RegionFeature {
  type: 'Feature'
  properties: { shapeName?: string; shapeISO?: string; [k: string]: unknown }
  geometry: any
}

/** ISO3 → 已加载的行政区集合（含失败：值为 null，避免反复重试） */
const adm1Cache = new Map<string, any | null>()

function boundaryUrl(iso: string): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '')
  return `${base}/api/geo/boundary?iso=${encodeURIComponent(iso)}`
}

/**
 * 取某国的一级行政区面（ADM1）。
 *
 * @param iso ISO 3166-1 alpha-3，如 `FRA`
 * @returns FeatureCollection；不可用（无 ISO / 网络失败 / 该国无数据）时返回 null
 */
export async function loadAdmin1(iso: string): Promise<any | null> {
  const code = String(iso ?? '').toUpperCase()
  if (!/^[A-Z]{3}$/.test(code)) return null
  if (adm1Cache.has(code)) return adm1Cache.get(code) ?? null

  try {
    const res = await fetch(boundaryUrl(code))
    if (!res.ok) throw new Error(`boundary ${res.status}`)
    const data = await res.json()
    const features = Array.isArray(data?.features) ? data.features : []
    if (!features.length) throw new Error('geoBoundaries 无行政区数据')
    const geo = simplifyGeoJson({ type: 'FeatureCollection', features }, 3, 0.02)
    adm1Cache.set(code, geo)
    return geo
  } catch (error) {
    console.warn(`[boundaries] ${code} 行政区边界加载失败:`, (error as Error).message)
    adm1Cache.set(code, null)
    return null
  }
}

/* ---------------- 几何判断 ---------------- */

/** 射线法：点是否落在环内（环可不闭合） */
function ringContains(ring: number[][], x: number, y: number): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]
    const b = ring[j]
    if (!a || !b || a.length < 2 || b.length < 2) continue
    const xi = a[0]
    const yi = a[1]
    const xj = b[0]
    const yj = b[1]
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-12) + xi
    if (intersect) inside = !inside
  }
  return inside
}

/** 点是否落在某个行政区面内（Polygon：首个环为外环，其余为洞） */
export function pointInFeature(lat: number, lon: number, feature: RegionFeature): boolean {
  const geom = feature?.geometry
  if (!geom || !Array.isArray(geom.coordinates)) return false
  const x = Number(lon)
  const y = Number(lat)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false

  const polys: number[][][][] =
    geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : []
  for (const poly of polys) {
    if (!Array.isArray(poly)) continue
    let inside = false
    for (let i = 0; i < poly.length; i++) {
      const ring = poly[i]
      if (!Array.isArray(ring) || ring.length < 3) continue
      if (!ringContains(ring as number[][], x, y)) continue
      // 外环命中 → 进入；落在洞里 → 排除
      if (i === 0) inside = true
      else {
        inside = false
        break
      }
    }
    if (inside) return true
  }
  return false
}

/** 行政区的显示名（geoBoundaries 的 shapeName，缺失时退回 shapeISO） */
export function regionName(feature: RegionFeature): string {
  const p = feature?.properties ?? {}
  return String(p.shapeName || p.shapeISO || '').trim() || '该地区'
}

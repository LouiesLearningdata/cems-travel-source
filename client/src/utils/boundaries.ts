/**
 * 地图「地区板块」数据工具：世界国家边界。
 *
 * 底图是 Google Map Tiles（栅格瓦片，没有矢量边界），所以要叠加板块必须自带几何数据：
 *   · 世界层级 → `world.json`（Natural Earth 国家面，随站点一起静态托管，离线可用）
 *
 * 拉取失败时返回 null，由地图组件降级成原来的点位渲染。
 */
import { loadJSON, simplifyGeoJson } from '@/utils/worldTravel'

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

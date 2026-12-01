/**
 * POI → 行程条目的统一转换。
 *
 * 「行前 AI 推荐的地点」和「行中实时搜到的 POI」形态不同，但落到 `travel_itinerary` 时
 * 必须写成同一种 `detail` 形状，否则 `TripMapView` 的坐标读取、`backfillItineraryCoords`
 * 的补全判定都会因为字段不一致而漂移。所有写库入口都走这里。
 */

import type { ItineraryCategory } from '@/stores/group'
import { kindMeta, type NearbyPoi } from '@/utils/places'

export interface ItineraryDraft {
  category: ItineraryCategory
  content: string
  detail: Record<string, unknown>
}

/** 行程条目的展示名：优先用地点名，兜底到 Google 分类语义 */
export function poiLabel(poi: Pick<NearbyPoi, 'name' | 'primaryType' | 'kind'>): string {
  const name = (poi.name || '').trim()
  if (name) return name
  return `${kindMeta(poi.kind).label}（未命名）`
}

export function poiToItem(poi: NearbyPoi): ItineraryDraft {
  const meta = kindMeta(poi.kind)
  return {
    category: meta.category,
    content: poiLabel(poi),
    detail: {
      // 地图打点依赖 lat/lon（对齐 group.store 的 backfillItineraryCoords 判定条件）
      lat: poi.lat,
      lon: poi.lon,
      place_name: poiLabel(poi),
      address: poi.address || '',
      description: '',
      visit_duration: poi.suggestDurationMin ? formatDuration(poi.suggestDurationMin) : '',
      image_url: poi.photoName ? `/api/places?action=photo&name=${encodeURIComponent(poi.photoName)}&w=400` : null,
      // POI 富信息：评分/营业时间用于卡片展示，placeId 便于后续回 Wikimedia 之外的详情源
      placeId: poi.placeId || '',
      rating: poi.rating ?? null,
      userRatingCount: poi.userRatingCount ?? null,
      priceLevel: poi.priceLevel ?? null,
      map_url: poi.googleMapsUri || '',
      // 来源标记：与行前 AI 推荐区分（两者 source 列同为 'ai'）
      source_subtype: 'nearby',
    },
  }
}

/** 把分钟数写成和 AI 生成条目一致的「约1小时30分」文案 */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `约${minutes}分钟`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `约${h}小时${m}分` : `约${h}小时`
}

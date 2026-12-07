/**
 * 周边 POI 排序。
 *
 * 刻意**不调用 LLM**（见 docs/archive/SPEC-InTripMode.md §5.3）：这是「边走边决定去哪」的场景，
 * 不能让用户对着加载动画等几秒；而且历史上 /api/itinerary/ask-style 有过「LLM 失败时
 * 静默返回兜底文案」的故障，推荐逻辑放在关键路径上会重蹈覆辙。
 * 排序纯本地计算，理由文案也由命中的因子拼装。
 */

import type { LatLon } from '@/utils/geoLocation'
import { distanceMeters } from '@/utils/geoLocation'
import type { NearbyPoi } from '@/utils/places'

export interface ScoredPoi extends NearbyPoi {
  score: number
  distanceMeters: number
  /** 已在本次行程的某天里（用于打「已在计划」标记） */
  inPlan?: { date: string; itemId: number } | null
  reasonText: string
}

const WEIGHT = {
  openNow: 30,
  notInPlan: 20,
  detour: 25,
  rating: 20,
  reviews: 10,
  distance: 15,
} as const

/** 「实际 → 下一站」连线到候选 POI 的垂直距离：越小越顺路 */
function detourMeters(from: LatLon, to: LatLon | null, poi: LatLon): number {
  if (!to) return distanceMeters(from, poi)
  const aLat = from.lat
  const aLon = from.lon
  const bLat = to.lat
  const bLon = to.lon
  const dx = bLon - aLon
  const dy = bLat - aLat
  const lenSq = dx * dx + dy * dy
  if (lenSq === 0) return distanceMeters(from, poi)
  // 乘以纬度余弦把经差换算成近似米制份额，避免高纬度处经度被高估
  const cosLat = Math.cos((poi.lat * Math.PI) / 180)
  const t = ((poi.lon - aLon) * cosLat * dx + (poi.lat - aLat) * dy) / lenSq
  return distanceMeters(from, poi) * (1 - Math.min(Math.max(t, 0), 1))
}

export function rankPois(
  pois: NearbyPoi[],
  opts: {
    here: LatLon
    /** 当前计划的下一站（没有则只按距离） */
    nextStop?: LatLon | null
    /** 本次行程里已存在的地点：name → { date, itemId } */
    planned?: Map<string, { date: string; itemId: number }>
  }
): ScoredPoi[] {
  const planned = opts.planned ?? new Map()
  return pois
    .map((poi) => {
      const distance = distanceMeters(opts.here, poi)
      const segments: string[] = []
      let score = 0

      if (poi.openNow === true) {
        score += WEIGHT.openNow
        segments.push('营业中')
      }

      const inPlan = planned.get(poi.name.trim().toLowerCase()) ?? null
      if (!inPlan) {
        score += WEIGHT.notInPlan
        segments.push('未列入行程')
      }

      const detour = detourMeters(opts.here, opts.nextStop ?? null, poi)
      score += WEIGHT.detour * Math.max(0, 1 - detour / 3000)
      if (opts.nextStop && detour < distance * 0.4) segments.push('顺路')

      if (poi.rating) {
        score += WEIGHT.rating * Math.min(Math.max((poi.rating - 4) / 1, 0), 1)
        if (poi.rating >= 4.5) segments.push('高分')
      }
      if (poi.userRatingCount) {
        score += WEIGHT.reviews * Math.min(Math.log10(poi.userRatingCount) / 4, 1)
      }
      score -= WEIGHT.distance * Math.min(distance / 5000, 1)

      return {
        ...poi,
        score: Math.round(score * 10) / 10,
        distanceMeters: Math.round(distance),
        inPlan,
        reasonText: segments.slice(0, 3).join(' · '),
      }
    })
    .sort((a, b) => b.score - a.score)
}

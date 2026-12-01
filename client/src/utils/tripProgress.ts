/**
 * 旅行中的「到哪一站了 / 下一站怎么走」只读辅助。
 *
 * 所有状态都取自 `travel_itinerary.detail` JSONB（Phase 1 定的零迁移约束）：
 *   - `visit_status`: 'pending' | 'visited' | 'skipped'
 *   - `visited_at`: ISO 时间
 *   - `transport_to_next`: 到下一站的路线（写在**离开的那一项**上，与 TripMapView 的既有语义一致）
 *   - `approach`: 当天第一站的「怎么过去」——没有上一站可写时挂在目标自己身上
 *
 * 读的一侧全部收敛在这里，避免 UI 各处各写一份 `detail.xxx` 的字符串散落。
 */

import type { TravelItineraryItem } from '@/stores/group'

export type VisitStatus = 'pending' | 'visited' | 'skipped'

export interface TripLeg {
  mode: 'walk' | 'transit' | 'car'
  modeLabel: string
  durationSeconds: number
  distanceMeters: number
  costText: string
  summary: string
  lines: string[]
  /** 几何用于地图重绘，可能是直线估算（source='estimate'） */
  geometry: [number, number][] | null
  source: 'google' | 'estimate'
  /** 目标名：应对回头房用（当前行的下一站可能不是最终目标） */
  toName?: string
}

export interface DayProgress {
  done: number
  total: number
  /** 第一件还没去的事（今天接下来要做的那一站） */
  nextItem: TravelItineraryItem | null
  nextIndex: number
  /** 已去过/跳过的最后一项——它是「出发地」，leg 写在它身上 */
  prevItem: TravelItineraryItem | null
}

const MODE_LABEL: Record<TripLeg['mode'], string> = {
  walk: '步行',
  transit: '公共交通',
  car: '打车/驾车',
}

function detailOf(item: TravelItineraryItem | null | undefined): Record<string, unknown> {
  return ((item?.detail ?? {}) as Record<string, unknown>) ?? {}
}

export function visitStatus(item: TravelItineraryItem): VisitStatus {
  const raw = detailOf(item).visit_status
  return raw === 'visited' || raw === 'skipped' ? raw : 'pending'
}

export function isDone(item: TravelItineraryItem): boolean {
  return visitStatus(item) !== 'pending'
}

/** 计算今天的完成度与「下一站 / 上一站」 */
export function dayProgress(items: TravelItineraryItem[]): DayProgress {
  const list = items.slice()
  const nextIndex = list.findIndex((i) => visitStatus(i) === 'pending')
  const prev = nextIndex > 0 ? list[nextIndex - 1] : null
  return {
    done: list.filter(isDone).length,
    total: list.length,
    nextItem: nextIndex >= 0 ? list[nextIndex] : null,
    nextIndex,
    prevItem: prev ?? (list.length && isDone(list[0]) ? list[0] : null),
  }
}

function toLeg(raw: Record<string, unknown>): TripLeg | null {
  if (!raw || typeof raw !== 'object') return null
  const mode = String(raw.mode ?? '') as TripLeg['mode']
  if (!['walk', 'transit', 'car'].includes(mode)) return null
  const duration = Number(raw.duration_seconds)
  const distance = Number(raw.distance_meters)
  if (!Number.isFinite(duration) && !Number.isFinite(distance)) return null
  return {
    mode,
    modeLabel: MODE_LABEL[mode],
    durationSeconds: Number.isFinite(duration) ? duration : 0,
    distanceMeters: Number.isFinite(distance) ? distance : 0,
    costText: String(raw.cost_text ?? ''),
    summary: String(raw.summary ?? ''),
    lines: Array.isArray(raw.lines) ? (raw.lines as string[]) : [],
    geometry: Array.isArray(raw.geometry) ? (raw.geometry as [number, number][]) : null,
    source: (raw.source === 'google' || raw.source === 'estimate'
      ? raw.source
      : 'estimate') as TripLeg['source'],
    toName: typeof raw.to_name === 'string' ? raw.to_name : undefined,
  }
}

/**
 * 读取「怎么去下一站」。
 * 优先看上一站的 `transport_to_next`；当天第一站没有上一站时，回头看目标自己的 `approach`。
 */
export function legTo(item: TravelItineraryItem | null, prev: TravelItineraryItem | null): TripLeg | null {
  if (!item) return null
  const fromPrev = toLeg(detailOf(prev).transport_to_next as Record<string, unknown>)
  if (fromPrev && (!fromPrev.toName || fromPrev.toName === item.content)) return fromPrev
  return toLeg(detailOf(item).approach as Record<string, unknown>)
}

/** 写库用的 detail 补丁：把选中的方案落到「离开的那一项」上 */
export function legPatch(leg: TripLeg, toName?: string, alternatives?: unknown[]) {
  return {
    transport_to_next: {
      mode: leg.mode,
      mode_label: leg.modeLabel,
      duration_seconds: leg.durationSeconds,
      distance_meters: leg.distanceMeters,
      cost_text: leg.costText,
      summary: leg.summary,
      lines: leg.lines,
      geometry: leg.geometry,
      source: leg.source,
      to_name: toName ?? '',
      alternatives: alternatives ?? [],
      updated_at: new Date().toISOString(),
    },
  }
}

/** 当天第一站（没有上一项可写）时，把方案挂在目标自己身上 */
export function approachPatch(leg: TripLeg) {
  return { approach: { ...legPatch(leg).transport_to_next } }
}

/** 时长的人类可读（与 TripMapView 的 fmtDuration 保持一致的口径） */
export function formatShortDuration(seconds: number): string {
  const total = Math.round(seconds / 60)
  if (total < 1) return '不到 1 分钟'
  if (total < 60) return `${total} 分钟`
  const h = Math.floor(total / 60)
  const m = total % 60
  return m ? `${h} 小时 ${m} 分` : `${h} 小时`
}

export function formatShortDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return ''
  if (meters < 950) return `${Math.round(meters / 10) * 10} m`
  return `${(meters / 1000).toFixed(1)} km`
}

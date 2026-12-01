import type { InTripPlanEdit } from '../../../server/shared/intripPlan'
import type { TravelItineraryItem } from '@/stores/group'
import { validCoordinates } from './navigation'
import { poiToItem } from './poiToItem'
import { visitStatus } from './tripProgress'

type StopFields = Pick<TravelItineraryItem, 'itinerary_date' | 'sort_order' | 'content' | 'category' | 'detail'>

export interface LivePlanChange {
  before: TravelItineraryItem | null
  fields: Partial<StopFields>
}

function sameStop(a: TravelItineraryItem, b: TravelItineraryItem) {
  return a.id === b.id && a.itinerary_date === b.itinerary_date && a.sort_order === b.sort_order
    && a.content === b.content && a.category === b.category && JSON.stringify(a.detail ?? null) === JSON.stringify(b.detail ?? null)
}

function placeFields(action: Extract<InTripPlanEdit, { name: string }>) {
  if (!validCoordinates(action.lat, action.lon)) throw new Error('地点尚未通过地图核实')
  return poiToItem({ name: action.name, lat: action.lat!, lon: action.lon!, placeId: action.placeId ?? '', kind: 'top_sights' })
}

function endOrder(items: TravelItineraryItem[], date: string) {
  return items.filter(item => item.itinerary_date === date).reduce((last, item) => Math.max(last, item.sort_order), -1) + 1
}

export function buildLivePlanChange(
  action: InTripPlanEdit,
  reviewed: TravelItineraryItem | null,
  items: TravelItineraryItem[],
  today: string,
  endDate: string,
  now: string,
): LivePlanChange {
  if ('name' in action && items.some(item => item.itinerary_date === today
    && item.id !== reviewed?.id && item.category !== 'note'
    && (item.content.trim().toLowerCase() === action.name.trim().toLowerCase()
      || Boolean(action.placeId && item.detail?.placeId === action.placeId)))) {
    throw new Error('该地点已在今天的行程中')
  }
  if (action.type === 'add_to_today') {
    return { before: null, fields: { ...placeFields(action), itinerary_date: today, sort_order: endOrder(items, today) } }
  }

  const current = items.find(item => item.id === action.itemId && item.itinerary_date === today && item.category !== 'note')
  if (!current || !reviewed || !sameStop(current, reviewed)) throw new Error('行程已变动，请重新生成调整建议')
  const status = visitStatus(current)
  if (action.type === 'set_visit_status') {
    if (status === action.status || (status !== 'pending' && action.status !== 'pending')) throw new Error('该站进度已变动，请重新生成调整建议')
    return { before: current, fields: { detail: { ...current.detail, visit_status: action.status, visited_at: action.status === 'pending' ? null : now } } }
  }
  if (status !== 'pending') throw new Error('只能调整还没去的站点')
  if (action.type === 'replace_stop') {
    const place = placeFields(action)
    return { before: current, fields: { content: place.content, detail: place.detail } }
  }
  if (action.type === 'move_stop') {
    if (action.date <= today || action.date > endDate || !Number.isFinite(Date.parse(action.date))
      || new Date(action.date).toISOString().slice(0, 10) !== action.date) throw new Error('请选择本次旅行内的后续日期')
    const detail = current.detail ? { ...current.detail } : null
    if (detail) {
      delete detail.approach
      delete detail.transport_to_next
      delete detail.day_transport
    }
    return { before: current, fields: { itinerary_date: action.date, sort_order: endOrder(items, action.date), detail } }
  }
  const next = items.find(item => item.itinerary_date === today && item.category !== 'note' && visitStatus(item) === 'pending')
  if (!next || next.id === current.id) return { before: current, fields: {} }
  return { before: current, fields: { sort_order: next.sort_order - 1 } }
}

import type { Place, PlanItem, TripData, WeatherDay } from '../../../server/shared/travel'
import { catalogFor } from '../../../server/shared/catalog'
import { t, locale } from './index'
/** Display-only projection for the authored catalog; never apply to user contributions. */
export function localizeCatalogPlace(place: Place): Place {
  return { ...place, name:t(place.name), region:t(place.region), base:t(place.base), description:t(place.description),
    tags:place.tags.map(value=>t(value)), durationBasis:t(place.durationBasis), price:t(place.price), opening:t(place.opening),
    transport:t(place.transport), photoSpots:place.photoSpots.map(value=>t(value)), missing:place.missing.map(value=>t(value)),
    source:{...place.source,name:t(place.source.name)} }
}

export function itineraryName(item: Pick<PlanItem,'placeId'|'name'>, trip: TripData): string {
  const original = catalogFor(trip.destination).find(place=>place.id===item.placeId)
  return original?.name === item.name ? t(original.name) : item.name
}
/** Localize only recognized authored planner templates, retaining all user-supplied values. */
export function itineraryReason(item: PlanItem, trip: TripData): string {
  if (locale.value === 'zh-CN') return item.reason
  const place=catalogFor(trip.destination).find(place=>place.id===item.placeId)
  if (!place) return t(item.reason)
  const stay=trip.stays.find(s=>s.confirmed&&s.checkIn<=item.date&&s.checkOut>item.date)
  const must=trip.selected[place.id]==='must'
  const regular=(must?'优先保留必去。':'')+(stay?'以已订住宿 '+stay.name+' 为基地；':'按地区聚合，减少换基地；')+place.durationBasis
  if (item.reason===regular) return (must?'Must-see prioritized. ':'')+(stay?'Based around booked stay '+stay.name+'. ':'Grouped by region to reduce changes of base. ')+t(place.durationBasis)
  if (item.reason==='按对话中的日期与偏好安排；'+place.durationBasis) return 'Arranged around your dates and preferences. '+t(place.durationBasis)
  return t(item.reason)
}
export function authoredLines(text: string): string { return text.split('\n').map(line=>t(line)).join('\n') }

/** Compatibility display for weather records with the existing serialized monthly-period format. */
export function weatherPeriod(day: WeatherDay): string {
  if (locale.value==='zh-CN') return day.period
  const monthly=/^(\d{4})–(\d{4}) 年 (\d{1,2}) 月样本$/.exec(day.period)
  return monthly ? `${monthly[1]}–${monthly[2]}, month ${monthly[3]} samples` : t(day.period)
}

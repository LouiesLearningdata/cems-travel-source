import type {Outline} from './agentApi'
import type {TravelItineraryItem} from '../stores/group'
import type {GeoFix,LatLon} from './geoLocation'
export function assistantLocation(fix:GeoFix|null,enabled:boolean,now=Date.now()):LatLon|null {
  if(!enabled||!fix||!Number.isFinite(fix.lat)||!Number.isFinite(fix.lon)||Math.abs(fix.lat)>90||Math.abs(fix.lon)>180)return null
  if(fix.source!=='manual'&&(now-fix.timestamp>90000||fix.timestamp>now+5000))return null
  return{lat:fix.lat,lon:fix.lon}
}
export function liveOutlineItems(outline:Outline,proposalId:number):TravelItineraryItem[]{
  return outline.days.flatMap((day,di)=>day.places.map((place,pi)=>({id:-(di*1000+pi+1),proposal_id:proposalId,itinerary_date:day.date,category:'attraction' as const,content:place.name,sort_order:pi,create_time:'',source:'agent' as const,detail:{...place,transport_to_next:day.transport?.segments?.find(segment=>segment.from===place.name)||null}})))
}

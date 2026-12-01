import raw from './place-catalog.json';
import type { ContributionData, Place, TripData } from './travel.js';
import { kmBetween, plannedPlaceIds } from './travel.js';
export const starterPlaces = raw as Place[];
export function catalogFor(destination: string): Place[] { return starterPlaces.filter(p => p.destination === destination); }
export function releasedPlace(row: { id:string; data:ContributionData; published_at:string }):Place {
  const c=row.data, indoor=c.tags.some(t=>/室内|博物馆/.test(t));
  const hints=[c.name,...c.tags].join(' ');
  const historic=/历史|古迹|遗址|老城|博物馆|美术馆|文化遗产|教堂|城堡|宫殿|\b(?:heritage|historic|museum|cathedral|church|castle|palace)\b/i.test(hints);
  const urban=/城市公园|城市风景|城市地标|街区|\b(?:city park|urban|cityscape)\b/i.test(hints);
  const nature=/自然景观|自然风光|国家公园|自然保护|山景|山峰|山谷|森林|瀑布|冰川|湖泊|峡谷|\b(?:national park|nature|mountain|forest|waterfall|glacier|lake)\b/i.test(hints);
  const category:Place['category']=historic?'culture':nature&&!urban?'nature':'mixed';
  return {id:row.id,destination:c.destination,name:c.name,localName:c.name,region:c.destination,base:c.destination==='swiss'?'投稿位置附近':c.destination==='barcelona'?'巴塞罗那':'维也纳',description:c.description,tags:c.tags,category,indoor,latitude:c.latitude,longitude:c.longitude,coordinateStatus:'verified',durationMinutes:120,durationBasis:'平台初始用时估计，需按实际体验调整',seasons:[1,2,3,4,5,6,7,8,9,10,11,12],weatherSensitive:!indoor,source:{name:'CEMS 地点投稿 · 已人工终审',url:c.sourceUrl,checkedAt:row.published_at,kind:'cems'},photo:c.photoUrl.startsWith('https://')&&c.photoLicense?{url:c.photoUrl,page:c.sourceUrl,author:'投稿者供图，授权说明：'+c.photoLicense,license:'投稿授权声明'}:null,price:'按所选日期与官方票种核实',opening:'实际营业与季节条件待核实',transport:'从本次住宿出发的交通待核实',photoSpots:[],status:'published',missing:['本次日期运营情况','交通时刻']};
}
export function lodgingAreas(trip: TripData, places: Place[]) {
  const ids = plannedPlaceIds(trip);
  const selected = [...new Map(places.filter(place=>ids.has(place.id)).map(place=>[place.id,place])).values()];
  const stops = trip.itinerary.length ? trip.itinerary : trip.candidate ?? [];
  const locations = stops.length ? stops : selected;
  const positioned = locations.filter((stop): stop is typeof stop & { latitude:number; longitude:number } =>
    typeof stop.latitude==='number' && typeof stop.longitude==='number');
  const distance = (point:{latitude:number;longitude:number}) => positioned.reduce((total,stop)=>total+kmBetween(point,stop),0);
  const groups = new Map<string,Place[]>();
  for(const place of selected) {
    const base=place.base.trim();
    if(base && base!==trip.customDestination?.city && base!=='投稿位置附近') groups.set(base,[...(groups.get(base)??[]),place]);
  }
  const areas = [...groups].map(([name, group]) => {
    const anchors = group.filter((place):place is Place & { latitude:number; longitude:number }=>
      place.latitude!==null && place.longitude!==null);
    const anchor = anchors.sort((a,b)=>distance(a)-distance(b))[0];
    const score = anchor && positioned.length ? distance(anchor) : Infinity;
    const point = anchor ? { latitude:anchor.latitude,longitude:anchor.longitude } : null;
    return { name, places: group.map(place=>place.name), kind:'area' as const, score, point };
  });
  const sorted = areas.sort((a,b)=>a.score-b.score||b.places.length-a.places.length);
  if(sorted.length) return sorted.map(({name,places,kind,point})=>({name,places,kind,point}));
  const anchor = [...positioned].sort((a,b)=>distance(a)-distance(b))[0];
  return anchor ? [{
    name:anchor.name,places:positioned.map(stop=>stop.name),kind:'landmark' as const,
    point:{latitude:anchor.latitude,longitude:anchor.longitude},
  }] : [];
}

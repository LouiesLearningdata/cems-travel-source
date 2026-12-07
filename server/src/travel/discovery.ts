import {destinationInfo,type Place,type TripData} from '../../shared/travel.js'
import { getPlaceDetail, searchPlace } from '../tools/places.js'
import { combineSignals } from '../utils/abort.js'
interface GooglePoint{placeId:string;name:string;lat?:number;lon?:number;address?:string;primaryType?:string;photoName?:string;photoAttributions?:{displayName:string;uri:string}[];priceLevel?:number}
interface Ports{search:(query:string,signal?:AbortSignal,locale?:string)=>Promise<GooglePoint[]>;detail:(id:string,signal?:AbortSignal)=>Promise<GooglePoint|null>}
const base='https://cems-travel.netlify.app/api/places'
const ports:Ports={
 search:async(text,signal,locale)=>{
  signal?.throwIfAborted()
  const local=await searchPlace({text,limit:8,language:locale})
  if(local.source==='google')return local.items
  const response=await fetch(base+'?'+new URLSearchParams({action:'search',text,limit:'8'}),{signal:combineSignals(signal,AbortSignal.timeout(5000))})
  if(!response.ok)throw Error('地点查询暂不可用')
  const result=await response.json() as {source?:string;items?:GooglePoint[]}
  return result.source==='google'&&Array.isArray(result.items)?result.items:[]
 },
 detail:async(placeId,signal)=>{
  signal?.throwIfAborted()
  const {detail}=await getPlaceDetail(placeId)
  if(detail)return detail
  const response=await fetch(base+'?'+new URLSearchParams({action:'details',placeId}),{signal:combineSignals(signal,AbortSignal.timeout(5000))})
  if(!response.ok)return null
  return ((await response.json()) as {detail?:GooglePoint|null}).detail??null
 },
}
const historicTypes=new Set([
 'historical_place','historical_landmark','cultural_landmark','cultural_center','monument','castle',
 'church','mosque','synagogue','hindu_temple','place_of_worship',
])
const natureTypes=new Set(['natural_feature','national_park','state_park','hiking_area','beach','wildlife_refuge'])
const photoName=/^places\/[\w-]+\/photos\/[\w-]+$/
export function googlePlaceId(value:string):boolean{return /^google:[A-Za-z0-9_-]{5,250}$/.test(value)}
export function placeFromGoogle(point:GooglePoint,trip:TripData,checkedAt=new Date().toISOString(),locale='zh-CN'):Place{
 const city=trip.customDestination?.city||destinationInfo[trip.destination].name,located=typeof point.lat==='number'&&Number.isFinite(point.lat)&&Math.abs(point.lat)<=90&&typeof point.lon==='number'&&Number.isFinite(point.lon)&&Math.abs(point.lon)<=180
 const primaryType=point.primaryType||''
 const indoor=/museum|art_gallery/.test(primaryType)
 const category:Place['category']=indoor||historicTypes.has(primaryType)?'culture':natureTypes.has(primaryType)?'nature':'mixed'
 const descriptions=locale==='en-US'?{culture:indoor?'Museum and exhibition visit':'Architecture and culture',nature:'Nature and outdoor sightseeing',mixed:'City sightseeing'}:{culture:indoor?'文化与展览参观':'建筑与文化参观',nature:'自然景观与户外游览',mixed:'城市景点游览'}
 const photo=point.photoName&&photoName.test(point.photoName)?{name:point.photoName,
  authors:(point.photoAttributions??[]).filter(author=>author.displayName).map(author=>({name:author.displayName,url:author.uri?.startsWith('https://')?author.uri:''}))}:undefined
 return{id:'google:'+point.placeId,googlePlaceId:point.placeId,...(photo?{googlePhoto:photo}:{}),destination:trip.destination,name:point.name,localName:point.name,region:city,base:city,description:descriptions[category]+(point.address?' · '+point.address:''),tags:[],category,indoor,latitude:located?point.lat!:null,longitude:located?point.lon!:null,coordinateStatus:located?'verified':'missing',durationMinutes:60,durationBasis:'初步预留60分钟，实际参观用时需核对',seasons:[],weatherSensitive:!indoor,source:{name:'Google Places',url:'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(point.name)+'&query_place_id='+encodeURIComponent(point.placeId),checkedAt,kind:'provider'},photo:null,price:point.priceLevel===0?'Google Maps 标注免费':'待核实',opening:'待核实',transport:'根据实际起终点核对公共交通',photoSpots:[],status:'researched_candidate',missing:['实际参观用时','开放时间','门票及学生优惠','公共交通频率与票价']}
}
/** Search public places; selected Google IDs are resolved again before generating a plan. */
export async function discoverTripPlaces(trip:TripData,query='',signal?:AbortSignal,p:Ports=ports,strict=true,locale='zh-CN'):Promise<Place[]>{
 const city=trip.customDestination?.city||destinationInfo[trip.destination].name,selected=Object.keys(trip.selected).filter(id=>googlePlaceId(id)&&['want','must'].includes(trip.selected[id]!))
 if(selected.length>20)throw Error('请先将本次要编排的地图地点控制在20个以内')
 const found=await p.search(query.trim()?city+' '+query.trim():city+' tourist attractions',signal,locale)
 signal?.throwIfAborted()
 const points=new Map(found.filter(p=>p.placeId&&p.name).map(p=>[p.placeId,p]))
 const extra=await Promise.allSettled(selected.map(async id=>{
  const raw=id.slice(7)
  if(points.has(raw))return null
  const detail=await p.detail(raw,signal)
  if(detail?.placeId!==raw||!detail.name)return null
  const matches=await p.search(detail.name+' '+city,signal,locale)
  return matches.find(item=>item.placeId===raw)||detail
 }))
 signal?.throwIfAborted()
 for(const match of extra)if(match.status==='fulfilled'&&match.value)points.set(match.value.placeId,match.value)
 const result=[...points.values()].map(point=>placeFromGoogle(point,trip,undefined,locale))
 const missing=selected.filter(id=>trip.selected[id]==='must'&&!result.some(p=>p.id===id))
 if(strict&&missing.length)throw Error('部分必去地图地点未能重新核实，请在地点页重新选择后再编排')
 return result
}

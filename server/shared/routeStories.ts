import { datesBetween, type TripRecord } from './travel.js'

export const routeCountries = 'AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH TR UA GB VA'.split(' ')
export const storyRatings=['夯','人上人','一半','NPC','拉完了'] as const
export type StoryRating=typeof storyRatings[number]
export type CostCategory = 'food' | 'transport' | 'lodging' | 'tickets' | 'other'
export interface StoryPhoto { path: string; caption: string }
export interface StoryPoint {
  id: string; name: string; day: number; start: string; durationMinutes: number;
  latitude: number | null; longitude: number | null; countryCode: string;
  note: string; transport: string; photos: StoryPhoto[]
}
export interface StoryDraft {
  title: string; reflection: string; tips: string; points: StoryPoint[];
  audience: 'group' | 'community'; groupId: number | null; allowAgent: boolean;
  rating?:StoryRating|null; completed: boolean; costMode: 'none' | 'my_records' | 'trip_records'; ticketIds: string[]
}
export interface CostBand { day: number; category: CostCategory; currency: string; low: number; high: number }
export interface StoryCosts { basis: 'none' | 'my_records' | 'trip_records'; daily: CostBand[]; tickets: { day: number; title: string; currency: string; low: number; high: number }[]; recordedAt: string }
export interface StoryReleaseData {
  title: string; reflection: string; tips: string; points: StoryPoint[]; countries: string[];
  days: number; month: string; timeZone: string; author: string; perspective: 'organizer' | 'participant';
  costs: StoryCosts; allowAgent: boolean; rating?:StoryRating|null
}
export interface RouteStory { id: string; trip_id: string; author_id: string; version: number; status: 'draft' | 'pending' | 'published' | 'returned' | 'withdrawn'; data: StoryDraft; pending_snapshot?: StoryReleaseData | null; reason: string; updated_at: string }
export interface RouteRelease { id: string; version: number; author_id: string; audience: 'group' | 'community'; group_id: number | null; data: StoryReleaseData; published_at: string }
export interface StorySource { trip: TripRecord; organizer: boolean; photos: { path: string; caption: string; date: string; place: string }[]; tickets: { id: string; title: string; date: string }[]; costs: StoryCosts }
const object = (v: unknown): Record<string, unknown> => { if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('STORY_INVALID'); return v as Record<string, unknown> }
function keys(v: Record<string, unknown>, allowed: string[]) { if (Object.keys(v).some(k => !allowed.includes(k))) throw Error('STORY_INVALID') }
function str(v: unknown, max: number): string { if (typeof v !== 'string' || v.length > max) throw Error('STORY_INVALID'); return v }
function integer(v: unknown, min: number, max: number): number { if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw Error('STORY_INVALID'); return v }
export function parseStoryDraft(value: unknown, submit = false): StoryDraft {
  const d = object(value); keys(d, ['title','reflection','tips','points','audience','groupId','allowAgent','completed','costMode','ticketIds','rating'])
  if(d.rating!==undefined && d.rating!==null && !storyRatings.includes(d.rating as StoryRating))throw Error('STORY_INVALID')
  str(d.title,120);str(d.reflection,12000);str(d.tips,4000)
  if (!['group','community'].includes(String(d.audience)) || !['none','my_records','trip_records'].includes(String(d.costMode)) || typeof d.allowAgent !== 'boolean' || typeof d.completed !== 'boolean') throw Error('STORY_INVALID')
  if (d.groupId !== null) integer(d.groupId,1,Number.MAX_SAFE_INTEGER)
  if (!Array.isArray(d.points) || d.points.length > 150 || !Array.isArray(d.ticketIds) || d.ticketIds.length > 30 || d.ticketIds.some(id => typeof id !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id))) throw Error('STORY_INVALID')
  const seen = new Set<string>(), paths = new Set<string>()
  for (const raw of d.points) {
    const p=object(raw);keys(p,['id','name','day','start','durationMinutes','latitude','longitude','countryCode','note','transport','photos'])
    const id=str(p.id,150); if(!id || seen.has(id))throw Error('STORY_INVALID_POINT');seen.add(id)
    str(p.name,200);integer(p.day,1,60);integer(p.durationMinutes,1,1440);str(p.note,2000);str(p.transport,200)
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(str(p.start,5)) || !routeCountries.includes(str(p.countryCode,2)))throw Error('STORY_INVALID_POINT')
    if((p.latitude===null)!==(p.longitude===null))throw Error('STORY_INVALID_POINT')
    if(p.latitude!==null&&(typeof p.latitude!=='number'||!Number.isFinite(p.latitude)||Math.abs(p.latitude)>90||typeof p.longitude!=='number'||!Number.isFinite(p.longitude)||Math.abs(p.longitude)>180))throw Error('STORY_INVALID_POINT')
    if(!Array.isArray(p.photos)||p.photos.length>3)throw Error('STORY_INVALID_PHOTO')
    for(const rawPhoto of p.photos){const photo=object(rawPhoto);keys(photo,['path','caption']);const path=str(photo.path,500);str(photo.caption,400);if(!path||path.includes('..')||path.startsWith('/')||path.includes('://')||paths.has(path))throw Error('STORY_INVALID_PHOTO');paths.add(path)}
    if(submit&&!String(p.name).trim())throw Error('STORY_INCOMPLETE')
  }
  if(submit&&(!String(d.title).trim()||String(d.reflection).trim().length<20||!d.completed||!d.points.length||(d.audience==='group'&&d.groupId===null)))throw Error('STORY_INCOMPLETE')
  return JSON.parse(JSON.stringify(d)) as StoryDraft
}
export function newStoryDraft(trip: TripRecord): StoryDraft {
  const days=datesBetween(trip.data.startDate,trip.data.endDate)
  const country=trip.data.destination==='swiss'?'CH':trip.data.destination==='barcelona'?'ES':trip.data.destination==='vienna'?'AT':trip.data.customDestination?.country||'CH'
  return {title:trip.data.title,reflection:'',tips:'',audience:'group',groupId:trip.group_id,allowAgent:false,completed:false,costMode:'none',ticketIds:[],points:trip.data.itinerary.map(i=>({id:i.id,name:i.name,day:days.indexOf(i.date)+1,start:i.start,durationMinutes:i.durationMinutes,latitude:i.latitude,longitude:i.longitude,countryCode:country,note:'',transport:i.transport.mode,photos:[]}))}
}
export function countryName(code: string, locale='zh-CN'): string { return new Intl.DisplayNames([locale],{type:'region'}).of(code)||code }
export function costLabel(category: CostCategory, english=false): string { return ({ food:['餐饮','Food'],transport:['交通','Transport'],lodging:['住宿','Lodging'],tickets:['门票','Tickets'],other:['购物及其他','Shopping & other'] })[category][english?1:0]! }
export function totalBands(costs: StoryCosts): {currency:string;low:number;high:number}[] {
  const totals=new Map<string,{currency:string;low:number;high:number}>()
  for(const row of costs.daily){const t=totals.get(row.currency)||{currency:row.currency,low:0,high:0};t.low+=row.low;t.high+=row.high;totals.set(row.currency,t)}
  return [...totals.values()]
}
export function parsePeerRouteArgs(value: unknown): {query:string;country?:string} {
  const args=object(value);keys(args,['query','country']);const query=str(args.query,100)
  if(args.country!==undefined&&!routeCountries.includes(str(args.country,2)))throw Error('STORY_INVALID')
  return {query,...(args.country===undefined?{}:{country:args.country as string})}
}
/** Keep model observations useful and within the existing 18k browser observation budget. */
export function peerRouteEvidence(value: unknown): {routes:Record<string,unknown>[];note:string} {
  if(!Array.isArray(value))throw Error('STORY_INVALID')
  const routes:Record<string,unknown>[]=[]
  for(const raw of value.slice(0,3)){
    const r=object(raw),points=Array.isArray(r.points)?r.points:[]
    const result={rating:storyRatings.includes(r.rating as StoryRating)?r.rating:null,id:r.id,version:r.version,title:r.title,author:r.author,month:r.month,days:r.days,countries:r.countries,path:r.path,publishedAt:r.publishedAt,reflection:String(r.reflection||'').slice(0,1200),tips:String(r.tips||'').slice(0,600),points:points.slice(0,16).map(raw=>{const p=object(raw);return{name:p.name,day:p.day,start:p.start,durationMinutes:p.durationMinutes,countryCode:p.countryCode,note:String(p.note||'').slice(0,180),transport:p.transport}}),costs:r.costs,truncated:points.length>16}
    if (JSON.stringify([result]).length > 16000) {
      // A long ledger must not hide the source, the author's lessons or the route itself.
      result.costs = undefined
      result.truncated = true
      while (result.points.length && JSON.stringify(result).length > 15500) result.points.pop()
    }
    if(JSON.stringify([...routes,result]).length>16000)continue
    routes.push(result)
  }
  return{routes,note:'Only currently authorized, published, author-reported experiences. Cite the route path, author and travel month. Historical cost ranges are incomplete ledger summaries, not current prices. Results may be partial. No private photos or original ledgers are supplied.'}
}

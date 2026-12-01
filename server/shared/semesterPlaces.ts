export interface SemesterPlace {
  source:'google_places'; placeId:string; name:string; query:string;
  latitude:number; longitude:number; resolvedAt:string;
}
export function parseSemesterPlace(value:unknown):SemesterPlace {
  if(!value || typeof value!=='object' || Array.isArray(value)) throw Error('INVALID_SEMESTER_PLACE')
  const p=value as Record<string,unknown>
  const fields=['source','placeId','name','query','latitude','longitude','resolvedAt']
  if(Object.keys(p).length!==fields.length || Object.keys(p).some(key=>!fields.includes(key)) || p.source!=='google_places') throw Error('INVALID_SEMESTER_PLACE')
  for(const [key,max] of [['placeId',300],['name',300],['query',400],['resolvedAt',40]] as const) if(typeof p[key]!=='string'||!p[key].trim()||p[key].length>max) throw Error('INVALID_SEMESTER_PLACE')
  if(typeof p.latitude!=='number'||!Number.isFinite(p.latitude)||Math.abs(p.latitude)>90||typeof p.longitude!=='number'||!Number.isFinite(p.longitude)||Math.abs(p.longitude)>180||!Number.isFinite(Date.parse(String(p.resolvedAt)))) throw Error('INVALID_SEMESTER_PLACE')
  return {...p} as unknown as SemesterPlace
}
export function rankSemesterWishes<T extends {id:string;rank?:number;topRank:number|null}>(wishes:T[]):T[] {
  return wishes.map((wish,index)=>({wish,index})).sort((a,b)=>(a.wish.rank??a.wish.topRank??100)-(b.wish.rank??b.wish.topRank??100)||a.index-b.index).map(item=>item.wish)
}
export function normalizeSemesterRanks<T extends {id:string;rank?:number;topRank:number|null;priority:string}>(wishes:T[]):T[] {
  let top=0
  return wishes.map((wish,index)=>({...wish,rank:index+1,topRank:wish.priority!=='skip'&&top<3?++top:null}))
}

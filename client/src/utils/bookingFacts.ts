import type { BookingReference } from './bookingResearch'
export interface BookingFacts {
  access:string; doorTotal:string; price: number | null; currency: string; basis: string; priceText: string
  departure: string; arrival: string; duration: string; minutes: number | null; departureHour: number | null
  direct: boolean | null; transit: string; baggage: string; cancellation: string
  location: string; room: string; occupancy: string; rating: string; breakfast: string; total: string
  refundable: boolean | null; breakfastIncluded: boolean | null
}
const unknown = '未提供 / 待核验'
export function bookingFacts(reference: BookingReference): BookingFacts {
  const lines = reference.markdown.split('\n').map(s => s.replace(/\*\*|__/g,'').replace(/^\s*[-*+]\s*/, '').trim())
  function field(keys: string[]) {
    for (const key of keys) {
      const line = lines.find(s => s.startsWith(key + '：') || s.startsWith(key + ':'))
      if (line) return line.slice(key.length+1).trim()
    }
    return ''
  }
  const priceKeys = reference.kind === 'hotel' ? ['每间每晚含税价','每间每晚价格','每间每晚','每晚含税价','每晚价格','价格'] : ['每人往返含税价','每人单程含税价','每人含税价','含税价','价格','票价']
  const priceKey = priceKeys.find(k => lines.some(s => s.startsWith(k+'：') || s.startsWith(k+':'))) || ''
  const priceText = field(priceKeys)
  const currency = priceText.match(/\b(CNY|EUR|USD|GBP|JPY|CHF)\b/i)?.[1]?.toUpperCase() || (/人民币|￥/.test(priceText) ? 'CNY' : /欧元|€/.test(priceText) ? 'EUR' : /美元/.test(priceText) ? 'USD' : /英镑|£/.test(priceText) ? 'GBP' : /日元/.test(priceText) ? 'JPY' : '')
  const amount = priceText.replace(/\d[,.]\d{3}/g, s => s.replace(',','')).match(/(?:\d+(?:\.\d+)?)/)?.[0]
  // A range or unspecified price is not a single comparable quote.
  const price = amount && !/未知|待确认|待核|未提供|\d\s*[-–~至]\s*\d/.test(priceText) ? Number(amount) : null
  let basis = '计价口径未明'
  if (reference.kind === 'hotel' && /每间每晚/.test(priceKey + priceText)) basis = /含税/.test(priceKey + priceText) ? '每间每晚·含税' : '每间每晚·税费未明'
  if (reference.kind === 'flight' && /每人/.test(priceKey + priceText)) {
    const journey = /往返/.test(priceKey+priceText) ? '往返' : /单程/.test(priceKey+priceText) ? '单程' : ''
    if (journey) basis = `每人${journey}·${/含税/.test(priceKey+priceText) ? '含税' : '税费未明'}`
  }
  const departure = field(['起飞','出发时间','起飞时间']), arrival = field(['到达','到达时间','降落时间'])
  const duration = field(['总时长','飞行时间','总耗时','航程时长'])
  const hm = duration.match(/(\d+)\s*(?:h|小时)(?:\s*(\d+)\s*(?:m|分钟|分))?/i)
  const minuteOnly = duration.match(/(\d+)\s*(?:m|分钟|分)/i)
  const minutes = hm && (hm[1] || hm[2]) ? Number(hm[1] || 0)*60+Number(hm[2] || 0) : minuteOnly ? Number(minuteOnly[1]) : null
  const hour = departure.match(/(?:^|\s)([01]?\d|2[0-3]):[0-5]\d/)
  let transit = field(['中转次数','中转','经停','航班类型'])
  const direct = !transit || /未知|未提供|待确认/.test(transit) ? null : /非直飞|不是直飞|需中转|^[1-9]/.test(transit) ? false : /无中转|直飞|^0(?:次)?$/.test(transit) ? true : /中转|经停/.test(transit) ? false : null
  if (!transit) transit = unknown
  const cancellation = field(['取消规则','退改规则','退改政策','取消政策'])
  const breakfast = field(['早餐','早餐政策'])
  function certainty(text: string, positive: RegExp, negative: RegExp): boolean | null {
    if (!text || /未知|未确认|未提供|待确认|待核|是否|以.*为准/.test(text)) return null
    if (negative.test(text)) return false
    return positive.test(text) ? true : null
  }
  return {access:field(['接驳自付','机场接驳']),doorTotal:field(['含接驳总价']),price,currency,basis,priceText:priceText || unknown,departure:departure || unknown,arrival:arrival || unknown,duration:duration || unknown,minutes,departureHour:hour ? Number(hour[1]) : null,direct,transit,baggage:field(['行李额','托运行李','行李']) || unknown,cancellation:cancellation || unknown,location:field(['位置','地址','酒店位置']) || unknown,room:field(['房型','房型名称']) || unknown,occupancy:field(['可住人数','入住人数']) || unknown,rating:field(['评分','评分及来源']) || unknown,breakfast:breakfast || unknown,total:field(['全程总价','含税总价','总价']) || unknown,refundable:certainty(cancellation,/免费取消/,/不可|不能|不支持|不允许|不可退/),breakfastIncluded:certainty(breakfast,/含早餐|包含早餐|早餐已含|已含早餐/,/不含|不包含|另付|付费/)}
}
export function priceGroup(f: BookingFacts): string { return f.price !== null && f.currency && f.basis !== '计价口径未明' ? `${f.currency} · ${f.basis}` : '' }
export interface ResultFilters { keyword: string; group: string; maxPrice: number | null; direct: boolean; refundable: boolean; breakfast: boolean; time: string; keepUnknown: boolean; sort: string }
export function filterReferences(refs: BookingReference[], filters: ResultFilters): BookingReference[] {
  const pass = (value:boolean|null, required:boolean) => !required || value===true || (value===null && filters.keepUnknown)
  const items = refs.map(reference=>({reference,facts:bookingFacts(reference)})).filter(({reference,facts:f}) => {
    if (!`${reference.title}\n${reference.markdown}`.toLowerCase().includes(filters.keyword.trim().toLowerCase())) return false
    if (filters.group && priceGroup(f)!==filters.group) return false
    if (filters.maxPrice !== null && filters.group && (f.price===null || f.price>filters.maxPrice)) return false
    if (!pass(f.direct,filters.direct) || !pass(f.refundable,filters.refundable) || !pass(f.breakfastIncluded,filters.breakfast)) return false
    if (filters.time) {
      if (f.departureHour===null) return filters.keepUnknown
      const ranges:Record<string,[number,number]>={morning:[6,12],afternoon:[12,18],evening:[18,24],night:[0,6]}
      const range=ranges[filters.time];if(range && (f.departureHour<range[0] || f.departureHour>=range[1])) return false
    }
    return true
  })
  if (filters.sort==='price' && filters.group) items.sort((a,b)=>(a.facts.price ?? Infinity)-(b.facts.price ?? Infinity))
  if (filters.sort==='duration') items.sort((a,b)=>(a.facts.minutes ?? Infinity)-(b.facts.minutes ?? Infinity))
  return items.map(x=>x.reference)
}
export const flightRows = [{key:'doorTotal',label:'含接驳总价'},{key:'access',label:'接驳自付'},{key:'priceText',label:'来源价格'},{key:'currency',label:'币种'},{key:'basis',label:'计价口径'},{key:'departure',label:'起飞（当地时间）'},{key:'arrival',label:'到达（当地时间）'},{key:'duration',label:'行程时长'},{key:'transit',label:'直飞 / 中转'},{key:'baggage',label:'行李额'},{key:'cancellation',label:'退改规则'}] as const
export const hotelRows = [{key:'priceText',label:'来源价格'},{key:'currency',label:'币种'},{key:'basis',label:'计价口径'},{key:'total',label:'全程总价'},{key:'location',label:'位置 / 距离'},{key:'room',label:'房型'},{key:'occupancy',label:'可住人数'},{key:'rating',label:'评分与来源'},{key:'breakfast',label:'早餐'},{key:'cancellation',label:'取消规则'}] as const

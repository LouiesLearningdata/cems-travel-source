import {accessAirports,passCatalog,type OwnedPass} from '../../../server/shared/transportPasses'

export interface FlightAccessRequest {origin:string;depart:string;returnDate?:string}
export function inferFlightAccess(query:string):FlightAccessRequest|undefined {
  const dates=query.match(/\b\d{4}-\d{2}-\d{2}\b/g)
  const match=query.match(/(?:从|from\s+|查询机票[：:])\s*([^→至到,，\n]{1,60}?)(?:\s*→|至|到|\s+to\s+)/i)
  return match&&dates?.[0]?{origin:match[1].trim(),depart:dates[0],returnDate:dates[1]}:undefined
}
export function airportSearches(query:string,trip:FlightAccessRequest,passes:OwnedPass[]) {
  const airports=accessAirports(trip.origin,trip.depart,passes)
  if(!airports.length)return []
  const format=(date:string)=>passes.filter(p=>p.starts&&p.ends&&p.starts.slice(0,10)<=date&&p.ends.slice(0,10)>=date&&p.days_left!==0)
    .map(p=>passCatalog[p.product].name+(p.days_left===null?'':' ('+p.days_left+' travel days remaining)')).join(', ')||'none'
  return airports.map(a=>({code:a.code,query:query+'\n本次只查 '+a.code+' 机场起飞的方案，往返时查询从同一机场返回原出发城市的接驳。地面起点 '+trip.origin+
    '；该机场参考路线 '+a.via+'；官方依据 '+a.source+'。其他日期、目的地、舱等、人数与预算沿用原条件。'+
    '去程持卡类型 '+format(trip.depart)+(trip.returnDate?'；返程持卡类型 '+format(trip.returnDate):'')+
    '。逐段核实持卡覆盖、票价、当地时刻，预留至少120分钟到机场。居住国限制及未证实费用一律待确认，不得把接驳算作免费。'+
    '分别标注每人的含税机票、行李、接驳自付、占用旅行日和门到门时间。在“含接驳总价”列同币种总额，仅合计已证实费用，缺少任何必需费用标待确认。多人查询通票仅属于一人。每个结果标题带机场代码。未查到明确写明。'}))
}

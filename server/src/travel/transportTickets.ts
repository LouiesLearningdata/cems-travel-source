import {accessAirports, pricePassLegs,totalPassFare,type OwnedPass,type FareLeg} from '../../shared/transportPasses.js';
import type {AirportComparison} from '../../shared/transportTickets.js';
import { z } from 'zod';
import { catalogFor } from '../../shared/catalog.js';
import { zonedInstant } from '../../shared/coordinationPlanning.js';
import { datesBetween, localDate, type TripData } from '../../shared/travel.js';
import type { TicketStop, TransportAnswer, TransportQuestion, TransportTicket } from '../../shared/transportTickets.js';
import { lookupTransit, type TransitConnection } from '../tools/transit.js';
import { isWendaoConfigured, queryWendao } from '../tools/wendao.js';
import { arrivalSlack } from '../../shared/punctuality.js';

const clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const rideMode={train:'rail',bus:'bus',ferry:'ferry'} as const;
const minOfDay=(time:string)=>Number(time.slice(0,2))*60+Number(time.slice(3));
const hourMinute=(minutes:number)=>String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
const mapLink=(from:string,to:string,mode:string)=>'https://www.google.com/maps/dir/?'+new URLSearchParams({api:'1',origin:from,destination:to,travelmode:mode}).toString();
const clockAt=(instant:Date,zone:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(instant);

function cityFor(trip:TripData, direction:TransportTicket['direction']):string {
  if(trip.destination==='custom')return [trip.customDestination?.city,trip.customDestination?.country].filter(Boolean).join(', ');
  if(trip.destination==='vienna')return 'Vienna, Austria';
  if(trip.destination==='barcelona')return 'Barcelona, Spain';
  const stops=(trip.itinerary.length?trip.itinerary:trip.candidate??[]).slice().sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start));
  const stop=direction==='outbound'?stops[0]:stops.at(-1);
  const base=catalogFor('swiss').find(place=>place.id===stop?.placeId)?.base;
  return base?base+', Switzerland':'';
}

function realStop(name:string, time:string, zone:string|undefined, fallback:string):TicketStop {
  const instant=new Date(time);
  try { if(zone)return {name,date:localDate(instant,zone),time:clockAt(instant,zone)}; } catch { /* The provider may omit a usable zone. */ }
  return {name,date:localDate(instant,fallback),time:clockAt(instant,fallback)};
}

function applyTransit(ticket:TransportTicket, routes:TransitConnection[], zone:string, cutoff:number|null) {
  const dated=routes.flatMap(route=>{
    const depart=realStop(route.from,route.departure,route.departureZone,zone);
    const arrive=realStop(route.to,route.arrival,route.arrivalZone,zone);
    if(depart.date!==ticket.date)return [];
    if(cutoff!==null&&ticket.direction==='return'&&Date.parse(route.departure)<cutoff)return [];
    return [{route,depart,arrive}];
  });
  const chosen=dated.sort((a,b)=>a.route.changes-b.route.changes||a.route.minutes-b.route.minutes)[0];
  if(!chosen)return;
  const { route,depart,arrive }=chosen;
  Object.assign(ticket,{depart,arrive,minutes:route.minutes,changes:route.changes,service:route.lines,
    legs:route.fareLegs,fare:route.fare,source:'google',sourceUrl:mapLink(ticket.from,ticket.to,'transit')});
}

async function findTransit(ticket:TransportTicket, zone:string, signal:AbortSignal) {
  if(ticket.mode==='flight'||ticket.mode==='car')return;
  const mode=rideMode[ticket.mode];
  const displayCity=(input:string)=>ticket.mode==='train'&&input==='Vienna, Austria'?'Wien Hauptbahnhof, Vienna, Austria':input;
  const from={address:displayCity(ticket.from)},to={address:displayCity(ticket.to)};
  const window=ticket.window;
  const arrive=window?.kind==='arriveBy';
  const time=zonedInstant(ticket.date,window?.time??(ticket.direction==='outbound'?'07:00':'10:00'),zone);
  const delta=Date.parse(time)-Date.now();
  if(delta< -7*86400000||delta>100*86400000)return;
  const options={mode,signal,alternatives:true};
  const initial=await lookupTransit(from,to,{...options,time,arrival:arrive});
  applyTransit(ticket,arrive?initial.filter(route=>Date.parse(route.arrival)<=Date.parse(time)):initial,zone,
    ticket.direction==='return'?Date.parse(time):null);
  if(arrive&&!ticket.depart&&!signal.aborted){
    const fallback=await lookupTransit(from,to,{...options,time:zonedInstant(ticket.date,'07:00',zone)});
    applyTransit(ticket,fallback,zone,null);
  }
}

const flightResult=z.object({
  date:z.string(),from:z.string(),to:z.string(),
  departureAirport:z.string().regex(/^[A-Z]{3}$/),arrivalAirport:z.string().regex(/^[A-Z]{3}$/),
  departure:z.string().regex(clock),arrival:z.string().regex(clock),arrivalDate:z.string(),
  flightNumber:z.string().regex(/^[A-Z0-9]{2}\s?\d{1,4}[A-Z]?$/),
  sourceUrl:z.string().url().max(900), baggage:z.string().max(180).optional(),
  fare:z.object({amount:z.number().positive(),currency:z.string().regex(/^[A-Z]{3}$/)}).nullable(),
});
async function findFlight(ticket:TransportTicket,signal:AbortSignal) {
  if(!isWendaoConfigured())return;
  try{
    const text=await queryWendao([
      '只查询以下条件对应日期的一张成人单程经济舱机票，优先直飞。仅返回原始 JSON。没有同日、有来源的直飞结果时返回 null。',
      '原样回显 date、from、to，departureAirport 和 arrivalAirport 返回 IATA 码，departure、arrival 用当地 HH:mm，arrivalDate 用 YYYY-MM-DD，flightNumber 用实际航班号。',
      'baggage 返回该报价内含的行李额度，未知留空。',
      'sourceUrl 必须是该查询结果的 HTTPS 携程或 Trip.com 链接。fare 只接受该班次、当日、单成人有依据的币种与费用 {amount,currency}，缺失填 null。不要用起价、其他日期的示例或推断。',
      JSON.stringify({date:ticket.date,from:ticket.from,to:ticket.to,window:ticket.window}),
    ].join('\n'),{signal,timeoutMs:16000});
    const raw=JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,'').replace(/```$/,''));
    const offer=flightResult.parse(raw),url=new URL(offer.sourceUrl);
    if(offer.date!==ticket.date||offer.from!==ticket.from||offer.to!==ticket.to)return;
    if(url.protocol!=='https:'||url.username||url.password||!/(^|\.)(?:trip\.com|ctrip\.com)$/.test(url.hostname))return;
    if(!datesBetween(offer.date,offer.arrivalDate).length||datesBetween(offer.date,offer.arrivalDate).length>2)return;
    ticket.depart={name:offer.departureAirport,date:offer.date,time:offer.departure};
    ticket.arrive={name:offer.arrivalAirport,date:offer.arrivalDate,time:offer.arrival};
    ticket.changes=0;
    ticket.service=[offer.flightNumber];
    ticket.fare=offer.fare;
    ticket.baggage=offer.baggage;
    ticket.source='wendao';
    ticket.sourceUrl=url.href;
  }catch{
    signal.throwIfAborted();
  }
}

export function priceTickets(tickets:TransportTicket[],passes:OwnedPass[]):TransportTicket[] {
  if(!passes.length)return tickets;
  const rows=pricePassLegs(tickets.flatMap(t=>t.legs??[]),passes);
  let offset=0;
  return tickets.map(t=>{
    if(!t.legs?.length)return t;
    const legs=rows.slice(offset,offset+t.legs.length);offset+=legs.length;
    return {...t,passFare:{legs,payable:totalPassFare(legs,t.fare)}};
  });
}
const airportNames:Record<string,string>={BSL:'EuroAirport Basel Mulhouse Freiburg, Swiss terminal',ZRH:'Zürich Flughafen',GVA:'Genève-Aéroport',CDG:'Aéroport Charles de Gaulle 2 TGV',ORY:"Aéroport d’Orly",BER:'Flughafen BER Terminal 1-2',VIE:'Flughafen Wien Bahnhof'};
interface AccessEvidence {legs:FareLeg[];fare:TransportTicket['fare']}
async function compareAccess(ticket:TransportTicket,passes:OwnedPass[],signal:AbortSignal,access:Map<AirportComparison,AccessEvidence>) {
  const outbound=ticket.direction==='outbound',city=outbound?ticket.from:ticket.to;
  const candidates=accessAirports(city,ticket.date,passes);
  if(!candidates.length)return;
  const originalCode=(outbound?ticket.depart:ticket.arrive)?.name;
  if(originalCode&&!candidates.some(c=>c.code===originalCode))candidates.unshift({code:originalCode,via:city,source:ticket.sourceUrl});
  ticket.airports=await Promise.all(candidates.map(async candidate=>{
    const same=candidate.code===originalCode;
    const flight=same?ticket:{...ticket,from:outbound?candidate.code:ticket.from,to:outbound?ticket.to:candidate.code,
      depart:null,arrive:null,fare:null,sourceUrl:'',service:[],baggage:''};
    if(!same)await findFlight(flight,signal);
    const at=outbound?flight.depart:flight.arrive,matched=at?.name===candidate.code;
    const result:AirportComparison={airport:candidate.code,via:candidate.via,source:candidate.source,flight:matched?flight.fare:null,
      ground:null,total:null,departure:matched?flight.depart?.time||'':'',arrival:matched?flight.arrive?.time||'':'',
      number:matched?flight.service.join(' '):'',flightUrl:matched?flight.sourceUrl:'',groundTime:'',travelDays:0,baggage:matched?flight.baggage||'':''};
    if(!at||!matched||!airportNames[candidate.code])return result;
    const zone=candidate.code==='CDG'||candidate.code==='ORY'?'Europe/Paris':'Europe/Zurich';
    const boundary=Date.parse(zonedInstant(at.date,at.time,zone))+(outbound?-120:45)*60000;
    const airport={address:airportNames[candidate.code]},base={address:city};
    const routes=await lookupTransit(outbound?base:airport,outbound?airport:base,{time:new Date(boundary).toISOString(),arrival:outbound,mode:'any',signal});
    const route=routes.find(r=>outbound?Date.parse(r.arrival)<=boundary:Date.parse(r.departure)>=boundary);
    if(!route)return result;
    access.set(result,{legs:route.fareLegs??[],fare:route.fare});
    const priced=pricePassLegs(route.fareLegs??[],passes);
    result.ground=totalPassFare(priced,route.fare);
    // Where no benefit is established the published full fare is a usable fallback.
    if(!result.ground&&route.fare&&priced.every(r=>!r.product))result.ground=route.fare;
    result.groundTime=localDate(new Date(route.departure),zone)+' '+clockAt(new Date(route.departure),zone)+' → '+clockAt(new Date(route.arrival),zone);
    result.travelDays=new Set(priced.filter(r=>r.travelDay).map(r=>r.leg.date)).size;
    if(result.flight&&result.ground&&(result.ground.amount===0||result.ground.currency===result.flight.currency))
      result.total={currency:result.flight.currency,amount:Math.round((result.flight.amount+result.ground.amount)*100)/100};
    return result;
  }));
}

export async function tripTransport(trip:TripData, question:TransportQuestion, signal:AbortSignal, returnAfter?:string,passes:OwnedPass[]=[]):Promise<TransportAnswer> {
  if(!datesBetween(trip.startDate,trip.endDate).length)return {tickets:[],missing:'dates'};
  const origin=question.origin?.trim()||trip.departure.trim();
  const returnTo=trip.scheduleDetails?.returnTo?.trim()||origin;
  if(!origin && (question.direction!=='return'||!returnTo))return {tickets:[],missing:'origin'};
  const mode=question.mode??trip.scheduleDetails?.transportMode??'train';
  const directions:TransportTicket['direction'][]=question.direction==='roundtrip'?['outbound','return']:[question.direction];
  if(directions.some(direction=>!cityFor(trip,direction)))return {tickets:[],missing:'destination'};
  const schedule=trip.itinerary.length?trip.itinerary:trip.candidate??[];
  const access=new Map<AirportComparison,AccessEvidence>();
  const tickets=await Promise.all(directions.map(async direction=>{
    const outbound=direction==='outbound', destination=cityFor(trip,direction);
    const date=outbound?trip.startDate:trip.endDate;
    const from=outbound?origin:destination,to=outbound?destination:returnTo;
    const stops=schedule.filter(item=>item.date===date&&clock.test(item.start));
    // Less punctual operators (e.g. DB long-distance) get extra slack before the first activity.
    const buffer=(mode==='flight'?120:60)+arrivalSlack({mode,from,to});
    const first=Math.min(...stops.map(item=>minOfDay(item.start)));
    const last=Math.max(...stops.map(item=>minOfDay(item.start)+item.durationMinutes));
    const window:TransportTicket['window']=outbound&&Number.isFinite(first)
      ?{kind:'arriveBy',time:hourMinute(Math.max(0,first-buffer))}
      :!outbound&&Number.isFinite(last)?{kind:'departAfter',time:hourMinute(Math.min(1439,last+buffer))}
      :!outbound&&returnAfter?{kind:'departAfter',time:returnAfter}:null;
    const lookupUrl=mode==='flight'?'https://www.trip.com/flights/':
      mode==='train'&&trip.destination==='vienna'?'https://www.oebb.at/en/fahrplan':
      mapLink(from,to,mode==='car'?'driving':'transit');
    const ticket:TransportTicket={direction,date,mode,from,to,depart:null,arrive:null,minutes:null,changes:null,service:[],
      fare:null,source:null,sourceUrl:'',lookupUrl,window};
    try{
      if(mode==='flight'){await findFlight(ticket,signal);await compareAccess(ticket,passes,signal,access);}
      else await findTransit(ticket,trip.timeZone,signal);
      if(returnAfter&&!outbound&&!ticket.depart&&ticket.window?.time===returnAfter){
        ticket.window=null;
        if(mode!=='flight')await findTransit(ticket,trip.timeZone,signal);
      }
    }catch{
      signal.throwIfAborted();
    }
    return ticket;
  }));
  const outward=tickets.find(t=>t.direction==='outbound'),inward=tickets.find(t=>t.direction==='return');
  if(outward?.airports?.length&&inward?.airports?.length){
    outward.roundTripAirports=outward.airports.flatMap(out=>{
      const back=inward.airports!.find(a=>a.airport===out.airport);
      if(!back)return [];
      const a=access.get(out),b=access.get(back);
      const priced=pricePassLegs([...(a?.legs??[]),...(b?.legs??[])],passes);
      const ground=(e:AccessEvidence|undefined,rows:typeof priced)=>e?(totalPassFare(rows,e.fare)??e.fare):null;
      const amounts=[out.flight,back.flight,ground(a,priced.slice(0,a?.legs.length??0)),ground(b,priced.slice(a?.legs.length??0))];
      const currency=out.flight?.currency;
      const total=currency&&amounts.every(f=>f&&(f.amount===0||f.currency===currency))?
        {currency,amount:Math.round(amounts.reduce((sum,f)=>sum+f!.amount,0)*100)/100}:null;
      return [{airport:out.airport,outbound:out.number,inbound:back.number,total,travelDays:new Set(priced.filter(r=>r.travelDay).map(r=>r.leg.date)).size}];
    });
  }
  return {tickets:priceTickets(tickets,passes)};
}

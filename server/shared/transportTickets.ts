import type { ScheduleDetails } from './travel.js';

export type TicketMode = NonNullable<ScheduleDetails['transportMode']>;
export type TicketDirection = 'outbound' | 'return';
export interface TransportQuestion {
  direction:'roundtrip'|TicketDirection;
  mode?:TicketMode;
  origin?:string;
}
export interface TicketStop {
  name:string;
  date:string;
  time:string;
}
import type {FareLeg,Money,TicketPassFare} from './transportPasses.js';
export interface AirportComparison {
  airport:string; via:string; source:string; flight:Money|null; ground:Money|null; total:Money|null;
  departure:string; arrival:string; number:string; flightUrl:string; groundTime:string; travelDays:number; baggage:string;
}
export interface AirportRoundTrip {airport:string;outbound:string;inbound:string;total:Money|null;travelDays:number}
export interface TransportTicket {
  roundTripAirports?:AirportRoundTrip[];
  legs?:FareLeg[];
  passFare?:TicketPassFare;
  airports?:AirportComparison[];
  baggage?:string;
  direction:TicketDirection;
  mode:TicketMode;
  date:string;
  from:string;
  to:string;
  depart:TicketStop|null;
  arrive:TicketStop|null;
  minutes:number|null;
  changes:number|null;
  service:string[];
  fare:{amount:number;currency:string}|null;
  source:'google'|'wendao'|null;
  sourceUrl:string;
  lookupUrl:string;
  window:{kind:'arriveBy'|'departAfter';time:string}|null;
}
export interface TransportAnswer {
  tickets:TransportTicket[];
  missing?:'origin'|'destination'|'dates';
}

export function transportQuestion(message:string):TransportQuestion|null {
  const text=message.trim();
  if (/写入|移除|删除|应用到|同步到|改签|退票|帮我买|预订(?:车票|机票)|book tickets?|cancel(?: my)? (?:trip|ticket)|(?:save|add|apply|remove).{0,35}(?:itinerary|schedule)/i.test(text))return null;
  const roundtrip=/往返|来回|round[ -]?trip|return tickets?|there and back|there and return/i.test(text);
  const outbound=/去程|出发班次|outbound/i.test(text), returning=/返程|回程|return (?:leg|train|flight|bus)/i.test(text);
  let mode:TicketMode|undefined;
  if (/航班|机票|飞机|\b(?:flights?|flying)\b/i.test(text))mode='flight';
  if (/铁路|火车|高铁|列车|\b(?:trains?|rail(?:way|jet)?)\b/i.test(text))mode='train';
  if (!mode&&/长途巴士|大巴|长途汽车|\bcoach\b/i.test(text))mode='bus';
  if (!mode&&/渡轮|\bferry\b/i.test(text))mode='ferry';
  if (!mode&&/自驾|\bdriving\b/i.test(text))mode='car';
  const ticket=/车票|机票|票价|班次|\btickets?\b|\bfares?\b|timetables?/i.test(text);
  const travel=/交通|路线|接驳|时间|多久|几点|transport|connection|depart|arriv/i.test(text);
  if (!(roundtrip || outbound || returning || mode&&(ticket||travel) || /交通(?:票|卡)|transport (?:tickets|options)/i.test(text)))return null;
  return {direction:roundtrip||outbound&&returning?'roundtrip':outbound?'outbound':returning?'return':'roundtrip',mode};
}

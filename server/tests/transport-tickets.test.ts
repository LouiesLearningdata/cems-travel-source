import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../src/config.js';
import { tripTransport } from '../src/travel/transportTickets.js';
import { transportQuestion } from '../shared/transportTickets.js';
import { localDate, newTrip, shiftDate } from '../shared/travel.js';

test('a trip transport request is distinct from local navigation and itinerary edits',()=>{
  assert.deepEqual(transportQuestion('请查圣加仑到维也纳的往返铁路班次和票价'),{direction:'roundtrip',mode:'train'});
  assert.deepEqual(transportQuestion('查返程航班的价格'),{direction:'return',mode:'flight'});
  assert.equal(transportQuestion('下一站怎么走？'),null);
  assert.equal(transportQuestion('把返程火车写入正式行程'),null);
});

test('tickets use the trip dates and show only the fare returned with the selected connection',async()=>{
  const zone='Europe/Vienna';
  const date=shiftDate(localDate(new Date(),zone),2), end=shiftDate(date,2);
  const trip=newTrip('vienna',date,end);
  trip.departure='St. Gallen';
  const original=structuredClone(trip);
  const key=config.geocoding.googleKey, originalFetch=globalThis.fetch;
  const dates:string[]=[];
  Object.assign(config.geocoding,{googleKey:'test'});
  function connection(day:string, fare?:{currencyCode:string;units?:string; nanos?:number}){
    return {
      travelAdvisory:{transitFare:fare},
      legs:[{steps:[{transitDetails:{
        stopDetails:{departureTime:day+'T11:15:00Z',arrivalTime:day+'T16:15:00Z',
          departureStop:{name:'Departure station'},arrivalStop:{name:'Arrival station'}},
        localizedValues:{departureTime:{timeZone:zone},arrivalTime:{timeZone:zone}},
        transitLine:{nameShort:'RJX',vehicle:{type:'LONG_DISTANCE_TRAIN'}},
      }}]}],
    };
  }
  try{
    globalThis.fetch=async(_url,init)=>{
      const query=JSON.parse(String(init?.body));
      const day=String(query.departureTime).slice(0,10);
      dates.push(day);
      return Response.json({routes:[
        connection(shiftDate(day,-1),{currencyCode:'EUR',units:'21'}),
        connection(day,day===date?{currencyCode:'CHF',units:'72',nanos:500000000}:{currencyCode:'EUR'}),
      ]});
    };
    const {tickets}=await tripTransport(trip,{direction:'roundtrip',mode:'train'},new AbortController().signal);
    assert.deepEqual(dates.sort(),[date,end]);
    assert.deepEqual(tickets.map(ticket=>ticket.depart?.date),[date,end]);
    assert.deepEqual(tickets.map(ticket=>ticket.fare),[{amount:72.5,currency:'CHF'},null]);
    assert(tickets.every(ticket=>ticket.source==='google'&&ticket.minutes===300));
    assert.deepEqual(trip,original);
  }finally{
    globalThis.fetch=originalFetch;
    Object.assign(config.geocoding,{googleKey:key});
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {catalogFor} from '../shared/catalog.js';
import {dateVersion,newTrip, type Place, type WeatherDay} from '../shared/travel.js';
import type {JourneyResearch} from '../shared/journey.js';
import type {TransportTicket} from '../shared/transportTickets.js';
import {designJourney} from '../src/travel/journeySchedule.js';
import {recommendTransport} from '../src/travel/journeyResearch.js';

const start='2026-11-21', middle='2026-11-22', end='2026-11-23';
const source={name:'Test forecast',url:'https://example.com',checkedAt:'2026-11-18T12:00:00Z',kind:'provider'} as const;
const now=new Date(source.checkedAt);
const controller=new AbortController();
const places=catalogFor('vienna').slice(0,4).map((place,index):Place=>({
  ...place,durationMinutes:60,weatherSensitive:index===0,seasons:[],category:index===0?'nature':'culture',
}));
const train=(direction:TransportTicket['direction'],changes=0):TransportTicket=>({
  direction,mode:'train',date:direction==='outbound'?start:end,from:'Origin',to:'Destination',changes,
  depart:{name:'Origin',date:direction==='outbound'?start:end,time:direction==='outbound'?'08:00':'15:00'},
  arrive:{name:'Destination',date:direction==='outbound'?start:end,time:direction==='outbound'?'14:00':'21:00'},
  minutes:360,service:[],source:'google',sourceUrl:source.url,lookupUrl:source.url,fare:null,window:null,
});
const route=async()=>({minutes:20,mode:'Transit',sourceUrl:source.url,checkedAt:source.checkedAt,note:'Provider comparison'});

test('journey scheduling uses the real travel windows, weather and connection times',async()=>{
  const trip=newTrip('vienna',start,end);
  trip.departure='St. Gallen';
  const [outdoor,indoor]=places;
  trip.selected={[outdoor.id]:'must',[indoor.id]:'want'};
  const days=[start,middle,end].map((date):WeatherDay=>({
    date,kind:'forecast',min:5,max:12,rain:date===middle?0:9,wind:5,code:date===middle?0:63,source,period:'',note:'',
  }));
  const research:JourneyResearch={places,tickets:[train('outbound'),train('return')],recommendation:'train',areas:[],insights:[],
    weather:{id:'forecast',node:'journey',checkedAt:source.checkedAt,dateVersion:dateVersion(trip),days,warnings:[],status:'ready'}};
  const result=await designJourney(trip,research,8,route,controller.signal,now);
  assert.equal(result.baseVersion,8);
  assert.equal(result.items.find(item=>item.placeId===outdoor.id)?.date,middle);
  assert(result.items.filter(item=>item.date===start).every(item=>item.start>='15:00'));
  assert(result.items.filter(item=>item.date===end).every(item=>Number(item.start.slice(0,2))*60+Number(item.start.slice(3))+item.durationMinutes<=14*60));
  assert(result.items.some(item=>item.transport.minutes===20));
  assert.equal(trip.itinerary.length,0);
});

test('same-day trips can schedule pinned sights and missing forecasts stay visible',async()=>{
  const trip=newTrip('vienna',start,start),place=places[0];
  trip.departure='Wien';
  trip.selected={[place.id]:'must'};
  trip.scheduleDetails={placeDays:{[place.id]:start}};
  const result=await designJourney(trip,{places,tickets:[],recommendation:null,areas:[],insights:[],weather:null},2,route,controller.signal,now);
  assert.equal(result.items[0]?.date,start);
  assert.equal(result.items[0]?.placeId,place.id);
  assert(result.warnings.some(warning=>warning.includes('尚无预报')));
});

test('a verified round trip takes precedence over a single verified leg',()=>{
  const shortFlight={...train('outbound'),mode:'flight',minutes:90} as const;
  assert.equal(recommendTransport([train('outbound'),train('return'),shortFlight]),'train');
  assert.equal(recommendTransport([{...train('outbound'),depart:null}]),null);
});

test('filling an existing itinerary keeps the draft’s stops and only adds the requested sight',async()=>{
  const trip=newTrip('vienna',start,end);
  trip.departure='Vienna';
  const [existing,picked,other]=places;
  trip.selected={[picked.id]:'want',[other.id]:'must'};
  const research:JourneyResearch={places,tickets:[],recommendation:null,areas:[],insights:[],weather:null};
  const initial=await designJourney(trip,{...research,places:[existing]},2,route,controller.signal,now);
  const original={...initial.items[0],note:'Already in the itinerary',locked:false};
  const changed={...original,start:'11:00'};
  trip.itinerary=[original];
  trip.candidate=[changed];
  const result=await designJourney(trip,research,3,route,controller.signal,now,{keepExisting:true,selectedOnly:true,day:middle,placeIds:[picked.id]});
  assert.deepEqual(result.items.find(item=>item.id===changed.id),changed);
  assert.equal(result.items.find(item=>item.placeId===picked.id)?.date,middle);
  assert.equal(result.items.some(item=>item.placeId===other.id),false);
  assert.deepEqual(trip.itinerary,[original]);
});

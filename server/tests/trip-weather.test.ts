import assert from 'node:assert/strict';
import test from 'node:test';
import { newTrip } from '../shared/travel.js';
import { config } from '../src/config.js';
import { weatherReview } from '../src/travel/providers.js';

test('a failed forecast provider falls back to actual requested days and preserves genuine gaps',async()=>{
  const trip=newTrip('custom','2026-11-21','2026-11-23');
  trip.timeZone='Europe/Vienna';
  trip.customDestination={city:'Vienna',country:'AT',timeZone:trip.timeZone,latitude:48.2082,longitude:16.3738};
  const originalFetch=globalThis.fetch, googleKey=config.geocoding.googleKey;
  const requests:string[]=[];
  Object.assign(config.geocoding,{googleKey:'test'});
  try{
    globalThis.fetch=async(input)=>{
      const url=new URL(String(input));
      requests.push(url.hostname);
      if(url.hostname==='api.open-meteo.com')throw new Error('network failure');
      return Response.json({forecastDays:[
        {displayDate:{year:2026,month:11,day:20},minTemperature:{degrees:3}},
        {displayDate:{year:2026,month:11,day:21},minTemperature:{degrees:1},maxTemperature:{degrees:8},daytimeForecast:{weatherCondition:{type:'CLOUDY'}}},
        {displayDate:{year:2026,month:11,day:22},daytimeForecast:{weatherCondition:{type:'TYPE_UNSPECIFIED'}}},
      ]});
    };
    const reference=new Date('2026-11-18T18:00:00Z');
    const result=await weatherReview(trip,'schedule',reference,{forecastOnly:true});
    assert.deepEqual(requests,['api.open-meteo.com','weather.googleapis.com']);
    assert.equal(result.status,'ready');
    assert.deepEqual(result.days.map(day=>[day.date,day.kind]),[
      ['2026-11-21','forecast'],['2026-11-22','missing'],['2026-11-23','missing'],
    ]);
    assert.equal(result.days[0].min,1);
    assert.equal(result.days[0].source.name,'Google Weather');
    assert.equal(result.days[1].unavailableReason,'upstream');
    requests.length=0;
    const distant=await weatherReview({...trip,startDate:'2026-12-15',endDate:'2026-12-17'},'schedule',reference,{forecastOnly:true});
    assert.deepEqual(requests,[]);
    assert(distant.days.every(day=>day.unavailableReason==='forecast_window'));
  }finally{
    globalThis.fetch=originalFetch;
    Object.assign(config.geocoding,{googleKey});
  }
});

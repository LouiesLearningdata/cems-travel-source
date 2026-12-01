import test from 'node:test'
import assert from 'node:assert/strict'
import {liveTrips,tomorrowTrips,travelDay,dateOffset} from '../src/utils/tripTiming.ts'
import {assistantLocation,liveOutlineItems} from '../src/utils/liveTravel.ts'
import {watchLocation,manualFix} from '../src/utils/geoLocation.ts'
import {handler as directions} from '../netlify/functions/directions.mjs'
const trip={id:21,start_date:'2026-10-17',end_date:'2026-10-17',status:'pending'}
test('midnight switches tomorrow preview into active travel, including pending personal trips, and removes ended trips',()=>{
 assert.deepEqual(liveTrips([trip],'2026-10-16'),[]);assert.equal(tomorrowTrips([trip],'2026-10-16')[0].id,21)
 assert.equal(liveTrips([trip],'2026-10-17')[0].id,21);assert.equal(travelDay(trip,'2026-10-17'),1)
 assert.deepEqual(liveTrips([trip],'2026-10-18'),[]);assert.deepEqual(liveTrips([{...trip,status:'cancelled'}],'2026-10-17'),[])
 assert.equal(travelDay({...trip,start_date:'2026-10-24',end_date:'2026-10-28'},'2026-10-26'),3)
 assert.equal(dateOffset('2026-12-31',1),'2027-01-01')
})
test('assistant gets no location before opt-in, rejects stale GPS and allows explicitly selected manual reference points',()=>{
 const fix={lat:47.42,lon:9.37,accuracy:10,timestamp:100000,source:'watch'}
 assert.equal(assistantLocation(fix,false,100001),null);assert.deepEqual(assistantLocation(fix,true,100001),{lat:47.42,lon:9.37})
 assert.equal(assistantLocation(fix,true,200001),null);assert.equal(assistantLocation({...fix,lat:NaN},true,100001),null)
 assert.deepEqual(assistantLocation({...fix,source:'manual'},true,999999),{lat:47.42,lon:9.37})
})
test('saved AI guide can appear on the live map without writing or pretending to have formal progress IDs',()=>{
 const outline={days:[{date:'2026-10-17',places:[{name:'五湖步道',lat:46.99,lon:9.4}],transport:{segments:[]}}]}
 const before=JSON.stringify(outline),items=liveOutlineItems(outline,21)
 assert.equal(items[0].content,'五湖步道');assert.ok(items[0].id<0);assert.equal(items[0].detail.lat,46.99);assert.equal(JSON.stringify(outline),before)
})
test('live watch and manual reference points can be used without persisting coordinates, and stopping clears the browser watch',()=>{
 const oldNavigator=globalThis.navigator,oldStorage=globalThis.localStorage
 let success,cleared=0,writes=0
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{geolocation:{watchPosition(fn){success=fn;return 42},clearWatch(id){assert.equal(id,42);cleared++}}}})
 globalThis.localStorage={setItem(){writes++},getItem(){return null}}
 try{let last;const stop=watchLocation(fix=>{last=fix},()=>{}, {persist:false});success({coords:{latitude:47.42,longitude:9.37,accuracy:5}});assert.equal(last.lat,47.42);manualFix(47.42,9.37,{persist:false});assert.equal(writes,0);stop();assert.equal(cleared,1)}
 finally{Object.defineProperty(globalThis,'navigator',{configurable:true,value:oldNavigator});globalThis.localStorage=oldStorage}
})
test('Google route proxy validates inputs before a request and keeps keys and precise coordinates out of response metadata',async()=>{
 const originalFetch=globalThis.fetch,key=process.env.GOOGLE_MAPS_KEY;process.env.GOOGLE_MAPS_KEY='test-secret-key'
 const calls=[];globalThis.fetch=async(url,init)=>{calls.push({url,init});return Response.json({routes:[{duration:'300s',distanceMeters:900,polyline:{encodedPolyline:'test-polyline'}}]})}
 try{
  assert.equal((await directions({httpMethod:'POST',body:JSON.stringify({from:{lat:null,lon:9},to:{lat:47,lon:9},mode:'walking'})})).statusCode,400);assert.equal(calls.length,0)
  const response=await directions({httpMethod:'POST',body:JSON.stringify({from:{lat:47.42,lon:9.37},to:{lat:47.43,lon:9.38},mode:'walking'})})
  assert.equal(JSON.parse(response.body).routes[0].legs[0].duration.value,300);assert.equal(response.headers['Cache-Control'],'no-store');assert.ok(!response.body.includes('test-secret-key'));assert.equal(calls[0].url,'https://routes.googleapis.com/directions/v2:computeRoutes');assert.equal(JSON.parse(calls[0].init.body).travelMode,'WALK')
 }finally{globalThis.fetch=originalFetch;if(key===undefined)delete process.env.GOOGLE_MAPS_KEY;else process.env.GOOGLE_MAPS_KEY=key}
})

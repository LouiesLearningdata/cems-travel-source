import test from 'node:test'
import assert from 'node:assert/strict'
import { newTrip } from '../../server/shared/travel.ts'
import { companionRouteLinks, extractCompanionRouteQuery, findLocalCompanionTargets, loadCompanionWeather, requestCompanionLocation, resolveCompanionTargets } from '../src/utils/travelCompanionTools.ts'

test('transport research bypasses the navigation shortcut and reaches the agent search tools', () => {
  for (const message of ['机场怎么去市区，班次和票价是多少？', '如何前往机场，帮我比较铁路通票', 'How to get to the airport? Compare tickets and fares']) assert.equal(extractCompanionRouteQuery(message), null)
})

function tripFixture() {
  const trip = newTrip('swiss','2026-10-23','2026-10-25')
  trip.itinerary = [
    {id:'library',placeId:null,name:'真实图书馆',date:'2026-10-23',latitude:47.4238,longitude:9.3767,source:{url:'https://official.example/library'}},
    {id:'mountain',placeId:null,name:'真实山湖',date:'2026-10-23',latitude:47.269,longitude:9.4,source:{url:'https://official.example/lake'}},
    {id:'other-date',placeId:null,name:'明天的地方',date:'2026-10-24',latitude:46.5,longitude:8.1,source:{url:'https://official.example/other'}},
  ]
  trip.notes = 'Private traveler note that must never reach a route/weather provider'
  return trip
}
const origin = {latitude:47.41,longitude:9.36}

test('an explicit route request can resolve saved itinerary targets without model or Google calls',async()=>{
  const trip=tripFixture()
  assert.equal(extractCompanionRouteQuery('我想去真实图书馆怎么走？',trip),'真实图书馆')
  assert.equal(extractCompanionRouteQuery('今天下雨，帮我调整真实图书馆的安排',trip),null)
  assert.equal(extractCompanionRouteQuery('我有点累，想少走一点',trip),null)
  const outcome=await resolveCompanionTargets('真实图书馆',trip,origin,undefined,async()=>assert.fail('saved targets must not query Google'))
  assert.equal(outcome.source,'itinerary');assert.equal(outcome.targets[0].name,'真实图书馆')
  assert.equal(outcome.targets[0].latitude,47.4238);assert.equal(outcome.targets[0].verified,true)
})

test('next-stop routing uses the saved schedule in the travel time zone and never infers visited progress',()=>{
  const trip=tripFixture()
  trip.itinerary=[
    {...trip.itinerary[0],start:'09:00',durationMinutes:60},
    {...trip.itinerary[1],start:'11:00',durationMinutes:60},
  ]
  assert.equal(extractCompanionRouteQuery('下一站怎么走？',trip,new Date('2026-10-23T07:30:00Z')),'真实图书馆')
  assert.equal(extractCompanionRouteQuery('下一站怎么走？',trip,new Date('2026-10-23T08:00:00Z')),'真实山湖')
  assert.equal(extractCompanionRouteQuery('下一站怎么走？',trip,new Date('2026-10-23T10:00:00Z')),null)
  assert.equal(extractCompanionRouteQuery('下一站怎么走？',trip,new Date('2026-10-22T08:00:00Z')),null)
  trip.timeZone='Asia/Tokyo'
  trip.itinerary[0].start='01:00'
  assert.equal(extractCompanionRouteQuery('下一站怎么走？',trip,new Date('2026-10-22T16:30:00Z')),'真实图书馆')
  trip.timeZone='Europe/Zurich'
  trip.itinerary[0].start='11:00'
  assert.equal(extractCompanionRouteQuery('下一站怎么走？',trip,new Date('2026-10-23T08:00:00Z')),null)
  trip.itinerary[0].start='10:30'
  assert.equal(extractCompanionRouteQuery('下一站怎么走？',trip,new Date('2026-10-23T09:15:00Z')),null)
  trip.itinerary[0].start='09:00';trip.itinerary[0].latitude=null
  assert.equal(extractCompanionRouteQuery('下一站怎么走？',trip,new Date('2026-10-23T07:30:00Z')),null)
})

test('distinct same-name locations remain candidates for an explicit user choice',async()=>{
  const trip=tripFixture()
  trip.itinerary.push({...trip.itinerary[0],id:'other-library',latitude:47.6,longitude:9.5})
  trip.itinerary.push({...trip.itinerary[0],id:'repeat-same-library',date:'2026-10-24'})
  const local=findLocalCompanionTargets('真实图书馆',trip)
  assert.equal(local.length,2)
  const result=await resolveCompanionTargets('真实图书馆',trip)
  assert.equal(result.targets.length,2);assert.match(result.note,/选择/)
})

test('Google text search uses position bias and returns at most five grounded choices with real place IDs',async()=>{
  let request
  const outcome=await resolveCompanionTargets('The New Cafe',tripFixture(),origin,undefined,async value=>{
    request=value
    return {source:'google',items:[{name:'Invalid',placeId:'invalid',lat:NaN,lon:9},...Array.from({length:7},(_,index)=>({name:'Cafe '+index,placeId:'real-'+index,lat:47.42+index/1000,lon:9.37,address:'Actual road'}))]}
  })
  assert.equal(request.text,'The New Cafe 瑞士');assert.equal(request.lat,origin.latitude);assert.equal(request.lon,origin.longitude)
  assert.equal(outcome.targets.length,5);assert.equal(outcome.targets[0].placeId,'real-0')
  assert.ok(outcome.targets.every(target=>target.verified&&target.source==='google'))
  assert.equal(new URL(outcome.targets[0].sourceUrl).searchParams.get('query_place_id'),'real-0')
})

test('an unavailable Google service provides only an explicitly unverified name fallback',async()=>{
  const outcome=await resolveCompanionTargets('Unlisted museum',tripFixture(),null,undefined,async()=>({source:'none',reason:'not_configured',items:[]}))
  assert.equal(outcome.source,'manual');assert.equal(outcome.targets[0].verified,false)
  assert.equal(outcome.targets[0].latitude,null);assert.equal(outcome.targets[0].longitude,null)
  assert.match(outcome.note,/未能核实/)
  const urls=companionRouteLinks(outcome.targets[0],'St. Gallen station')
  assert.equal(new URL(urls[0].url).searchParams.get('destination'),'Unlisted museum 瑞士')
})

test('Google route choices encode real origin, target and selected mode without inventing time or fare',()=>{
  const target={id:'g1',name:'Museum',latitude:47.42,longitude:9.37,source:'google',verified:true,placeId:'real-google-place'}
  const links=companionRouteLinks(target,origin)
  assert.deepEqual(links.map(link=>link.mode),['transit','walking','driving'])
  for(const link of links){const url=new URL(link.url);assert.equal(url.origin,'https://www.google.com');assert.equal(url.pathname,'/maps/dir/');assert.equal(url.searchParams.get('api'),'1');assert.equal(url.searchParams.get('origin'),'47.41,9.36');assert.equal(url.searchParams.get('destination'),'47.42,9.37');assert.equal(url.searchParams.get('destination_place_id'),'real-google-place');assert.equal(url.searchParams.get('travelmode'),link.mode);assert.equal(Object.hasOwn(link,'duration'),false);assert.equal(Object.hasOwn(link,'fare'),false)}
  assert.equal(new URL(companionRouteLinks(target,{lat:0,lon:0})[0].url).searchParams.get('origin'),'0,0')
  assert.equal(new URL(companionRouteLinks(target,' Zürich HB & Bahnhofplatz ')[0].url).searchParams.get('origin'),'Zürich HB & Bahnhofplatz')
  assert.throws(()=>companionRouteLinks(target,''));assert.throws(()=>companionRouteLinks(target,{latitude:100,longitude:9}))
})

test('cancelled search and location actions cannot publish late results or write location caches',async()=>{
  const abort=new AbortController()
  await assert.rejects(resolveCompanionTargets('Unlisted museum',tripFixture(),origin,abort.signal,async()=>{abort.abort();return{source:'none',items:[]}}),{name:'AbortError'})
  const descriptors=new Map(['navigator','window','localStorage'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]))
  let options
  try{
    Object.defineProperty(globalThis,'window',{configurable:true,value:{isSecureContext:true}})
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem(){assert.fail('no location cache reads')},setItem(){assert.fail('no location cache writes')}}})
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{geolocation:{getCurrentPosition(success,_failure,value){options=value;success({coords:{latitude:47.41,longitude:9.36,accuracy:12},timestamp:123456})}}}})
    assert.deepEqual(await requestCompanionLocation(),{...origin,accuracy:12,timestamp:123456})
    assert.equal(options.maximumAge,0)
    let finishLocation
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{geolocation:{getCurrentPosition(success){finishLocation=success}}}})
    const locationAbort=new AbortController(),pendingLocation=requestCompanionLocation(locationAbort.signal)
    locationAbort.abort()
    await assert.rejects(pendingLocation,{name:'AbortError'})
    // The browser cannot cancel a one-shot lookup; a late fix only releases its timer.
    finishLocation({coords:{latitude:48,longitude:10,accuracy:10},timestamp:234567})
  }finally{for(const[key,descriptor]of descriptors){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key]}}
})

test('cancelling a real place search aborts its fetch immediately and never publishes a manual fallback',async()=>{
  const originalFetch=globalThis.fetch,abort=new AbortController()
  let fetchSignal,finishFetch,published=false
  try{
    globalThis.fetch=async(_input,init)=>{
      fetchSignal=init.signal
      return new Promise((resolve,reject)=>{
        finishFetch=resolve
        init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true})
      })
    }
    const pending=resolveCompanionTargets('Unlisted museum',tripFixture(),null,abort.signal).then(value=>{published=true;return value})
    assert.ok(fetchSignal,'the real Places request must receive an abort signal')
    abort.abort()
    assert.equal(fetchSignal.aborted,true)
    await assert.rejects(pending,{name:'AbortError'})
    finishFetch(Response.json({source:'none',items:[]}))
    await Promise.resolve()
    assert.equal(published,false,'late responses must not become a manual destination')
  }finally{globalThis.fetch=originalFetch}
})

test('weather queries use only public stops on the chosen day, never current GPS or private notes',async()=>{
  const requests=[]
  const result=await loadCompanionWeather(tripFixture(),'2026-10-23',origin,undefined,async(input,init)=>{
    const url=new URL(input,'https://site.test');requests.push({url,init})
    return Response.json({source:'forecast',days:[{date:'2026-10-23',tempMin:7,tempMax:14,precipitation:4,weatherCode:61}]})
  })
  assert.equal(result.readings.length,2)
  assert.deepEqual(requests.map(item=>item.url.searchParams.get('lat')),['47.4238','47.269'])
  assert.ok(requests.every(item=>item.url.pathname==='/api/route-weather'&&item.init.cache==='no-store'))
  assert.ok(requests.every(item=>[...item.url.searchParams.keys()].join(',')==='lat,lon,date'))
  assert.equal(result.readings[0].kind,'forecast');assert.match(result.readings[0].summary,/小雨/)
  assert.ok(result.readings[0].fetchedAt);assert.match(result.readings[0].sourceUrl,/open-meteo/)
})

test('climate reference, absent coordinates and provider failure cannot become confirmed sunny weather',async()=>{
  const trip=tripFixture()
  const result=await loadCompanionWeather(trip,'2026-10-23',null,undefined,async()=>Response.json({source:'climate',days:[{date:'2026-10-23',tempMin:7,tempMax:14,precipitation:2,weatherCode:0}]}))
  assert.equal(result.readings[0].kind,'climate');assert.match(result.readings[0].summary,/历史同期/);assert.doesNotMatch(result.readings[0].summary,/晴/);assert.equal(result.readings[0].weatherCode,null)
  const absent=await loadCompanionWeather(trip,'2026-10-25',origin,undefined,async()=>assert.fail('must not substitute current location'))
  assert.deepEqual(absent.readings,[]);assert.match(absent.note,/没有.*坐标/)
  const failed=await loadCompanionWeather(trip,'2026-10-23',null,undefined,async()=>{throw new Error('provider offline')})
  assert.ok(failed.readings.every(item=>item.kind==='unavailable'&&item.tempMax===null))
  await assert.rejects(loadCompanionWeather(trip,'2026-11-01'),/旅行范围/)
})

test('cancellation during weather lookup rejects rather than returning stale readings',async()=>{
  const abort=new AbortController()
  await assert.rejects(loadCompanionWeather(tripFixture(),'2026-10-23',null,abort.signal,async()=>{abort.abort();return Response.json({source:'forecast',days:[]})}),{name:'AbortError'})
})

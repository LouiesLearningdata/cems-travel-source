import test from 'node:test'
import assert from 'node:assert/strict'
import { blankOnboarding, type OnboardingRecord } from '../shared/onboarding.js'
import { newSemester, type SemesterRecord } from '../shared/semester.js'
import type { TransitLeg } from '../shared/exchangeIdeas.js'
import { findIdeaWindows } from './exchange-ideas/availability.js'
import { config } from '../src/config.js'
import { diversifyCountries, getExchangeIdeas, ideasRequest, routeSample, semesterIdeaRecord } from './exchange-ideas/index.js'
import { confirmedFlightMinutes, dayTripPair, flightBand, qualifiesForDayTrip } from './exchange-ideas/transport.js'

const record:OnboardingRecord={
  profile:{...blankOnboarding(),hostSchool:'Example University',hostCity:'St. Gallen',hostCountryCode:'CH',
    timeZone:'Europe/Zurich',startDate:'2026-11-15',endDate:'2026-11-30',calendarStatus:'available',calendarReviewed:true},
  confirmedSteps:[0,1], step:2, version:2, completedAt:null, semesterId:'example', communityGroupId:null,
}

test('suggested dates respect the reviewed calendar horizon, time zone and exam periods',()=>{
  const busy=[
    {date:'2026-11-16',start:480,end:540},
    {date:'2026-11-20',start:1410,end:1440},
    {date:'2026-11-26',start:480,end:540},
  ]
  const availability=findIdeaWindows(record,busy,'UTC',[{from:'2026-11-23',to:'2026-11-24'}],'2026-11-19',2)
  assert.deepEqual(availability,{status:'reviewed',windows:[]})
  const days=findIdeaWindows(record,busy,'UTC',[{from:'2026-11-23',to:'2026-11-24'}],'2026-11-19',1)
  assert.deepEqual(days.windows.map(window=>window.from),['2026-11-22','2026-11-20','2026-11-25'])
  assert.equal(routeSample('2026-11-19','rail',days),'2026-11-22')
  assert.equal(findIdeaWindows({...record,confirmedSteps:[0]},busy,'UTC',[],'2026-11-19',1).status,'review_needed')
  assert.equal(findIdeaWindows(record,[],'UTC',[],'2026-11-19',1).status,'outside_coverage')
})

test('a changed exchange city uses the current semester and does not inherit an old no-classes answer',()=>{
  const onboarding={...record,profile:{...record.profile,calendarStatus:'no_courses' as const}}
  const semester:SemesterRecord={id:'example',ownerId:'student',version:3,status:'draft',calendarVersion:1,updatedAt:'',shares:[],
    data:{...newSemester('Asia/Tokyo'),schoolName:'Different University',city:'Tokyo',countryCode:'JP',
      startDate:'2026-11-15',endDate:'2026-11-30'}}
  const active=semesterIdeaRecord(semester,onboarding)
  assert.equal(active.profile.hostCity,'Tokyo')
  assert.equal(active.profile.calendarStatus,'unknown')
})

test('same-day train and nonstop bands enforce direction, duration and overnight limits',()=>{
  const leg=(departure:string,arrival:string,minutes:number):TransitLeg=>({departure,arrival,minutes,from:'Station A',to:'Station B',lines:['RE'],encodedPath:''})
  const outbound=leg('2026-11-22T08:00:00Z','2026-11-22T11:00:00Z',180)
  const returned=leg('2026-11-22T16:00:00Z','2026-11-22T20:00:00Z',240)
  assert.equal(qualifiesForDayTrip(outbound,returned,'2026-11-22','Europe/Zurich'),true)
  assert.equal(qualifiesForDayTrip(outbound,{...returned,arrival:'2026-11-23T01:00:00Z'},'2026-11-22','Europe/Zurich'),false)
  assert.equal(qualifiesForDayTrip(outbound,{...returned,minutes:241},'2026-11-22','Europe/Zurich'),false)
  const early=leg('2026-11-22T12:00:00Z','2026-11-22T15:00:00Z',180)
  assert.deepEqual(dayTripPair([outbound],[early,returned],'2026-11-22','Europe/Zurich'),{outbound,inbound:returned})
  assert.equal(confirmedFlightMinutes('Flight duration approx. 02:55 Departure and arrival airport PRT-EXA Non-stop flight','PRT','EXA'),175)
  assert.equal(confirmedFlightMinutes('PRT-EXA Flights per week 6 Flight duration (Direct flight available) 7h 30min','PRT','EXA'),450)
  assert.equal(confirmedFlightMinutes('EXA-PRT Direct flight duration 02:30','PRT','EXA'),null)
  assert.equal(confirmedFlightMinutes('Flight duration approx. 02:55 Departure and arrival airport PRT-EXA 1 stop','PRT','EXA'),null)
  assert.deepEqual([0,100,120,180,181,239,240,359,360,361,420,421].map(flightBand),
    [null,'short_flight','short_flight','short_flight','long_flight','long_flight','long_flight','long_flight','long_flight','long_flight','long_flight',null])
})

test('flight results lead with different countries before repeating a country',()=>{
  const choices=['GB','GB','IS','ES','IS'].map(country=>({city:{country}}))
  assert.deepEqual(diversifyCountries(choices).map(choice=>choice.city.country),['GB','IS','ES','GB','IS'])
})

test('St. Gallen can find verified UK and Iceland routes and a rail reference when Google services fail',async context=>{
  context.mock.method(globalThis,'fetch',async ()=>new Response(null,{status:503}))
  const db={
    withUser:async (run:(tx:{query:()=>Promise<{rows:never[]}>})=>Promise<unknown>)=>run({query:async()=>({rows:[]})}),
  } as unknown as Parameters<typeof getExchangeIdeas>[0]
  const exchange={...record,semesterId:null,profile:{...record.profile,hostCity:'圣加仑'}}
  const now=new Date('2026-11-22T10:00:00Z')
  const uk=await getExchangeIdeas(db,exchange,ideasRequest.parse({tier:'short_flight',destinationCountry:'GB'}),undefined,now)
  assert.equal(uk.status,'ready')
  assert.equal(uk.ideas.length,0)
  assert.deepEqual(uk.routePreviews?.map(route=>route.name),['伦敦','爱丁堡','曼彻斯特','布里斯托'])
  assert.ok(uk.routePreviews?.every(({country,route})=>country==='GB' && route.mode==='flight' && route.origin.code==='ZRH'))
  const iceland=await getExchangeIdeas(db,exchange,ideasRequest.parse({tier:'long_flight',destinationCountry:'IS'}),undefined,now)
  assert.equal(iceland.routePreviews?.length,1)
  assert.equal(iceland.routePreviews?.[0]?.name,'雷克雅未克')
  assert.equal(iceland.routePreviews?.[0]?.route.mode,'flight')
  const sal=await getExchangeIdeas(db,exchange,ideasRequest.parse({tier:'long_flight',destinationCountry:'CV'}),undefined,now)
  const salRoute=sal.routePreviews?.[0]?.route
  assert.ok(salRoute?.mode==='flight' && salRoute.destination.code==='SID' && salRoute.minutes===385)
  const rail=await getExchangeIdeas(db,exchange,ideasRequest.parse({tier:'rail'}),undefined,now)
  assert.ok(rail.routePreviews?.some(({name,route})=>name==='卢塞恩' && route.mode==='rail' && route.date===null))
})

test('a geocoded destination remains a wishlist recommendation when its photos and sights are unavailable',async context=>{
  const key=Object.getOwnPropertyDescriptor(config.geocoding,'googleKey')!
  Object.defineProperty(config.geocoding,'googleKey',{...key,value:'test'})
  context.after(()=>{Object.defineProperty(config.geocoding,'googleKey',key)})
  context.mock.method(globalThis,'fetch',async (url:URL|string)=>{
    if (new URL(url).hostname!=='maps.googleapis.com') return new Response(null,{status:503})
    return Response.json({status:'OK',results:[{place_id:'fixture-reykjavik',types:['locality'],
      address_components:[{long_name:'Reykjavík',types:['locality']},{short_name:'IS',types:['country']}],
      geometry:{location:{lat:64.146,lng:-21.940}}}]})
  })
  const db={
    withUser:async (run:(tx:{query:()=>Promise<{rows:never[]}>})=>Promise<unknown>)=>run({query:async()=>({rows:[]})}),
  } as unknown as Parameters<typeof getExchangeIdeas>[0]
  const result=await getExchangeIdeas(db,{...record,semesterId:null},ideasRequest.parse({tier:'long_flight',destinationCountry:'IS'}),
    undefined,new Date('2026-11-22T10:00:00Z'))
  assert.equal(result.status,'ready')
  assert.equal(result.ideas[0]?.wish.id,'google:fixture-reykjavik')
  assert.equal(result.ideas[0]?.photo,null)
  assert.deepEqual(result.ideas[0]?.sights,[])
  assert.deepEqual(result.routePreviews,[])
})

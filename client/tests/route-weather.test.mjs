import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../server/node_modules/esbuild/lib/main.js'
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath,pathToFileURL } from 'node:url'
import handler from '../netlify/functions/route-weather.mts'

const folder=await mkdtemp(join(tmpdir(),'cems-route-weather-')),output=join(folder,'weather.mjs')
await build({stdin:{contents:`export * from ${JSON.stringify(fileURLToPath(new URL('../src/utils/routeWeather.ts',import.meta.url)))};export {state} from 'test:state'`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',outfile:output,plugins:[{name:'weather-seam',setup(builder){
 builder.onResolve({filter:/^test:state$/},()=>({path:'state',namespace:'mock'}))
 builder.onResolve({filter:/^\.\/agentApi$/},()=>({path:'api',namespace:'mock'}))
 builder.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:args.path==='state'?`export const state={queries:[],items:[]};`:`import {state} from 'test:state';export async function searchGeo(q){state.queries.push(q);return{items:state.items}}`,loader:'js'}))
}}]})
const {routeWeatherPoints,loadRouteWeather,weatherReading,state}=await import(pathToFileURL(output).href)
const originalFetch=globalThis.fetch
const iso=offset=>new Date(Date.now()+offset*86400000).toISOString().slice(0,10)
const day=(places,date=iso(1),city='圣加仑')=>({date,places,transport:{city},theme:'',notes:'',weather:{source:'unavailable',summary:''}})
const point=(name,lat,lon)=>({name,lat,lon,search_query:name})
const result=(date,source='forecast')=>({source,days:[{date,tempMin:7,tempMax:14,precipitation:2,weatherCode:61}]})

test('route weather uses actual day stops, keeps nearby city stops together and separates the mountain area',async()=>{
 state.queries=[]
 const points=await routeWeatherPoints(day([point('图书馆',47.4238,9.3767),point('老城',47.425,9.378),point('Seealpsee',47.269,9.4)]),'圣加仑')
 assert.deepEqual(points.map(p=>p.name),['图书馆','Seealpsee'])
 assert.equal(state.queries.length,0)
})
test('mountain activity anchors weather instead of the nearby valley transport stop',async()=>{
 const points=await routeWeatherPoints(day([point('Pizolbahnen',47.0086,9.4183),point('五湖步道（Pizol Five Lakes Trail）',46.9906,9.4067),point('Pizolhütte',46.9856,9.4169)]),'圣加仑')
 assert.equal(points.length,1);assert.equal(points[0].name,'五湖步道（Pizol Five Lakes Trail）');assert.equal(points[0].latitude,46.9906)
})
test('old route without coordinates geocodes the actual stop and daily city, not planning preferences',async()=>{
 state.queries=[];state.items=[{lat:47.42,lon:9.37}]
 const points=await routeWeatherPoints(day([point('图书馆',null,null)]),'瑞士')
 assert.equal(state.queries[0],'图书馆 圣加仑');assert.equal(points[0].name,'图书馆')
})
test('each route weather request includes its exact date and coordinates without private preferences',async()=>{
 const requests=[]
 globalThis.fetch=async url=>{const parsed=new URL(url,'https://example.test');requests.push(parsed);return Response.json(result(parsed.searchParams.get('date')))}
 try{
  const first=await loadRouteWeather(day([point('图书馆',47.42382,9.37672)]),'圣加仑')
  const second=await loadRouteWeather(day([point('图书馆',47.42382,9.37672)],iso(2)),'圣加仑')
  assert.equal(requests.length,2)
  assert.equal(requests[0].pathname,'/api/route-weather')
  assert.deepEqual([...requests[0].searchParams.keys()],['lat','lon','date'])
  assert.equal(requests[0].searchParams.get('date'),iso(1));assert.equal(requests[1].searchParams.get('date'),iso(2))
  assert.ok(first[0].summary.includes('7–14°C'));assert.equal(second[0].source,'forecast')
  await loadRouteWeather(day([point('图书馆',47.42382,9.37672)]),'圣加仑');assert.equal(requests.length,2)
 }finally{globalThis.fetch=originalFetch}
})
test('historical reference cannot appear as a sunny forecast and empty data cannot become fabricated weather',()=>{
 const date=iso(1)
 const climate=weatherReading('山湖',date,result(date,'climate'))
 assert.equal(climate.source,'climate');assert.ok(climate.summary.includes('历史同期均温'));assert.ok(!climate.summary.includes('小雨'))
 for(const bad of [{source:'unavailable',days:[]},{source:'forecast',days:[{date:iso(2),tempMin:7,tempMax:14}]},{source:'forecast',days:[{date,tempMin:null,tempMax:null}]}])assert.deepEqual(weatherReading('山湖',date,bad),{place:'山湖',source:'unavailable',summary:'天气待更新'})
})
test('actual weather endpoint validates coordinates and dates before contacting any provider',async()=>{
 let called=0;globalThis.fetch=async()=>{called++;throw Error('must not call')}
 try{
  for(const query of ['date=2026-10-17','lat=999&lon=9&date=2026-10-17','lat=47&lon=9&date=2026-02-30','lat=&lon=9&date=2026-10-17','lat=NaN&lon=9&date=2026-10-17'])assert.equal((await handler(new Request('https://site.test/api/route-weather?'+query))).status,400)
  assert.equal(called,0)
 }finally{globalThis.fetch=originalFetch}
})
test('actual endpoint bypasses place geocoding, returns forecast by coordinate and separates cached locations',async()=>{
 const requests=[];const date=iso(1)
 globalThis.fetch=async input=>{const url=new URL(input);requests.push(url);return Response.json({daily:{time:[date],temperature_2m_min:[5],temperature_2m_max:[12],weather_code:[3],precipitation_sum:[0]}})}
 try{
  for(const lat of [47.41001,47.27001]){
   const response=await handler(new Request(`https://site.test/api/route-weather?lat=${lat}&lon=9.3767&date=${date}`))
   assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store')
   const body=await response.json();assert.equal(body.latitude,lat);assert.equal(body.source,'forecast');assert.equal(body.days[0].date,date)
  }
  assert.equal(requests.length,2)
  assert.ok(requests.every(url=>url.hostname==='api.open-meteo.com'))
  assert.equal(requests[0].searchParams.get('latitude'),'47.41001')
 }finally{globalThis.fetch=originalFetch}
})
test('far-future route dates use historical reference, while upstream failures leave the route usable',async()=>{
 const requests=[];const date=iso(70)
 globalThis.fetch=async input=>{const url=new URL(input);requests.push(url);return Response.json({daily:{time:[url.searchParams.get('start_date')],temperature_2m_min:[5],temperature_2m_max:[12],weather_code:[0],precipitation_sum:[]}})}
 try{
  const response=await handler(new Request(`https://site.test/api/route-weather?lat=47.42002&lon=9.3767&date=${date}`))
  const body=await response.json();assert.equal(body.source,'climate');assert.equal(body.days[0].date,date);assert.equal(body.days[0].precipitation,null)
  assert.ok(requests.every(url=>url.hostname==='archive-api.open-meteo.com'));assert.ok(requests.length>1)
  globalThis.fetch=async()=>{throw Error('provider offline')}
  const failed=await handler(new Request(`https://site.test/api/route-weather?lat=47.42003&lon=9.3767&date=${iso(1)}`))
  assert.equal(failed.status,200);assert.equal((await failed.json()).source,'unavailable')
 }finally{globalThis.fetch=originalFetch}
})
test.after(async()=>{await rm(folder,{recursive:true,force:true})})

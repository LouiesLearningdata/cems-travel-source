import test from 'node:test'
import assert from 'node:assert/strict'
import {publicCity} from '../src/onboarding/agent.js'
test('city recommendations reject a point of interest and keep the Google city identity',async()=>{
 const previous=globalThis.fetch
 try{globalThis.fetch=async(input)=>{const url=new URL(String(input));assert.equal(url.hostname,'maps.googleapis.com');assert.equal(url.searchParams.get('address'),'Zürich, Switzerland');return new Response(JSON.stringify({status:'OK',results:[{place_id:'tourist-point',types:['tourist_attraction'],formatted_address:'Lindenhof',geometry:{location:{lat:47.37,lng:8.54}},address_components:[]},{place_id:'city-zurich',types:['locality','political'],formatted_address:'Zürich, Switzerland',geometry:{location:{lat:47.37,lng:8.54}},address_components:[{long_name:'Zürich',types:['locality','political']}]}]}))};const city=await publicCity('Zürich, Switzerland',undefined,'local-test-key');assert.equal(city?.name,'Zürich');assert.equal(city?.placeId,'city-zurich');globalThis.fetch=async()=>new Response(JSON.stringify({status:'OK',results:[{place_id:'museum',types:['museum']}]}));assert.equal(await publicCity('Zürich, Switzerland',undefined,'local-test-key'),null)}finally{globalThis.fetch=previous}
})

test('a municipality resolves as a city when no locality is returned',async()=>{
 const previous=globalThis.fetch
 const municipality={
  place_id:'municipality',types:['administrative_area_level_4','political'],formatted_address:'Las Palmas de Gran Canaria, Spain',
  geometry:{location:{lat:28.1235,lng:-15.4362}},
  address_components:[{long_name:'Las Palmas de Gran Canaria',types:['administrative_area_level_4']},{long_name:'Spain',short_name:'ES',types:['country']}],
 }
 try{
  globalThis.fetch=async()=>Response.json({status:'OK',results:[municipality]})
  const city=await publicCity('Las Palmas de Gran Canaria',undefined,'local-test-key','ES')
  assert.equal(city?.placeId,'municipality')
  assert.equal(city?.name,'Las Palmas de Gran Canaria')
  globalThis.fetch=async()=>Response.json({status:'OK',results:[municipality,{...municipality,place_id:'locality',types:['locality','political']}]})
  assert.equal((await publicCity('Las Palmas de Gran Canaria',undefined,'local-test-key','ES'))?.placeId,'locality')
 }finally{globalThis.fetch=previous}
})

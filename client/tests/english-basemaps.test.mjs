import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../server/node_modules/esbuild/lib/main.js'
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join,resolve } from 'node:path'
import { fileURLToPath,pathToFileURL } from 'node:url'
const root=fileURLToPath(new URL('..',import.meta.url)),folder=await mkdtemp(join(tmpdir(),'cems-english-maps-')),output=join(folder,'maps.mjs')
await build({stdin:{contents:`export * from './src/utils/mapTile';export * from './src/utils/googlemaps';export {planRoute} from './src/utils/route';export {BASE_MAP_KEY,GOOGLE_TILE_SESSION_KEY} from './src/constants';`,resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'esm',outfile:output,define:{'import.meta.env':JSON.stringify({VITE_GOOGLE_MAPS_KEY:'test-key'})},plugins:[{name:'map-tests',setup(builder){builder.onResolve({filter:/^@\//},args=>({path:resolve(root,'src',args.path.slice(2)+'.ts')}))}}]})
let instance=0
async function start(){const map=new Map();globalThis.localStorage={getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)};return{api:await import(pathToFileURL(output).href+'?test='+instance++),map}}
const freshExpiry=()=>Math.floor(Date.now()/1000)+8*24*60*60

test('only English Google map and satellite can be selected, and retired preferences migrate to Google',async()=>{
 const{api,map}=await start();assert.deepEqual(api.availableProviders().map(p=>[p.id,p.label]),[['google-roadmap','Google Maps (English)'],['google-satellite','Google Satellite']])
 for(const removed of ['mapbox-streets','mapbox-dark','mapbox-satellite','amap','tianditu','osm','carto','esri']){map.set(api.BASE_MAP_KEY,removed);assert.equal(api.getTileProvider(),'google-roadmap');assert.equal(map.get(api.BASE_MAP_KEY),'google-roadmap')}
 api.setTileProvider('google-satellite');assert.equal(api.getTileProvider(),'google-satellite');api.setTileProvider('mapbox-streets');assert.equal(api.getTileProvider(),'google-roadmap')
})
test('Chinese sessions cannot survive the language migration and new sessions request English',async()=>{
 const{api,map}=await start();map.set('tt:google-tile-session',JSON.stringify({roadmap:{session:'old-Chinese-session',expiry:freshExpiry()}}));map.set(api.GOOGLE_TILE_SESSION_KEY,JSON.stringify({roadmap:{session:'bad-language',expiry:freshExpiry(),language:'zh-CN'}}))
 const calls=[];globalThis.fetch=async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});return Response.json({session:'new-English-session',expiry:freshExpiry()})}
 assert.equal(await api.getTileSession('roadmap'),'new-English-session');assert.equal(calls.length,1);assert.equal(calls[0].body.language,'en-US');assert.equal(calls[0].body.mapType,'roadmap');assert.equal(map.has('tt:google-tile-session'),false)
 assert.equal(await api.getTileSession('roadmap'),'new-English-session');assert.equal(calls.length,1);assert.equal(JSON.parse(map.get(api.GOOGLE_TILE_SESSION_KEY)).roadmap.language,'en-US')
 await api.getTileSession('satellite');assert.equal(calls[1].body.mapType,'satellite');assert.equal(calls[1].body.language,'en-US')
})
test('an unavailable Google session is explicit and cannot silently select a local-language basemap',async()=>{
 const{api}=await start();const requests=[];globalThis.fetch=async url=>{requests.push(url);return new Response('',{status:503})}
 await assert.rejects(api.resolveTileConfig('light','google-roadmap'),/English basemap is unavailable/)
 assert.equal(requests.length,1);assert.ok(requests.every(url=>url.startsWith('https://tile.googleapis.com/')))
})
test('routing uses Google only and a failure returns null without a retired-provider request',async()=>{
 const{api}=await start();const requests=[];globalThis.fetch=async(url,options)=>{requests.push({url,body:JSON.parse(options.body)});return new Response('',{status:503})}
 assert.equal(await api.planRoute({lat:47,lon:8},{lat:47.1,lon:8.1},'walking'),null);assert.equal(requests.length,1);assert.equal(requests[0].url,'/api/directions');assert.equal(requests[0].body.mode,'walking')
})
test.after(()=>rm(folder,{recursive:true,force:true}))

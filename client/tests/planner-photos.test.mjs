import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../server/node_modules/esbuild/lib/main.js'
import { parse, compileScript } from '../node_modules/@vue/compiler-sfc/dist/compiler-sfc.cjs.js'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root=fileURLToPath(new URL('..',import.meta.url)),folder=await mkdtemp(join(tmpdir(),'cems-planner-photos-')),output=join(folder,'photos.mjs')
await build({stdin:{contents:`export {default as OutlineView} from '@/components/itinerary/OutlineView.vue';export {default as RecommendationCard} from '@/components/trip/RecommendationCard.vue';export {calls} from '@/utils/googlePlaceMedia';export {createRenderer,nextTick,h} from 'vue';export {locale} from '@/i18n';`,resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'esm',outfile:output,plugins:[{name:'photos',setup(b){
 b.onResolve({filter:/^@\/utils\/googlePlaceMedia$/},args=>({path:args.path,namespace:'photos'}))
 b.onLoad({filter:/.*/,namespace:'photos'},()=>({contents:`export const calls=[];export async function getGooglePlaceMedia(input){calls.push(input);return {url:'/api/places?action=photo&name=places/test/photos/reference',page:'https://maps.google.com/maps/place/test',title:input.name,source:'google',authors:[{name:'Photographer credit',url:'https://maps.google.com/maps/contrib/test'}]}}`,loader:'js'}))
 b.onResolve({filter:/.*/},args=>{
  if(args.path==='vue')return{path:join(root,'node_modules/vue/dist/vue.runtime.esm-bundler.js')}
  if(/(RouteWeather|DirectionsLink|TravelIcon)\.vue$/.test(args.path))return{path:args.path,namespace:'child'}
  if(args.path.startsWith('@/'))return{path:resolve(root,'src',args.path.slice(2)+(args.path.endsWith('.vue')?'':'.ts'))}
 })
 b.onLoad({filter:/.*/,namespace:'child'},()=>({contents:'export default {render(){return null}}',loader:'js'}))
 b.onLoad({filter:/\.vue$/},async args=>{const {descriptor}=parse(await readFile(args.path,'utf8'));return{contents:compileScript(descriptor,{id:'photos-test',inlineTemplate:true}).content,loader:'ts',resolveDir:dirname(args.path)}})
}}]})
const {OutlineView,RecommendationCard,calls,createRenderer,nextTick,h,locale}=await import(pathToFileURL(output).href)
locale.value='en-US'
const node=(type,text='')=>({type,text,props:{},children:[],parent:null})
const renderer=createRenderer({createElement:type=>node(type),createText:text=>node('#text',text),createComment:()=>node('#comment'),setText:(n,t)=>{n.text=t},setElementText:(n,t)=>{n.text=t;n.children=[]},parentNode:n=>n.parent,nextSibling:n=>n.parent?.children[n.parent.children.indexOf(n)+1]||null,insert(n,p,a){n.parent=p;const i=a?p.children.indexOf(a):-1;if(i<0)p.children.push(n);else p.children.splice(i,0,n)},remove(n){if(n.parent)n.parent.children.splice(n.parent.children.indexOf(n),1)},patchProp(n,k,old,v){n.props[k]=v}})
const all=(n,p)=>[...(p(n)?[n]:[]),...n.children.flatMap(c=>all(c,p))],text=n=>n.text+n.children.map(text).join('')
async function mount(component,props){calls.length=0;const host=node('root'),app=renderer.createApp({render:()=>h(component,props)});app.mount(host);for(let i=0;i<5;i++){await Promise.resolve();await nextTick()}return{app,host}}
const place={name:'Mount Rigi',category:'attraction',search_query:'Rigi Switzerland',description:'Mountain railway and lake views.',tips:'Check the selected service.',visit_duration:'Flexible',image_url:null,lat:47.0567,lon:8.4856}
function verifyPhoto(host){
 assert.ok(all(host,n=>n.type==='img').some(n=>n.props.src.startsWith('/api/places?action=photo')&&n.props.alt===place.name))
 assert.ok(text(host).includes('Google Maps · Mount Rigi'))
 assert.ok(all(host,n=>n.type==='a').some(n=>n.props.href==='https://maps.google.com/maps/contrib/test'&&text(n)==='Photographer credit'))
 assert.ok(text(host).includes(place.description))
 assert.deepEqual(calls.map(p=>[p.name,p.destination,p.lat,p.lon]),[[place.name,'Switzerland',place.lat,place.lon]])
}
test('shared recommendation cards keep Google photographs, descriptions, coordinates and author credits',async()=>{
 const view=await mount(RecommendationCard,{poi:{...place,reason:place.description},destination:'Switzerland',kind:'景点',selected:false})
 try{verifyPhoto(view.host)}finally{view.app.unmount()}
})
test('shared daily route results use the same attributed photo lookup when the demo has no stored image',async()=>{
 const outline={title:'Swiss route',destination:'Switzerland',summary:'Five-day case',days:[{date:'2026-10-08',theme:'Lakes',places:[place]}]}
 const view=await mount(OutlineView,{outline})
 try{verifyPhoto(view.host);assert.ok(text(view.host).includes(place.tips))}finally{view.app.unmount()}
})
test.after(()=>rm(folder,{recursive:true,force:true}))

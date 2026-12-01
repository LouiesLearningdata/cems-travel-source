import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../server/node_modules/esbuild/lib/main.js'
import { parse, compileScript } from '../node_modules/@vue/compiler-sfc/dist/compiler-sfc.cjs.js'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { segmentDirectionsUrl } from '../src/utils/mapSegment.ts'

const root=fileURLToPath(new URL('..',import.meta.url)),folder=await mkdtemp(join(tmpdir(),'cems-trip-map-')),output=join(folder,'map.mjs')
const mocks={
 'test:state':`export const state={markers:[],lines:[],opened:[],routeCalls:0,width:800,height:420,resize:null,fitCount:0};`,
 'element-plus':`export const ElMessage={warning(){},error(){}};`,
 '@/i18n':`import {ref} from 'vue';export const locale=ref('zh-CN'),t=(value,en)=>locale.value==='en-US'?(en||value):value;`,
 '@/i18n/legacy':`export const translateTemplate=(value,args)=>value.replace(/\\{(\\d+)\\}/g,(_,i)=>args[i]);`,
 '@/utils/mapTile':`export const availableProviders=()=>[{id:'google-roadmap',label:'Google Maps (English)'},{id:'google-satellite',label:'Google Satellite'}],getTileProvider=()=> 'google-roadmap',setTileProvider=()=>{},resolveTileConfig=async()=>({cfg:{url:'test',attribution:'Test',maxZoom:18},used:'google-roadmap'});`,
 '@/utils/route':`import {state} from 'test:state';export const hasRouteProvider=()=>true,planRoute=async()=>{state.routeCalls++;return null},ROUTE_SOURCE_LABEL={};`,
 '@/utils/geoLocation':`export const isSupported=()=>false,locateOnce=async()=>{throw Error('A segment must not ask for location')};`,
 '@/components/common/TravelPhoto.vue':`import {h} from 'vue';export default {props:['name','image','source','destination','lat','lon'],render(){return h('img',{src:this.image,alt:this.name,'data-photo-source':this.source,'data-destination':this.destination})}};`,
 '@/components/common/DirectionsLink.vue':`export default {render(){return null}};`,
 'leaflet':`import {state} from 'test:state';function item(type,coordinates,options){const element={attributes:{},events:{},setAttribute(k,v){this.attributes[k]=v},addEventListener(k,v){this.events[k]=v}};return {coordinates,options,events:{},tooltip:null,element,addTo(){if(type==='marker')state.markers.push(this);if(type==='line')state.lines.push(this);return this},on(k,v){this.events[k]=v;return this},off(){return this},bindTooltip(value,options){this.tooltip={value,options};return this},getElement(){return element}}};const map={setView(){return this},fitBounds(){state.fitCount++},panTo(){},invalidateSize(){},remove(){},removeLayer(){}};export default {map:()=>map,layerGroup:()=>({addTo(){return this},clearLayers(){state.markers=[];state.lines=[]}}),divIcon:value=>value,marker:(p,o)=>item('marker',p,o),polyline:(p,o)=>item('line',p,o),tileLayer:()=>{const layer=item('tile');layer.addTo=()=>{queueMicrotask(()=>layer.events.tileload?.());return layer};return layer},latLngBounds:()=>({extend(){},isValid:()=>true,getNorthEast:()=>({equals:()=>false}),getSouthWest:()=>({}),getCenter:()=>({})})};`,
}
await build({stdin:{contents:`export {default as MapView} from '@/components/trip/TripMapView.vue';export {state} from 'test:state';export {createRenderer,nextTick,reactive,h} from 'vue';`,resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'esm',outfile:output,plugins:[{name:'trip-map-test',setup(builder){
 builder.onResolve({filter:/.*/},args=>{if(Object.hasOwn(mocks,args.path))return{path:args.path,namespace:'mock'};if(args.path==='vue')return{path:join(root,'node_modules/vue/dist/vue.runtime.esm-bundler.js')};if(args.path.endsWith('.css'))return{path:args.path,namespace:'empty'};if(args.path.startsWith('@/'))return{path:resolve(root,'src',args.path.slice(2)+(args.path.endsWith('.vue')?'':'.ts'))}})
 builder.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:mocks[args.path],loader:'js'}))
 builder.onLoad({filter:/.*/,namespace:'empty'},()=>({contents:'',loader:'js'}))
 builder.onLoad({filter:/\.vue$/},async args=>{const {descriptor}=parse(await readFile(args.path,'utf8'));return{contents:compileScript(descriptor,{id:'trip-map-test',inlineTemplate:true}).content,loader:'ts',resolveDir:dirname(args.path)}})
}}]})
const {MapView,state,createRenderer,nextTick,reactive,h}=await import(pathToFileURL(output).href)
globalThis.Document=class{};globalThis.ShadowRoot=class{};globalThis.document={activeElement:null,createElement:()=>({textContent:''})};globalThis.window={setTimeout,open:(...args)=>state.opened.push(args)};globalThis.ResizeObserver=class{constructor(callback){state.resize=callback}observe(){}disconnect(){}}
function node(type,text=''){return{type,text,props:{},children:[],parent:null,get clientWidth(){return state.width},get clientHeight(){return state.height},getRootNode(){return document},addEventListener(){},removeEventListener(){},setAttribute(){},removeAttribute(){},get tagName(){return type.toUpperCase()},get options(){return this.children.filter(n=>n.type==='option')}}}
const renderer=createRenderer({createElement:type=>node(type),createText:text=>node('#text',text),createComment:()=>node('#comment'),setText:(n,t)=>n.text=t,setElementText:(n,t)=>{n.text=t;n.children=[]},parentNode:n=>n.parent,nextSibling:n=>n.parent?.children[n.parent.children.indexOf(n)+1]||null,insert(n,p,a){n.parent=p;const i=a?p.children.indexOf(a):-1;if(i<0)p.children.push(n);else p.children.splice(i,0,n)},remove(n){if(n.parent)n.parent.children.splice(n.parent.children.indexOf(n),1)},patchProp(n,k,old,v){n.props[k]=v}})
const text=n=>n.text+n.children.map(text).join(''),all=(n,p)=>[...(p(n)?[n]:[]),...n.children.flatMap(c=>all(c,p))]
async function flush(){for(let i=0;i<14;i++){await Promise.resolve();await nextTick()}}
const days=()=>[{date:'2026-10-17',items:[{id:1,name:'Pizol base',lat:47,lon:9,description:'A mountain starting point',image_url:'https://example.com/pizol.jpg',transport_to_next:{mode:'步行',duration:'约20分钟',cost:'0'}},{id:2,name:'Lake viewpoint',lat:47.01,lon:9.01,description:'A quiet viewpoint'},{id:3,name:'Village',lat:47.02,lon:9.03}]}]
async function start(extra={}){state.opened=[];state.routeCalls=0;const props=reactive({days:days(),destination:'St. Gallen',...extra}),host=node('root'),app=renderer.createApp({render:()=>h(MapView,props)});app.mount(host);await flush();return{app,host,props}}

test('a hidden planner map waits for a nonzero container before fitting bounds',async()=>{
 state.width=0;state.height=0;state.fitCount=0
 const {app}=await start()
 try{assert.equal(state.fitCount,0);state.width=800;state.height=420;state.resize([{contentRect:{width:800,height:420}}]);await flush();assert.equal(state.fitCount,1);assert.equal(state.markers.length,3)}finally{app.unmount();state.width=800;state.height=420}
})

test('planning map shows point markers and straight dashed connectors without permanent transport labels, stats or route estimates',async()=>{
 const {app,host}=await start();try{assert.equal(state.markers.length,3);const connectors=state.lines.filter(l=>l.options.dashArray);assert.equal(connectors.length,2);assert.deepEqual(connectors[0].coordinates,[[47,9],[47.01,9.01]]);assert.equal(state.routeCalls,0);assert.ok(state.lines.every(line=>!line.tooltip?.options.permanent));assert.ok(!text(host).includes('约20分钟'));assert.equal(all(host,n=>n.props.class==='tm-stats').length,0)}finally{app.unmount()}
})

test('selecting a marker shows that exact attraction photo and information, including the parent-selected marker',async()=>{
 const {app,host,props}=await start();try{state.markers[0].events.click();await flush();assert.ok(text(host).includes('A mountain starting point'));assert.ok(all(host,n=>n.type==='img').some(n=>n.props.src==='https://example.com/pizol.jpg'&&n.props.alt==='Pizol base'));assert.ok(!text(host).includes('约20分钟'));props.selectedId=2;await flush();assert.ok(text(host).includes('A quiet viewpoint'));const photo=all(host,n=>n.type==='img')[0];assert.equal(photo.props.alt,'Lake viewpoint');assert.equal(photo.props['data-photo-source'],'google');assert.equal(photo.props['data-destination'],'St. Gallen')}finally{app.unmount()}
})

test('clicking and keyboard-activating the segment opens Google directions between its two stops',async()=>{
 const {app}=await start();try{const link=state.lines.find(l=>l.options.className==='tm-route-link');assert.equal(link.element.attributes.role,'link');assert.equal(link.element.attributes.tabindex,'0');link.events.click();const url=new URL(state.opened[0][0]);assert.equal(url.searchParams.get('origin'),'47,9');assert.equal(url.searchParams.get('destination'),'47.01,9.01');assert.equal(url.searchParams.get('travelmode'),'walking');assert.equal(state.opened[0][2],'noopener,noreferrer');let prevented=false;link.element.events.keydown({key:'Enter',preventDefault(){prevented=true}});assert.equal(state.opened.length,2);assert.ok(prevented)}finally{app.unmount()}
})

test('date changes remove the previous point card and never connect stops from different days',async()=>{
 const more=[...days(),{date:'2026-10-18',items:[{id:4,name:'Other day',lat:46,lon:8}]}];const {app,host,props}=await start({days:more});try{assert.equal(state.lines.filter(l=>l.options.dashArray).length,2);state.markers[0].events.click();await flush();assert.ok(text(host).includes('A mountain starting point'));props.activeDate='2026-10-18';await flush();assert.equal(state.markers.length,1);assert.equal(state.lines.length,0);assert.ok(!text(host).includes('A mountain starting point'))}finally{app.unmount()}
})

test('map connections skip dishes and restaurants without borrowing their transport mode',async()=>{
 const items=[{id:1,name:'苏黎世（Zurich）',lat:47.37,lon:8.54,category:'attraction',transport_to_next:{mode:'步行',from:'苏黎世（Zurich）',to:'苏黎世小牛肉（Zürcher Geschnetzeltes）'}},{id:2,name:'苏黎世小牛肉（Zürcher Geschnetzeltes）',lat:47.38,lon:8.55,category:'attraction'},{id:3,name:'卢塞恩（Lucerne）',lat:47.05,lon:8.3,category:'attraction'},{id:4,name:'Riverside restaurant',lat:47.06,lon:8.31,category:'food'},{id:5,name:'巧克力博物馆（Chocolate Museum）',lat:47.07,lon:8.32,category:'attraction'}]
 const {app}=await start({days:[{date:'2026-10-17',items}]});try{assert.deepEqual(state.markers.map(marker=>marker.tooltip.value.textContent),['Zurich','Lucerne','Chocolate Museum']);assert.ok(state.markers.every(marker=>marker.options.title===undefined),'no native browser tooltip');const link=state.lines.find(line=>line.options.className==='tm-route-link');link.events.click();const url=new URL(state.opened[0][0]);assert.equal(url.searchParams.get('destination'),'47.05,8.3');assert.equal(url.searchParams.get('travelmode'),null)}finally{app.unmount()}
})

test('segment hover shows separate origin and destination rows inside the map instead of a long floating tooltip',async()=>{
 const {app,host}=await start({days:[{date:'2026-10-17',items:[{name:'苏黎世（Zurich）',lat:47.37,lon:8.54},{name:'卢塞恩（Lucerne）',lat:47.05,lon:8.3}]}]});try{const link=state.lines.find(line=>line.options.className==='tm-route-link');link.events.mouseover();await flush();assert.ok(text(host).includes('From'));assert.ok(text(host).includes('To'));assert.ok(text(host).includes('Zurich'));assert.ok(text(host).includes('Lucerne'));assert.ok(!text(host).includes('苏黎世'));assert.ok(!text(host).includes('卢塞恩'));assert.equal(link.tooltip,null);link.events.mouseout();await flush();assert.equal(all(host,node=>node.props.class==='tm-leg-preview').length,0)}finally{app.unmount()}
})

test('segment links preserve both coordinates and select the appropriate Google transport mode',()=>{
 const from={name:'From',lat:0,lon:0},to={name:'To',lat:47.1,lon:9.1};for(const [mode,expected]of[['徒步','walking'],['car','driving'],['火车','transit'],['缆车',null],['',null]]){const url=new URL(segmentDirectionsUrl(from,to,mode));assert.equal(url.searchParams.get('origin'),'0,0');assert.equal(url.searchParams.get('destination'),'47.1,9.1');assert.equal(url.searchParams.get('travelmode'),expected)}assert.throws(()=>segmentDirectionsUrl({...from,lat:91},to))
})

test.after(()=>rm(folder,{recursive:true,force:true}))

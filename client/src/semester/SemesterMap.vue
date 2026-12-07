<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref,watch} from 'vue'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import {resolveTileConfig} from '@/utils/mapTile'
import {t,locale} from '@/i18n'
export interface SemesterMapPoint {id:string;name:string;latitude:number;longitude:number;kind:'school'|'city'|'wish'|'candidate';rank?:number}
const props=defineProps<{points:SemesterMapPoint[];selectedId:string}>()
const emit=defineEmits<{select:[id:string]}>()
const host=ref<HTMLElement>(),error=ref('')
let map:L.Map|undefined,markers:L.LayerGroup|undefined,observer:ResizeObserver|undefined,shape=''
function fit(){if(!map)return;if(props.points.length)map.fitBounds(L.latLngBounds(props.points.map(p=>[p.latitude,p.longitude])),{padding:[55,55],maxZoom:13,animate:false});else map.setView([49,10],4,{animate:false})}
function draw(){if(!map||!markers)return;markers.clearLayers();const next=JSON.stringify(props.points.map(p=>[p.id,p.latitude,p.longitude]));
 for(const p of props.points){const node=document.createElement('div');node.className='semester-map-pin '+p.kind+(p.id===props.selectedId?' selected':'');node.textContent=p.kind==='school'?t('学校','School'):p.kind==='city'?t('基地','Base'):p.kind==='candidate'?'?':String(p.rank||'');const label=document.createElement('span');label.textContent=p.name;L.marker([p.latitude,p.longitude],{title:p.name,keyboard:true,icon:L.divIcon({html:node,className:'semester-map-marker',iconSize:[44,34],iconAnchor:[22,34]})}).bindTooltip(label).on('click',()=>emit('select',p.id)).addTo(markers)}
 if(shape!==next){shape=next;fit()}
}
onMounted(async()=>{if(!host.value)return;map=L.map(host.value,{minZoom:2,maxZoom:19,scrollWheelZoom:false}).setView([49,10],4);map.zoomControl.setPosition('topright');markers=L.layerGroup().addTo(map);observer=new ResizeObserver(()=>map?.invalidateSize());observer.observe(host.value);draw();try{const {cfg}=await resolveTileConfig('light','google-roadmap');if(map)L.tileLayer(cfg.url,{attribution:cfg.attribution,maxZoom:cfg.maxZoom,...(cfg.tileSize?{tileSize:cfg.tileSize}:{}),...(cfg.zoomOffset!==undefined?{zoomOffset:cfg.zoomOffset}:{})}).on('tileerror',()=>{error.value=t('地图加载失败，可重试或继续查看排行。','Map unavailable. Retry or use the ranking.')}).addTo(map)}catch{error.value=t('地图加载失败，可重试或继续查看排行。','Map unavailable. Retry or use the ranking.')}})
watch(()=>props.points,draw,{deep:true});watch(locale,draw)
watch(()=>props.selectedId,id=>{draw();const point=props.points.find(p=>p.id===id);if(point)map?.setView([point.latitude,point.longitude],Math.max(map.getZoom(),10),{animate:false})})
onBeforeUnmount(()=>{observer?.disconnect();map?.remove();map=undefined})
defineExpose({fit})
</script>
<template><div class="semester-map"><div ref="host" class="semester-map-canvas" :aria-label="t('学校与心愿城市 Google 地图','Google map of your school and wish cities')"/><div class="semester-map-legend"><span class="school">{{ t('学校','School') }}</span><span class="city">{{ t('出发城市','Base city') }}</span><span class="wish">{{ t('心愿排行','Wish ranking') }}</span><button type="button" @click="fit">{{ t('查看全图','Fit all') }}</button></div><p v-if="error" class="semester-map-error" role="status">{{ error }}</p></div></template>
<style scoped>
.semester-map{height:100%;min-height:480px;position:relative;background:var(--tt-map-ground)}.semester-map-canvas{height:100%;min-height:480px}.semester-map-legend{position:absolute;z-index:500;left:16px;right:16px;bottom:28px;display:flex;align-items:center;flex-wrap:wrap;gap:14px;padding:11px 14px;background:var(--tt-surface);border-radius:8px;font-size:11px;color:var(--tt-ink)}.semester-map-legend span:before{content:'';display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;background:var(--tt-accent)}.semester-map-legend .school:before{background:var(--tt-ink)}.semester-map-legend .city:before{background:#4f7b6a}.semester-map-legend button{border:0;background:none;color:inherit;cursor:pointer;margin-left:auto;font:inherit;min-height:28px}.semester-map-error{position:absolute;left:16px;right:16px;top:14px;z-index:500;background:var(--tt-surface);font-size:12px;padding:10px;border-radius:6px}:deep(.semester-map-pin){display:grid;place-items:center;min-width:38px;height:32px;max-width:68px;padding:0 6px;border-radius:8px 8px 8px 0;background:var(--tt-accent);color:#fff;font:600 12px 'DM Sans','Noto Sans SC',sans-serif;border:2px solid var(--tt-surface);box-shadow:0 2px 8px color-mix(in srgb, var(--tt-ink) 19%, transparent)}:deep(.semester-map-pin.school){background:var(--tt-ink)}:deep(.semester-map-pin.city){background:#4f7b6a}:deep(.semester-map-pin.candidate){background:#6c7580}:deep(.semester-map-pin.selected){outline:3px solid var(--tt-ink);outline-offset:3px}@media(max-width:760px){.semester-map,.semester-map-canvas{min-height:440px}.semester-map-legend{left:10px;right:10px;gap:9px}}
</style>

<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref,watch} from 'vue'
import L from 'leaflet'
import {getTileProvider,resolveTileConfig} from '@/utils/mapTile'
import {t} from '@/i18n'
import type {StoryPoint} from '../../../server/shared/routeStories'
import 'leaflet/dist/leaflet.css'
const props=withDefaults(defineProps<{points:StoryPoint[];photoUrls?:Record<string,string>;selectedId?:string;day?:number;mini?:boolean;countries?:{code:string;name:string;latitude:number;longitude:number;count:number}[]}>(),{mini:false,day:0})
const emit=defineEmits<{select:[id:string];country:[code:string]}>()
const host=ref<HTMLElement|null>(null),error=ref('')
let map:L.Map|null=null,layer:L.LayerGroup|null=null,observer:ResizeObserver|null=null,lastShape=''
const colors=['#C79235','#226E79','#A1553C','#566A3E','#5A6689']
function fit(){if(!map)return;const points=props.points.filter(p=>p.latitude!==null&&p.longitude!==null&&(!props.day||props.mini||p.day===props.day));if(points.length)map.fitBounds(L.latLngBounds(points.map(p=>[p.latitude!,p.longitude!])),{padding:props.mini?[12,12]:[80,90],maxZoom:props.mini?7:13,animate:false});else map.setView([50,12],4,{animate:false})}
defineExpose({fit})
function draw(){if(!map||!layer)return;layer.clearLayers();const shape=JSON.stringify([props.points.map(p=>[p.id,p.latitude,p.longitude,p.day]),props.day]);
 if(!props.points.length){for(const c of props.countries||[]){const el=document.createElement('div');el.className='route-country-label';el.textContent=`${c.name} · ${c.count}`;L.marker([c.latitude,c.longitude],{icon:L.divIcon({html:el,className:'route-country',iconSize:[135,32]}),title:c.name,keyboard:true}).on('click',()=>emit('country',c.code)).addTo(layer)}if(shape!==lastShape)fit();lastShape=shape;return}
 const points=[...props.points].sort((a,b)=>a.day-b.day||a.start.localeCompare(b.start));
 for(let index=0;index<points.length;index++){const p=points[index]!;if(p.latitude===null||p.longitude===null||(!props.mini&&props.day&&props.day!==p.day))continue;
 const previous=points[index-1];if(previous&&previous.latitude!==null&&previous.longitude!==null&&(!props.day||props.mini||previous.day===props.day))L.polyline([[previous.latitude,previous.longitude],[p.latitude,p.longitude]],{color:colors[(p.day-1)%colors.length],weight:props.mini?2:3,dashArray:'6 6',opacity:.8,interactive:false}).addTo(layer);
 const el=document.createElement('div');el.className='route-stop-symbol'+(props.selectedId===p.id?' selected':'');el.style.setProperty('--route-day',colors[(p.day-1)%colors.length]!);const photo=p.photos[0],url=photo&&props.photoUrls?.[photo.path];
 if(url&&!props.mini){const img=document.createElement('img');img.src=url;img.alt=photo.caption||p.name;img.referrerPolicy='no-referrer';el.append(img)}const number=document.createElement('span');number.textContent=String(index+1);el.append(number);
 const label=document.createElement('span');label.textContent=p.name;
 L.marker([p.latitude,p.longitude],{icon:L.divIcon({html:el,className:'route-stop-marker',iconSize:props.mini?[17,17]:[42,42],iconAnchor:props.mini?[8,8]:[21,42]}),title:`${index+1}. ${p.name}`,keyboard:!props.mini}).bindTooltip(label).on('click',()=>emit('select',p.id)).addTo(layer);
 }
 if(shape!==lastShape){lastShape=shape;fit()}
}
onMounted(async()=>{if(!host.value)return;map=L.map(host.value,{zoomControl:!props.mini,attributionControl:!props.mini,minZoom:2,maxZoom:19,scrollWheelZoom:!props.mini,dragging:!props.mini,doubleClickZoom:!props.mini,touchZoom:!props.mini,boxZoom:!props.mini,keyboard:!props.mini}).setView([50,12],4);if(!props.mini)map.zoomControl.setPosition('topright');layer=L.layerGroup().addTo(map);draw();observer=new ResizeObserver(()=>{map?.invalidateSize();});observer.observe(host.value);try{const{cfg}=await resolveTileConfig('light',getTileProvider());if(map)L.tileLayer(cfg.url,{attribution:cfg.attribution,maxZoom:cfg.maxZoom,...(cfg.tileSize===undefined?{}:{tileSize:cfg.tileSize}),...(cfg.zoomOffset===undefined?{}:{zoomOffset:cfg.zoomOffset}),...(cfg.subdomains===undefined?{}:{subdomains:cfg.subdomains})}).on('tileerror',()=>{error.value=t('底图暂不可用，路线与地点列表仍可查看。','Basemap unavailable. Your route and stop list remain available.')}).addTo(map)}catch{error.value=t('底图暂不可用，路线与地点列表仍可查看。','Basemap unavailable. Your route and stop list remain available.')}})
watch(()=>[props.points,props.day,props.photoUrls,props.selectedId,props.countries],draw,{deep:true})
watch(()=>props.selectedId,id=>{if(props.mini)return;const p=props.points.find(p=>p.id===id);if(p?.latitude!==null&&p?.longitude!==null&&p?.latitude!==undefined&&p?.longitude!==undefined)map?.setView([p.latitude,p.longitude],Math.max(map.getZoom(),11),{animate:false})})
onBeforeUnmount(()=>{observer?.disconnect();map?.remove();map=null})
</script>
<template><div class="route-map-surface" :class="{mini}"><div ref="host" class="route-leaflet" :aria-label="mini?t('整条路线缩略图','Whole-route minimap'):t('全屏同学路线地图','Fullscreen peer route map')" /><p v-if="error&&!mini" class="route-map-error" role="status">{{ error }}</p></div></template>
<style scoped>.route-map-surface,.route-leaflet{width:100%;height:100%;background:#E9EEF0}.route-map-surface{position:relative}.route-map-error{position:absolute;bottom:25px;right:15px;max-width:260px;z-index:700;background:var(--tt-surface);padding:8px;font-size:11px;color:var(--tt-ink)}:deep(.route-stop-symbol){width:40px;height:40px;border:3px solid var(--route-day);background:#FAF8F1;border-radius:8px;position:relative;box-shadow:0 2px 10px #16284B33;display:grid;place-items:center;color:#16284B;font:700 15px 'DM Sans',sans-serif}:deep(.route-stop-symbol img){width:100%;height:100%;object-fit:cover;border-radius:4px}:deep(.route-stop-symbol:has(img) span){position:absolute;bottom:-8px;right:-8px;border-radius:50%;background:var(--route-day);color:white;width:23px;height:23px;display:grid;place-items:center;font-size:12px}:deep(.route-stop-symbol.selected){outline:3px solid #16284B;outline-offset:3px}:deep(.route-country-label){white-space:nowrap;background:#16284B;color:#fff;border:2px solid #FAF8F1;border-radius:5px;padding:7px 10px;font:600 12px 'DM Sans','Noto Sans SC',sans-serif;box-shadow:0 3px 12px #16284B33}.mini :deep(.route-stop-symbol){width:15px;height:15px;border-width:2px;border-radius:50%;font-size:8px;box-shadow:none}.mini :deep(.route-stop-symbol.selected){outline-width:1px;outline-offset:1px}.mini :deep(.leaflet-container){cursor:default}.route-leaflet :deep(.leaflet-control-attribution){font-size:9px}</style>

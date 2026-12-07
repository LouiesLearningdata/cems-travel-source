<script setup lang="ts">
import { t } from '@/i18n'
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import L from 'leaflet'
import { englishMapPlaceLabel } from '@/utils/mapPlaces'
import { getTileProvider,resolveTileConfig } from '@/utils/mapTile'
import { placeCategories } from './placeCategories'
import type { Place } from '../../../server/shared/travel'
import 'leaflet/dist/leaflet.css'
interface MapPoint {id:string;name:string;localName?:string;latitude:number|null;longitude:number|null;selected?:boolean;category?:Place['category'];order?:number}
const props=withDefaults(defineProps<{ points:MapPoint[]; focusId?:string|null; highlightId?:string|null; pickable?:boolean; connectPoints?:boolean; center?:{latitude:number;longitude:number}|null; fitMaxZoom?:number; tall?:boolean }>(),{pickable:false,fitMaxZoom:12})
const emit=defineEmits<{pick:[latitude:number,longitude:number]}>(),host=ref<HTMLElement|null>(null),error=ref('')
const europeBounds=L.latLngBounds([[34,-25],[72,45]])
let map:L.Map|null=null,layer:L.LayerGroup|null=null
function draw(){
  if(!map||!layer)return
  map.invalidateSize({animate:false})
  layer.clearLayers()
  const bounds=L.latLngBounds([])
  if(props.connectPoints){
    const path=props.points.flatMap(({latitude,longitude})=>latitude!==null&&longitude!==null&&Number.isFinite(latitude)&&Number.isFinite(longitude)?[L.latLng(latitude,longitude)]:[])
    if(path.length>1)L.polyline(path,{color:'#F87808',weight:3,opacity:.82,dashArray:'5 5',interactive:false}).addTo(layer)
  }
  let focused:L.CircleMarker|undefined
  for(const point of props.points){
    const {latitude,longitude}=point
    if(latitude===null||longitude===null||!Number.isFinite(latitude)||!Number.isFinite(longitude))continue
    const position=L.latLng(latitude,longitude)
    bounds.extend(position)
    const active=point.id===props.focusId
    const categoryColor=point.category?placeCategories[point.category].color:undefined
    const label=document.createElement('span')
    label.textContent=englishMapPlaceLabel({name:point.localName||point.name},point.name)
    if(point.order!==undefined){
      const highlighted=point.id===props.highlightId
      const pin=document.createElement('span')
      pin.textContent=String(point.order)
      L.marker(position,{keyboard:false,zIndexOffset:highlighted?1000:0,icon:L.divIcon({className:'route-pin'+(highlighted?' is-highlighted':''),html:pin.outerHTML,iconSize:[28,28],iconAnchor:[14,14]})})
        .bindTooltip(label,highlighted?{permanent:true,direction:'top',offset:[0,-16],opacity:1}:{direction:'top',offset:[0,-16]}).addTo(layer)
      continue
    }
    const marker=L.circleMarker(position,{
      radius:active?11:point.selected?8:5,
      color:active?'#D9392A':categoryColor?'#FFF8F3':point.selected?'#F87808':'#D9392A',
      fillColor:categoryColor||(active||point.selected?'#F87808':'#FFF8F3'),
      fillOpacity:1,
      weight:active?3:2,
      className:active?'place-pin-focused':'',
    }).bindTooltip(label,active?{permanent:true,direction:'top',offset:[0,-13],opacity:1}:{}).addTo(layer)
    if(active)focused=marker
  }
  if(props.center)bounds.extend([props.center.latitude,props.center.longitude])
  if(bounds.isValid()&&!europeBounds.contains(bounds)){
    map.setMaxBounds(L.latLngBounds(europeBounds.getSouthWest(),europeBounds.getNorthEast()).extend(bounds).pad(.1))
  }
  if(focused){
    const position=focused.getLatLng()
    map.setView(position,Math.max(map.getZoom(),15),{animate:false})
    focused.bringToFront()
  }else if(bounds.isValid())map.fitBounds(bounds,{padding:[40,40],maxZoom:props.fitMaxZoom,animate:false})
}
onMounted(async()=>{if(!host.value)return;map=L.map(host.value,{maxBounds:europeBounds,maxBoundsViscosity:1,minZoom:3,maxZoom:18,scrollWheelZoom:false}).setView([47,9],6);layer=L.layerGroup().addTo(map);map.on('click',e=>{if(props.pickable)emit('pick',Number(e.latlng.lat.toFixed(6)),Number(e.latlng.lng.toFixed(6)))});draw();try{const{cfg}=await resolveTileConfig('light',getTileProvider());if(map)L.tileLayer(cfg.url,{attribution:cfg.attribution,maxZoom:cfg.maxZoom}).on('tileerror',()=>{error.value='The English basemap is unavailable; the place list and coordinates are still available.'}).addTo(map)}catch(cause){error.value=cause instanceof Error?cause.message:'The English basemap could not load.'}})
watch([()=>props.points,()=>props.focusId,()=>props.connectPoints,()=>props.center],draw,{deep:true})
watch(()=>props.highlightId,()=>{if(!map||!layer)return;const center=map.getCenter(),zoom=map.getZoom();draw();map.setView(center,zoom,{animate:false})})
onBeforeUnmount(()=>{map?.remove();map=null})
defineExpose({refocus:draw})
</script>
<template><div><div ref="host" class="places-map" :class="{tall}" :aria-label="pickable?t('欧洲选点地图，点击填入坐标'):t('所选地点地图')" /><p v-if="error" class="muted" role="status">{{ t(error) }}</p><p v-if="pickable" class="muted">{{ t("点击地图设置位置，也可以在下方直接填写经纬度。") }}</p></div></template>
<style>.route-pin{display:grid;place-items:center}.route-pin span{display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:var(--tt-ink);color:var(--tt-bg);border:2px solid var(--tt-bg);box-shadow:0 2px 6px rgb(28 14 8 / .35);font:700 12px 'DM Sans',sans-serif}.route-pin.is-highlighted span{width:32px;height:32px;margin:-2px;background:var(--tt-accent);color:var(--tt-ink)}</style>
<style scoped>.places-map.tall{height:100%;min-height:320px}.places-map{height:330px;width:100%;border-radius:6px;background:var(--tt-map-ground);position:relative;z-index:0;border:1px solid var(--tt-border)}@media(max-width:600px){.places-map{height:280px}}</style>

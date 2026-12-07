<script setup lang="ts">
import { t, locale } from '@/i18n'
import { localizeCatalogPlace } from '@/i18n/content'
import { computed,onMounted,onBeforeUnmount,ref,watch } from 'vue'
import { catalogFor,releasedPlace } from '../../../server/shared/catalog'
import { api,publishedPlaces,placePhotos,guidePhotoUrl,type GuidePhoto } from './service'
import { destinationInfo, plannedPlaceIds, type Place, type TripData } from '../../../server/shared/travel'
import TravelPlacesMap from './TravelPlacesMap.vue'
import { placeCategories } from './placeCategories'
import TravelIcon from '@/components/common/TravelIcon.vue'
import DirectionsLink from '@/components/common/DirectionsLink.vue'
import GooglePlaceRating from './GooglePlaceRating.vue'
const props=defineProps<{modelValue:TripData;editable:boolean;tripId?:string;routeCategory?:Place['category'];focusPlace?:string;generating?:boolean;suggested?:Place[]}>()
const emit=defineEmits<{ 'update:modelValue':[TripData];plan:[];generate:[] }>()
const search=ref(''),category=ref<Place['category']|'all'>('all'),selectedOnly=ref(false),pageSize=ref(12)
const detailId=ref<string|null>(null),mapAside=ref<HTMLElement>()
const placeMap=ref<InstanceType<typeof TravelPlacesMap>>()
const released=ref<Place[]>([]),releaseError=ref(''),discovered=ref<Place[]>([]),discovering=ref(false)
let discoveryController:AbortController|undefined
async function discover(){if(!props.tripId||discovering.value)return;discoveryController?.abort();discoveryController=new AbortController();const signal=discoveryController.signal;discovering.value=true;releaseError.value='';try{const result=await api<{places:Place[]}>('/trips/'+props.tripId+'/discover',{query:search.value.trim(),locale:locale.value},{signal,timeoutMs:90000});if(signal.aborted)return;const merged=new Map([...discovered.value,...result.places].map(p=>[p.id,p]));discovered.value=[...merged.values()]}catch(error){if(!signal.aborted)releaseError.value=error instanceof Error?error.message:t('地图地点暂未加载','Map places unavailable')}finally{if(!signal.aborted)discovering.value=false}}
onBeforeUnmount(()=>discoveryController?.abort())
/* Catalog places without a licensed photo get a replacement found by the travel agent (Google Places, then Wikimedia Commons). */
const extraPhotos=ref<Record<string,GuidePhoto|null>>({}),photoController=new AbortController()
onBeforeUnmount(()=>photoController.abort())
const brokenPhotos=ref<Set<string>>(new Set())
/* Photo order comes from the server (saved photo → Wikipedia → Commons → Unsplash → Pexels → Google); catalog photos are the fallback. */
function photoChoices(place:Place){
  const found=extraPhotos.value[place.id],list:{key:string;src:string;credit:string;page:string}[]=[]
  if(found)list.push({key:'found',src:guidePhotoUrl(found),credit:found.credit,page:found.creditUrl})
  if(place.googlePhoto)list.push({key:'gplace',src:guidePhotoUrl({url:'/api/places?action=photo&name='+encodeURIComponent(place.googlePhoto.name)+'&w=800',credit:'',creditUrl:'',kind:'google'}),credit:(place.googlePhoto.authors[0]?.name?place.googlePhoto.authors[0].name+' · ':'')+'Google Maps',page:place.googlePhoto.authors[0]?.url||''})
  if(place.photo)list.push({key:'own',src:place.photo.url,credit:place.photo.license+' · '+place.photo.author.slice(0,70),page:place.photo.page})
  return list.filter(choice=>!brokenPhotos.value.has(place.id+':'+choice.key))
}
function photoPending(place:Place){return catalog.value.some(item=>item.id===place.id)&&!(place.id in extraPhotos.value)}
function photoOf(place:Place){if(photoPending(place))return null;return photoChoices(place)[0]||null}
function photoBroken(place:Place){const current=photoOf(place);if(current)brokenPhotos.value=new Set([...brokenPhotos.value,place.id+':'+current.key])}
const catalog=computed(()=>catalogFor(props.modelValue.destination))
const places=computed(()=>[...new Map([...catalog.value.map(localizeCatalogPlace),...released.value.filter(p=>p.destination===props.modelValue.destination),
  ...(props.suggested??[]).filter(p=>p.destination===props.modelValue.destination&&!catalog.value.some(item=>item.id===p.id)),...discovered.value].map(place=>[place.id,place])).values()])
watch(()=>props.tripId&&catalog.value.map(place=>place.id).join(','),value=>{if(!value||!props.tripId)return;const ids=value.split(',').filter(id=>!(id in extraPhotos.value));if(!ids.length)return;const batch=ids.slice(0,24);placePhotos(props.tripId,batch,photoController.signal).then(({photos})=>{extraPhotos.value={...extraPhotos.value,...Object.fromEntries(batch.map(id=>[id,photos[id]??null]))}}).catch(()=>{if(!photoController.signal.aborted)extraPhotos.value={...extraPhotos.value,...Object.fromEntries(batch.map(id=>[id,null]))}})},{immediate:true})
const selected=computed(()=>places.value.filter(p=>['want','must'].includes(props.modelValue.selected[p.id])))
const ratingDestination=computed(()=>props.modelValue.customDestination?.city || destinationInfo[props.modelValue.destination].local)
const planIds=computed(()=>plannedPlaceIds(props.modelValue))
const visibleSelections=computed(()=>props.routeCategory?planIds.value:new Set(selected.value.map(place=>place.id)))
function ratingPlace(place:Place){return catalog.value.find(original=>original.id===place.id) || place}
const detail=computed(()=>places.value.find(p=>p.id===detailId.value))
function matchesCategory(place:Place){return category.value==='all'||place.category===category.value}
function showCategory(value:Place['category']|'all'){
  category.value=value
  if(detail.value&&!matchesCategory(detail.value))detailId.value=null
}
watch(()=>props.routeCategory,value=>{
  showCategory(value||'all')
  selectedOnly.value=Boolean(value)
  search.value=''
  pageSize.value=12
},{immediate:true})
const guidedPlace=computed(()=>places.value.find(place=>place.id===props.focusPlace))
watch(()=>guidedPlace.value?.id,id=>{
  if(!id)return
  showCategory('all')
  selectedOnly.value=false
  search.value=''
  detailId.value=id
},{immediate:true})
const mapPoints=computed(()=>{
  const points=places.value.filter(p=>visibleSelections.value.has(p.id)&&matchesCategory(p)).map(p=>({...p,selected:true}))
  const active=detail.value
  if(active&&!points.some(p=>p.id===active.id))points.push({...active,selected:false})
  return points
})
const detailHasCoordinates=computed(()=>Number.isFinite(detail.value?.latitude)&&Number.isFinite(detail.value?.longitude))
function openPlace(place:Place){
  if(detailId.value===place.id)placeMap.value?.refocus()
  else detailId.value=place.id
  if(window.matchMedia('(max-width: 950px)').matches){
    const behavior=window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'
    mapAside.value?.scrollIntoView({block:'start',behavior})
  }
}
onMounted(async()=>{if(props.modelValue.destination==='custom'||[...Object.keys(props.modelValue.selected),...planIds.value].some(id=>id.startsWith('google:')))void discover();try{released.value=(await publishedPlaces()).map(releasedPlace)}catch(e){releaseError.value=e instanceof Error?e.message:t('已发布投稿暂未加载')}})
const unresolved=computed(()=>discovering.value?[]:Object.keys(props.modelValue.selected).filter(id=>id.startsWith('google:')&&['want','must'].includes(props.modelValue.selected[id])&&!places.value.some(p=>p.id===id)))
function removeUnresolved(id:string){const selected={...props.modelValue.selected};delete selected[id];emit('update:modelValue',{...props.modelValue,selected})}
const filtered=computed(()=>{
  const matching=places.value.filter(p=>matchesCategory(p)&&(!selectedOnly.value||visibleSelections.value.has(p.id))&&(!search.value||[p.name,p.localName,p.region,p.base,...p.tags].join(' ').toLowerCase().includes(search.value.toLowerCase())))
  const index=matching.findIndex(place=>place.id===props.focusPlace)
  if(index>0)matching.unshift(matching.splice(index,1)[0]!)
  return matching
})
function choose(p:Place,value:'want'|'must'|'skip'){emit('update:modelValue',{...props.modelValue,selected:{...props.modelValue.selected,[p.id]:props.modelValue.selected[p.id]===value?undefined:value} as TripData['selected']})}
</script>
<template><section id="trip-places"><header class="section-head">
  <div><h2>{{ t('景点','Places') }}</h2><p class="muted">{{ places.length }} {{ t('个景点','places') }} · {{ t('已选','Selected') }} {{ selected.length }}</p></div>
  <div class="row">
    <label class="checkline"><input v-model="selectedOnly" type="checkbox" />{{ routeCategory?t('只看本次路线','This itinerary only'):t('只看已选') }}</label>
    <button v-if="tripId&&selected.length&&(editable||generating)&&!routeCategory" type="button" class="btn primary small" :disabled="generating" @click="emit('generate')">{{ generating?t('正在生成日程…','Building itinerary…'):t('按所选景点排日程','Build from selected places') }}</button>
    <button v-else-if="tripId" type="button" class="btn small" @click="emit('plan')">{{ t('查看行程','View itinerary') }}</button>
  </div>
</header><p v-if="releaseError" class="error" role="alert">{{ releaseError }}</p><div class="place-filters">
  <label class="field place-search">{{ t('搜索景点、地区或标签') }}<input v-model="search" type="search" :placeholder="t('试试湖泊、博物馆、卢塞恩…')" /></label>
  <div class="place-category-filters" role="group" :aria-label="t('景点分类','Place category')">
    <button type="button" class="btn place-category-filter" :aria-pressed="category==='all'" @click="showCategory('all')">{{ t('全部','All') }}</button>
    <button
      v-for="(option, key) in placeCategories" :key="key" type="button" class="btn place-category-filter"
      :style="{'--place-category-color':option.color}" :aria-pressed="category===key" @click="showCategory(key)"
    >
      <span class="place-category-dot" aria-hidden="true"></span>{{ t(option.label,option.english) }}
    </button>
  </div>
</div><div class="row" style="margin:16px 0"><button v-if="tripId" type="button" class="btn" :disabled="discovering" @click="discover">{{ discovering?t('正在查询 Google 地图…','Searching Google Maps…'):t('从 Google 地图补充景点','Find more places on Google Maps') }}</button></div><div v-if="unresolved.length" class="panel" role="status"><strong>{{ t('部分已选地点暂未能核实','Some selected places could not be verified') }}</strong><p class="muted">{{ t('可以重新查询，或移除后继续编排。','Search again, or remove them to continue planning.') }}</p><p v-for="id in unresolved" :key="id"><code>{{ id }}</code> <button class="btn small" :disabled="!editable" @click="removeUnresolved(id)">{{ t('移除','Remove') }}</button></p></div><div class="places-layout"><div><div v-if="!filtered.length" class="panel empty"><h3>{{ t("这次还没有找到匹配的地点。") }}</h3><p class="muted">{{ t("试试换个关键词或分类。","Try a different keyword or category.") }}</p><button class="btn" @click="search='';category='all';selectedOnly=false">{{ t("重置筛选") }}</button></div><div class="place-grid">
  <article
    v-for="p in filtered.slice(0,pageSize)" :key="p.id" class="place-card" :data-place-id="p.id"
    :class="{chosen:['want','must'].includes(modelValue.selected[p.id]), 'is-focused':detailId===p.id}"
  >
    <div class="place-card-preview">
      <img v-if="photoOf(p)" :key="photoOf(p)!.src" :src="photoOf(p)!.src" :alt="p.name" width="500" height="330" loading="lazy" @error="photoBroken(p)" />
      <div v-else-if="photoPending(p)" class="missing-photo"><span>{{ t('正在找照片…','Finding a photo…') }}</span></div>
      <div v-else class="missing-photo"><TravelIcon name="pin" :size="26" /><strong>{{ p.name }}</strong></div>
      <div class="place-card-body">
        <div class="place-card-meta">
          <span class="place-category-label" :style="{'--place-category-color':placeCategories[p.category].color}">
            <span class="place-category-dot" aria-hidden="true"></span>{{ t(placeCategories[p.category].label,placeCategories[p.category].english) }}
          </span>
          <GooglePlaceRating :place="ratingPlace(p)" :destination="ratingDestination" />
        </div>
        <button type="button" class="place-open" :aria-expanded="detailId===p.id" @click="openPlace(p)">
          <h3>{{ locale==="zh-CN"?p.name:(p.localName||p.name) }}</h3><span class="muted">{{ p.localName }}</span>
          <p>{{ p.description }}</p>
          <span class="muted">{{ p.base }} {{ t('· 约') }} {{ p.durationMinutes/60 }} {{ t('小时（编辑估计）') }}</span>
        </button>
      </div>
    </div>
    <div class="card-choice" role="group" :aria-label="t('这个景点的安排','Plan for this place')">
      <button
        v-for="c in [{value:'want',label:t('想去')},{value:'must',label:t('必去')},{value:'skip',label:t('跳过')}] as const"
        :key="c.value" type="button" :disabled="!editable" class="choice-seg" :class="['choice-'+c.value,{selected:modelValue.selected[p.id]===c.value}]"
        :aria-pressed="modelValue.selected[p.id]===c.value" @click="choose(p,c.value)"
      >{{ c.label }}</button>
    </div>
    <a v-if="photoOf(p)" :href="photoOf(p)!.page||undefined" target="_blank" rel="noopener noreferrer" class="source photo-source">{{ photoOf(p)!.credit }}</a>
  </article>
</div>
<button v-if="filtered.length>pageSize" class="btn" style="margin-top:20px;width:100%" @click="pageSize+=12">{{ t("继续看看 · 还有") }} {{ filtered.length-pageSize }} {{ t("个") }}</button></div><aside ref="mapAside" class="place-map-aside"><TravelPlacesMap ref="placeMap" :points="mapPoints" :focus-id="detailId" /><p v-if="!detail" class="muted">{{ t('点击景点查看地图位置','Select a place to see it on the map.') }}</p><p v-else-if="!detailHasCoordinates" class="muted" role="status">{{ t('这个景点的地图位置待核实','The map location for this place is pending verification.') }}</p><div v-if="detail" class="panel place-detail"><button class="btn small" @click="detailId=null">{{ t("关闭详情") }}</button><h2>{{ locale==="zh-CN"?detail.name:(detail.localName||detail.name) }}</h2><DirectionsLink :target="{name:detail.name,latitude:detail.latitude,longitude:detail.longitude}" /><p>{{ detail.description }}</p><div class="chips"><span v-for="tag in detail.tags" :key="tag" class="chip">{{ tag }}</span></div><dl><dt>{{ t("费用与购票") }}</dt><dd>{{ detail.price }}</dd><dt>{{ t("营业与季节") }}</dt><dd>{{ detail.opening }}</dd><dt>{{ t("交通") }}</dt><dd>{{ detail.transport }}</dd><dt>{{ t("位置") }}</dt><dd>{{ detail.latitude!==null?`${detail.latitude}, ${detail.longitude}`:t('坐标待补') }} · {{ detail.coordinateStatus==='verified'?(detail.source.name==='Google Places'?t('Google 地点坐标，入口需核实'):t('Wikimedia 地点坐标，入口需核实')):t('尚未核实入口') }}</dd><dt>{{ t("拍照点") }}</dt><dd>{{ detail.photoSpots.length?detail.photoSpots.join('；'):t('尚未整理经过核实的具体拍照位置') }}</dd></dl><a :href="detail.source.url" class="source" target="_blank" rel="noopener noreferrer">{{ detail.source.name }} · {{ detail.source.checkedAt }}</a><p class="muted">{{ t("待核实：") }}{{ detail.missing.join('、') || t('旅行当日运营情况') }}</p></div></aside></div></section></template>
<style scoped>
.place-filters{display:flex;flex-wrap:wrap;align-items:flex-end;gap:12px 20px}
.place-search{flex:1 1 210px;max-width:440px}
.place-category-filters{display:flex;flex-wrap:wrap;gap:8px}
.place-category-filter[aria-pressed='true']{
  border-color:var(--place-category-color,var(--tt-ink));
  box-shadow:inset 0 0 0 1px var(--place-category-color,var(--tt-ink));
}
.place-category-dot{
  width:9px;height:9px;flex:none;border-radius:50%;background:var(--place-category-color);
}
.place-category-label{
  display:inline-flex;align-items:center;gap:7px;margin-top:4px;
  color:var(--tt-text-secondary);font-size:12px;font-weight:600;
}
.places-layout{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(270px,1fr);gap:24px;margin-top:24px;align-items:start}.place-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}.place-card{min-width:0;border:1px solid var(--tt-border);background:var(--tt-surface);border-radius:7px;overflow:hidden}.place-card.chosen{border-color:var(--tt-accent);box-shadow:0 0 0 1px var(--tt-accent)}.place-card.is-focused{outline:2px solid var(--tt-text);outline-offset:2px}
.place-card-preview{position:relative}
.place-card-meta{display:flex;align-items:flex-start;gap:5px 12px;flex-wrap:wrap;margin-bottom:8px}
.place-open::after{content:'';position:absolute;inset:0}
.place-open:focus-visible::after{outline:2px solid var(--tt-primary);outline-offset:-2px}
.place-open{border:0;padding:0;text-align:left;width:100%;background:none;cursor:pointer;color:var(--tt-text);font-family:inherit}.place-card-preview>img{width:100%;height:180px;object-fit:cover}.place-card-body{padding:18px}.place-open h3{font-size:17px;margin:0 0 5px}.place-open p{font-size:12px;line-height:1.8}.missing-photo{height:180px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:var(--tt-map-ground);color:var(--tt-text-secondary);font-size:11px}.card-choice{margin:0 18px 15px;display:flex;border:1px solid var(--tt-border-strong);border-radius:7px;overflow:hidden}.choice-seg{flex:1;min-height:38px;border:0;border-right:1px solid var(--tt-border);background:var(--tt-surface);color:var(--tt-ink);font:600 12px var(--tt-font-sans);cursor:pointer}.choice-seg:last-child{border-right:0}.choice-seg:hover:not(:disabled){background:var(--tt-surface-hover)}.choice-seg:disabled{cursor:default;opacity:.6}.choice-seg:focus-visible{outline:2px solid var(--tt-primary);outline-offset:-2px}.choice-want.selected{background:var(--tt-primary);color:var(--tt-on-primary)}.choice-must.selected{background:var(--tt-accent);color:var(--tt-ink)}.choice-skip.selected{background:var(--tt-surface-active);color:var(--tt-text-secondary);text-decoration:line-through}.photo-source{display:block;padding:0 18px 14px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.place-map-aside{position:sticky;top:20px;scroll-margin-top:16px}.place-detail{margin-top:22px!important}.place-detail h2{margin-top:20px}.place-detail p,.place-detail dd{font-size:12px;line-height:1.85}.place-detail dt{font-size:11px;color:var(--tt-text-secondary);margin:15px 0 5px}.place-detail dd{margin:0}.place-detail dl{margin:20px 0}@media(max-width:950px){.places-layout{grid-template-columns:1fr}.place-map-aside{position:static;grid-row:1}.place-detail{max-height:500px;overflow:auto}}@media(max-width:440px){.place-grid{grid-template-columns:1fr}.place-card-preview>img,.missing-photo{height:210px}}
</style>

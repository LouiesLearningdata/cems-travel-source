<script setup lang="ts">
import { t, formatDate } from '@/i18n'
import { itineraryName, authoredLines, localizeCatalogPlace } from '@/i18n/content'
import DirectionsLink from '@/components/common/DirectionsLink.vue'
import TravelIcon from '@/components/common/TravelIcon.vue'
import { computed,nextTick,onBeforeUnmount,onMounted,ref,watch } from 'vue'
import Draggable from 'vuedraggable'
import { applyCandidate,clone,datesBetween,undoPlan,validateItinerary,type Place,type TripData,type PlanItem,type WeatherReview } from '../../../server/shared/travel'
import { catalogFor } from '../../../server/shared/catalog'
import ItineraryFares from './ItineraryFares.vue'
import ScheduleDayNotes from './ScheduleDayNotes.vue'
import DayBriefCard from './DayBriefCard.vue'
import HourlyWeatherCard from './HourlyWeatherCard.vue'
import { appNow } from '@/utils/clock'
import { localTime } from '@/utils/hourlyWeather'
import TravelPlacesMap from './TravelPlacesMap.vue'
import { placeCategories } from './placeCategories'
import { stopGuides, guidePhotoUrl, type StopGuide } from './service'
import type { TransportTicket } from '../../../server/shared/transportTickets'
const props=defineProps<{modelValue:TripData;tripId?:string;editable:boolean;persist:()=>Promise<void>;day:string;weather:WeatherReview|null;tickets:TransportTicket[];generating:boolean}>()
/** On the trip day itself, the first located stop gets an hourly reading from the current local time. */
function hourlyFor(date:string){
  const now=appNow(),tz=props.modelValue.timeZone
  if(date!==new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(now))return null
  const stop=props.modelValue.itinerary.find(item=>item.date===date&&item.latitude!==null&&item.longitude!==null)
  return stop?{place:itineraryName(stop,props.modelValue),latitude:stop.latitude as number,longitude:stop.longitude as number,date,timeZone:tz,from:localTime(now,tz)}:null
}
const emit=defineEmits<{'update:modelValue':[TripData];day:[date?:string];places:[];ask:[message:string]}>()
const busy=ref(''),error=ref(''),groups=ref<Record<string,PlanItem[]>>({}),manual=ref(false)
const menuId=ref(''),notice=ref(''),snapshot=ref<TripData|null>(null),hoverId=ref(''),inViewDay=ref(''),mapOpen=ref(false)
const introOpen=ref<Set<string>>(new Set()),noteOpen=ref<Set<string>>(new Set()),introOverflow=ref<Set<string>>(new Set())
const listColumn=ref<HTMLElement>(),routeMap=ref<InstanceType<typeof TravelPlacesMap>>()
let noticeTimer:ReturnType<typeof setTimeout>|undefined,observer:IntersectionObserver|undefined
const dates=computed(()=>datesBetween(props.modelValue.startDate,props.modelValue.endDate)),newItem=ref({name:'',date:props.modelValue.startDate,start:'09:00',durationMinutes:60,note:''})
const visibleDates=computed(()=>props.day?dates.value.filter(date=>date===props.day):dates.value)
const candidateDays=computed(()=>visibleDates.value.map(date=>({date,items:(props.modelValue.candidate||[]).filter(item=>item.date===date).sort((a,b)=>a.start.localeCompare(b.start))})))
const forecastByDate=computed(()=>new Map((props.weather?.days||[]).filter(day=>day.kind==='forecast').map(day=>[day.date,day])))
const catalog=computed(()=>new Map(catalogFor(props.modelValue.destination).map(place=>[place.id,localizeCatalogPlace(place)])))
watch(()=>[props.day,props.modelValue.startDate] as const,([day,start])=>{newItem.value.date=day||start},{immediate:true})
watch(()=>props.modelValue.itinerary,items=>{groups.value=Object.fromEntries(dates.value.map(date=>[date,clone(items.filter(i=>i.date===date).sort((a,b)=>a.start.localeCompare(b.start)))]))},{immediate:true,deep:true})
function update(data:TripData){emit('update:modelValue',data)}
function dayLabel(date:string){return formatDate(date+'T12:00:00Z',{month:'short',day:'numeric',timeZone:'UTC'})}
function weekday(date:string){return formatDate(date+'T12:00:00Z',{weekday:'short',timeZone:'UTC'})}
function endTime(item:PlanItem){const [h,m]=item.start.split(':').map(Number);if(!Number.isFinite(h)||!Number.isFinite(m))return '';const total=h*60+m+item.durationMinutes;return `${String(Math.floor(total/60)%24).padStart(2,'0')}:${String(total%60).padStart(2,'0')}`}
function legText(item:PlanItem){const time=item.transport.minutes===null?t('交通时刻待核实','Travel time to confirm'):`${item.transport.minutes} ${t('分钟','min')}`;return item.transport.basis?`${time} · ${t(item.transport.basis)}`:time}

/* Place details for a stop: photo, category and an intro about the place and its city. */
function placeFor(item:PlanItem):Place|undefined{return item.placeId?catalog.value.get(item.placeId):undefined}
/* Intros and missing photos come from the travel agent's live search, loaded per day. */
const guides=ref<Record<string,StopGuide>>({}),guideLoading=ref<Set<string>>(new Set()),guideFailed=ref<Set<string>>(new Set()),brokenPhotos=ref<Set<string>>(new Set())
const guideController=new AbortController()
function loadGuides(){
  if(!props.tripId)return
  for(const date of visibleDates.value){
    const ids=(groups.value[date]||[]).map(item=>item.id).filter(id=>!guides.value[id]&&!guideLoading.value.has(id)&&!guideFailed.value.has(id))
    for(let start=0;start<ids.length;start+=12){
      const batch=ids.slice(start,start+12)
      guideLoading.value=new Set([...guideLoading.value,...batch])
      stopGuides(props.tripId,batch,guideController.signal)
        .then(({guides:found})=>{guides.value={...guides.value,...found};const missing=batch.filter(id=>!found[id]);if(missing.length)guideFailed.value=new Set([...guideFailed.value,...missing])})
        .catch(()=>{if(!guideController.signal.aborted)guideFailed.value=new Set([...guideFailed.value,...batch])})
        .finally(()=>{const next=new Set(guideLoading.value);batch.forEach(id=>next.delete(id));guideLoading.value=next})
    }
  }
}
watch(()=>[props.tripId,visibleDates.value.join(','),props.modelValue.itinerary.map(item=>item.id).join(',')],()=>loadGuides(),{immediate:true})
function introFor(item:PlanItem){const intro=guides.value[item.id]?.intro;if(intro)return t(intro.zh,intro.en);if(guideLoading.value.has(item.id))return '';return placeFor(item)?.description||''}
function introLoading(item:PlanItem){return guideLoading.value.has(item.id)&&!guides.value[item.id]}
/* Photo order comes from the server (saved photo → Wikipedia → Commons → Unsplash → Pexels → Google); the catalog photo is the fallback. */
function photoChoices(item:PlanItem){
  const found=guides.value[item.id]?.photo,own=placeFor(item)?.photo,list:{key:string;src:string;credit:string;creditUrl:string}[]=[]
  if(found)list.push({key:'found',src:guidePhotoUrl(found),credit:found.credit,creditUrl:found.creditUrl})
  if(own)list.push({key:'own',src:own.url,credit:own.license+' · '+own.author.slice(0,60),creditUrl:own.page})
  return list.filter(choice=>!brokenPhotos.value.has(item.id+':'+choice.key))
}
function photoFor(item:PlanItem){if(guideLoading.value.has(item.id)&&!guides.value[item.id])return null;return photoChoices(item)[0]||null}
function photoBroken(item:PlanItem){const current=photoFor(item);if(current)brokenPhotos.value=new Set([...brokenPhotos.value,item.id+':'+current.key])}
function sourceSite(url:string){try{return new URL(url).hostname.replace(/^www\./,'')}catch{return url}}
function toggleSet(set:typeof introOpen,id:string){const next=new Set(set.value);if(next.has(id))next.delete(id);else next.add(id);set.value=next}
function toggleIntro(id:string){toggleSet(introOpen,id)}
function measureIntros(){const found=new Set<string>();listColumn.value?.querySelectorAll<HTMLElement>('.stop-intro.clamped').forEach(el=>{const id=el.closest<HTMLElement>('[data-stop-id]')?.dataset.stopId;if(id&&el.scrollHeight>el.clientHeight+1)found.add(id)});for(const id of introOpen.value)found.add(id);introOverflow.value=found}
watch([groups,guides],()=>void nextTick(measureIntros),{deep:true})
function toggleNote(id:string){toggleSet(noteOpen,id);menuId.value=''}

/* Estimated visit time: rough choices instead of exact minutes. */
const durationChoices=[30,60,90,120,150,180,240,360]
function durationLabel(minutes:number){
  if(minutes===240)return t('半天（约 4 小时）','Half day (about 4 h)')
  if(minutes===360)return t('大半天（约 6 小时）','Most of a day (about 6 h)')
  if(minutes<60)return t('约 ','About ')+minutes+t(' 分钟',' min')
  const hours=minutes/60
  return t('约 ','About ')+(Number.isInteger(hours)?hours:hours.toFixed(1))+t(' 小时',' h')
}
function durationOptions(current:number){return durationChoices.includes(current)?durationChoices:[...durationChoices,current].sort((a,b)=>a-b)}

/* Map follows the chosen day, or the day currently scrolled into view. */
const mapDay=computed(()=>props.day||inViewDay.value||dates.value.find(date=>groups.value[date]?.length)||dates.value[0]||'')
const mapPoints=computed(()=>(groups.value[mapDay.value]||[]).map((item,index)=>({id:item.id,name:itineraryName(item,props.modelValue),localName:placeFor(item)?.localName||item.name,latitude:item.latitude,longitude:item.longitude,order:index+1})))
const mappedCount=computed(()=>mapPoints.value.filter(point=>point.latitude!==null&&point.longitude!==null).length)
function observeDays(){
  observer?.disconnect()
  if(typeof IntersectionObserver==='undefined'||!listColumn.value)return
  const visible=new Map<string,number>()
  observer=new IntersectionObserver(entries=>{
    for(const entry of entries){const date=(entry.target as HTMLElement).dataset.date||'';if(entry.isIntersecting)visible.set(date,entry.boundingClientRect.top);else visible.delete(date)}
    const first=[...visible.entries()].sort((a,b)=>a[1]-b[1])[0]
    if(first)inViewDay.value=first[0]
  },{rootMargin:'-120px 0px -45% 0px'})
  listColumn.value.querySelectorAll<HTMLElement>('.day-section[data-date]').forEach(section=>observer!.observe(section))
}
watch(visibleDates,()=>void nextTick(observeDays))
function toggleMap(){mapOpen.value=!mapOpen.value;if(mapOpen.value)void nextTick(()=>routeMap.value?.refocus())}

function toggleMenu(id:string){menuId.value=menuId.value===id?'':id}
function closeMenus(event:MouseEvent){if(!(event.target as HTMLElement|null)?.closest('.stop-menu'))menuId.value=''}
function onKey(event:KeyboardEvent){if(event.key==='Escape')menuId.value=''}
onMounted(()=>{document.addEventListener('click',closeMenus);document.addEventListener('keydown',onKey);window.addEventListener('resize',measureIntros);observeDays();void nextTick(measureIntros)})
onBeforeUnmount(()=>{guideController.abort();document.removeEventListener('click',closeMenus);document.removeEventListener('keydown',onKey);window.removeEventListener('resize',measureIntros);clearTimeout(noticeTimer);observer?.disconnect()})
function quiet(){notice.value='';snapshot.value=null;clearTimeout(noticeTimer)}
function announce(text:string,before:TripData){snapshot.value=before;notice.value=text;clearTimeout(noticeTimer);noticeTimer=setTimeout(quiet,7000)}
function revertLast(){if(snapshot.value)update(snapshot.value);quiet()}
async function apply(){
  if(busy.value||!props.editable)return
  error.value='';busy.value='apply'
  const before=clone(props.modelValue)
  let next:TripData|undefined
  try {
    next=applyCandidate(before);update(next)
    await nextTick();await props.persist()
  } catch(e) {
    if(next&&JSON.stringify(props.modelValue)===JSON.stringify(next))update(before)
    error.value=e instanceof Error?e.message:t('尚未应用')
  } finally{busy.value=''}
}
async function undo(){error.value='';quiet();try{update(undoPlan(props.modelValue));await nextTick();await props.persist()}catch(e){error.value=e instanceof Error?e.message:t('尚未撤销')}}
async function discardDraft(){
  if(busy.value||!props.editable)return
  const before=clone(props.modelValue)
  busy.value='discard';error.value=''
  try{update({...before,candidate:null,candidateReason:''});await nextTick();await props.persist()}
  catch(e){update(before);error.value=e instanceof Error?e.message:t('草案暂未放弃','Could not discard the draft')}
  finally{busy.value=''}
}
function edit(id:string,patch:Partial<PlanItem>){const old=props.modelValue.itinerary.find(i=>i.id===id);if(old?.locked && patch.locked!==false){error.value=t('请先明确解锁，再编辑这个项目');return}error.value='';const before=clone(props.modelValue);update({...props.modelValue,undo:clone(props.modelValue.itinerary),itinerary:props.modelValue.itinerary.map(i=>i.id===id?{...i,...patch}:i)});if(old&&patch.date&&patch.date!==old.date)announce(t('已移到 ','Moved to ')+dayLabel(patch.date)+' · '+itineraryName(old,before),before);else quiet()}
function moveToDate(id:string,date:string){menuId.value='';edit(id,{date})}
function remove(id:string){const item=props.modelValue.itinerary.find(i=>i.id===id);if(!item||item.locked)return;menuId.value='';const before=clone(props.modelValue);update({...props.modelValue,undo:clone(props.modelValue.itinerary),itinerary:props.modelValue.itinerary.filter(i=>i.id!==id)});announce(t('已移除 ','Removed ')+itineraryName(item,before),before)}
function dragMove(e:{draggedContext:{element:PlanItem}}){return props.editable&&!e.draggedContext.element.locked}
function reorder(date:string){try{const old=props.modelValue.itinerary.filter(i=>i.date===date).sort((a,b)=>a.start.localeCompare(b.start));const changed=groups.value[date].map((i,n)=>({...i,start:old[n].start}));const items=[...props.modelValue.itinerary.filter(i=>i.date!==date),...changed];validateItinerary(props.modelValue,items);const before=clone(props.modelValue);update({...props.modelValue,undo:clone(props.modelValue.itinerary),itinerary:items});announce(t('已调整 ','Reordered ')+dayLabel(date)+t(' 的顺序',''),before)}catch(e){error.value=e instanceof Error?e.message:t('顺序不能应用');groups.value[date]=clone(props.modelValue.itinerary.filter(i=>i.date===date).sort((a,b)=>a.start.localeCompare(b.start)))}}
function move(date:string,index:number,step:number){const list=[...(groups.value[date]||[])],target=index+step;if(target<0||target>=list.length||list[index].locked||list[target].locked)return;[list[index],list[target]]=[list[target],list[index]];groups.value[date]=list;menuId.value='';reorder(date)}
function startAdd(date?:string){if(date)newItem.value.date=date;manual.value=true;void nextTick(()=>document.getElementById('new-stop-name')?.focus())}
function add(){try{const item:PlanItem={...newItem.value,id:crypto.randomUUID(),placeId:null,latitude:null,longitude:null,locked:false,reason:t('用户手动添加'),source:{name:t('旅行者手动填写'),url:'',checkedAt:new Date().toISOString(),kind:'traveler'},transport:{mode:t('自行安排'),minutes:null,basis:t('交通尚未核实'),checkedAt:new Date().toISOString()}};if(!item.name.trim())throw new Error(t('请填写项目名称'));const items=[...props.modelValue.itinerary,item];validateItinerary(props.modelValue,items);const before=clone(props.modelValue);update({...props.modelValue,undo:clone(props.modelValue.itinerary),itinerary:items});manual.value=false;newItem.value.name='';error.value='';announce(t('已添加 ','Added ')+item.name,before)}catch(e){error.value=e instanceof Error?e.message:t('未能添加项目')}}
const difference=computed(()=>{const next=props.modelValue.candidate;if(!next)return[];const result:string[]=[];for(const old of props.modelValue.itinerary){const n=next.find(i=>i.id===old.id);if(!n)result.push(t('移除：')+old.name);else if(n.date!==old.date||n.start!==old.start)result.push(t('移动：')+old.name+'，'+old.date+' '+old.start+' → '+n.date+' '+n.start)}for(const n of next)if(!props.modelValue.itinerary.some(i=>i.id===n.id))result.push(t('新增：')+n.name+'，'+n.date+' '+n.start);return result})
const stayFor=(date:string)=>props.modelValue.stays.find(s=>s.confirmed&&s.checkIn<=date&&s.checkOut>date)
</script>
<template><section id="daily-itinerary">
<header class="section-head itinerary-header">
  <h2>{{ t('每日行程','Daily itinerary') }}</h2>
  <button v-if="editable||generating" class="btn small" :disabled="generating" @click="emit('places')">{{ t('手动选景点','Choose places manually') }}</button>
</header>
<div class="itinerary-toolbar">
  <div class="itinerary-dates" role="group" :aria-label="t('选择行程日期','Choose itinerary date')">
    <button type="button" :aria-pressed="!day" @click="emit('day')">{{ t('全部日期','All days') }}</button>
    <button v-for="date in dates" :key="date" type="button" :aria-pressed="day===date" @click="emit('day',date)">
      {{ dayLabel(date) }}<small aria-hidden="true">{{ weekday(date) }}</small>
    </button>
  </div>
  <div class="itinerary-actions">
    <button type="button" class="btn small map-toggle" :aria-expanded="mapOpen" aria-controls="plan-route-map" @click="toggleMap"><TravelIcon name="map" :size="15" />{{ mapOpen?t('收起地图','Hide map'):t('查看地图','Show map') }}</button>
    <button v-if="editable&&modelValue.undo" type="button" class="btn small quiet" :disabled="!!busy" :title="t('撤销上一次修改并保存','Undo the last change and save')" @click="undo">{{ t('撤销最近变更') }}</button>
    <button v-if="editable" type="button" class="btn primary small" :aria-expanded="manual" aria-controls="new-stop-form" @click="manual?manual=false:startAdd()"><TravelIcon name="plus" :size="15" />{{ t('添加安排','Add a stop') }}</button>
  </div>
</div>
<p v-if="error" class="error" role="alert">{{ t(error) }}</p>
<form v-if="manual" id="new-stop-form" class="panel add-form" @submit.prevent="add">
  <h3>{{ t("添加一个自己的安排") }}</h3>
  <div class="fields"><label class="field full">{{ t("名称") }}<input id="new-stop-name" v-model="newItem.name" required maxlength="160" /></label><label class="field">{{ t("日期") }}<select v-model="newItem.date"><option v-for="date in dates" :key="date" :value="date">{{ dayLabel(date) }} {{ weekday(date) }}</option></select></label><label class="field">{{ t('开始游览','Start') }}<input v-model="newItem.start" type="time" required /></label><label class="field">{{ t('预计游览','Estimated visit') }}<select v-model.number="newItem.durationMinutes"><option v-for="m in durationChoices" :key="m" :value="m">{{ durationLabel(m) }}</option></select></label><label class="field">{{ t("备注") }}<input v-model="newItem.note" maxlength="1000" /></label></div>
  <div class="row add-form-actions"><button type="button" class="btn small" @click="manual=false">{{ t('取消','Cancel') }}</button><button class="btn primary small">{{ t("加入正式行程的编辑区") }}</button></div>
</form>
<ItineraryFares v-if="tripId" :trip-id="tripId" :candidate="!!modelValue.candidate" :revision="JSON.stringify([modelValue.startDate,modelValue.endDate,modelValue.departure,modelValue.scheduleDetails,modelValue.candidate,modelValue.itinerary])" />
<div class="plan-layout">
<div ref="listColumn" class="plan-list">
<section v-if="modelValue.candidate" id="travel-schedule-draft" class="candidate-panel">
  <header class="candidate-heading">
    <div><h3>{{ t('日程草案','Daily schedule draft') }}</h3><span>{{ dates.length }} {{ t('天','days') }} · {{ modelValue.candidate.length }} {{ t('项安排','stops') }}</span></div>
    <button class="btn primary" :disabled="!editable||!!busy" @click="apply">{{ busy==='apply'?t('正在保存…','Saving…'):t('确认保存这版行程','Save this itinerary') }}</button>
  </header>
  <div v-for="day in candidateDays" :key="day.date" class="candidate-day">
    <h4><time :datetime="day.date">{{ formatDate(day.date+'T12:00:00Z',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}) }}</time></h4>
    <ScheduleDayNotes :trip="modelValue" :date="day.date" :forecast="forecastByDate.get(day.date)" :tickets="tickets" />
    <ol v-if="day.items.length" class="candidate-stops">
      <li v-for="item in day.items" :key="item.id" :data-stop-id="item.id">
        <time>{{ item.start }}</time><strong>{{ itineraryName(item,modelValue) }}</strong><span>{{ durationLabel(item.durationMinutes) }}<template v-if="item.locked"> · {{ t('锁定','Locked') }}</template></span>
      </li>
    </ol>
    <p v-else class="muted">{{ t('留给接驳或自由安排','Time for transfers or your own plans') }}</p>
  </div>
  <details v-if="modelValue.candidateReason || difference.length" class="candidate-evidence">
    <summary>{{ t('依据与变更','Sources and changes') }}</summary>
    <p v-if="modelValue.candidateReason">{{ authoredLines(modelValue.candidateReason) }}</p>
    <ul v-if="difference.length"><li v-for="line in difference" :key="line">{{ line }}</li></ul>
  </details>
  <button class="btn small" :disabled="!editable||!!busy" @click="discardDraft">{{ t('放弃这版草案','Discard draft') }}</button>
</section>
<section v-for="date in (!modelValue.candidate || modelValue.itinerary.length ? visibleDates : [])" :key="date" class="day-section" :data-date="date" :class="{'on-map':date===mapDay}">
  <header>
    <span>{{ String(dates.indexOf(date)+1).padStart(2,'0') }}</span>
    <div><h3>{{ t('第','Day') }} {{ dates.indexOf(date)+1 }}{{ t(' 天','') }}</h3><time :datetime="date">{{ dayLabel(date) }} · {{ weekday(date) }}</time></div>
    <strong v-if="stayFor(date)" class="stay-note">{{ t("住宿固定：") }}{{ stayFor(date)?.name }}</strong>
  </header>
  <ScheduleDayNotes :trip="modelValue" :date="date" :forecast="forecastByDate.get(date)" :tickets="tickets" />
  <DayBriefCard v-if="tripId&&modelValue.itinerary.some(item=>item.date===date)" :brief-path="'/trips/'+tripId+'/day-brief'" :date="date" :stops="(groups[date]||[]).map(item=>({id:item.id,name:itineraryName(item,modelValue)}))" :editable="editable" @ask="message=>emit('ask',message)" />
  <div v-if="hourlyFor(date)" class="panel day-hourly"><HourlyWeatherCard v-bind="hourlyFor(date)!" /></div>
  <p v-if="!groups[date]?.length" class="muted day-empty">{{ t("这一天还留着空白，可以添加自己的安排。") }}</p>
  <Draggable v-model="groups[date]" item-key="id" handle=".drag-handle" :move="dragMove" :disabled="!editable" tag="ol" class="stop-list" @change="reorder(date)">
    <template #item="{element:i,index}">
      <li class="plan-item" :data-stop-id="i.id" :class="{locked:i.locked,hovered:hoverId===i.id}" @mouseenter="hoverId=i.id" @mouseleave="hoverId=''" @focusin="hoverId=i.id">
        <p v-if="index>0" class="stop-leg"><TravelIcon name="bus" :size="13" /><span>{{ legText(i) }}</span></p>
        <article class="stop-card">
          <div class="stop-photo">
            <img v-if="photoFor(i)" :key="photoFor(i)!.src" :src="photoFor(i)!.src" :alt="itineraryName(i,modelValue)" loading="lazy" width="320" height="240" @error="photoBroken(i)" />
            <div v-else-if="guideLoading.has(i.id)" class="stop-photo-empty loading" role="status"><span>{{ t('正在找照片…','Finding a photo…') }}</span></div>
            <div v-else class="stop-photo-empty named"><TravelIcon name="pin" :size="22" /><strong>{{ itineraryName(i,modelValue) }}</strong></div>
            <span class="stop-order" aria-hidden="true">{{ index+1 }}</span>
          </div>
          <div class="stop-body">
            <div class="stop-head">
              <div class="stop-title">
                <h4>{{ itineraryName(i,modelValue) }}</h4>
                <p class="stop-sub"><template v-if="placeFor(i)"><span class="stop-category" :style="{'--cat':placeCategories[placeFor(i)!.category].color}">{{ t(placeCategories[placeFor(i)!.category].label,placeCategories[placeFor(i)!.category].english) }}</span><span v-if="placeFor(i)!.localName&&placeFor(i)!.localName!==itineraryName(i,modelValue)">{{ placeFor(i)!.localName }}</span></template><span v-else>{{ t('旅行者手动填写') }}</span></p>
              </div>
              <div class="stop-tools">
                <button v-if="editable" type="button" class="drag-handle icon-btn" :disabled="i.locked" :aria-label="t('拖动调整顺序')" :title="t('拖动调整顺序')">⋮⋮</button>
                <button type="button" class="icon-btn lock-btn" :class="{on:i.locked}" :disabled="!editable" :aria-pressed="i.locked" :aria-label="i.locked?t('解除锁定','Unlock'):t('锁定','Lock')" :title="i.locked?t('已锁定，点击解除','Locked. Click to unlock'):t('锁定后不会被助手调整','Lock to keep the assistant from moving it')" @click="edit(i.id,{locked:!i.locked})"><TravelIcon name="lock" :size="15" /></button>
                <div class="stop-menu">
                  <button type="button" class="icon-btn" :aria-expanded="menuId===i.id" :aria-label="t('更多操作','More actions')" @click.stop="toggleMenu(i.id)">⋯</button>
                  <div v-if="menuId===i.id" class="stop-menu-list" role="menu">
                    <DirectionsLink :target="{name:i.name,latitude:i.latitude,longitude:i.longitude}" role="menuitem" />
                    <template v-if="editable">
                      <button type="button" role="menuitem" @click="toggleNote(i.id)">{{ i.note||noteOpen.has(i.id)?t('编辑备注','Edit note'):t('添加备注','Add a note') }}</button>
                      <button type="button" role="menuitem" :disabled="i.locked||index===0||groups[date][index-1]?.locked" @click="move(date,index,-1)">{{ t('上移','Move up') }}</button>
                      <button type="button" role="menuitem" :disabled="i.locked||index===groups[date].length-1||groups[date][index+1]?.locked" @click="move(date,index,1)">{{ t('下移','Move down') }}</button>
                      <p class="stop-menu-label">{{ t('移到其他日期','Move to another day') }}</p>
                      <button v-for="d in dates.filter(d=>d!==date)" :key="d" type="button" role="menuitem" :disabled="i.locked" @click="moveToDate(i.id,d)">{{ dayLabel(d) }} · {{ weekday(d) }}</button>
                      <button type="button" role="menuitem" class="danger" :disabled="i.locked" @click="remove(i.id)">{{ t("移除") }}</button>
                    </template>
                    <a v-if="i.source.url" :href="i.source.url" target="_blank" rel="noopener noreferrer" role="menuitem">{{ t('查看来源','View source') }} · {{ i.source.name }}</a>
                  </div>
                </div>
              </div>
            </div>
            <div v-if="introLoading(i)" class="stop-intro-loading" role="status"><span></span><span></span><small>{{ t('正在联网搜索这个地方的介绍…','Searching the web for an intro…') }}</small></div>
            <p v-else-if="introFor(i)" class="stop-intro" :class="{clamped:!introOpen.has(i.id)}">{{ introFor(i) }}</p>
            <button v-if="introOverflow.has(i.id)" type="button" class="intro-toggle" :aria-expanded="introOpen.has(i.id)" @click="toggleIntro(i.id)">{{ introOpen.has(i.id)?t('收起','Less'):t('展开介绍','Read more') }}</button>
            <div class="stop-plan">
              <label><span>{{ t('开始游览','Start') }}</span><input :value="i.start" type="time" :disabled="i.locked||!editable" @change="edit(i.id,{start:($event.target as HTMLInputElement).value})" /></label>
              <label><span>{{ t('预计游览','Estimated visit') }}</span><select :value="i.durationMinutes" :disabled="i.locked||!editable" @change="edit(i.id,{durationMinutes:Number(($event.target as HTMLSelectElement).value)})"><option v-for="m in durationOptions(i.durationMinutes)" :key="m" :value="m">{{ durationLabel(m) }}</option></select></label>
              <span class="stop-until">{{ t('约到','Until about') }} {{ endTime(i) }}</span>
            </div>
            <label v-if="i.note||noteOpen.has(i.id)" class="stop-note"><span>{{ t("备注") }}</span><input :value="i.note" :disabled="i.locked||!editable" maxlength="1000" :placeholder="t('例如：提前订票、和谁碰头','e.g. book ahead, who to meet')" @change="edit(i.id,{note:($event.target as HTMLInputElement).value})" /></label>
            <p class="stop-credits">
              <template v-if="guides[i.id]?.intro&&guides[i.id].sources.length">{{ t('介绍来源','Intro sources') }}：<a v-for="(source,n) in guides[i.id].sources" :key="source.url" :href="source.url" target="_blank" rel="noopener noreferrer" :title="source.title">{{ sourceSite(source.url) }}<template v-if="n<guides[i.id].sources.length-1">、</template></a><span class="stop-credit-sep"> · </span></template>
              <template v-else-if="guides[i.id]?.intro">{{ t('介绍由助手根据联网搜索整理','Intro compiled by the assistant from web search') }}<span class="stop-credit-sep"> · </span></template>
              <template v-if="photoFor(i)"><a v-if="photoFor(i)!.creditUrl" :href="photoFor(i)!.creditUrl" target="_blank" rel="noopener noreferrer">{{ t('照片','Photo') }} · {{ photoFor(i)!.credit }}</a><span v-else>{{ t('照片','Photo') }} · {{ photoFor(i)!.credit }}</span></template>
            </p>
          </div>
        </article>
      </li>
    </template>
  </Draggable>
  <button v-if="editable" type="button" class="day-add" @click="startAdd(date)"><TravelIcon name="plus" :size="14" />{{ t('在这一天添加','Add to this day') }}</button>
</section>
</div>
<aside id="plan-route-map" class="plan-map" :class="{open:mapOpen}" :aria-label="t('当天路线地图','Route map for the day')">
  <div class="plan-map-inner">
    <header class="plan-map-head">
      <strong>{{ dayLabel(mapDay) }} · {{ weekday(mapDay) }}</strong>
      <span>{{ t('第','Day ') }}{{ dates.indexOf(mapDay)+1 }}{{ t('天路线','') }} · {{ mappedCount }} {{ t('个地点','places') }}</span>
    </header>
    <TravelPlacesMap ref="routeMap" class="plan-map-canvas" :points="mapPoints" :highlight-id="hoverId" connect-points :fit-max-zoom="14" />
    <p v-if="!mappedCount" class="muted plan-map-empty">{{ t('这一天还没有带位置的景点。','No mapped places on this day yet.') }}</p>
    <p v-else class="muted plan-map-note">{{ t('虚线按游览顺序连接各点，仅示意位置关系，不代表实际路线。','Dashed lines join stops in visiting order to show where they sit, not the actual route.') }}</p>
  </div>
</aside>
</div>
<div class="plan-notice" role="status" aria-live="polite"><div v-if="notice" class="plan-notice-inner"><span>{{ notice }}</span><button v-if="snapshot" type="button" @click="revertLast">{{ t('撤销','Undo') }}</button><button type="button" class="plan-notice-close" :aria-label="t('关闭','Close')" @click="quiet"><TravelIcon name="close" :size="14" /></button></div></div>
</section></template>
<style scoped>
.itinerary-header{display:flex;align-items:center;justify-content:space-between;gap:12px}
.itinerary-header h2{margin:0}
.itinerary-toolbar{position:sticky;top:0;z-index:5;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:14px 0 6px;padding:10px 0;background:var(--tt-bg);border-bottom:1px solid var(--tt-border)}
.itinerary-dates{display:flex;min-width:0;max-width:100%;overflow-x:auto;border:1px solid var(--tt-border-strong);border-radius:8px;background:var(--tt-surface);scrollbar-width:none}
.itinerary-dates::-webkit-scrollbar{display:none}
.itinerary-dates button{flex:none;display:flex;align-items:baseline;gap:5px;min-height:38px;padding:7px 14px;border:0;border-right:1px solid var(--tt-border);background:transparent;color:var(--tt-ink);font:600 12px var(--tt-font-sans);cursor:pointer;white-space:nowrap}
.itinerary-dates button:last-child{border-right:0}
.itinerary-dates button small{font-weight:400;font-size:11px;color:var(--tt-text-secondary)}
.itinerary-dates button:hover{background:var(--tt-surface-hover)}
.itinerary-dates button[aria-pressed="true"]{background:var(--tt-primary);color:var(--tt-on-primary)}
.itinerary-dates button[aria-pressed="true"] small{color:inherit;opacity:.75}
.itinerary-dates button:focus-visible{outline:2px solid var(--tt-primary);outline-offset:-2px}
.itinerary-actions{display:flex;gap:8px;align-items:center;margin-left:auto}
.btn.quiet{border-color:transparent;background:transparent;color:var(--tt-text-secondary);text-decoration:underline;text-underline-offset:3px}
.btn.quiet:hover{color:var(--tt-ink)}
.map-toggle{display:none!important}
.add-form{margin:14px 0}
.add-form-actions{justify-content:flex-end;margin-top:18px}

/* Two columns: stops on the left, the day's route map pinned on the right. */
.plan-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(320px,.82fr);gap:28px;align-items:start}
.plan-list{min-width:0}
.plan-map{position:sticky;top:76px;min-width:0;margin-top:24px}
.plan-map-inner{display:flex;flex-direction:column;gap:10px;height:calc(100vh - 110px);max-height:820px;min-height:420px}
.plan-map-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap}
.plan-map-head strong{font-size:15px}
.plan-map-head span{font-size:12px;color:var(--tt-text-secondary)}
.plan-map-canvas{flex:1;min-height:0}
.plan-map-canvas :deep(.places-map){height:100%;border-radius:10px}
.plan-map-empty,.plan-map-note{margin:0;font-size:11px}

.candidate-panel{background:var(--tt-surface-soft);border:1px solid var(--tt-accent);border-radius:8px;margin:24px 0;scroll-margin-top:86px;padding:clamp(14px,2.4vw,26px)}.candidate-day{border-bottom:1px solid var(--tt-border)}.candidate-day:last-child{border:0}
.day-section{margin:24px 0 34px}
.day-section>header{display:flex;align-items:center;gap:17px;border-bottom:1px solid var(--tt-border);padding-bottom:13px;margin-bottom:12px}
.day-section>header>span{font:500 32px 'DM Sans',sans-serif;color:var(--tt-border-strong);transition:color .2s}
.day-section.on-map>header>span{color:var(--tt-accent)}
.day-section h3{margin:0}
.day-section>header time{font:400 12px 'DM Sans',sans-serif;color:var(--tt-text-secondary)}
.stay-note{margin-left:auto;font-size:11px;max-width:40%;line-height:1.7}
.day-empty{margin:10px 0 4px}
.stop-list{list-style:none;margin:14px 0 0;padding:0;display:flex;flex-direction:column}
.stop-list:empty{display:none}
.plan-item{position:relative;scroll-margin-top:120px}
.plan-item.sortable-ghost{opacity:.45}
.stop-leg{display:flex;align-items:center;gap:6px;margin:0;padding:8px 0 8px 56px;font-size:11px;line-height:1.5;color:var(--tt-text-secondary);min-width:0;border-left:2px dashed var(--tt-border-strong);margin-left:40px}
.stop-leg span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.stop-leg svg{flex:none;opacity:.7}
.stop-card{display:grid;grid-template-columns:168px minmax(0,1fr);gap:18px;padding:14px;border:1px solid var(--tt-border);border-radius:10px;background:var(--tt-surface);transition:border-color .15s,box-shadow .15s}
.plan-item.hovered .stop-card{border-color:var(--tt-accent)}
.plan-item.locked .stop-card{box-shadow:inset 3px 0 0 var(--tt-accent)}
.stop-photo{position:relative;align-self:start;aspect-ratio:4/3;max-width:100%;border-radius:6px;overflow:hidden;background:var(--tt-map-ground)}
.stop-photo img{display:block;width:100%;height:100%;object-fit:cover}
.stop-photo-empty{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;color:var(--tt-text-secondary);font-size:11px;text-align:center;padding:8px}
.stop-order{position:absolute;left:8px;top:8px;display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:var(--tt-ink);color:var(--tt-bg);border:2px solid var(--tt-bg);font:700 12px 'DM Sans',sans-serif}
.plan-item.hovered .stop-order{background:var(--tt-accent);color:var(--tt-ink)}
.stop-body{min-width:0;display:flex;flex-direction:column;gap:8px}
.stop-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
.stop-title{min-width:0}
.stop-title h4{margin:0;font-size:17px;line-height:1.4;overflow-wrap:anywhere}
.stop-sub{display:flex;flex-wrap:wrap;gap:4px 10px;margin:3px 0 0;font-size:11px;color:var(--tt-text-secondary)}
.stop-category{display:inline-flex;align-items:center;gap:5px;font-weight:600}
.stop-category::before{content:'';width:7px;height:7px;border-radius:50%;background:var(--cat)}
.stop-tools{display:flex;align-items:center;gap:2px;flex:none;margin:-4px -4px 0 0}
.stop-intro{margin:0;font-size:13px;line-height:1.85;color:var(--tt-ink-soft)}
.stop-intro.clamped{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.intro-toggle{align-self:flex-start;margin-top:-4px;padding:0;border:0;background:none;color:var(--tt-text-secondary);font:600 11px var(--tt-font-sans);text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.stop-plan{display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-top:2px;padding-top:10px;border-top:1px solid var(--tt-border-light)}
.stop-plan label,.stop-note{display:flex;flex-direction:column;gap:4px;min-width:0}
.stop-plan label span,.stop-note span{font-size:11px;color:var(--tt-text-secondary)}
.stop-plan input{width:118px}
.stop-plan select{min-width:150px}
.stop-plan input,.stop-plan select,.stop-note input{box-sizing:border-box;height:40px;min-height:0;margin:0;padding:6px 10px;font-size:13px}
.stop-until{align-self:flex-end;padding-bottom:10px;font-size:12px;color:var(--tt-text-secondary);font-variant-numeric:tabular-nums}
.stop-note input{width:100%}
.stop-credits{margin:0;font-size:10px;line-height:1.7;color:var(--tt-text-muted);overflow-wrap:anywhere}
.stop-credits a{color:inherit;text-decoration:underline;text-underline-offset:3px}
.stop-photo-empty.named{background:linear-gradient(160deg,var(--tt-primary-soft),var(--tt-map-land));color:var(--tt-ink)}
.stop-photo-empty.named strong{font-size:13px;line-height:1.4}
.stop-photo-empty.loading,.stop-intro-loading span{background:linear-gradient(90deg,var(--tt-surface-soft) 25%,var(--tt-surface-hover) 50%,var(--tt-surface-soft) 75%);background-size:200% 100%;animation:shimmer 1.3s linear infinite}
.stop-intro-loading{display:flex;flex-direction:column;gap:7px}
.stop-intro-loading span{display:block;height:12px;border-radius:4px}
.stop-intro-loading span:nth-child(2){width:72%}
.stop-intro-loading small{font-size:11px;color:var(--tt-text-secondary)}
@keyframes shimmer{from{background-position:200% 0}to{background-position:-200% 0}}
@media (prefers-reduced-motion:reduce){.stop-photo-empty.loading,.stop-intro-loading span{animation:none}}
.icon-btn{flex:none;display:grid;place-items:center;width:34px;height:34px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--tt-text-muted);font:600 16px var(--tt-font-sans);cursor:pointer}
.icon-btn:hover:not(:disabled){background:var(--tt-surface-hover);color:var(--tt-ink)}
.icon-btn:disabled{cursor:default;opacity:.5}
.icon-btn:focus-visible,.intro-toggle:focus-visible,.day-add:focus-visible,.plan-notice button:focus-visible{outline:2px solid var(--tt-primary);outline-offset:2px}
.drag-handle{font-size:12px;letter-spacing:-2px;cursor:grab;touch-action:none}
.drag-handle:disabled{cursor:default;opacity:.2}
.lock-btn.on{color:var(--tt-accent-ink);background:var(--tt-accent-light)}
.stop-menu{position:relative}
.stop-menu-list{position:absolute;right:0;top:calc(100% + 4px);z-index:20;display:flex;flex-direction:column;min-width:200px;max-height:360px;overflow-y:auto;padding:6px;border:1px solid var(--tt-border);border-radius:9px;background:var(--tt-surface);box-shadow:var(--tt-shadow-float)}
.stop-menu-list>button,.stop-menu-list>a,.stop-menu-list>:deep(.directions-link){display:flex;align-items:center;gap:7px;min-height:34px;padding:6px 10px;border:0;border-radius:6px;background:transparent;color:var(--tt-ink);font:500 12px var(--tt-font-sans);text-align:left;text-decoration:none;cursor:pointer}
.stop-menu-list>button:hover:not(:disabled),.stop-menu-list>a:hover,.stop-menu-list>:deep(.directions-link):hover{background:var(--tt-surface-hover)}
.stop-menu-list>button:disabled{color:var(--tt-disabled);cursor:default}
.stop-menu-list>button.danger{color:var(--tt-danger);border-top:1px solid var(--tt-border);border-radius:0 0 6px 6px;margin-top:4px}
.stop-menu-list>button.danger:disabled{color:var(--tt-disabled)}
.stop-menu-label{margin:6px 10px 2px;font-size:10px;color:var(--tt-text-muted);letter-spacing:.04em}
.day-add{display:inline-flex;align-items:center;gap:6px;margin-top:10px;padding:6px 4px;border:0;background:transparent;color:var(--tt-text-secondary);font:600 12px var(--tt-font-sans);cursor:pointer;border-radius:5px}
.day-add:hover{color:var(--tt-ink)}
.plan-notice{position:fixed;left:50%;bottom:calc(28px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:1400;pointer-events:none;max-width:calc(100vw - 32px)}
.plan-notice-inner{pointer-events:auto;display:flex;align-items:center;gap:14px;padding:10px 10px 10px 16px;border-radius:9px;background:var(--tt-story);color:var(--tt-story-text);border:1px solid var(--tt-border-strong);box-shadow:var(--tt-shadow-float);font-size:13px;animation:notice-in .18s ease-out}
.plan-notice-inner span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.plan-notice button{flex:none;border:0;background:transparent;color:var(--tt-accent);font:700 13px var(--tt-font-sans);cursor:pointer;padding:4px 6px;border-radius:5px}
.plan-notice .plan-notice-close{color:inherit;opacity:.7;display:grid;place-items:center}
@keyframes notice-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.plan-notice-inner{animation:none}}

/* Narrower screens: map becomes a toggle above the list. */
@media(max-width:1100px){
  .plan-layout{grid-template-columns:1fr;gap:0}
  .plan-map{grid-row:1;position:static;margin-top:12px;display:none}
  .plan-map.open{display:block}
  .plan-map-inner{height:auto;min-height:0;max-height:none}
  .plan-map-canvas :deep(.places-map){height:300px}
  .map-toggle{display:inline-flex!important}
}
@media(max-width:600px){
  .itinerary-toolbar{position:static}
  .itinerary-actions{margin-left:0;width:100%;justify-content:space-between;flex-wrap:wrap}
  .stop-card{grid-template-columns:1fr;gap:12px;padding:12px}
  .stop-photo{aspect-ratio:16/9}
  .stop-leg{margin-left:24px;padding-left:20px}
  .drag-handle{display:none}
  .stop-plan input{width:110px}
  .stop-plan select{min-width:0;flex:1}
  .stop-until{width:100%;padding-bottom:0}
  .stay-note{font-size:10px}
  .plan-map-canvas :deep(.places-map){height:240px}
  .plan-notice{bottom:calc(84px + env(safe-area-inset-bottom,0px))}
}
.candidate-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-bottom:13px;border-bottom:1px solid var(--tt-border)}
.candidate-heading h3,.candidate-day h4{margin:0}
.candidate-heading span{display:block;margin-top:5px;color:var(--tt-text-secondary);font-size:12px}
.candidate-day{padding:16px 0}
.candidate-day h4{font-size:15px}
.candidate-stops{list-style:none;margin:9px 0 0;padding:0;display:grid;gap:7px}
.candidate-stops li{display:grid;grid-template-columns:50px minmax(0,1fr) max-content;align-items:baseline;gap:9px;padding:9px 11px;background:var(--tt-surface);border:1px solid var(--tt-border);border-radius:6px}
.candidate-stops time,.candidate-stops span{color:var(--tt-text-secondary);font-size:12px}
.candidate-stops strong{overflow-wrap:anywhere;font-size:14px}
.candidate-evidence{margin:12px 0;color:var(--tt-text-secondary);font-size:12px}
.candidate-evidence summary{cursor:pointer}
.candidate-evidence p{white-space:pre-wrap}
@media(max-width:490px){.candidate-stops li{grid-template-columns:43px minmax(0,1fr);gap:4px 8px}.candidate-stops span{grid-column:2}.candidate-heading>.btn{justify-content:center}}
.day-hourly{margin:12px 0;padding:14px 16px}
.day-hourly :deep(.hourly){margin-top:0;padding-top:0;border-top:0}
</style>

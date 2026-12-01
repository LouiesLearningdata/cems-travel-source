<script setup lang="ts">
import { t } from '@/i18n'
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import { lodgingAreas, catalogFor } from '../../../server/shared/catalog'
import { clone, datesBetween, shiftDate, type HotelResearch, type TripData, type Stay } from '../../../server/shared/travel'
import { renderAssistantMarkdown } from '@/utils/markdown'
import { api } from './service'
import TravelPlacesMap from './TravelPlacesMap.vue'
import TravelIcon from '@/components/common/TravelIcon.vue'

const props=defineProps<{modelValue:TripData;tripId:string;editable:boolean;dirty:boolean;persist:()=>Promise<void>}>()
const emit=defineEmits<{'update:modelValue':[TripData];places:[]}>()
type Area=ReturnType<typeof lodgingAreas>[number]
const loadedAreas=ref<Area[]|null>(null)
const research=ref<HotelResearch|null>(null)
const busy=ref(false), error=ref('')
const areas=computed(()=>loadedAreas.value??lodgingAreas(props.modelValue,catalogFor(props.modelValue.destination)))
const savedArea=computed(()=>props.modelValue.scheduleDetails?.stayArea?.trim()||'')
const recommended=computed(()=>savedArea.value?areas.value.find(area=>area.name===savedArea.value):areas.value[0])
const booked=computed(()=>props.modelValue.stays.filter(stay=>stay.confirmed&&stay.name.trim()))
const missingNights=computed(()=>datesBetween(props.modelValue.startDate,props.modelValue.endDate).slice(0,-1)
  .filter(date=>!booked.value.some(stay=>stay.checkIn<=date&&stay.checkOut>date)))
let hotelRequest:AbortController|undefined
watch(()=>[props.tripId,props.modelValue.itinerary,props.modelValue.candidate,props.modelValue.selected,props.dirty] as const,([id,,,,dirty],_,onCleanup)=>{
  loadedAreas.value=null
  if(dirty)return
  const controller=new AbortController()
  onCleanup(()=>controller.abort())
  void api<Area[]>('/trips/'+id+'/areas',undefined,{signal:controller.signal,timeoutMs:13000})
    .then(value=>{if(!controller.signal.aborted)loadedAreas.value=value})
    .catch(()=>{})
},{immediate:true})
watch(()=>[props.modelValue.startDate,props.modelValue.endDate,props.modelValue.travelerCount,
  props.modelValue.stays,props.modelValue.itinerary,props.modelValue.candidate,props.modelValue.selected,props.modelValue.memberCountConfirmed],
  ()=>{research.value=null})
onBeforeUnmount(()=>hotelRequest?.abort())
function update(value:Partial<TripData>){emit('update:modelValue',{...props.modelValue,...value})}
function addStay(){
  const stay:Stay={id:crypto.randomUUID(),name:'',address:'',base:'',latitude:null,longitude:null,checkIn:props.modelValue.startDate,checkOut:props.modelValue.endDate>props.modelValue.startDate?props.modelValue.endDate:shiftDate(props.modelValue.endDate,1),confirmed:true}
  update({stays:[...props.modelValue.stays,stay]})
}
function patchStay(index:number,patch:Partial<Stay>){
  const stays=clone(props.modelValue.stays)
  stays[index]={...stays[index],...patch}
  update({stays})
}
function setStay(index:number,field:keyof Stay,value:unknown){patchStay(index,{[field]:value})}
async function hotels(base:string){
  if(busy.value)return
  const controller=new AbortController()
  hotelRequest=controller
  busy.value=true
  error.value=''
  research.value=null
  try {
    if(props.dirty)await props.persist()
    controller.signal.throwIfAborted()
    const current=props.modelValue
    const result=await api<HotelResearch>('/trips/'+props.tripId+'/hotels',{base},{signal:controller.signal,timeoutMs:34000})
    if(!controller.signal.aborted&&current===props.modelValue)research.value=result
  } catch {
    if(!controller.signal.aborted)error.value=t('暂未查到酒店，稍后可重试。','Hotel suggestions are temporarily unavailable. Try again shortly.')
  } finally {
    if(hotelRequest===controller){hotelRequest=undefined;busy.value=false}
  }
}
</script>

<template>
<section class="stay-page">
  <header class="section-head"><h2>{{ t('住宿','Stay') }}</h2></header>
  <section v-if="(missingNights.length||savedArea)&&recommended" class="panel stay-recommendation" data-stay-area>
    <div class="row">
      <TravelIcon name="pin" :size="21" />
      <div>
        <span class="muted">{{ savedArea?t('行程住区','Itinerary base'):t('推荐住区','Recommended base') }}</span>
        <h3>{{ t(recommended.name) }}<template v-if="recommended.kind==='landmark'">{{ t('附近',' area') }}</template></h3>
      </div>
    </div>
    <p>{{ t('按本次景点的位置推荐。','Based on the locations in this trip.') }}
      <span v-if="recommended.places.length" class="muted">{{ recommended.places.slice(0,3).map(name=>t(name)).join(' · ') }}</span>
    </p>
    <button type="button" class="btn" :disabled="busy||(dirty&&!editable)" @click="hotels(recommended.name)">{{ busy?t('正在查附近酒店…','Checking nearby hotels…'):t('查看附近酒店','Find nearby hotels') }}</button>
    <p v-if="error" class="muted" role="status">{{ error }}</p>
    <div v-if="research?.source==='wendao'" class="hotel-results">
      <h4>{{ t('携程酒店参考','Trip.com hotel suggestions') }}</h4>
      <p class="muted">{{ research.checkIn }} – {{ research.checkOut }}</p>
      <div class="hotel-markdown" v-html="renderAssistantMarkdown(research.text)" />
    </div>
    <div v-else-if="research?.source==='google'" class="hotel-results">
      <h4>{{ t('地图酒店参考','Hotels on Google Maps') }}</h4>
      <p class="muted">{{ t('房价和房态待核实','Rates and availability to verify') }}</p>
      <a v-for="place in research.places" :key="place.id" class="hotel-result" :href="place.url" target="_blank" rel="noopener noreferrer">
        <strong>{{ place.name }}</strong><span>{{ place.address }}</span><TravelIcon name="chevron" :size="14" />
      </a>
    </div>
    <p v-else-if="research?.source==='unavailable'" class="muted" role="status">{{ t('暂未查到酒店资料','No hotel information available yet') }}</p>
  </section>
  <section v-else-if="savedArea" class="panel" data-stay-area>
    <span class="muted">{{ t('行程住区','Itinerary base') }}</span>
    <h3>{{ savedArea }}</h3>
  </section>
  <section v-else-if="missingNights.length" class="panel">
    <h3>{{ t('推荐住区','Recommended base') }}</h3>
    <p class="muted">{{ t('选好景点后即可查看推荐住区。','Choose places to see where to stay.') }}</p>
    <button type="button" class="btn" @click="emit('places')">{{ t('查看景点','View places') }}</button>
  </section>
  <section v-if="booked.length" class="panel stay-booked">
    <h3>{{ t('已订住宿','Booked stays') }}</h3>
    <div v-for="stay in booked" :key="stay.id" class="row between"><strong>{{ stay.name }}</strong><span class="muted">{{ stay.checkIn }} – {{ stay.checkOut }}</span></div>
  </section>
  <p v-if="!missingNights.length&&!booked.length" class="muted">{{ t('本次行程没有待安排的住宿夜晚。','There are no overnight stays to arrange.') }}</p>
  <details v-if="editable||modelValue.stays.length" class="panel stay-records">
    <summary>{{ editable?t('记录已订住宿','Record a booking'):t('查看住宿记录','View stay records') }}</summary>
    <div class="row between stay-record-tools">
      <label class="field">{{ t('住宿状态','Stay status') }}
        <select :value="modelValue.lodgingMode" :disabled="!editable" @change="update({lodgingMode:($event.target as HTMLSelectElement).value as TripData['lodgingMode']})">
          <option value="unbooked">{{ t('尚未订酒店') }}</option>
          <option value="partial">{{ t('部分夜晚已订') }}</option>
          <option value="booked">{{ t('已订好全部住宿') }}</option>
        </select>
      </label>
      <button v-if="editable" type="button" class="btn" @click="addStay">{{ t('添加一段已订住宿') }}</button>
    </div>
    <div v-for="(stay,i) in modelValue.stays" :key="stay.id" class="panel"><div class="fields"><label class="field">{{ t("住宿名称") }}<input :value="stay.name" :disabled="!editable" @input="setStay(i,'name',($event.target as HTMLInputElement).value)" /></label><label class="field">{{ t("所属基地 / 街区") }}<input :value="stay.base" :disabled="!editable" @input="setStay(i,'base',($event.target as HTMLInputElement).value)" /></label><label class="field full">{{ t("实际地址") }}<input :value="stay.address" :disabled="!editable" @input="setStay(i,'address',($event.target as HTMLInputElement).value)" /></label><label class="field">{{ t("入住日期") }}<input :value="stay.checkIn" type="date" :disabled="!editable" @input="setStay(i,'checkIn',($event.target as HTMLInputElement).value)" /></label><label class="field">{{ t("退房日期") }}<input :value="stay.checkOut" type="date" :disabled="!editable" @input="setStay(i,'checkOut',($event.target as HTMLInputElement).value)" /></label><label class="field">{{ t("实际纬度") }}<input :value="stay.latitude" type="number" step="any" min="34" max="72" :disabled="!editable" @input="setStay(i,'latitude',($event.target as HTMLInputElement).value===''?null:Number(($event.target as HTMLInputElement).value))" /></label><label class="field">{{ t("实际经度") }}<input :value="stay.longitude" type="number" step="any" min="-25" max="45" :disabled="!editable" @input="setStay(i,'longitude',($event.target as HTMLInputElement).value===''?null:Number(($event.target as HTMLInputElement).value))" /></label></div><div style="margin-top:18px"><TravelPlacesMap :points="[{id:stay.id,name:stay.name,latitude:stay.latitude,longitude:stay.longitude,selected:true}]" :pickable="editable" @pick="(lat,lng)=>patchStay(i,{latitude:lat,longitude:lng})" /></div><div class="row between" style="margin-top:15px"><label class="checkline"><input type="checkbox" :checked="stay.confirmed" :disabled="!editable" @change="setStay(i,'confirmed',($event.target as HTMLInputElement).checked)" />{{ t("这段住宿已经确认预订") }}</label><button v-if="editable" class="btn small danger" @click="update({stays:modelValue.stays.filter(s=>s.id!==stay.id)})">{{ t("移除这段住宿") }}</button></div></div>
  </details>
</section>
</template>

<style scoped>
.stay-page h2,.stay-recommendation h3,.stay-booked h3,.hotel-results h4{margin:0}
.stay-recommendation,.stay-booked,.stay-records{margin:14px 0}
.stay-recommendation>.row{align-items:flex-start}
.stay-booked>.row{padding:10px 0;border-top:1px solid var(--tt-border)}
.stay-recommendation p span{display:block;font-size:.86rem}
.stay-records summary{font-weight:650;cursor:pointer}
.stay-record-tools{margin:14px 0;align-items:flex-end}
.hotel-results{margin-top:16px;border-top:1px solid var(--tt-border);padding-top:14px}
.hotel-markdown{overflow-wrap:anywhere;overflow-x:auto}
.hotel-result{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 8px;border-top:1px solid var(--tt-border);padding:9px 0;text-decoration:none;color:var(--tt-ink)}
.hotel-result span{grid-row:2;overflow-wrap:anywhere;color:var(--tt-text-secondary);font-size:.8rem}
.hotel-result svg{grid-column:2;grid-row:1 / span 2;align-self:center}
</style>

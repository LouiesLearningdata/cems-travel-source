<script setup lang="ts">
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { computed,onMounted,onUnmounted,ref,watch } from 'vue'
import { useRoute } from 'vue-router'
import { useGroupStore,type TravelProposal } from '@/stores/group'
import { useAuthStore } from '@/stores/auth'
import { useToday } from '@/composables/useToday'
import { liveTrips,tomorrowTrips,travelDay } from '@/utils/tripTiming'
import TravelIcon from '@/components/common/TravelIcon.vue'
const group=useGroupStore(),auth=useAuthStore(),route=useRoute(),today=useToday()
const loaded=ref<TravelProposal[]>([]),choice=ref<number|null>(null)
const all=computed(()=>[...new Map([...loaded.value,...group.myTrips].map(trip=>[trip.id,trip])).values()])
const current=computed(()=>liveTrips(all.value,today.value)),upcoming=computed(()=>tomorrowTrips(all.value,today.value))
const available=computed(()=>current.value.length?current.value:upcoming.value)
const trip=computed(()=>available.value.find(trip=>trip.id===choice.value)||available.value.find(trip=>trip.id===Number(route.params.proposalId))||available.value[0])
const active=computed(()=>Boolean(trip.value&&travelDay(trip.value,today.value)))
let running=false,lastLoad=0,timer:ReturnType<typeof setInterval>|undefined
async function load() {
  if(running||!auth.uid||Date.now()-lastLoad<60000)return
  running=true;const uid=auth.uid
  try{const rows=await group.loadTravelEntry();if(auth.uid===uid){loaded.value=rows;lastLoad=Date.now()}}
  catch(error){console.warn('[live-travel] 旅行状态暂未更新',error instanceof Error?error.message:'网络异常')}
  finally{running=false;if(auth.uid&&auth.uid!==uid)void load()}
}
function foreground(){if(document.visibilityState==='visible')void load()}
watch(()=>auth.uid,()=>{loaded.value=[];lastLoad=0;void load()},{immediate:true})
onMounted(()=>{timer=setInterval(()=>void load(),120000);window.addEventListener('focus',foreground);document.addEventListener('visibilitychange',foreground)})
onUnmounted(()=>{clearInterval(timer);window.removeEventListener('focus',foreground);document.removeEventListener('visibilitychange',foreground)})
</script>
<template>
  <aside v-if="trip" class="active-travel" :class="{upcoming:!active}" :aria-label="tr('随时进入旅行中')">
    <div class="active-travel-inner"><TravelIcon name="compass" :size="21" /><div><strong>{{ active?tr('旅行中'):tr('明日出发') }} · {{ trip.destination }}</strong><span>{{ active?tf('第 {0} 天 · 地图与随行助手', [travelDay(trip,today)]):tf('{0} · 可提前查看随行页面', [trip.start_date]) }}</span></div>
    <select v-if="available.length>1" v-model.number="choice" :aria-label="tr('选择正在进行的旅行')"><option v-for="item in available" :key="item.id" :value="item.id">{{ item.destination }}</option></select>
    <RouterLink :to="`/trip/${trip.id}/live${active?'':'?preview=1'}`">{{ active?tr('打开地图与助手'):tr('预览旅行模式') }}<TravelIcon name="arrow" :size="16" /></RouterLink></div>
  </aside>
</template>
<style scoped>
.active-travel{position:sticky;top:0;z-index:1400;background:var(--tt-primary);color:var(--tt-on-primary,#fff);border-bottom:2px solid var(--tt-accent)}.active-travel-inner{max-width:1440px;margin:auto;padding:12px 44px;display:flex;align-items:center;gap:14px}.active-travel-inner>div{display:flex;gap:18px;align-items:baseline;flex:1;flex-wrap:wrap}.active-travel strong{font-size:13px}.active-travel span{font-size:11px;opacity:.85}.active-travel a{display:flex;gap:9px;align-items:center;font-size:12px;font-weight:650;min-height:38px;white-space:nowrap;color:inherit}.active-travel select{max-width:180px;color:var(--tt-primary);padding:6px}.active-travel a:focus-visible{outline:2px solid var(--tt-accent);outline-offset:4px}.upcoming{background:var(--tt-surface-soft);color:var(--tt-primary)}@media(max-width:760px){.active-travel-inner{padding:10px 16px;gap:9px}.active-travel-inner>div{display:block}.active-travel strong,.active-travel span{display:block}.active-travel strong{font-size:12px}.active-travel span{font-size:10px}.active-travel a{font-size:11px}.active-travel select{max-width:90px}}
</style>

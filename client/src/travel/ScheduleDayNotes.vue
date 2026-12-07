<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import TravelIcon from '@/components/common/TravelIcon.vue'
import TransportTicketCard from './TransportTicketCard.vue'
import { destinationInfo, type TripData, type WeatherDay } from '../../../server/shared/travel'
import type { TransportTicket } from '../../../server/shared/transportTickets'

const props=defineProps<{trip:TripData; date:string; forecast?:WeatherDay;tickets?:TransportTicket[]}>()
const destination=computed(()=>props.trip.customDestination?.city || t(destinationInfo[props.trip.destination].name))
const travelMode=computed(()=>{
  const names={train:t('火车','Train'),flight:t('飞机','Flight'),bus:t('巴士','Bus'),car:t('驾车','Driving'),ferry:t('渡轮','Ferry')}
  const mode=props.trip.scheduleDetails?.transportMode
  return mode?names[mode]:''
})
/** A leg from or to the destination itself is no journey: a local traveller needs no outbound or return line. */
const away=(city:string)=>city&&city.split(',')[0].trim().toLowerCase()!==destination.value.split(',')[0].trim().toLowerCase()?city:''
const outward=computed(()=>props.date===props.trip.startDate?away(props.trip.departure.trim()):'')
const returning=computed(()=>props.date===props.trip.endDate?away(props.trip.scheduleDetails?.returnTo?.trim()||props.trip.departure.trim()):'')
const dayTickets=computed(()=>{
  const matches=props.tickets?.filter(ticket=>ticket.date===props.date&&ticket.depart&&ticket.arrive)??[]
  const mode=props.trip.scheduleDetails?.transportMode||matches[0]?.mode
  return matches.filter(ticket=>ticket.mode===mode)
})
const stay=computed(()=>{
  if(props.date>=props.trip.endDate)return
  const booked=props.trip.stays.find(stay=>stay.confirmed&&stay.checkIn<=props.date&&stay.checkOut>props.date)
  return booked?{name:booked.name,confirmed:true}:props.trip.scheduleDetails?.stayArea?{name:props.trip.scheduleDetails.stayArea,confirmed:false}:undefined
})
const weather=computed(()=>{
  const day=props.forecast
  if(day?.kind!=='forecast')return null
  const min=day.min===null?null:Math.round(day.min)
  const max=day.max===null?null:Math.round(day.max)
  const temperature=min!==null&&max!==null?`${min}–${max} °C`:min!==null||max!==null?`${min??max} °C`:''
  const rain=day.rain!==null&&day.rain>=1?t('可能有雨','Rain possible'):''
  return [temperature,rain].filter(Boolean).join(' · ')||null
})
</script>

<template>
  <div class="schedule-day-notes">
    <details v-for="ticket in dayTickets" :key="ticket.direction" class="schedule-transport">
      <summary><TravelIcon :name="ticket.mode==='flight'?'plane':'train'" :size="15" /> {{ ticket.direction==='outbound'?t('去程','Outbound'):t('返程','Return') }} · {{ ticket.depart?.time }} → {{ ticket.arrive?.time }}</summary>
      <TransportTicketCard :ticket="ticket" />
    </details>
    <p v-if="outward&&!dayTickets.some(ticket=>ticket.direction==='outbound')"><TravelIcon :name="trip.scheduleDetails?.transportMode==='flight'?'plane':'train'" :size="15" /><span>{{ t('去程','Outbound') }} · {{ outward }} → {{ destination }}<small>{{ [travelMode,t('班次待核实','Service to check')].filter(Boolean).join(' · ') }}</small></span></p>
    <p v-if="returning&&!dayTickets.some(ticket=>ticket.direction==='return')"><TravelIcon :name="trip.scheduleDetails?.transportMode==='flight'?'plane':'train'" :size="15" /><span>{{ t('返程','Return') }} · {{ destination }} → {{ returning }}<small>{{ [travelMode,t('班次待核实','Service to check')].filter(Boolean).join(' · ') }}</small></span></p>
    <p v-if="stay"><TravelIcon name="pin" :size="15" /><span>{{ stay.confirmed?t('已订住宿','Booked stay'):t('住宿区域建议','Suggested stay area') }} · {{ stay.name }}</span></p>
    <p v-if="weather"><TravelIcon name="sun" :size="15" /><span>{{ t('预报','Forecast') }} · {{ weather }} <a v-if="forecast?.source.url.startsWith('https://')" :href="forecast.source.url" target="_blank" rel="noopener noreferrer" :aria-label="t('查看预报来源','View forecast source')">↗</a></span></p>
    <p v-else><TravelIcon name="sun" :size="15" /><span>{{ t('天气待核实','Weather to check') }}</span></p>
  </div>
</template>

<style scoped>
.schedule-day-notes{display:flex;flex-wrap:wrap;gap:6px 18px;margin:8px 0;color:var(--tt-text-secondary);font-size:12px}
.schedule-day-notes p{display:flex;align-items:flex-start;gap:7px;margin:0;line-height:1.5}
.schedule-day-notes svg{flex-shrink:0;margin-top:2px}
.schedule-day-notes small{display:block;font-size:11px;color:var(--tt-text-secondary)}
.schedule-day-notes a{color:inherit}
.schedule-transport{max-width:100%}
.schedule-transport summary{cursor:pointer;color:var(--tt-ink)}
.schedule-transport summary svg{vertical-align:middle;margin-left:2px}
.schedule-transport[open]{flex:0 1 330px}
.schedule-transport[open] summary{margin-bottom:8px}
</style>

<script setup lang="ts">
import { computed } from 'vue'
import { formatDate, locale, t } from '@/i18n'
import TravelIcon from '@/components/common/TravelIcon.vue'
import PassFareLines from './PassFareLines.vue'
import TicketAppAdvice from './TicketAppAdvice.vue'
import PunctualityNote from './PunctualityNote.vue'
import { ticketAppsForTicket } from '../../../server/shared/ticketApps'
import type { TransportTicket } from '../../../server/shared/transportTickets'

const props=defineProps<{ticket:TransportTicket}>()
const direction=computed(()=>props.ticket.direction==='outbound'?t('去程','Outbound'):t('返程','Return'))
const mode=computed(()=>({
  train:t('火车','Train'),flight:t('飞机','Flight'),bus:t('长途巴士','Coach'),car:t('自驾','Driving'),ferry:t('渡轮','Ferry'),
})[props.ticket.mode])
const duration=computed(()=>{
  if(props.ticket.minutes===null)return ''
  const hours=Math.floor(props.ticket.minutes/60),minutes=props.ticket.minutes%60
  return [hours?hours+t(' 小时',' hr'):'',minutes?minutes+t(' 分钟',' min'):''].filter(Boolean).join(' ')
})
const changes=computed(()=>{
  const count=props.ticket.changes
  return count===null?'':count===0?t('直达','Direct'):t('换乘 '+count+' 次',count+' transfer'+(count===1?'':'s'))
})
const price=computed(()=>{
  if(!props.ticket.fare)return t('待核实','To verify')
  return new Intl.NumberFormat(locale.value,{style:'currency',currency:props.ticket.fare.currency}).format(props.ticket.fare.amount)
})
const windowMissed=computed(()=>{
  const {window,arrive,depart,date}=props.ticket
  if(window?.kind==='arriveBy'&&arrive)return arrive.date>date||(arrive.date===date&&arrive.time>window.time)
  return window?.kind==='departAfter'&&depart?.date===date&&depart.time<window.time
})
const sourceLabel=computed(()=>props.ticket.source==='google'?'Google Maps':t('携程问道参考','Trip.com reference'))
const apps=computed(()=>ticketAppsForTicket(props.ticket))
const dateText=(date:string)=>formatDate(date+'T12:00:00Z',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'})
</script>

<template>
  <section class="transport-ticket" :aria-label="direction">
    <header>
      <strong><TravelIcon :name="ticket.mode==='flight'?'plane':ticket.mode==='train'?'train':'pin'" :size="16" />{{ direction }} · {{ mode }}</strong>
      <time :datetime="ticket.date">{{ dateText(ticket.date) }}</time>
    </header>
    <div class="ticket-route">
      <div>
        <span class="ticket-label">{{ t('出发','Departs') }}</span>
        <strong>{{ ticket.depart?.time||'—' }}</strong>
        <span>{{ ticket.depart?.name||ticket.from }}</span>
      </div>
      <TravelIcon name="arrow" :size="19" />
      <div>
        <span class="ticket-label">{{ t('抵达','Arrives') }}</span>
        <strong>{{ ticket.arrive?.time||'—' }}</strong>
        <span>{{ ticket.arrive?.name||ticket.to }}</span>
        <small v-if="ticket.arrive&&ticket.arrive.date!==ticket.date">{{ dateText(ticket.arrive.date) }}</small>
      </div>
    </div>
    <div v-if="duration||changes||ticket.service.length" class="ticket-service">{{ [duration,changes,ticket.service.join(' → ')].filter(Boolean).join(' · ') }}</div>
    <div v-if="ticket.window" class="ticket-window" :class="{missed:windowMissed}">
      {{ ticket.window.kind==='arriveBy'
        ? t('建议 '+ticket.window.time+' 前抵达','Aim to arrive by '+ticket.window.time)
        : t('建议 '+ticket.window.time+' 后出发','Aim to leave after '+ticket.window.time) }}
      <span v-if="windowMissed"> · {{ t('与当天行程冲突','Conflicts with the itinerary') }}</span>
    </div>
    <PunctualityNote :leg="ticket" />
    <footer>
      <div><span class="ticket-label">{{ ticket.fare?t('参考票价','Estimated fare'):t('票价','Fare') }}</span><strong>{{ price }}</strong></div>
      <div class="ticket-links">
        <a v-if="ticket.source" :href="ticket.sourceUrl" target="_blank" rel="noopener noreferrer">{{ sourceLabel }} ↗</a>
        <span v-else>{{ t('班次待核实','Times to verify') }}</span>
        <a :href="ticket.lookupUrl" target="_blank" rel="noopener noreferrer">{{ t('核对班次与票价','Check times & fares') }} ↗</a>
      </div>
    </footer>
    <PassFareLines v-if="ticket.passFare" :quote="ticket.passFare" />
    <details v-if="ticket.airports?.length" class="airport-options" open><summary>{{ t('从可达机场出发的比价','Compare accessible airports') }}</summary>
      <div v-for="a in ticket.airports" :key="a.airport"><strong>{{ a.airport }} · {{ a.number||t('航班待确认','Flight to verify') }}</strong>
      <span>{{ a.departure }} {{ a.arrival?'→ '+a.arrival:'' }} · {{ t('机票','Flight') }} {{ a.flight?a.flight.currency+' '+a.flight.amount:t('待确认','To verify') }}</span>
      <span>{{ a.via }} · {{ a.groundTime||t('接驳时间待确认','Transfer time to verify') }} · {{ a.ground?a.ground.currency+' '+a.ground.amount:t('接驳价待确认','Transfer fare to verify') }}</span>
      <span>{{ t('机票加接驳','Air + ground') }} {{ a.total?a.total.currency+' '+a.total.amount:t('待确认','To verify') }} · {{ t('行李','Baggage') }} {{ a.baggage||t('待确认','To verify') }} <template v-if="a.travelDays"> · {{ a.travelDays }} {{ t('个旅行日','travel day(s)') }}</template></span>
      <a :href="a.source" target="_blank" rel="noopener noreferrer">{{ t('接驳依据','Access source') }} ↗</a> <a v-if="a.flightUrl" :href="a.flightUrl" target="_blank" rel="noopener noreferrer">{{ t('航班来源','Flight source') }} ↗</a></div></details>
    <div v-if="ticket.roundTripAirports?.length" class="airport-options"><strong>{{ t('同一机场往返估算（含两程接驳）','Round trip via the same airport, including transfers') }}</strong>
      <div v-for="a in ticket.roundTripAirports" :key="a.airport">{{ a.airport }} · {{ a.total?a.total.currency+' '+a.total.amount:t('待确认','To verify') }} · {{ a.travelDays }} {{ t('个旅行日','travel day(s)') }}</div></div>
    <TicketAppAdvice :advice="apps" />
  </section>
</template>

<style scoped>
.airport-options{padding:10px 13px;font-size:.82rem}.airport-options div{margin:.6rem 0}.airport-options span{display:block}.airport-options a{color:inherit}
.transport-ticket{width:100%;box-sizing:border-box;border:1px solid var(--tt-border-strong);border-radius:12px;background:var(--tt-surface);color:var(--tt-ink);text-align:left;overflow:hidden}
.transport-ticket header,.transport-ticket footer{padding:10px 13px;display:flex;justify-content:space-between;align-items:center;gap:8px}
.transport-ticket header{background:#ece5d5;font-size:.8rem}
.transport-ticket header strong{display:flex;align-items:center;gap:6px;font-weight:700}
.transport-ticket header time{font-size:.75rem;text-align:right}
.ticket-route{padding:12px 13px 11px;display:grid;grid-template-columns:minmax(0,1fr) 20px minmax(0,1fr);gap:8px;align-items:center}
.ticket-route>div{min-width:0;display:grid;gap:3px;align-self:start}
.ticket-route>div:last-child{text-align:right}
.ticket-route strong{font-size:1.6rem;line-height:1.05;letter-spacing:-.045em;font-variant-numeric:tabular-nums}
.ticket-route span{overflow-wrap:anywhere;font-size:.81rem}
.ticket-route small{font-size:.72rem}
.ticket-label,.ticket-route .ticket-label{display:block;color:#586477;font-size:.7rem;font-weight:600}
.ticket-service,.ticket-window{padding:0 13px 9px;font-size:.73rem;color:#586477;overflow-wrap:anywhere}
.ticket-window.missed{color:#913e19}
.transport-ticket footer{border-top:1px dashed var(--tt-border-strong);align-items:flex-start}
.transport-ticket footer strong{display:block;margin-top:3px;font-size:.92rem}
.ticket-links{display:grid;justify-items:end;gap:4px;font-size:.72rem;text-align:right}
.ticket-links a{color:#37567f;text-underline-offset:2px}
</style>

<script setup lang="ts">
import {ref,watch,onBeforeUnmount} from 'vue'
import {useAuthStore} from '@/stores/auth'
import {t} from '@/i18n'
import {api} from './service'
import PassFareLines from './PassFareLines.vue'
import ActionButton from '@/components/common/ActionButton.vue'
import type {TicketPassFare,Money} from '../../../server/shared/transportPasses'
const props=defineProps<{tripId:string;candidate:boolean;revision:string}>()
interface Row extends TicketPassFare {from:string;to:string;date:string;standard:Money|null}
const rows=ref<Row[]|null>(null),busy=ref(false),err=ref(''),auth=useAuthStore()
let request:AbortController|undefined
function reset(){request?.abort();request=undefined;rows.value=null;busy.value=false;err.value=''}
watch(()=>[props.tripId,props.revision,auth.uid],reset);onBeforeUnmount(reset)
async function load(){
  reset();const controller=new AbortController();request=controller;busy.value=true
  try{const data=await api<{rows:Row[]}>('/trips/'+props.tripId+'/pass-fares',{candidate:props.candidate},{signal:controller.signal,timeoutMs:95000});if(request===controller)rows.value=data.rows}
  catch{if(request===controller)err.value=t('票价查询失败，请重试。','Could not check fares. Please retry.')}
  finally{if(request===controller)busy.value=false}
}
</script>
<template><details class="fare-details"><summary>{{ t('按通票逐段算价','Price itinerary legs with my passes') }}</summary>
<p>{{ t('按已保存行程和本人通票计算，金额为每人参考价。','Uses your saved itinerary and personal passes. Prices are estimates for one person.') }}</p>
<ActionButton :loading="busy" :busy-label="t('正在核对线路…','Checking routes…')" @click="load">{{ t('查询逐段票价','Check leg fares') }}</ActionButton>
<p v-if="err" role="alert">{{ err }}</p><p v-if="rows&&!rows.length">{{ t('请先保存出发地、旅行日期和行程站点。','Save your departure, dates and itinerary stops first.') }}</p>
<article v-for="(r,i) in rows" :key="i"><strong>{{ r.date }} · {{ r.from }} → {{ r.to }}</strong><small>{{ t('整段参考价','Published route estimate') }} · {{ r.standard?r.standard.currency+' '+r.standard.amount.toFixed(2):t('待确认','To verify') }}</small><PassFareLines :quote="r" /></article></details></template>
<style scoped>.fare-details{border:1px solid var(--tt-border);padding:12px 16px;border-radius:12px;margin:12px 0}.fare-details summary{cursor:pointer;font-weight:600}.fare-details p,.fare-details small{font-size:.82rem}.fare-details article{margin-top:12px;padding-top:10px;border-top:1px solid var(--tt-border)}.fare-details small{display:block}</style>

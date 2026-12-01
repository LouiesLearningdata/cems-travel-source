<script setup lang="ts">
import {t} from '@/i18n'
import {passCatalog,type TicketPassFare,type Money} from '../../../server/shared/transportPasses'
defineProps<{quote:TicketPassFare}>()
const money=(m:Money|null)=>m?m.currency+' '+m.amount.toFixed(2):t('待确认','To verify')
</script>
<template><div class="pass-fares">
<strong>{{ t('我的预计自付','My estimated fare') }} · {{ money(quote.payable) }}</strong>
<div v-for="(r,i) in quote.legs" :key="i"><span>{{ r.leg.from }} → {{ r.leg.to }} · {{ r.leg.line }}</span>
<small>{{ ({covered:t('通票覆盖','Covered'),half:t('半价估算，以全价为基准','Half-fare estimate against full fare'),standard:t('按单票计','Individual ticket'),check:t('覆盖及附加费待确认','Coverage and supplements to verify')})[r.status] }} · {{ money(r.payable) }}
<template v-if="r.travelDay"> · {{ t('使用当天的旅行日','Uses this travel day') }}</template>
<a v-if="r.product" :href="passCatalog[r.product].url" target="_blank" rel="noopener noreferrer">{{ passCatalog[r.product].name }} ↗</a></small></div>
</div></template>
<style scoped>.pass-fares{padding:.6rem .8rem;text-align:start;font-size:.84rem}.pass-fares div{margin-top:.4rem}.pass-fares small{display:block;color:var(--tt-text-secondary)}.pass-fares a{margin-inline-start:.4rem;color:inherit}</style>

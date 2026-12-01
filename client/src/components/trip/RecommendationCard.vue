<script setup lang="ts">
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import type { RecommendedPoi } from '@/utils/agentApi'
import TravelPhoto from '@/components/common/TravelPhoto.vue'
import DirectionsLink from '@/components/common/DirectionsLink.vue'
defineProps<{ poi: RecommendedPoi; selected: boolean; kind: string; destination: string }>()
defineEmits<{ toggle: [] }>()
</script>
<template>
  <article class="recommendation-card" :class="{selected}">
    <TravelPhoto source="google" :name="poi.name" :destination="destination" :lat="poi.lat" :lon="poi.lon" :food="kind==='美食'" :context="kind==='美食'?'餐饮地点参考图':kind==='活动 / 体验'?'体验所在地参考图':''" />
    <div class="recommendation-content"><div class="recommendation-meta"><span>{{ poi.category||kind }}</span><span>{{ poi.visit_duration ? tr('建议 ')+poi.visit_duration : tr('时长按实际安排') }}</span></div><h3>{{ poi.name }}</h3><p>{{ poi.reason||tr('这个地点的介绍尚待补充，选择前可先在地图中了解周边与开放信息。') }}</p><div class="recommendation-actions"><button type="button" :aria-pressed="selected" @click="$emit('toggle')">{{ selected?tr('✓ 已加入想去清单'):tr('+ 加入想去清单') }}</button><DirectionsLink v-if="kind!=='美食'||(typeof poi.lat==='number'&&typeof poi.lon==='number')" :target="{name:poi.name,latitude:poi.lat,longitude:poi.lon}" :label="tr('查看怎么去')" /><small v-else>{{ tr('具体餐厅待行程中确认') }}</small></div></div>
  </article>
</template>
<style scoped>
.recommendation-card{border:1px solid var(--tt-border);border-radius:8px;overflow:hidden;background:var(--tt-surface);display:flex;flex-direction:column;min-width:0}.recommendation-card.selected{border-color:var(--tt-accent);box-shadow:inset 0 -3px var(--tt-accent)}.recommendation-content{padding:18px;display:flex;flex-direction:column;flex:1}.recommendation-meta{display:flex;justify-content:space-between;gap:10px;font-size:10px;color:var(--tt-text-secondary);line-height:1.6}.recommendation-meta span:first-child{color:var(--tt-accent-ink)}h3{font-size:16px;line-height:1.7;margin:10px 0;color:var(--tt-primary);overflow-wrap:anywhere}p{font-size:12px;line-height:1.9;color:var(--tt-text-secondary);margin:0 0 20px}.recommendation-actions{margin-top:auto;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}button{min-height:38px;border:1px solid var(--tt-border);padding:8px 11px;background:var(--tt-surface);font-family:inherit;font-size:11px;font-weight:600;color:var(--tt-primary);border-radius:5px;cursor:pointer}button[aria-pressed=true]{background:var(--tt-primary);color:var(--tt-on-primary,#fff);border-color:var(--tt-primary)}button:focus-visible{outline:2px solid var(--tt-accent);outline-offset:3px}
</style>

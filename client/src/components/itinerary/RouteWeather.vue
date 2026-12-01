<script setup lang="ts">
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { onUnmounted, ref, watch } from 'vue'
import type { OutlineDay } from '@/utils/agentApi'
import { loadRouteWeather, type RouteWeatherReading } from '@/utils/routeWeather'
const props = defineProps<{ day: OutlineDay; destination: string; preview?: boolean }>()
const readings = ref<RouteWeatherReading[]>([]), loading = ref(false)
let requestId = 0
async function load(refresh = false) {
  const id = ++requestId
  readings.value = []
  if (props.preview || !props.day.places.length) { loading.value = false; return }
  loading.value = true
  try {
    const result = await loadRouteWeather(props.day,props.destination,refresh)
    if (id === requestId) readings.value = result
  } catch {
    if (id === requestId) readings.value = []
  } finally { if (id === requestId) loading.value = false }
}
watch(() => JSON.stringify([props.preview,props.destination,props.day.date,props.day.transport?.city,props.day.places.map(place => [place.name,place.search_query,place.lat,place.lon])]), () => { void load() }, { immediate:true })
onUnmounted(() => { requestId++ })
</script>
<template>
  <aside v-if="!preview && day.places.length" class="route-weather" :aria-label="tr('当天路线天气')">
    <div class="route-weather-heading"><strong>{{ day.date.slice(5) }} {{ tr('· 沿途天气') }}</strong><span v-if="loading" role="status">{{ tr('正在按路线地点查询…') }}</span><button v-else type="button" @click="load(true)">{{ tr('更新天气') }}</button></div>
    <div v-for="(reading,index) in readings" :key="reading.place+index" class="route-weather-reading"><span>{{ reading.place }}{{ tr('附近') }}</span><p>{{ reading.summary }}</p><small>{{ reading.source === 'forecast' ? tr('天气预报') : reading.source === 'climate' ? tr('历史同期参考 · 非实时预报') : tr('暂未取得数据，仍可继续规划') }}</small></div>
    <p v-if="!loading && !readings.length" class="route-weather-empty">{{ tr('地点确认后可更新天气，行程仍可继续规划。') }}</p>
    <a v-if="readings.some(reading => reading.source !== 'unavailable')" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">{{ tr('数据来源：Open-Meteo') }}</a>
  </aside>
</template>
<style scoped>
.route-weather{border-left:2px solid var(--tt-accent);background:var(--tt-surface-soft);padding:16px 20px;margin:18px 0 24px;color:var(--tt-text-secondary);font-size:12px;line-height:1.8}.route-weather-heading{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}.route-weather-heading strong{color:var(--tt-primary);font-size:12px}.route-weather-heading span,.route-weather a{font-size:10px}.route-weather-heading button{border:0;background:transparent;color:var(--tt-primary);font:inherit;font-size:11px;text-decoration:underline;cursor:pointer}.route-weather-reading{display:grid;grid-template-columns:minmax(140px,.7fr) minmax(0,1.3fr);column-gap:20px;margin-top:14px}.route-weather-reading>span{color:var(--tt-primary);overflow-wrap:anywhere}.route-weather-reading p{margin:0}.route-weather-reading small{grid-column:2;font-size:10px}.route-weather-empty{margin:14px 0 0}.route-weather a{display:inline-block;margin-top:12px;color:var(--tt-text-secondary)}button:focus-visible{outline:2px solid var(--tt-accent);outline-offset:3px}@media(max-width:650px){.route-weather-reading{grid-template-columns:1fr}.route-weather-reading small{grid-column:1}.route-weather{padding:14px}}
</style>

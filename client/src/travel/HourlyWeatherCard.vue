<script setup lang="ts">
import { t } from '@/i18n'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { hourlyInsights } from '../../../server/shared/hourlyWeather'
import { loadHourlyWeather, type HourlyWeatherResult } from '@/utils/hourlyWeather'

/** Hourly reading for one stop: a short conclusion first, then the hours from `from` onwards. */
const props = defineProps<{ place: string; latitude: number; longitude: number; date: string; timeZone: string; from: string }>()
const result = ref<HourlyWeatherResult | null>(null), loading = ref(false), failed = ref('')
let controller: AbortController | null = null
async function load(refresh = false) {
  controller?.abort(); const current = controller = new AbortController()
  loading.value = true; failed.value = ''
  try { const value = await loadHourlyWeather(props.latitude, props.longitude, props.date, props.timeZone, refresh, current.signal); if (controller === current) result.value = value }
  catch (error) { if (controller === current && !current.signal.aborted) failed.value = error instanceof Error ? error.message : t('逐小时天气暂不可用', 'Hourly weather is unavailable') }
  finally { if (controller === current) loading.value = false }
}
watch(() => [props.latitude, props.longitude, props.date, props.timeZone].join('|'), () => { result.value = null; void load() }, { immediate: true })
onBeforeUnmount(() => controller?.abort())

const fromHour = computed(() => props.from.slice(0, 2) + ':00')
const hours = computed(() => (result.value?.hours || []).filter(hour => hour.time >= fromHour.value).slice(0, 10))
const insight = computed(() => result.value && result.value.source !== 'unavailable' ? hourlyInsights(result.value, fromHour.value) : null)
const best = (time: string) => !!insight.value?.bestWindow && time >= insight.value.bestWindow.start && time <= insight.value.bestWindow.end
const pct = (v: number | null) => v === null ? '—' : Math.round(v) + '%'
const num = (v: number | null, unit: string, digits = 1) => v === null ? '—' : v.toFixed(digits) + unit
</script>

<template>
  <section class="hourly" :aria-label="t('逐小时天气', 'Hourly weather')">
    <header class="hourly-head">
      <span class="hourly-kicker">{{ place.toUpperCase() }} · {{ t('逐小时', 'HOURLY') }} · {{ t('刷新于', 'REFRESHED') }} {{ from }}</span>
      <button type="button" class="link" :disabled="loading" @click="load(true)">{{ loading ? t('刷新中…', 'Refreshing…') : t('重拉', 'Refresh') }}</button>
    </header>
    <p v-if="loading && !result" class="hourly-note" role="status">{{ t('正在拉取逐小时预报…', 'Fetching the hourly forecast…') }}</p>
    <p v-else-if="failed" class="hourly-note" role="alert">{{ failed }}</p>
    <p v-else-if="result?.source === 'unavailable'" class="hourly-note">{{ result.note }}</p>
    <template v-else-if="result && insight">
      <ul class="hourly-points">
        <li v-if="insight.visibility">{{ t(`能见度保持在 ${insight.visibility.min}–${insight.visibility.max} km，不用担心雾。`, `Visibility holds at ${insight.visibility.min}–${insight.visibility.max} km.`) }}</li>
        <li v-if="insight.rainStopsAt">{{ t(`${insight.rainStopsAt} 起降水概率归零。`, `Rain chance drops to 0% from ${insight.rainStopsAt}.`) }}</li>
        <li v-if="insight.midThins">{{ t(`${insight.midThins.at} 起中层云骤降（${insight.midThins.from}% → ${insight.midThins.to}%），山顶不再被遮挡。`, `Mid-level cloud drops from ${insight.midThins.at} (${insight.midThins.from}% → ${insight.midThins.to}%): summits come out.`) }}</li>
        <li v-if="insight.bestWindow"><strong>{{ t(`最佳拍照时段 ${insight.bestWindow.start}–${insight.bestWindow.end}`, `Best window ${insight.bestWindow.start}–${insight.bestWindow.end}`) }}</strong>{{ t(`：云量 ${insight.bestWindow.cloudFrom}% → ${insight.bestWindow.cloudTo}%`, `: cloud ${insight.bestWindow.cloudFrom}% → ${insight.bestWindow.cloudTo}%`) }}<template v-if="insight.bestWindow.upperClear">{{ t('，中高层无云', ', no mid or high cloud') }}</template><template v-if="result.day.sunset">{{ t(`，日落约 ${result.day.sunset}`, `, sunset about ${result.day.sunset}`) }}</template>.</li>
      </ul>
      <table class="hourly-table">
        <thead><tr><th>{{ t('时间', 'Time') }}</th><th>{{ t('降水', 'Rain') }}</th><th>{{ t('总云量', 'Cloud') }}</th><th>{{ t('低云', 'Low') }}</th><th>{{ t('中云', 'Mid') }}</th><th>{{ t('高云', 'High') }}</th><th>{{ t('气温', 'Temp') }}</th></tr></thead>
        <tbody><tr v-for="hour in hours" :key="hour.time" :class="{ best: best(hour.time), thin: insight.midThins?.at === hour.time }"><td>{{ hour.time }}</td><td>{{ pct(hour.precipitationProbability) }}</td><td>{{ pct(hour.cloudCover) }}</td><td>{{ pct(hour.cloudLow ?? null) }}</td><td class="mid">{{ pct(hour.cloudMid ?? null) }}</td><td>{{ pct(hour.cloudHigh ?? null) }}</td><td>{{ num(hour.temperature, '°') }}</td></tr></tbody>
      </table>
      <p class="hourly-note">{{ result.source === 'archived_forecast' ? t('Open-Meteo 存档预报（当时发布的预报）', 'Open-Meteo archived forecast (as issued at the time)') : t('Open-Meteo 逐小时预报', 'Open-Meteo hourly forecast') }} · <a :href="result.sourceUrl" target="_blank" rel="noopener noreferrer">{{ t('来源', 'Source') }}</a></p>
    </template>
  </section>
</template>

<style scoped>
.hourly{margin-top:12px;padding-top:12px;border-top:1px solid var(--tt-border)}
.hourly-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
.hourly-kicker{font-size:11px;letter-spacing:.12em;font-weight:700;color:var(--tt-accent-ink,#73521F)}
.hourly-head .link{border:0;background:none;color:var(--tt-accent-ink,#73521F);font:inherit;font-size:12px;cursor:pointer;padding:4px}
.hourly-points{margin:8px 0;padding-left:18px;font-size:13px;line-height:1.55}
.hourly-table{width:100%;border-collapse:collapse;font-size:12px;font-variant-numeric:tabular-nums}
.hourly-table th{color:var(--tt-text-secondary);font-weight:600;text-align:left;padding:5px 4px;border-bottom:1px solid var(--tt-border)}
.hourly-table td{padding:5px 4px;border-bottom:1px solid var(--tt-border-light)}
.hourly-table tr.thin td.mid{color:#36715F;font-weight:700}
.hourly-table tr.best td{background:var(--tt-accent-light);font-weight:700}
.hourly-note{font-size:11.5px;color:var(--tt-text-secondary);margin:8px 0 0}
</style>

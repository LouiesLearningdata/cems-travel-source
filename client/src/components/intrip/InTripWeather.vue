<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import TravelIcon from '@/components/common/TravelIcon.vue'
import { t, formatNumber } from '@/i18n'
import type { WeatherResult } from '@/utils/agentApi'
import { forecastCondition, loadPointWeather } from '@/utils/routeWeather'

const props = defineProps<{
  date: string
  point: { latitude: number; longitude: number; label: string } | null
  locating: boolean
  preview: boolean
}>()
const result = ref<WeatherResult | null>(null)
const loading = ref(false)
const refresh = ref(0)

watch(() => [props.date, props.point?.latitude, props.point?.longitude, refresh.value] as const,
  async ([date, latitude, longitude, attempt], previous, onCleanup) => {
    let active = true
    onCleanup(() => { active = false })
    result.value = null
    loading.value = false
    if (!date || latitude == null || longitude == null) return
    loading.value = true
    try {
      const reading = await loadPointWeather({ latitude, longitude }, date, previous != null && attempt !== previous[3])
      if (active) result.value = reading
    } catch {
      // A forecast failure leaves the itinerary usable and can be retried here.
    } finally {
      if (active) loading.value = false
    }
  }, { immediate: true })

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const day = computed(() => {
  const reading = result.value
  if (!reading || reading.source === 'unavailable') return null
  return reading.days.find(item => item.date === props.date && (
    [item.tempMin, item.tempMax, item.precipitation].some(finite)
    || (reading.source === 'forecast' && forecastCondition(item.weatherCode))
  )) ?? null
})
const climate = computed(() => result.value?.source === 'climate')
const condition = computed(() => {
  const label = !climate.value && forecastCondition(day.value?.weatherCode)
  return label ? t(...label) : ''
})
const weatherIcon = computed(() => {
  const code = climate.value ? null : day.value?.weatherCode
  if (code == null || !forecastCondition(code)) return 'cloud'
  if (code <= 1) return 'sun'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  return code >= 51 ? 'rain' : 'cloud'
})
const temperature = computed(() => {
  if (!day.value) return ''
  const { tempMin, tempMax } = day.value
  const low = finite(tempMin) ? formatNumber(Math.round(tempMin)) : null
  const high = finite(tempMax) ? formatNumber(Math.round(tempMax)) : null
  if (low !== null && high !== null) return low === high ? `${high}°` : `${low}°–${high}°`
  if (low !== null) return t(`最低 ${low}°`, `Low ${low}°`)
  return high !== null ? t(`最高 ${high}°`, `High ${high}°`) : ''
})
const precipitation = computed(() => {
  const value = day.value?.precipitation
  return finite(value) ? `${formatNumber(value, { maximumFractionDigits: 1 })} mm` : ''
})
</script>

<template>
  <section class="intrip-weather" :aria-label="preview ? t('当天的天气', 'Weather for this day') : t('今日天气', 'Today’s weather')">
    <div class="weather-icon"><TravelIcon :name="weatherIcon" :size="24" /></div>
    <div class="weather-main" aria-live="polite">
      <div class="weather-heading">
        <h2>{{ preview ? t('当天的天气', 'Weather for this day') : t('今日天气', 'Today’s weather') }}</h2>
        <span v-if="point" class="weather-location">{{ point.label }}</span>
      </div>
      <template v-if="day">
        <div class="weather-reading">
          <strong v-if="temperature">{{ temperature }}</strong>
          <span v-if="condition">{{ condition }}</span>
          <span v-if="climate" class="weather-disclaimer">{{ t('历史同期参考', 'Historical average') }}</span>
        </div>
      </template>
      <p v-else>{{ loading || locating ? t('正在查询天气…', 'Loading weather…') : t('暂时无法取得天气', 'Weather is temporarily unavailable') }}</p>
    </div>
    <div v-if="day && precipitation" class="weather-rain">
      <span>{{ climate ? t('平均降水', 'Average precipitation') : t('预计降水', 'Forecast precipitation') }}</span>
      <strong>{{ precipitation }}</strong>
    </div>
    <button v-else-if="point && !day && !loading && !locating" type="button" @click="refresh++">{{ t('重试', 'Retry') }}</button>
  </section>
</template>

<style scoped>
.intrip-weather {
  display: flex; align-items: center; gap: 10px; min-height: 76px; margin-bottom: 14px;
  padding: 9px 10px; border: 1px solid var(--tt-border); border-radius: 12px; background: var(--tt-surface);
  color: var(--tt-ink);
}
.weather-icon {
  display: grid; flex: none; place-items: center; width: 40px; height: 40px;
  border-radius: 10px; background: var(--tt-accent-light); color: var(--tt-accent-ink);
}
.weather-main { min-width: 0; flex: 1; }
.weather-heading, .weather-reading { display: flex; align-items: baseline; flex-wrap: wrap; gap: 2px 7px; }
.weather-heading h2 { margin: 0; color: var(--tt-ink); font-size: 13px; font-weight: 700; }
.weather-location, .weather-main p, .weather-reading span, .weather-rain { color: var(--tt-text-secondary); font-size: 12px; }
.weather-location { overflow-wrap: anywhere; }
.weather-reading { margin-top: 4px; }
.weather-reading strong { color: var(--tt-primary); font-size: 21px; line-height: 1.13; font-variant-numeric: tabular-nums; }
.weather-reading .weather-disclaimer { color: var(--tt-accent-ink); }
.weather-main p { margin: 4px 0 0; }
.weather-rain { display: grid; text-align: right; border-inline-start: 1px solid var(--tt-border); padding-inline-start: 8px; }
.weather-rain strong { color: var(--tt-primary); font-size: 14px; font-variant-numeric: tabular-nums; }
.intrip-weather button {
  min-height: 44px; border: 0; background: none; color: var(--tt-primary);
  font: inherit; font-size: 13px; text-decoration: underline; cursor: pointer;
}
.intrip-weather button:focus-visible { outline: 2px solid var(--tt-accent); outline-offset: 2px; }
</style>

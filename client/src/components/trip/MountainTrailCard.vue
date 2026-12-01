<template>
  <div v-if="trail" class="mtc">
    <div class="mtc-head">
      <span class="mtc-badge" :class="sacClass">{{ sacLabel(trail.sac) }}</span>
      <span class="mtc-title">{{ locale === 'en-US' ? trail.nameEn || tr(trail.nameZh) : trail.nameZh }}</span>
    </div>
    <div class="mtc-meta">
      <span v-if="trail.distanceKm">{{ trail.distanceKm }} km</span>
      <span v-if="trail.durationHours">{{ tr('约') }} {{ trail.durationHours }} h</span>
      <span v-if="trail.elevationGainM != null">↑{{ Math.round(trail.elevationGainM) }} m</span>
      <span v-if="trail.elevationLossM != null">↓{{ Math.round(trail.elevationLossM) }} m</span>
      <span v-if="trail.highestPointM">{{ tr('最高') }} {{ Math.round(trail.highestPointM) }} m</span>
    </div>
    <div v-if="trail.liftStation" class="mtc-lift">🚠 {{ trail.liftStation }}</div>
    <ul v-if="trail.highlightsZh.length" class="mtc-hl">
      <li v-for="h in trail.highlightsZh" :key="h">{{ tr(h) }}</li>
    </ul>
    <p v-if="trail.note" class="mtc-note">⚠️ {{ tr(trail.note) }}</p>

    <div class="mtc-actions">
      <button type="button" class="mtc-btn" :disabled="loading" @click="toggleWeather">
        {{ visible ? tr('收起天气') : tr('查看官方天气') }}
      </button>
      <a v-if="trail.url" class="mtc-link" :href="trail.url" target="_blank" rel="noopener"> {{ tr('官方路线页') }} </a>
    </div>

    <div v-if="visible" class="mtc-weather">
      <p v-if="loading" class="mtc-loading">{{ tr('正在获取官方天气…') }}</p>
      <template v-else-if="weather && weather.days.length">
        <div class="mtc-src">
          <span :class="weather.source === 'official' ? 'ok' : 'fallback'">
            {{ weather.source === 'official' ? tr('官方数据') : tr('气象数据兜底') }}
          </span>
          <span class="mtc-note-text">{{ tr(weather.note) }}</span>
        </div>
        <div v-if="weather.lifts" class="mtc-lifts"> {{ tr('缆车开放') }} {{ weather.lifts.open }} / {{ weather.lifts.total }}
        </div>
        <div class="mtc-days">
          <div v-for="(d, i) in weather.days.slice(0, 5)" :key="i" class="mtc-day">
            <span class="mtc-date">{{ dayLabel(d) }}</span>
            <span class="mtc-temp">{{ tempText(d) }}</span>
          </div>
        </div>
        <a
          v-if="weather.officialUrl"
          class="mtc-link"
          :href="weather.officialUrl"
          target="_blank"
          rel="noopener"
        > {{ tr('打开官方天气页核对') }} </a>
      </template>
      <p v-else class="mtc-loading">{{ weather?.note ? tr(weather.note) : tr('暂时取不到天气数据') }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { onMounted, ref } from 'vue'
import {
  findMountainTrail,
  fetchMountainWeather,
  sacLabel,
  type MountainTrailLite,
  type MountainResortLite,
  type MountainWeatherResult,
  type MountainWeatherDay,
} from '@/composables/useMountainKb'

const props = defineProps<{ trailId?: string | null }>()

const trail = ref<MountainTrailLite | null>(null)
const resort = ref<MountainResortLite | null>(null)
const visible = ref(false)
const loading = ref(false)
const weather = ref<MountainWeatherResult | null>(null)

const sacClass = ref('')
onMounted(async () => {
  const found = await findMountainTrail(props.trailId)
  if (!found) return
  trail.value = found.trail
  resort.value = found.resort
  sacClass.value = found.trail.sac === 'T1' ? 't1' : found.trail.sac === 'T3' ? 't3' : 't2'
})

async function toggleWeather() {
  if (visible.value) {
    visible.value = false
    return
  }
  visible.value = true
  if (weather.value || !resort.value || loading.value) return
  loading.value = true
  weather.value = await fetchMountainWeather(resort.value.id)
  loading.value = false
}

function dayLabel(d: MountainWeatherDay): string {
  const raw = d.date || d.label || ''
  return raw.length > 10 ? raw.slice(0, 10) : raw || '—'
}

function tempText(d: MountainWeatherDay): string {
  const max = d.tempMax
  const min = d.tempMin
  if (max == null && min == null) return '—'
  const fmt = (n: number | null | undefined) => (n == null ? '—' : `${Math.round(n)}°`)
  return `${fmt(min)} ~ ${fmt(max)}`
}
</script>

<style scoped>
.mtc {
  margin-top: 6px;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--tt-surface-soft, #f6f8fa);
  border: 1px solid var(--tt-border-light, #ececec);
}
.mtc-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.mtc-badge {
  font-size: 11px;
  font-weight: 700;
  border-radius: 9999px;
  padding: 2px 8px;
  color: #fff;
}
.mtc-badge.t1 { background: #2f9e6f; }
.mtc-badge.t2 { background: #d98b1f; }
.mtc-badge.t3 { background: #c9453d; }
.mtc-title {
  font-size: 12px;
  font-weight: 700;
  color: var(--tt-ink, #222);
}
.mtc-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 11px;
  color: var(--tt-text-secondary, #717171);
  margin-top: 4px;
}
.mtc-lift,
.mtc-note {
  font-size: 11px;
  margin: 4px 0 0;
  color: var(--tt-text-secondary, #717171);
}
.mtc-hl {
  margin: 4px 0 0;
  padding-left: 16px;
  font-size: 11px;
  color: var(--tt-text-secondary, #717171);
  line-height: 1.6;
}
.mtc-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 6px;
  flex-wrap: wrap;
}
.mtc-btn {
  border: none;
  background: var(--tt-primary-soft, rgba(255, 56, 92, 0.08));
  color: var(--tt-primary, #ff385c);
  font-size: 11px;
  border-radius: 9999px;
  padding: 4px 10px;
  cursor: pointer;
  min-height: 28px;
}
.mtc-btn:disabled { opacity: 0.6; cursor: default; }
.mtc-link {
  font-size: 11px;
  color: #0f6fd6;
  text-decoration: none;
}
.mtc-weather {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--tt-border-light, #e2e2e2);
}
.mtc-src {
  display: flex;
  gap: 6px;
  align-items: baseline;
  flex-wrap: wrap;
  font-size: 11px;
}
.mtc-src .ok { color: #2f9e6f; font-weight: 700; }
.mtc-src .fallback { color: #b85200; font-weight: 700; }
.mtc-note-text { color: var(--tt-text-muted, #909090); }
.mtc-lifts {
  font-size: 11px;
  margin-top: 4px;
  color: var(--tt-text-secondary, #717171);
}
.mtc-days {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  margin: 6px 0;
}
.mtc-day {
  display: flex;
  flex-direction: column;
  font-size: 11px;
  color: var(--tt-text-secondary, #717171);
}
.mtc-date { opacity: 0.75; }
.mtc-temp { font-weight: 700; color: var(--tt-ink, #222); }
.mtc-loading {
  font-size: 11px;
  color: var(--tt-text-muted, #909090);
  margin: 0;
}
</style>

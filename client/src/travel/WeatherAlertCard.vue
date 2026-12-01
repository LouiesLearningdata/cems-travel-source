<script setup lang="ts">
import { t, formatDate } from '@/i18n'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { kmBetween, localDate, shiftDate, type TripData } from '../../../server/shared/travel'
import { clearlyBetter, type HourlyWeatherResult } from '../../../server/shared/hourlyWeather'
import { loadHourlyWeather } from '@/utils/hourlyWeather'
import { appNow } from '@/utils/clock'

/**
 * The evening-before check: compares tomorrow's outdoor stop with the trip's other stops on the same date.
 * It only raises a suggestion. "Review route change" hands a prepared request to the companion; nothing is saved until the traveller confirms there.
 */
const props = defineProps<{ trip: TripData; tripId: string; editable: boolean }>()
const emit = defineEmits<{ ask: [message: string] }>()
interface Stop { date: string; name: string; latitude: number; longitude: number }
interface Finding { here: Stop; other: Stop; hereDay: HourlyWeatherResult['day']; otherDay: HourlyWeatherResult['day']; source: HourlyWeatherResult['source']; fetchedAt: string }
const finding = ref<Finding | null>(null), dismissed = ref(false)
let controller: AbortController | null = null

const tomorrow = computed(() => shiftDate(localDate(appNow(), props.trip.timeZone), 1))
const dismissKey = computed(() => 'cems:weather-alert:' + props.tripId + ':' + tomorrow.value)
function firstStop(date: string): Stop | null {
  const item = props.trip.itinerary.find(entry => entry.date === date && entry.latitude !== null && entry.longitude !== null)
  return item ? { date, name: item.name, latitude: item.latitude as number, longitude: item.longitude as number } : null
}
async function check() {
  controller?.abort(); const current = controller = new AbortController(); finding.value = null
  try { dismissed.value = sessionStorage.getItem(dismissKey.value) === '1' } catch { dismissed.value = false }
  const date = tomorrow.value
  if (date < props.trip.startDate || date > props.trip.endDate) return
  const here = firstStop(date); if (!here) return
  const others: Stop[] = []
  for (const day of [...new Set(props.trip.itinerary.map(item => item.date))].filter(d => d > date).sort()) {
    const stop = firstStop(day)
    if (stop && kmBetween(stop, here) >= 30 && others.every(o => kmBetween(o, stop) >= 30)) others.push(stop)
    if (others.length >= 2) break
  }
  if (!others.length) return
  try {
    const [hereWeather, ...otherWeather] = await Promise.all([here, ...others].map(stop => loadHourlyWeather(stop.latitude, stop.longitude, date, props.trip.timeZone, false, current.signal)))
    if (controller !== current || hereWeather.source === 'unavailable') return
    const best = otherWeather.map((w, i) => ({ w, stop: others[i] })).filter(({ w }) => w.source !== 'unavailable' && clearlyBetter(hereWeather.day, w.day))
      .sort((a, b) => (b.w.day.sunshineHours ?? 0) - (a.w.day.sunshineHours ?? 0))[0]
    if (best) finding.value = { here, other: best.stop, hereDay: hereWeather.day, otherDay: best.w.day, source: hereWeather.source, fetchedAt: hereWeather.fetchedAt }
  } catch { /* A failed lookup simply raises no alert. */ }
}
watch(() => [props.tripId, tomorrow.value, props.trip.itinerary.map(i => i.id + i.date).join()].join('|'), () => { void check() }, { immediate: true })
onBeforeUnmount(() => controller?.abort())

function dismiss() { dismissed.value = true; try { sessionStorage.setItem(dismissKey.value, '1') } catch { /* session only */ } }
function review() {
  const f = finding.value; if (!f) return
  emit('ask', t(
    `明天（${f.here.date}）${f.here.name} 预计降水 ${f.hereDay.precipitation} mm、日照 ${f.hereDay.sunshineHours} 小时；${f.other.name} 同一天降水 ${f.otherDay.precipitation} mm、日照 ${f.otherDay.sunshineHours} 小时。请把明天的安排和 ${f.other.date} 去 ${f.other.name} 的安排对调，先给我看改动对比，我确认后再保存。`,
    `Tomorrow (${f.here.date}) ${f.here.name} expects ${f.hereDay.precipitation} mm of rain and ${f.hereDay.sunshineHours} h of sun; ${f.other.name} expects ${f.otherDay.precipitation} mm and ${f.otherDay.sunshineHours} h the same day. Please swap tomorrow with the ${f.other.date} ${f.other.name} day and show me the changes before saving.`))
}
const dayLabel = computed(() => finding.value ? formatDate(finding.value.here.date + 'T12:00:00Z', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '')
</script>

<template>
  <section v-if="finding && !dismissed" class="panel weather-alert" aria-labelledby="weather-alert-title">
    <p class="alert-kicker">{{ t('明天', 'TOMORROW') }} · {{ dayLabel }}</p>
    <h2 id="weather-alert-title">{{ t(`明天 ${finding.here.name} 有雨，${finding.other.name} 更适合户外。`, `Rain around ${finding.here.name} tomorrow. ${finding.other.name} stays dry.`) }}</h2>
    <p class="muted">{{ t('按明天行程中的地点比较同一天的天气：', 'Same-day forecast for the stops in your plan:') }}</p>
    <div class="alert-compare">
      <div class="wet"><strong>{{ finding.here.name }}</strong><b>{{ finding.hereDay.precipitation }} mm</b><span>{{ t('日照', 'Sun') }} {{ finding.hereDay.sunshineHours }} h</span></div>
      <div class="dry"><strong>{{ finding.other.name }}</strong><b>{{ finding.otherDay.precipitation }} mm</b><span>{{ t('日照', 'Sun') }} {{ finding.otherDay.sunshineHours }} h</span></div>
    </div>
    <div class="row">
      <button v-if="editable" type="button" class="btn primary" @click="review">{{ t('查看改线建议', 'Review route change') }}</button>
      <button type="button" class="btn" @click="dismiss">{{ t('保持原计划', 'Keep my plan') }}</button>
    </div>
    <p class="alert-source">{{ finding.source === 'archived_forecast' ? t('Open-Meteo 存档预报', 'Open-Meteo archived forecast') : t('Open-Meteo 预报', 'Open-Meteo forecast') }} · {{ t('确认前不会改动行程。', 'Nothing changes until you confirm.') }}</p>
  </section>
</template>

<style scoped>
.weather-alert{margin:0}
.alert-kicker{font-size:11px;letter-spacing:.12em;font-weight:700;color:var(--tt-accent-ink);margin:0 0 6px}
.weather-alert h2{font-size:19px;margin:0 0 6px}
.alert-compare{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:12px 0 14px}
.alert-compare div{display:flex;flex-direction:column;gap:2px;border-radius:8px;padding:10px 12px}
.alert-compare b{font-size:20px}
.alert-compare span{font-size:12.5px;color:var(--tt-text-secondary)}
.wet{background:#F7E6E1}.wet b{color:#A2462B}
.dry{background:#E3EFE9}.dry b{color:#36715F}
:root[data-theme='dark'] .wet{background:#3A2620}:root[data-theme='dark'] .dry{background:#1F3029}
.alert-source{font-size:11.5px;color:var(--tt-text-secondary);margin:10px 0 0}
</style>

<script setup lang="ts">
import { formatDate, t } from '@/i18n'
import { computed } from 'vue'
import TravelIcon from '@/components/common/TravelIcon.vue'
import type { WeatherReview } from '../../../server/shared/travel'

const props=defineProps<{dates:string[];weather:WeatherReview|null;busy:boolean;failed:boolean;canRefresh:boolean}>()
const emit=defineEmits<{ refresh:[]; select:[date:string] }>()
const forecasts=computed(()=>new Map(props.weather?.days.filter(day=>day.kind==='forecast').map(day=>[day.date,day])))
const sources=computed(()=>[...new Map([...forecasts.value.values()].filter(day=>day.source.url.startsWith('https://')).map(day=>[day.source.url,day.source])).values()])
const missing=computed(()=>new Map(props.weather?.days.filter(day=>day.kind==='missing').map(day=>[day.date,day.unavailableReason])))
function unavailable(date:string) {
  if(!props.canRefresh)return t('先保存日期','Save trip dates first')
  if(props.busy)return t('查询中…','Checking…')
  const reason=missing.value.get(date)
  if(reason==='past')return t('日期已过','Date has passed')
  if(reason==='forecast_window')return t('还未到预报日期','Outside forecast window')
  if(reason==='location')return t('需补充目的地位置','Destination location needed')
  if(reason==='upstream'||props.failed)return t('预报获取失败','Forecast unavailable')
  return t('暂无预报','No forecast yet')
}
function condition(code:number|null|undefined) {
  if(code===null||code===undefined)return ''
  if(code>=95)return t('雷雨','Thunderstorms')
  if([71,73,75,77,85,86].includes(code))return t('降雪','Snow')
  if(code>=51)return t('有雨','Rain')
  if(code>=45)return t('有雾','Fog')
  if(code>=2)return t('多云','Cloudy')
  return t('晴','Clear')
}
function temperature(min:number|null,max:number|null) {
  if(min===null&&max===null)return ''
  const values=[min,max].filter((value):value is number=>value!==null).map(value=>Math.round(value)+'°')
  return values.join(' / ')
}
</script>

<template>
  <section class="panel daily-weather" aria-labelledby="daily-weather-heading">
    <div class="row between">
      <h2 id="daily-weather-heading">{{ t('每日天气','Daily weather') }}</h2>
      <button type="button" class="btn small" :disabled="busy||!canRefresh" @click="emit('refresh')">
        {{ busy?t('更新中…','Updating…'):t('更新预报','Update forecast') }}
      </button>
    </div>
    <p v-if="failed&&forecasts.size" class="muted" role="status">{{ t('部分预报未能更新，仍可查看已有预报。','Some forecasts could not refresh. Available forecasts are shown below.') }}</p>
    <div class="weather-list">
      <template v-for="date in dates" :key="date">
        <button type="button" class="weather-row" @click="emit('select',date)">
          <time :datetime="date">{{ formatDate(date+'T12:00:00Z',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}) }}</time>
          <span class="weather-value">
            <template v-if="forecasts.has(date)">
              <span>{{ condition(forecasts.get(date)?.code) }}</span>
              <strong>{{ temperature(forecasts.get(date)?.min??null,forecasts.get(date)?.max??null) }}</strong>
            </template>
            <span v-else class="muted">{{ unavailable(date) }}</span>
            <TravelIcon name="chevron" :size="14" />
          </span>
        </button>
      </template>
    </div>
    <a v-for="source in sources" :key="source.url" :href="source.url" class="source" target="_blank" rel="noopener noreferrer">{{ t(source.name) }}</a>
  </section>
</template>

<style scoped>
.daily-weather h2{margin:0;font-size:1.25rem}
.weather-list{margin-top:10px}
.weather-row{display:flex;width:100%;min-height:48px;align-items:center;justify-content:space-between;gap:9px;border:0;border-top:1px solid var(--tt-border);background:transparent;color:var(--tt-ink);font:inherit;text-align:left;cursor:pointer;padding:8px 0}
.weather-row:hover{color:var(--tt-accent-dark,var(--tt-ink))}
.weather-row time{flex:0 0 auto}
.weather-value{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:4px 10px;text-align:right;font-size:.875rem}
.weather-value strong{white-space:nowrap}
.daily-weather .source{display:inline-block;margin:8px 10px 0 0}
</style>

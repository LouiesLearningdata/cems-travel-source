<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { t, locale } from '@/i18n'
import TravelIcon from '@/components/common/TravelIcon.vue'
import { useAuthStore } from '@/stores/auth'
import { dayBrief, type DayBrief, type GearOption } from './service'

/**
 * Day briefing from the travel agent: forecast, route check, facts with article links,
 * what to wear, and gear — asked about first, then recommended around what the traveller carries.
 */
const props = defineProps<{ briefPath: string; date: string; stops: { id: string; name: string }[]; editable: boolean }>()
const emit = defineEmits<{ ask: [message: string] }>()
const auth = useAuthStore()

const brief = ref<DayBrief | null>(null), loading = ref(false), failed = ref(''), open = ref(false)
let controller: AbortController | null = null

const GEAR: { key: GearOption; zh: string; en: string }[] = [
  { key: 'phone', zh: '手机', en: 'Phone' },
  { key: 'camera', zh: '相机（微单/单反）', en: 'Camera (mirrorless/DSLR)' },
  { key: 'pocket', zh: 'Pocket 云台相机', en: 'Pocket gimbal camera' },
  { key: 'action', zh: '运动相机', en: 'Action camera' },
  { key: 'drone', zh: '无人机', en: 'Drone' },
  { key: 'tripod', zh: '三脚架', en: 'Tripod' },
  { key: 'none', zh: '都不带', en: 'None of these' },
]
const gearKey = () => 'cems-travel-gear:' + (auth.uid || 'guest')
function readGear(): GearOption[] | null {
  try { const raw = JSON.parse(localStorage.getItem(gearKey()) || 'null'); return Array.isArray(raw) ? raw.filter((k): k is GearOption => GEAR.some(g => g.key === k)) : null } catch { return null }
}
const gear = ref<GearOption[] | null>(readGear())
const picking = ref<GearOption[]>(gear.value ? [...gear.value] : [])
const editingGear = ref(false)
const gearLabel = computed(() => (gear.value || []).map(key => { const g = GEAR.find(item => item.key === key)!; return t(g.zh, g.en) }).join(t('、', ', ')))

const stopName = (id: string | null) => props.stops.find(stop => stop.id === id)?.name || ''
const tipsByStop = computed(() => {
  const groups: { id: string; name: string; tips: DayBrief['tips'] }[] = []
  for (const tip of brief.value?.tips || []) {
    let group = groups.find(item => item.id === tip.stopId)
    if (!group) groups.push(group = { id: tip.stopId, name: stopName(tip.stopId), tips: [] })
    group.tips.push(tip)
  }
  return groups
})
const weatherLine = computed(() => {
  const w = brief.value?.weather
  if (!w || w.source === 'unavailable') return t('天气待核实', 'Weather to be checked')
  const parts: string[] = []
  if (w.tempMin !== null && w.tempMax !== null) parts.push(`${w.tempMin}–${w.tempMax}°C`)
  if (w.feelsMin !== null && w.feelsMax !== null) parts.push(t('体感 ', 'feels ') + `${w.feelsMin}–${w.feelsMax}°C`)
  if (w.rainChance !== null) parts.push(t('降水概率 ', 'rain ') + w.rainChance + '%')
  else if (w.rain !== null) parts.push(t('降水 ', 'rain ') + w.rain + ' mm')
  if (w.wind !== null && w.wind >= 20) parts.push(t('风 ', 'wind ') + w.wind + ' km/h')
  if (w.sunset) parts.push(t('日落 ', 'sunset ') + w.sunset)
  return parts.join(' · ')
})
const wetLine = computed(() => {
  const hours = brief.value?.weather.wetHours || []
  if (!hours.length) return ''
  const ranges: string[] = []
  let start = hours[0]!, prev = Number(hours[0]!.slice(0, 2))
  for (const hour of [...hours.slice(1), null]) {
    const h = hour === null ? -1 : Number(hour.slice(0, 2))
    if (h !== prev + 1) { ranges.push(`${start}–${String(prev + 1).padStart(2, '0')}:00`); if (hour) start = hour }
    prev = h
  }
  return t('可能下雨：', 'Rain likely: ') + ranges.join(t('、', ', '))
})
const checkedAt = computed(() => brief.value ? new Date(brief.value.checkedAt).toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit' }) : '')

async function load(withGear = gear.value) {
  controller?.abort()
  const current = controller = new AbortController()
  loading.value = true; failed.value = ''; open.value = true
  try {
    const result = await dayBrief(props.briefPath, props.date, withGear, locale.value === 'en-US' ? 'en-US' : 'zh-CN', current.signal)
    if (controller === current) brief.value = result.brief
  } catch (error) {
    if (controller === current && !current.signal.aborted) failed.value = error instanceof Error && error.message ? error.message : t('出行简报暂时生成失败，请稍后重试', 'Could not build the briefing. Please try again.')
  } finally {
    if (controller === current) loading.value = false
  }
}
function togglePick(key: GearOption) {
  if (key === 'none') { picking.value = picking.value.includes('none') ? [] : ['none']; return }
  const next = picking.value.filter(item => item !== 'none')
  picking.value = next.includes(key) ? next.filter(item => item !== key) : [...next, key]
}
function saveGear() {
  if (!picking.value.length) return
  gear.value = [...picking.value]
  try { localStorage.setItem(gearKey(), JSON.stringify(gear.value)) } catch { /* private mode: keep for this page only */ }
  editingGear.value = false
  void load(gear.value)
}
function editGear() { picking.value = gear.value ? [...gear.value] : []; editingGear.value = true }
// A string key: a fresh array would count as a change on every parent re-render.
watch(() => props.date + '|' + props.stops.map(stop => stop.id).join(), () => { if (brief.value || loading.value) { brief.value = null; open.value = false; controller?.abort(); loading.value = false } })
onBeforeUnmount(() => controller?.abort())
</script>

<template>
  <section class="day-brief" :class="{ open }" :aria-label="t('出行简报', 'Day briefing')">
    <button v-if="!open" type="button" class="brief-start" @click="load()">
      <TravelIcon name="sun" :size="16" />
      <span><strong>{{ t('出行简报', 'Day briefing') }}</strong><small>{{ t('随行助手按当天天气确认路线，并推荐小知识、穿搭和装备', 'The assistant checks the route against the forecast and suggests facts, clothing and gear') }}</small></span>
      <em>{{ t('生成', 'Build') }}</em>
    </button>

    <template v-else>
      <header class="brief-head">
        <h4><TravelIcon name="sun" :size="16" /> {{ t('出行简报', 'Day briefing') }}</h4>
        <div class="brief-actions">
          <button v-if="brief && !loading" type="button" class="link" @click="load()">{{ t('刷新', 'Refresh') }}</button>
          <button type="button" class="link" :aria-label="t('收起出行简报', 'Collapse briefing')" @click="open = false; controller?.abort(); loading = false">{{ t('收起', 'Hide') }}</button>
        </div>
      </header>

      <p v-if="loading && !brief" class="brief-loading" role="status">{{ t('随行助手正在查当天天气、核对路线、搜索景点资料…约 20–40 秒', 'Checking the forecast, the route and sources for each stop… about 20–40 s') }}</p>
      <div v-else-if="failed && !brief" class="brief-failed" role="alert">{{ failed }} <button type="button" class="link" @click="load()">{{ t('重试', 'Retry') }}</button></div>

      <template v-if="brief">
        <div class="brief-weather">
          <p class="brief-weather-line">{{ weatherLine }}<a v-if="brief.weather.sourceUrl" :href="brief.weather.sourceUrl" target="_blank" rel="noopener noreferrer" :aria-label="t('天气来源', 'Weather source')"> ↗</a></p>
          <p v-if="wetLine" class="brief-wet">{{ wetLine }}</p>
          <p v-if="brief.weather.source === 'climate'" class="brief-note">{{ t('距出发还远，这是历史同期参考，不是实时预报；临近出发再刷新。', 'This is a historical average, not a live forecast. Refresh closer to the day.') }}</p>
          <p class="brief-summary">{{ brief.summary }}</p>
        </div>

        <div class="brief-block">
          <h5>{{ t('路线确认', 'Route check') }} <span class="verdict" :class="brief.route.verdict">{{ brief.route.verdict === 'good' ? t('适合按计划走', 'Good to go') : t('建议调整', 'Adjust suggested') }}</span></h5>
          <p>{{ brief.route.reason }}</p>
          <ul v-if="brief.route.suggestions.length"><li v-for="(s, i) in brief.route.suggestions" :key="i"><strong v-if="s.stopId">{{ stopName(s.stopId) }}：</strong>{{ s.text }}</li></ul>
          <button v-if="brief.route.verdict === 'adjust' && brief.route.ask && editable" type="button" class="btn small" @click="emit('ask', brief.route.ask)">{{ t('让助手按天气调整路线', 'Ask the assistant to adjust') }}</button>
        </div>

        <div class="brief-block">
          <h5>{{ t('穿什么', 'What to wear') }}</h5>
          <ul class="brief-pairs"><li v-for="(o, i) in brief.outfit" :key="i"><strong>{{ o.item }}</strong><span>{{ o.why }}</span></li></ul>
        </div>

        <div class="brief-block brief-gear">
          <h5>{{ t('拍摄装备', 'Camera gear') }}</h5>
          <div v-if="!gear || editingGear" class="gear-ask">
            <p class="agent-bubble">{{ t('先问一下：这次你带了哪些拍摄设备？我按你手上的设备来推荐要带的配件。', 'Quick question: which camera gear are you bringing? I will suggest accessories for what you actually carry.') }}</p>
            <div class="gear-chips" role="group" :aria-label="t('选择你的设备', 'Choose your gear')">
              <button v-for="g in GEAR" :key="g.key" type="button" :aria-pressed="picking.includes(g.key)" @click="togglePick(g.key)">{{ t(g.zh, g.en) }}</button>
            </div>
            <div class="gear-confirm">
              <button type="button" class="btn primary small" :disabled="!picking.length || loading" @click="saveGear">{{ t('就这些，推荐装备', 'That is all, recommend gear') }}</button>
              <button v-if="editingGear" type="button" class="link" @click="editingGear = false">{{ t('取消', 'Cancel') }}</button>
            </div>
          </div>
          <template v-else>
            <p class="gear-mine">{{ t('你的设备：', 'Your gear: ') }}{{ gearLabel }} <button type="button" class="link" @click="editGear">{{ t('修改', 'Change') }}</button></p>
            <p v-if="loading" class="brief-loading small" role="status">{{ t('正在按你的设备整理建议…', 'Tailoring advice to your gear…') }}</p>
            <ul v-else-if="brief.gear.length" class="brief-pairs"><li v-for="(g, i) in brief.gear" :key="i"><strong>{{ g.item }}</strong><span>{{ g.why }}</span></li></ul>
          </template>
          <ul v-if="brief.photo.length" class="brief-photo"><li v-for="(p, i) in brief.photo" :key="i"><strong v-if="p.stopId">{{ stopName(p.stopId) }}：</strong>{{ p.text }}</li></ul>
        </div>

        <div v-if="tipsByStop.length" class="brief-block">
          <h5>{{ t('小知识与延伸阅读', 'Facts and further reading') }}</h5>
          <div v-for="group in tipsByStop" :key="group.id" class="tip-group">
            <strong>{{ group.name }}</strong>
            <p v-for="(tip, i) in group.tips" :key="i">{{ tip.text }}
              <a v-for="link in tip.links" :key="link.url" :href="link.url" target="_blank" rel="noopener noreferrer" class="tip-link">{{ link.title }}</a>
            </p>
          </div>
          <small class="brief-note">{{ t('资料来自实时搜索，链接为第三方文章，请自行判断。', 'From live search; links are third-party articles.') }}</small>
        </div>
        <small class="brief-foot">{{ t('更新于', 'Updated') }} {{ checkedAt }} · {{ t('天气 Open-Meteo', 'Weather: Open-Meteo') }}</small>
      </template>
    </template>
  </section>
</template>

<style scoped>
.day-brief{margin:10px 0 14px;border:1px solid var(--tt-border);border-radius:12px;background:var(--tt-surface);font-size:13px;color:var(--tt-ink)}
.brief-start{display:flex;align-items:center;gap:12px;width:100%;padding:12px 14px;border:0;background:transparent;text-align:left;cursor:pointer;font:inherit;color:inherit;border-radius:12px}
.brief-start:hover{background:var(--tt-surface-hover)}
.brief-start span{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.brief-start small{color:var(--tt-text-secondary);font-size:12px}
.brief-start em{font-style:normal;font-weight:600;color:var(--tt-primary);white-space:nowrap}
.day-brief.open{padding:14px 16px}
.brief-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.brief-head h4{display:flex;align-items:center;gap:6px;margin:0;font-size:14px}
.brief-actions{display:flex;gap:12px}
.link{border:0;background:none;padding:0;font:inherit;color:var(--tt-primary);cursor:pointer;text-decoration:underline;text-underline-offset:2px}
.brief-loading{margin:10px 0 2px;color:var(--tt-text-secondary);background:linear-gradient(90deg,var(--tt-surface-soft),var(--tt-surface-hover),var(--tt-surface-soft));background-size:200% 100%;animation:brief-shine 1.6s linear infinite;padding:10px 12px;border-radius:8px}
.brief-loading.small{padding:6px 10px;font-size:12px}
@keyframes brief-shine{to{background-position:-200% 0}}
@media (prefers-reduced-motion:reduce){.brief-loading{animation:none}}
.brief-failed{margin:10px 0 0;color:var(--tt-danger)}
.brief-weather{margin:10px 0 0;padding:10px 12px;border-radius:10px;background:var(--tt-surface-soft)}
.brief-weather p{margin:0}
.brief-weather-line{font-weight:600}
.brief-weather-line a{color:inherit;text-decoration:none}
.brief-wet{margin-top:4px!important;color:var(--tt-accent)}
.brief-summary{margin-top:6px!important;line-height:1.7;color:var(--tt-ink-soft)}
.brief-note{display:block;margin-top:4px!important;color:var(--tt-text-muted);font-size:12px}
.brief-block{margin-top:14px}
.brief-block h5{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 6px;font-size:13px}
.brief-block p{margin:0 0 6px;line-height:1.7;color:var(--tt-ink-soft)}
.brief-block ul{margin:0 0 8px;padding-left:18px;line-height:1.7;color:var(--tt-ink-soft)}
.verdict{font-size:11px;font-weight:600;padding:2px 8px;border-radius:999px}
.verdict.good{background:var(--tt-primary-soft);color:var(--tt-primary)}
.verdict.adjust{background:color-mix(in srgb,var(--tt-accent) 18%,transparent);color:var(--tt-accent)}
.brief-pairs{list-style:none;padding:0!important}
.brief-pairs li{display:grid;grid-template-columns:minmax(0,11em) minmax(0,1fr);gap:4px 12px;padding:6px 0;border-top:1px solid var(--tt-border-light)}
.brief-pairs li:first-child{border-top:0}
.brief-pairs strong{font-weight:600;color:var(--tt-ink)}
.brief-pairs span{color:var(--tt-text-secondary)}
.agent-bubble{display:inline-block;padding:8px 12px;border-radius:12px 12px 12px 4px;background:var(--tt-surface-soft);color:var(--tt-ink)!important}
.gear-chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
.gear-chips button{min-height:34px;padding:0 12px;border:1px solid var(--tt-border-strong);border-radius:999px;background:var(--tt-surface);font:inherit;font-size:12px;color:var(--tt-ink);cursor:pointer}
.gear-chips button[aria-pressed="true"]{background:var(--tt-primary);border-color:var(--tt-primary);color:var(--tt-on-primary)}
.gear-confirm{display:flex;align-items:center;gap:12px}
.gear-mine{color:var(--tt-text-secondary)!important}
.brief-photo{margin-top:6px!important}
.tip-group{padding:6px 0;border-top:1px solid var(--tt-border-light)}
.tip-group:first-of-type{border-top:0}
.tip-group>strong{display:block;margin-bottom:2px}
.tip-link{display:inline-block;margin-left:6px;max-width:100%;font-size:12px;color:var(--tt-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:bottom}
.tip-link::before{content:'↗ '}
.brief-foot{display:block;margin-top:12px;color:var(--tt-text-muted);font-size:11px}
@media (max-width:600px){.brief-pairs li{grid-template-columns:1fr}.day-brief.open{padding:12px}}
</style>

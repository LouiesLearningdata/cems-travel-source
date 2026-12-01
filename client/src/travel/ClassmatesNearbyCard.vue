<script setup lang="ts">
import { t, formatDate } from '@/i18n'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { datesBetween, localDate, type TripData } from '../../../server/shared/travel'
import type { DiscoveryWindow, Encounter } from '../../../server/shared/coordination'
import { freeTogether, slotPlanItem, type FreeSlot } from '../../../server/shared/freeTogether'
import type { PlanItem } from '../../../server/shared/travel'
import { discovery } from '@/team/service'
import { appNow } from '@/utils/clock'

/**
 * Classmates who chose to publish a discovery window (name, city, dates) for a city that one of this trip's
 * upcoming days visits. Matching is by city name in the day's stops. Contact details stay private until both
 * people accept an encounter on the Encounters page.
 */
const props = defineProps<{ trip: TripData; tripId: string; editable?: boolean }>()
const emit = defineEmits<{ add: [item: PlanItem] }>()
const auth = useAuthStore(), router = useRouter()
const windows = ref<DiscoveryWindow[]>([]), encounters = ref<Encounter[]>([]), dismissed = ref(false)
const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase()

watch(() => [auth.uid, props.tripId].join('|'), async () => {
  windows.value = []; encounters.value = []
  try { dismissed.value = sessionStorage.getItem('cems:classmates:' + props.tripId) === '1' } catch { dismissed.value = false }
  if (!auth.uid) return
  try { const state = await discovery(); windows.value = state.windows.filter(w => w.uid !== auth.uid && w.active); encounters.value = state.encounters } catch { /* Discovery is optional; no card on failure. */ }
}, { immediate: true })

const match = computed(() => {
  const today = localDate(appNow(), props.trip.timeZone)
  for (const date of datesBetween(props.trip.startDate, props.trip.endDate).filter(d => d >= today)) {
    const stops = props.trip.itinerary.filter(item => item.date === date).map(item => fold(item.name))
    const people = windows.value.filter(w => {
      const city = fold(w.cityName.trim())
      return city.length >= 3 && stops.some(stop => stop.includes(city))
        && localDate(new Date(w.startAt), props.trip.timeZone) <= date && localDate(new Date(w.endAt), props.trip.timeZone) >= date
    })
    if (people.length) {
      const first = people[0]
      const place = props.trip.itinerary.filter(item => item.date === date && fold(item.name).includes(fold(first.cityName))).map(item => item.name)
      return { date, city: first.cityName, country: first.countryCode, names: [...new Set(people.map(p => p.displayName))], place: place.join(' · ') }
    }
  }
  return null
})
const dayLabel = computed(() => match.value ? formatDate(match.value.date + 'T12:00:00Z', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '')
/** Classmates who accepted an encounter with this traveller: only then are plans matched. */
const matched = computed(() => new Set(encounters.value.filter(e => e.status === 'accepted').flatMap(e => [e.from.uid, e.to.uid]).filter(uid => uid !== auth.uid)))
/** Times when this trip's day is free and a matched classmate's window is open in the same city. */
const slots = computed(() => auth.uid ? freeTogether(props.trip, windows.value.filter(w => matched.value.has(w.uid)), appNow(), auth.uid) : [])
const fmtDay = (date: string) => formatDate(date + 'T12:00:00Z', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
function activityTitle(slot: FreeSlot) {
  const who = slot.names.join(' & ')
  return slot.activity === 'dinner' ? t(`和 ${who} 一起做晚饭`, `Group dinner with ${who}`)
    : slot.activity === 'night' ? t(`和 ${who} 夜间出游`, `Night out with ${who}`)
    : slot.activity === 'day' ? t(`和 ${who} 一日游`, `Day trip with ${who}`)
    : t(`和 ${who} 喝杯咖啡`, `Coffee with ${who}`)
}
const added = (slot: FreeSlot) => props.trip.itinerary.some(i => i.date === slot.date && i.start === slot.start && i.source.kind === 'cems')
function addSlot(slot: FreeSlot) { emit('add', slotPlanItem(slot, activityTitle(slot), appNow().toISOString())) }
function dismiss() { dismissed.value = true; try { sessionStorage.setItem('cems:classmates:' + props.tripId, '1') } catch { /* session only */ } }
function sayHi() {
  const m = match.value; if (!m) return
  // Offer the first free-together slot that day as the meeting window; fall back to daytime.
  const slot = slots.value.find(x => x.date === m.date)
  void router.push({ path: '/encounters', query: { city: m.city, country: m.country, start: m.date + 'T' + (slot?.start ?? '09:00'), end: m.date + 'T' + (slot?.end ?? '18:00') } })
}
</script>

<template>
  <section v-if="match && !dismissed" class="panel classmates" aria-labelledby="classmates-title">
    <p class="cm-kicker">{{ t('附近的同学', 'CLASSMATES NEARBY') }} <span class="cm-new">{{ t('新功能', 'NEW') }}</span></p>
    <h2 id="classmates-title">{{ t(`${dayLabel} 另一组 CEMS 同学也在 ${match.city}`, `Another CEMS group is in ${match.city} on ${dayLabel}`) }}</h2>
    <div class="cm-people" aria-hidden="true"><span v-for="(name, i) in match.names.slice(0, 4)" :key="name" :style="{ background: ['#36715F', '#C79235', '#16284B', '#A2462B'][i] }">{{ name.slice(0, 1) }}</span></div>
    <p class="cm-names">{{ match.names.join(' · ') }}</p>
    <p class="muted">{{ t('与你们重叠：', 'Overlap: ') }}{{ dayLabel }} · {{ match.place || match.city }}</p>
    <p class="muted">{{ t('他们为这段时间开启了「同学发现」。打个招呼后，双方都同意才会交换联系方式。', 'They turned on discovery for this window. Say hi to share contact details; both sides have to agree.') }}</p>
    <div v-if="slots.length" class="cm-free" data-testid="free-together">
      <p class="cm-kicker">{{ t('共同空闲时间 · 按双方行程匹配', 'FREE TOGETHER · MATCHED FROM BOTH SCHEDULES') }}</p>
      <div v-for="slot in slots" :key="slot.date + slot.start" class="cm-slot">
        <div><strong>{{ fmtDay(slot.date) }} · {{ slot.start }}–{{ slot.end }}</strong><span>{{ activityTitle(slot) }} · {{ slot.city }}</span></div>
        <span v-if="added(slot)" class="cm-added">{{ t('已加入行程', 'In your plan') }} ✓</span>
        <button v-else-if="editable" type="button" class="btn" @click="addSlot(slot)">{{ t('加入行程', 'Add to plan') }}</button>
      </div>
    </div>
    <p v-if="!slots.length" class="muted cm-hint">{{ t('双方同意匹配行程后，这里会显示你们共同的空闲时间。', 'Once you both agree to match plans, your shared free time shows here.') }}</p>
    <div class="row">
      <button type="button" class="btn primary" @click="sayHi">{{ t('打个招呼', 'Say hi') }}</button>
      <button type="button" class="btn" @click="dismiss">{{ t('稍后', 'Not now') }}</button>
    </div>
  </section>
</template>

<style scoped>
.classmates{margin:0}
.cm-kicker{font-size:11px;letter-spacing:.12em;font-weight:700;color:var(--tt-accent-ink);margin:0 0 6px;display:flex;align-items:center;gap:8px}
.cm-new{background:var(--tt-accent);color:#fff;border-radius:20px;padding:2px 8px;font-size:10px;letter-spacing:.08em}
.classmates h2{font-size:19px;margin:0 0 10px}
.cm-people{display:flex;margin-bottom:8px}
.cm-people span{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;color:#fff;font-weight:700;font-size:13px;border:2px solid var(--tt-surface);margin-right:-6px}
.cm-names{font-weight:700;margin:0 0 4px}
.classmates .muted{margin:0 0 8px}
.cm-free{border-top:1px solid var(--tt-line,#e3e1da);margin:6px 0 12px;padding-top:12px}
.cm-slot{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0}
.cm-slot+.cm-slot{border-top:1px dashed var(--tt-line,#e3e1da)}
.cm-slot strong{display:block}
.cm-slot span{color:var(--tt-muted,#5c677b);font-size:14px}
.cm-slot .cm-added{color:var(--tt-success,#36715f);font-weight:700;font-size:14px}
</style>

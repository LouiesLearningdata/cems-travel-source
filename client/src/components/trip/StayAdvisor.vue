<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { t as tr } from '@/i18n'
import TravelPlacesMap from '@/travel/TravelPlacesMap.vue'
import { api } from '@/travel/service'
import { searchNearby, searchPlace } from '@/utils/places'
import { renderAssistantMarkdown } from '@/utils/markdown'
import { stayAreas, type StaySegment, type StopPoint } from '../../../../server/shared/meetup'

/**
 * Where to stay, worked back from the places the traveller chose: the best spot on the map (and two alternatives),
 * snapped to the nearest station, then hotels around it from Ctrip Wendao. "用这家" hands the hotel to the stay form.
 */
const props = defineProps<{ proposalId: number; destination: string; startDate: string; endDate: string; guests: number; points: StopPoint[]; unresolved: string[] }>()
const emit = defineEmits<{ use: [stay: { name: string; address: string; check_in: string; check_out: string; notes: string }] }>()

interface Area { id: string; name: string; near: string; lat: number; lon: number; averageMinutes: number; places: { name: string; minutes: number }[] }
interface Segment { key: string; from: string; to: string; label: string; areas: Area[] }
interface Hotel { name: string; kind: string | null; distance: string | null; price: number | null; currency: string | null; priceNote: string | null; url: string }
interface HotelAnswer { source: 'wendao' | 'unavailable'; hotels: Hotel[]; text: string; checkedAt: string; cached: boolean; message: string }

const busy = ref(false), error = ref(''), segments = ref<Segment[]>([]), extraPoints = ref<StopPoint[]>([])
const picked = ref<Record<string, string>>({}), hotels = ref<Record<string, HotelAnswer | 'loading'>>({})
const hasPlaces = computed(() => props.points.length + props.unresolved.length > 0)
const allPoints = computed(() => [...props.points, ...extraPoints.value])

function nextDay(date: string) { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10) }
function shortDate(date: string) { return date ? Number(date.slice(5, 7)) + '月' + Number(date.slice(8)) + '日' : '' }

async function locateMissing() {
  const anchor = props.points[0]
  const found = await Promise.all(props.unresolved.slice(0, 8).map(async name => {
    const result = await searchPlace({ text: `${name} ${props.destination}`, ...(anchor ? { lat: anchor.lat, lon: anchor.lon } : {}), limit: 1 }).catch(() => null)
    const item = result?.items?.[0]
    return item && typeof item.lat === 'number' && typeof item.lon === 'number' ? { name, lat: item.lat, lon: item.lon } : null
  }))
  extraPoints.value = found.filter((item): item is StopPoint => Boolean(item))
}
/** Name a spot after the nearest station (Google via the site proxy); otherwise after the closest chosen place. */
async function nameFor(lat: number, lon: number, fallback: string): Promise<string> {
  const near = await searchNearby({ lat, lon, radius: 800, kind: 'transport', limit: 3 }).catch(() => null)
  const station = near?.items?.find(item => item.name)
  return station ? tr('{0}附近', 'Near {0}').replace('{0}', station.name) : tr('靠近{0}', 'Near {0}').replace('{0}', fallback)
}

async function recommend() {
  busy.value = true; error.value = ''; hotels.value = {}
  try {
    if (props.unresolved.length && !extraPoints.value.length) await locateMissing()
    const result: StaySegment[] = stayAreas(allPoints.value)
    if (!result.length) { error.value = tr('这些景点还没有定位，暂时算不出住处。', 'These places have no location yet.'); segments.value = []; return }
    segments.value = await Promise.all(result.map(async (segment, si) => {
      const from = segment.from && segment.from >= props.startDate ? segment.from : props.startDate
      const to = segment.to && si < result.length - 1 ? nextDay(segment.to) : props.endDate
      const areas = await Promise.all(segment.candidates.map(async (candidate, ci) => {
        const closest = [...candidate.places].sort((a, b) => a.minutes - b.minutes)[0]
        return { id: `${si}-${ci}`, name: await nameFor(candidate.lat, candidate.lon, closest?.name || props.destination), near: closest?.name || '', lat: candidate.lat, lon: candidate.lon, averageMinutes: candidate.averageMinutes, places: [...candidate.places].sort((a, b) => b.minutes - a.minutes).slice(0, 4).map(p => ({ name: p.name, minutes: p.minutes })) }
      }))
      return { key: String(si), from, to, label: result.length > 1 ? `${shortDate(from)}–${shortDate(to)} · ${segment.stops.slice(0, 2).join('、')}` : '', areas }
    }))
    picked.value = Object.fromEntries(segments.value.map(segment => [segment.key, segment.areas[0]?.id || '']))
  } catch (e) {
    error.value = e instanceof Error ? e.message : tr('暂时算不出住处，请稍后再试', 'Could not work out a stay area')
  } finally { busy.value = false }
}

async function searchHotels(segment: Segment) {
  const area = segment.areas.find(item => item.id === picked.value[segment.key]) || segment.areas[0]
  if (!area) return
  hotels.value = { ...hotels.value, [segment.key]: 'loading' }
  try {
    const answer = await api<HotelAnswer>(`/proposals/${props.proposalId}/stay-hotels`, { area: { name: area.name, lat: area.lat, lon: area.lon }, checkIn: segment.from, checkOut: segment.to, guests: Math.max(1, props.guests) }, { timeoutMs: 120000 })
    hotels.value = { ...hotels.value, [segment.key]: answer }
  } catch (e) {
    hotels.value = { ...hotels.value, [segment.key]: { source: 'unavailable', hotels: [], text: '', checkedAt: '', cached: false, message: e instanceof Error ? e.message : tr('查询未完成', 'Search did not finish') } }
  }
}
function useHotel(segment: Segment, hotel: Hotel) {
  emit('use', { name: hotel.name, address: `${hotel.name}, ${props.destination}`, check_in: segment.from, check_out: segment.to, notes: tr('携程问道推荐', 'Suggested via Ctrip') + (hotel.url ? ' · ' + hotel.url : '') })
}
function money(hotel: Hotel) {
  if (hotel.price === null) return tr('价格待核实', 'Price to check')
  return `${hotel.currency === 'CNY' ? '¥' : hotel.currency === 'EUR' ? '€' : (hotel.currency || '') + ' '}${hotel.price.toLocaleString()}${hotel.priceNote ? ' · ' + hotel.priceNote : ''}`
}
const mapPoints = computed(() => [
  ...allPoints.value.map((p, i) => ({ id: 'p' + i, name: p.name, latitude: p.lat, longitude: p.lon, order: i + 1 })),
  ...segments.value.flatMap(segment => segment.areas.filter(area => area.id === picked.value[segment.key]).map(area => ({ id: 'stay-' + area.id, name: '★ ' + area.name, latitude: area.lat, longitude: area.lon, selected: true }))),
])
watch(() => props.points.map(p => p.name + p.lat).join('|') + props.unresolved.join('|'), () => { segments.value = []; extraPoints.value = []; hotels.value = {} })
</script>

<template>
  <section class="stay-advisor" :aria-label="tr('按景点推荐住处', 'Stay area from your places')">
    <div v-if="!hasPlaces" class="sa-locked">🔒 {{ tr('先在第 3 步选好景点，助手再按景点位置推荐住处。已经订好的住宿可以直接在下面手动填写。', 'Choose your places in step 3 first; the assistant then works out where to stay. Booked stays can be entered below.') }}</div>
    <template v-else>
      <header class="sa-head">
        <div><h4>{{ tr('按你的景点推荐住处', 'Where to stay, from your places') }} <span class="sa-pill">{{ tr('旅行助手', 'Assistant') }}</span></h4>
          <p>{{ tr('根据你选的景点，算出每天往返最省时间的位置，再用携程问道查这一片的酒店。', 'Finds the spot with the shortest daily trips to your places, then searches hotels there with Ctrip.') }}</p></div>
        <button type="button" class="tp-btn tp-btn-primary" :disabled="busy" @click="recommend">{{ busy ? tr('正在计算…', 'Working…') : segments.length ? tr('重新计算', 'Recalculate') : tr('推荐住处', 'Recommend') }}</button>
      </header>
      <p v-if="error" class="sa-error" role="alert">{{ error }}</p>

      <div v-if="segments.length" class="sa-body">
        <div class="sa-segments">
          <div v-for="segment in segments" :key="segment.key" class="sa-segment">
            <strong v-if="segment.label" class="sa-seg-title">{{ segment.label }}</strong>
            <div class="sa-areas" role="radiogroup" :aria-label="tr('选择住宿区域', 'Choose a stay area')">
              <label v-for="(area, i) in segment.areas" :key="area.id" class="sa-area" :class="{ on: picked[segment.key] === area.id }">
                <input v-model="picked[segment.key]" type="radio" :name="'stay-' + segment.key" :value="area.id" />
                <span class="sa-rank">{{ i === 0 ? '★' : i + 1 }}</span>
                <span class="sa-area-text"><strong>{{ area.name }}</strong><small>{{ tr('到各景点平均约', 'Avg to places') }} {{ area.averageMinutes }} {{ tr('分钟', 'min') }} · {{ area.places.map(p => p.name + ' ' + p.minutes + tr('分', 'm')).join('，') }}</small></span>
              </label>
            </div>
            <button type="button" class="tp-btn tp-btn-primary sa-search" :disabled="hotels[segment.key] === 'loading'" @click="searchHotels(segment)">{{ hotels[segment.key] === 'loading' ? tr('携程问道查询中…（约 20–60 秒）', 'Searching Ctrip… (20–60 s)') : tr('用携程查这片的酒店', 'Search hotels here on Ctrip') }}</button>
            <div v-if="hotels[segment.key] && hotels[segment.key] !== 'loading'" class="sa-hotels">
              <template v-for="answer in [hotels[segment.key] as HotelAnswer]" :key="answer.checkedAt">
                <p v-if="answer.source === 'unavailable'" class="sa-error">{{ answer.message || tr('携程问道本次没有查到，可以稍后再试或手动填写。', 'No result from Ctrip this time.') }}</p>
                <template v-else>
                  <div class="sa-hotel-head"><span class="sa-pill ok">{{ tr('携程问道', 'Ctrip Wendao') }}</span><small>{{ shortDate(segment.from) }} – {{ shortDate(segment.to) }} · {{ guests }} {{ tr('人', 'guests') }}{{ answer.cached ? ' · ' + tr('近期查询结果', 'recent result') : '' }}</small></div>
                  <article v-for="hotel in answer.hotels" :key="hotel.name" class="sa-hotel">
                    <div><strong>{{ hotel.name }}</strong><small>{{ [hotel.kind, hotel.distance].filter(Boolean).join(' · ') }}<template v-if="hotel.url"> · <a :href="hotel.url" target="_blank" rel="noopener noreferrer">{{ tr('携程预订页', 'Booking page') }}</a></template></small></div>
                    <span class="sa-price">{{ money(hotel) }}</span>
                    <button type="button" class="tp-btn tp-btn-ghost" @click="useHotel(segment, hotel)">{{ tr('用这家', 'Use this') }}</button>
                  </article>
                  <div v-if="!answer.hotels.length && answer.text" class="sa-md" v-html="renderAssistantMarkdown(answer.text.replace(/<(?!https?:)([^<>\n]{1,80})>/g, '$1'))"></div>
                  <p class="sa-note">{{ tr('价格是携程展示的参考价，以预订页为准。「用这家」只填进下面的住宿表，不会下单。', 'Prices are Ctrip reference prices. “Use this” only fills the form below; nothing is booked.') }}</p>
                </template>
              </template>
            </div>
          </div>
        </div>
        <div class="sa-map"><TravelPlacesMap :points="mapPoints" :fit-max-zoom="14" /></div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.stay-advisor{border:1px solid var(--tt-border,#dfdfd8);border-radius:12px;background:var(--tt-surface,#fffdf8);padding:14px 16px;margin-bottom:14px}
.sa-locked{font-size:13px;color:var(--tt-text-secondary,#5c677b);background:var(--tt-surface-soft,#f2f1ea);border:1px dashed var(--tt-border-strong,#bec6cc);border-radius:10px;padding:10px 12px}
.sa-head{display:flex;gap:12px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap}
.sa-head h4{margin:0;font-size:15px;display:flex;align-items:center;gap:8px}
.sa-head p{margin:4px 0 0;font-size:13px;color:var(--tt-text-secondary,#5c677b);max-width:60ch}
.sa-pill{font-size:11px;font-weight:700;border-radius:999px;padding:2px 8px;background:var(--tt-accent-light,#f5ead4);color:var(--tt-accent-ink,#73521f)}
.sa-pill.ok{background:var(--tt-success-bg,#e8f1ec);color:var(--tt-success,#36715f)}
.sa-error{color:var(--tt-danger,#af453b);font-size:13px;margin:8px 0 0}
.sa-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,.9fr);gap:14px;margin-top:12px}
@media (max-width:860px){.sa-body{grid-template-columns:1fr}}
.sa-map{min-height:320px;border-radius:10px;overflow:hidden}
.sa-segments{display:grid;gap:16px;min-width:0}
.sa-seg-title{font-size:13px}
.sa-areas{display:grid;gap:6px;margin-top:6px}
.sa-area{display:grid;grid-template-columns:auto 26px minmax(0,1fr);gap:8px;align-items:start;border:1px solid var(--tt-border,#dfdfd8);border-radius:10px;padding:8px 10px;cursor:pointer;font-size:13px}
.sa-area input{margin-top:5px}
.sa-area.on{border-color:var(--tt-accent,#c79235);background:color-mix(in srgb,var(--tt-accent-light,#f5ead4) 55%,transparent)}
.sa-rank{display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:var(--tt-accent,#c79235);color:#fff;font-weight:800;font-size:12px}
.sa-area-text strong{display:block}
.sa-area-text small{color:var(--tt-text-secondary,#5c677b)}
.sa-search{margin-top:8px}
.sa-hotels{margin-top:10px;display:grid;gap:8px}
.sa-hotel-head{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12px;color:var(--tt-text-secondary,#5c677b)}
.sa-hotel{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px 12px;align-items:center;border-top:1px solid var(--tt-border-light,#e8e7e0);padding-top:8px;font-size:13px}
.sa-hotel strong{display:block}
.sa-hotel small{color:var(--tt-text-secondary,#5c677b)}
.sa-hotel a{color:var(--tt-primary,#16284b)}
.sa-price{font-variant-numeric:tabular-nums;font-weight:700;white-space:nowrap}
@media (max-width:520px){.sa-hotel{grid-template-columns:1fr auto}.sa-hotel .tp-btn{grid-column:1/-1;justify-self:start}}
.sa-md{font-size:13px;line-height:1.7;max-height:320px;overflow:auto}
.sa-note{margin:0;font-size:11.5px;color:var(--tt-text-muted,#6c7482)}
</style>

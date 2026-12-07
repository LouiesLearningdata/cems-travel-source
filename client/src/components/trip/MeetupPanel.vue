<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { t as tr, locale } from '@/i18n'
import { api } from '@/travel/service'
import { renderAssistantMarkdown } from '@/utils/markdown'

/**
 * 旅伴与汇合: the travel assistant designs a meeting point from everyone's departure city and the first day of the trip;
 * the organiser adopts it. After the trip is confirmed, each member gets a comparison of plane / train / bus / ferry
 * from home to the meeting point (Ctrip Wendao, otherwise a distance estimate). Members only see their own card.
 */
const props = defineProps<{ proposalId: number; members: { uid: string; nickname?: string }[]; uid: string; isProposer: boolean; confirmed: boolean }>()
const emit = defineEmits<{ editOrigin: [] }>()

type Mode = 'flight' | 'train' | 'bus' | 'ferry'
interface Leg { mode: 'flight' | 'train' | 'bus'; minutes: number; euros: number }
interface Summary { people: { id: string; origin: string; mode: Leg['mode'] | null; minutes: number | null }[]; onward: { to: string; minutes: number } | null; slowestMinutes: number; totalEuros: number }
interface Option { kind: string; name: string; city: string; lat: number; lon: number; summary: Summary; slowestMinutes: number; totalEuros: number; onward: { minutes: number } | null; people: { id: string; origin: string; fastest: Leg | null; cheapest: Leg | null }[] }
interface Offer { depart: string | null; arrive: string | null; minutes: number | null; changes: number | null; price: number | null; currency: string | null; url: string | null }
interface RouteRow { user_id: string; origin: string; meeting: string; source: 'wendao' | 'estimate'; checked_at: string; result: { modes: { mode: Mode; available: boolean; fastest: Offer | null; cheapest: Offer | null; note: string | null }[]; summary: { cheapest: Mode | null; fastest: Mode | null }; note: string; text?: string } }
/** Wendao Markdown wraps names in <…>; render it safely (raw HTML and images off) without those brackets. */
const wendaoHtml = (text: string) => renderAssistantMarkdown(text.replace(/<(?!https?:)([^<>\n]{1,80})>/g, '$1'))
// `reason` is the Chinese sentence saved before 2026-12-07; newer points carry `summary`. Drop `reason` once those trips have ended.
interface Meeting { point: { kind: string; name: string; city: string; lat: number; lon: number; summary?: Summary; reason?: string }; decided_at: string }

const meeting = ref<Meeting | null>(null), routes = ref<RouteRow[]>([])
const options = ref<Option[] | null>(null), missing = ref<string[]>([]), unlocated = ref<{ id: string; origin: string }[]>([]), start = ref<{ name: string } | null>(null)
const loading = ref(false), designing = ref(false), adopting = ref(''), searching = ref(false), error = ref('')
const MODE: Record<Mode, { icon: string; zh: string; en: string }> = { flight: { icon: '✈', zh: '飞机', en: 'Flight' }, train: { icon: '🚆', zh: '火车', en: 'Train' }, bus: { icon: '🚌', zh: '大巴', en: 'Bus' }, ferry: { icon: '⛴', zh: '轮船', en: 'Ferry' } }
const modeName = (mode: Mode | null | undefined) => mode ? tr(MODE[mode].zh, MODE[mode].en) : ''
const names = ref<Record<string, string>>({})
const nick = (id: string) => props.members.find(m => m.uid === id)?.nickname || names.value[id] || tr('旅伴', 'Traveller')
const hours = (minutes: number | null | undefined) => minutes == null ? '—' : minutes < 60 ? `${minutes} ${tr('分钟', 'min')}` : `${Math.floor(minutes / 60)} ${tr('小时', 'h')}${minutes % 60 ? ' ' + (minutes % 60) + ' ' + tr('分', 'm') : ''}`
const price = (offer: Offer | null) => !offer || offer.price == null ? '—' : `${offer.currency === 'EUR' ? '€' : offer.currency === 'CHF' ? 'CHF ' : offer.currency === 'CNY' ? '¥' : (offer.currency || '') + ' '}${offer.price}`
/** Words a meeting summary in the reader's language, e.g. “Leo: flight from Vienna, 1 h 20 m”. */
function summaryText(summary: Summary): string {
  const how = { flight: tr('飞机', 'flight'), train: tr('火车', 'train'), bus: tr('大巴', 'bus') }
  const people = summary.people.map(p => p.mode && p.minutes != null ? tr('{0}：从{1}坐{2}约 {3}', '{0}: {2} from {1}, {3}').replace('{0}', nick(p.id)).replace('{1}', p.origin).replace('{2}', how[p.mode]).replace('{3}', hours(p.minutes)) : tr('{0}：从{1}暂无可估路线', '{0}: no route estimate from {1}').replace('{0}', nick(p.id)).replace('{1}', p.origin))
  const onward = summary.onward ? tr('汇合后一起去{0}约 {1}。', 'Then {1} together to {0}.').replace('{0}', summary.onward.to).replace('{1}', hours(summary.onward.minutes)) : ''
  return [people.join(tr('；', '; ')) + tr('。', '.'), onward, tr('最晚到的人约 {0}，合计约 €{1}。', 'Longest journey {0}; about €{1} in total.').replace('{0}', hours(summary.slowestMinutes)).replace('{1}', String(summary.totalEuros))].filter(Boolean).join(' ')
}
/** Route notes come from the server or the live search in Chinese; an untranslatable note falls back to plain English. */
const noteText = (note: string | null | undefined, fallback: string) => { if (!note) return fallback; const out = tr(note); return locale.value !== 'zh-CN' && /[\u3400-\u9fff]/.test(out) ? fallback : out }
const meetingText = (point: Meeting['point']) => point.summary ? summaryText(point.summary) : point.reason || ''
const visibleRoutes = computed(() => props.isProposer ? routes.value : routes.value.filter(row => row.user_id === props.uid))
const myRoute = computed(() => routes.value.find(row => row.user_id === props.uid))

async function load() {
  loading.value = true; error.value = ''
  try {
    const data = await api<{ meeting: Meeting | null; routes: RouteRow[]; names?: Record<string, string> }>(`/proposals/${props.proposalId}/meeting`)
    meeting.value = data.meeting; routes.value = data.routes; names.value = { ...names.value, ...(data.names || {}) }
  } catch (e) { error.value = e instanceof Error ? e.message : tr('集合信息暂未加载', 'Could not load the meeting point') }
  finally { loading.value = false }
}
async function design() {
  designing.value = true; error.value = ''
  try {
    const data = await api<{ start: { name: string } | null; options: Option[]; missing: string[]; unlocated: { id: string; origin: string }[]; names?: Record<string, string> }>(`/proposals/${props.proposalId}/meeting-options`, {}, { timeoutMs: 60000 })
    names.value = { ...names.value, ...(data.names || {}) }
    options.value = data.options; missing.value = data.missing; unlocated.value = data.unlocated; start.value = data.start
  } catch (e) { error.value = e instanceof Error ? e.message : tr('集合点暂时算不出来', 'Could not design a meeting point') }
  finally { designing.value = false }
}
async function adopt(option: Option) {
  adopting.value = option.name; error.value = ''
  try {
    await api(`/proposals/${props.proposalId}/meeting`, { kind: option.kind, name: option.name, city: option.city, lat: option.lat, lon: option.lon, summary: option.summary })
    options.value = null
    await load()
    if (props.confirmed) await searchRoutes()
  } catch (e) { error.value = e instanceof Error ? e.message : tr('集合点未保存', 'Meeting point not saved') }
  finally { adopting.value = '' }
}
/** The organiser searches for everyone; a member refreshes only their own card. */
async function searchRoutes(onlyMe = false) {
  searching.value = true; error.value = ''
  try {
    await api(`/proposals/${props.proposalId}/routes`, onlyMe ? { userIds: [props.uid] } : {}, { timeoutMs: 300000 })
    await load()
  } catch (e) { error.value = e instanceof Error ? e.message : tr('交通暂未查完', 'Transport search did not finish') }
  finally { searching.value = false }
}
onMounted(async () => {
  await load()
  // After confirmation the organiser's page fills in any member who has no card yet.
  if (props.isProposer && props.confirmed && meeting.value && props.members.some(m => !routes.value.some(r => r.user_id === m.uid))) {
    const key = `cems-routes-auto:${props.proposalId}:${meeting.value.decided_at}`
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1') } catch { /* storage blocked: still run once per mount */ }
    void searchRoutes()
  }
})
watch(() => props.proposalId, () => { options.value = null; void load() })
</script>

<template>
  <section class="meetup" :aria-label="tr('集合点与出发交通', 'Meeting point and travel')">
    <header class="mu-head">
      <div><h3>{{ tr('集合点与出发交通', 'Meeting point and getting there') }} <span class="mu-pill gold">{{ tr('Sense', 'Sense') }}</span></h3>
        <p>{{ tr('助手按每个人的出发地和第一天的行程设计集合点；确认出行后，再为每个人查飞机、火车、大巴、轮船里最便宜和最快的走法。', 'The assistant picks a meeting point from everyone’s departure city and day one; after confirmation it finds each person’s cheapest and fastest way there.') }}</p></div>
    </header>
    <p v-if="error" class="mu-error" role="alert">{{ error }}</p>
    <p v-if="loading" class="mu-muted">{{ tr('正在读取…', 'Loading…') }}</p>

    <!-- meeting point -->
    <div v-if="meeting && !options" class="mu-meet">
      <span aria-hidden="true">📍</span>
      <div><strong>{{ tr('集合点：', 'Meet at: ') }}{{ meeting.point.name }}</strong><small>{{ meetingText(meeting.point) }}</small></div>
      <button v-if="isProposer" type="button" class="mu-btn" :disabled="designing" @click="design">{{ designing ? tr('重新计算中…', 'Working…') : tr('重新设计', 'Redesign') }}</button>
    </div>
    <div v-else-if="!options && !loading" class="mu-empty">
      <p>{{ isProposer ? tr('还没有集合点。让助手根据大家的出发地和第一天的行程设计一个。', 'No meeting point yet. Let the assistant design one.') : tr('发起人还没有确定集合点。', 'The organiser has not set a meeting point yet.') }}</p>
      <button v-if="isProposer" type="button" class="mu-btn primary" :disabled="designing" @click="design">{{ designing ? tr('正在设计集合点…', 'Designing…') : tr('让助手设计集合点', 'Design a meeting point') }}</button>
    </div>

    <div v-if="options" class="mu-options">
      <p v-if="start" class="mu-muted">{{ tr('第一天从「{0}」开始。候选是它和附近 2 小时内的大城市火车站、机场；时间和费用按距离粗算，确定后再用携程问道查实时班次。', 'Day one starts at {0}. Times and costs are distance estimates; live options come after you adopt one.').replace('{0}', start.name) }}</p>
      <p v-if="missing.length" class="mu-warn">{{ tr('还没填出发地：', 'No departure city yet: ') }}{{ missing.map(nick).join('、') }} <button type="button" class="mu-link" @click="emit('editOrigin')">{{ tr('去填写', 'Add it') }}</button></p>
      <p v-if="unlocated.length" class="mu-warn">{{ tr('出发地没能定位：', 'Could not locate: ') }}{{ unlocated.map(u => nick(u.id) + '（' + u.origin + '）').join('、') }}</p>
      <p v-if="!options.length" class="mu-muted">{{ tr('至少要有一个人填了出发地，才能设计集合点。', 'At least one person needs a departure city.') }}</p>
      <article v-for="(option, i) in options" :key="option.name" class="mu-option" :class="{ best: i === 0 }">
        <span class="mu-rank">{{ i === 0 ? '★' : i + 1 }}</span>
        <div class="mu-option-body">
          <strong>{{ option.name }} <small>{{ option.kind === 'airport' ? tr('机场', 'Airport') : option.kind === 'station' ? tr('火车总站', 'Main station') : tr('第一天起点', 'Day-one start') }}</small></strong>
          <p>{{ summaryText(option.summary) }}</p>
          <ul><li v-for="p in option.people" :key="p.id">{{ nick(p.id) }} · {{ p.origin }}：{{ tr('最快', 'fastest') }} {{ modeName(p.fastest?.mode) }} {{ hours(p.fastest?.minutes) }}，{{ tr('最便宜', 'cheapest') }} {{ modeName(p.cheapest?.mode) }} ≈ €{{ p.cheapest?.euros ?? '—' }}</li></ul>
        </div>
        <button v-if="isProposer" type="button" class="mu-btn" :class="{ primary: i === 0 }" :disabled="!!adopting" @click="adopt(option)">{{ adopting === option.name ? tr('保存中…', 'Saving…') : tr('采用', 'Adopt') }}</button>
      </article>
      <button type="button" class="mu-link" @click="options = null">{{ tr('收起', 'Close') }}</button>
    </div>

    <!-- per-person transport -->
    <div v-if="meeting && !options" class="mu-routes">
      <p v-if="!confirmed" class="mu-muted">{{ tr('确认出行后，助手会按这个集合点给每个人查交通。', 'After the trip is confirmed, the assistant finds each person’s transport to this point.') }}</p>
      <template v-else>
        <div class="mu-route-actions">
          <button v-if="isProposer" type="button" class="mu-btn" :disabled="searching" @click="searchRoutes()">{{ searching ? tr('正在为大家查交通…（每人约 20–60 秒）', 'Searching for everyone… (20–60 s each)') : routes.length ? tr('重新为大家查交通', 'Search again for everyone') : tr('为大家查交通', 'Search for everyone') }}</button>
          <button v-else type="button" class="mu-btn" :disabled="searching" @click="searchRoutes(true)">{{ searching ? tr('正在查…', 'Searching…') : myRoute ? tr('更新我的交通', 'Refresh my travel') : tr('查我的交通', 'Find my travel') }}</button>
          <button type="button" class="mu-link" @click="emit('editOrigin')">{{ tr('修改我的出发地', 'Change my departure city') }}</button>
        </div>
        <div class="mu-cards">
          <article v-for="row in visibleRoutes" :key="row.user_id" class="mu-card">
            <header><span class="mu-avatar">{{ nick(row.user_id)[0] }}</span><div><strong>{{ nick(row.user_id) }}{{ row.user_id === uid ? tr(' · 我', ' · me') : '' }}</strong><small>{{ row.origin }} → {{ row.meeting }}</small></div></header>
            <div class="mu-tags">
              <span v-if="row.result.summary.cheapest && !row.result.text" class="mu-pill ok">{{ tr('最便宜：', 'Cheapest: ') }}{{ modeName(row.result.summary.cheapest) }}</span>
              <span v-if="row.result.summary.fastest && !row.result.text" class="mu-pill gold">{{ tr('最快：', 'Fastest: ') }}{{ modeName(row.result.summary.fastest) }}</span>
              <span class="mu-pill" :class="row.source === 'wendao' ? 'ok' : 'ghost'">{{ row.source === 'wendao' ? tr('携程问道', 'Ctrip Wendao') : tr('按距离粗算', 'Estimate') }}</span>
            </div>
            <div v-if="row.result.text" class="mu-md" v-html="wendaoHtml(row.result.text)"></div>
            <div v-else class="mu-table-wrap"><table class="mu-table">
              <thead><tr><th>{{ tr('方式', 'Mode') }}</th><th>{{ tr('最快', 'Fastest') }}</th><th>{{ tr('最便宜', 'Cheapest') }}</th></tr></thead>
              <tbody>
                <tr v-for="mode in row.result.modes" :key="mode.mode" :class="{ na: !mode.available, best: mode.mode === row.result.summary.cheapest }">
                  <td class="mu-mode">{{ MODE[mode.mode].icon }} {{ modeName(mode.mode) }}</td>
                  <template v-if="mode.available">
                    <td><span>{{ hours(mode.fastest?.minutes) }} · {{ price(mode.fastest) }}</span><small v-if="mode.fastest?.depart">{{ mode.fastest.depart }} → {{ mode.fastest.arrive }}</small><a v-if="mode.fastest?.url" :href="mode.fastest.url" target="_blank" rel="noopener noreferrer">{{ tr('携程', 'Ctrip') }} ↗</a></td>
                    <td><span>{{ hours(mode.cheapest?.minutes) }} · {{ price(mode.cheapest) }}</span><small v-if="mode.cheapest?.depart">{{ mode.cheapest.depart }} → {{ mode.cheapest.arrive }}</small><a v-if="mode.cheapest?.url" :href="mode.cheapest.url" target="_blank" rel="noopener noreferrer">{{ tr('携程', 'Ctrip') }} ↗</a></td>
                  </template>
                  <td v-else colspan="2">{{ noteText(mode.note, tr('没有这种方式', 'Not available')) }}</td>
                </tr>
              </tbody>
            </table></div>
            <small class="mu-note">{{ noteText(row.result.note, tr('价格以预订页为准，助手只查不订。', 'Prices are indicative; nothing is booked.')) }} · {{ new Date(row.checked_at).toLocaleString() }}</small>
          </article>
          <p v-if="!visibleRoutes.length && !searching" class="mu-muted">{{ isProposer ? tr('还没有查过。成员填好出发地后点上面的按钮。', 'Not searched yet.') : tr('还没有你的交通建议。填好出发地后点「查我的交通」。', 'No suggestion for you yet.') }}</p>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.meetup{border:1px solid var(--tt-border);border-radius:12px;background:var(--tt-surface);padding:16px;margin:0 0 16px;display:grid;gap:12px}
.mu-head h3{margin:0;font-size:16px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.mu-head p{margin:4px 0 0;font-size:13px;color:var(--tt-text-secondary);max-width:70ch}
.mu-pill{font-size:11px;font-weight:700;border-radius:999px;padding:2px 8px;white-space:nowrap;border:1px solid transparent}
.mu-pill.gold{background:var(--tt-accent-light);color:var(--tt-accent-ink)}
.mu-pill.ok{background:var(--tt-success-bg);color:var(--tt-success)}
.mu-pill.ghost{border-color:var(--tt-border-strong);color:var(--tt-text-secondary)}
.mu-error{color:var(--tt-danger);font-size:13px;margin:0}
.mu-warn{color:var(--tt-accent-ink);font-size:13px;margin:0}
.mu-muted{color:var(--tt-text-secondary);font-size:13px;margin:0}
.mu-btn{min-height:36px;padding:0 14px;border-radius:9px;border:1px solid var(--tt-border-strong);background:var(--tt-surface);color:var(--tt-ink);font:600 13px var(--tt-font-sans);cursor:pointer;white-space:nowrap}
.mu-btn.primary{background:var(--tt-primary);border-color:var(--tt-primary);color:var(--tt-on-primary)}
.mu-btn:disabled{opacity:.6;cursor:default}
.mu-link{border:0;background:none;padding:0;font:inherit;font-size:13px;color:var(--tt-ink);text-decoration:underline;text-underline-offset:2px;cursor:pointer}
.mu-meet{display:flex;gap:12px;align-items:center;flex-wrap:wrap;border:1px solid var(--tt-accent);background:color-mix(in srgb,var(--tt-accent-light) 55%,transparent);border-radius:12px;padding:12px 14px}
.mu-meet>div{flex:1 1 220px;min-width:0}
.mu-meet small{display:block;margin-top:4px;line-height:1.5}
.mu-meet strong{display:block;font-size:14px}
.mu-meet small{color:var(--tt-text-secondary);font-size:12.5px}
.mu-empty{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;border:1px dashed var(--tt-border-strong);border-radius:10px;padding:12px 14px;background:var(--tt-surface-soft)}
.mu-empty p{margin:0;font-size:13px}
.mu-options{display:grid;gap:8px}
.mu-option{display:grid;grid-template-columns:28px minmax(0,1fr) auto;gap:10px;align-items:start;border:1px solid var(--tt-border);border-radius:10px;padding:10px 12px}
.mu-option.best{border-color:var(--tt-accent);background:color-mix(in srgb,var(--tt-accent-light) 45%,transparent)}
.mu-rank{display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:var(--tt-accent);color:#fff;font-weight:800;font-size:12px}
.mu-option-body strong{font-size:14px}
.mu-option-body strong small{font-weight:500;color:var(--tt-text-secondary);margin-left:6px}
.mu-option-body p{margin:4px 0;font-size:13px;color:var(--tt-ink-soft)}
.mu-option-body ul{margin:0;padding-left:18px;font-size:12.5px;color:var(--tt-text-secondary)}
@media (max-width:560px){.mu-option{grid-template-columns:28px minmax(0,1fr)}.mu-option .mu-btn{grid-column:2;justify-self:start}}
.mu-routes{display:grid;gap:10px}
.mu-route-actions{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.mu-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}
.mu-card{border:1px solid var(--tt-border);border-radius:12px;padding:12px;display:grid;gap:8px;align-content:start;min-width:0}
.mu-card header{display:flex;gap:10px;align-items:center}
.mu-card header div{min-width:0}
.mu-card header small{display:block;color:var(--tt-text-secondary);font-size:12px}
.mu-avatar{width:30px;height:30px;border-radius:50%;background:var(--tt-primary-soft);display:grid;place-items:center;font-weight:800}
.mu-tags{display:flex;gap:6px;flex-wrap:wrap}
.mu-table-wrap{overflow-x:auto}
.mu-table{width:100%;border-collapse:collapse;font-size:12.5px;font-variant-numeric:tabular-nums}
.mu-table th{text-align:left;font-size:11px;font-weight:600;color:var(--tt-text-secondary);padding:4px 6px;border-bottom:1px solid var(--tt-border-light)}
.mu-table td{padding:6px;border-bottom:1px solid var(--tt-border-light);vertical-align:top}
.mu-table td span{display:block}
.mu-table td small{display:block;color:var(--tt-text-secondary)}
.mu-table td a{font-size:11.5px;color:var(--tt-ink)}
.mu-table tr.best td{background:color-mix(in srgb,var(--tt-success-bg) 70%,transparent)}
.mu-table tr.na td{color:var(--tt-text-muted)}
.mu-mode{font-weight:700;white-space:nowrap}
.mu-note{color:var(--tt-text-muted);font-size:11.5px}
.mu-md{font-size:12.5px;line-height:1.65;max-height:360px;overflow:auto;color:var(--tt-ink-soft)}
.mu-md :deep(h1),.mu-md :deep(h2),.mu-md :deep(h3){font-size:13px;margin:10px 0 2px;color:var(--tt-ink)}
.mu-md :deep(p){margin:3px 0}
.mu-md :deep(ul){margin:2px 0 4px;padding-left:16px}
.mu-md :deep(a){color:var(--tt-ink)}
.mu-md :deep(blockquote){margin:4px 0;padding-left:8px;border-left:3px solid var(--tt-border);color:var(--tt-text-secondary)}
</style>

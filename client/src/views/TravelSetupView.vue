<script setup lang="ts">
import { t, locale } from '@/i18n'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useGroupStore } from '@/stores/group'
import { newTrip, destinationInfo, datesBetween, localDate, type DestinationId } from '../../../server/shared/travel'
import { EUROPE_COUNTRY_CODES } from '../../../server/shared/coordination'
import { api, saveTrip } from '@/travel/service'
import TravelIcon from '@/components/common/TravelIcon.vue'
import GuideTip from '@/onboarding/GuideTip.vue'
import { resolveTripCover } from '@/utils/tripCover'
import '@/travel/travel.css'

type Step = 'destination'|'dates'|'travelers'|'extras'
type Pace = 'relaxed'|'balanced'|'active'
type Currency = 'CHF'|'EUR'|'CNY'|'GBP'|'USD'
interface Place { id: DestinationId; city: string; country: string; timeZone: string; latitude: number|null; longitude: number|null }
interface SetupFields { city?: string; country?: string; startDate?: string; endDate?: string; travelerCount?: number; pace?: Pace; budget?: number|null; currency?: Currency; departure?: string; needs?: string }
interface Message { role: 'user'|'assistant'; content: string }

const route = useRoute(), router = useRouter(), groups = useGroupStore()
const draft = reactive({ place: null as Place|null, startDate: '', endDate: '', travelerCount: null as number|null, pace: 'balanced' as Pace, budget: null as number|null, currency: null as Currency|null, departure: '', needs: '', groupId: null as number|null, title: '' })
const messages = ref<Message[]>([]), input = ref(''), thinking = ref(false), busy = ref(false), error = ref(''), flashed = ref<string[]>([])
const customCity = ref(''), customCountry = ref('IT'), timeZoneMissing = ref(false), moreOpen = ref(false)
const chatLog = ref<HTMLElement|null>(null), composer = ref<HTMLTextAreaElement|null>(null)
let controller: AbortController|null = null
const composing = ref(false)

const presets: DestinationId[] = ['swiss', 'barcelona', 'vienna']
const placeName = (place: Place|null) => !place ? '' : place.id === 'custom' ? place.city : t(destinationInfo[place.id].name)
const countries = computed(() => { const names = new Intl.DisplayNames([locale.value], { type: 'region' }); return [...EUROPE_COUNTRY_CODES].map(code => ({ code, name: names.of(code) || code })).sort((a, b) => a.name.localeCompare(b.name, locale.value)) })
const tripDays = computed(() => { try { return draft.startDate && draft.endDate ? datesBetween(draft.startDate, draft.endDate).length : null } catch { return null } })
const autoTitle = computed(() => draft.place ? placeName(draft.place) + (locale.value === 'zh-CN' ? '之旅' : ' trip') : t('我的新旅行', 'My new trip'))
const missing = computed(() => [!draft.place && t('目的地', 'destination'), !tripDays.value && t('日期', 'dates'), !draft.travelerCount && t('人数', 'travellers')].filter(Boolean) as string[])
const step = computed<Step>(() => !draft.place ? 'destination' : !tripDays.value ? 'dates' : !draft.travelerCount ? 'travelers' : 'extras')
const ready = computed(() => !missing.value.length && !timeZoneMissing.value)
const cityPhoto = ref<{ city: string; url: string }|null>(null)
const photo = computed(() => !draft.place ? '/brand/swiss.jpg' : draft.place.id !== 'custom' ? '/brand/' + draft.place.id + '.jpg' : cityPhoto.value?.city === draft.place.city ? cityPhoto.value.url : '')
watch(() => draft.place?.id === 'custom' ? draft.place.city : '', async city => {
  if (!city || cityPhoto.value?.city === city) return
  const media = await resolveTripCover([city]).catch(() => null)
  if (media && draft.place?.city === city) cityPhoto.value = { city, url: media.url }
})
const today = computed(() => localDate(new Date(), draft.place?.timeZone || 'Europe/Zurich'))

function question(next: Step): string {
  return {
    destination: t('这次想去哪里？可以是瑞士，也可以是欧洲任意一个城市。', 'Where would you like to go? Switzerland, or any city in Europe.'),
    dates: t('打算哪天出发、玩几天？比如「12 月 20 号走，玩 5 天」。', 'When do you leave and for how many days? For example, “leave 20 December for 5 days”.'),
    travelers: t('一共几个人去？', 'How many people are travelling?'),
    extras: t('基本信息齐了。还想补充出发城市、节奏、预算或兴趣吗？也可以直接创建。', 'The basics are in. Add a departure city, pace, budget or interests — or create the trip now.'),
  }[next]
}
const chips = computed<{ label: string; run: () => void }[]>(() => {
  if (step.value === 'destination') return [...presets.map(id => ({ label: t(destinationInfo[id].name), run: () => pickPreset(id, true) })), { label: t('其他欧洲城市…', 'Another European city…'), run: () => { input.value = t('我想去 ', 'I want to go to '); void nextTick(() => composer.value?.focus()) } }]
  if (step.value === 'dates') return [t('这个周末，玩 2 天', 'This weekend, 2 days'), t('下个月中旬，玩一周', 'Mid next month, one week')].map(label => ({ label, run: () => void send(label) }))
  if (step.value === 'travelers') return [1, 2, 3, 4].map(count => ({ label: count === 1 ? t('就我一个', 'Just me') : (locale.value === 'zh-CN' ? count + ' 人' : count + ' people'), run: () => setTravelers(count, true) }))
  return [
    { label: t('节奏轻松一点', 'Keep it relaxed'), run: () => void send(t('节奏轻松一点', 'Keep it relaxed')) },
    { label: t('喜欢自然风光', 'We love nature'), run: () => void send(t('我们喜欢自然风光', 'We love nature')) },
    { label: t('预算有限', 'On a budget'), run: () => void send(t('预算有限，尽量省钱', 'We are on a budget')) },
  ]
})

function say(content: string) { messages.value.push({ role: 'assistant', content }); void scrollChat() }
async function scrollChat() { await nextTick(); chatLog.value?.scrollTo({ top: chatLog.value.scrollHeight, behavior: 'smooth' }) }
function flash(keys: string[]) { flashed.value = keys; window.setTimeout(() => { if (flashed.value === keys) flashed.value = [] }, 1800) }

function pickPreset(id: DestinationId, fromChat = false) {
  draft.place = { id, city: destinationInfo[id].local, country: id === 'swiss' ? 'CH' : id === 'barcelona' ? 'ES' : 'AT', timeZone: destinationInfo[id].timeZone, latitude: null, longitude: null }
  timeZoneMissing.value = false
  if (fromChat) { messages.value.push({ role: 'user', content: t(destinationInfo[id].name) }); flash(['place']); say(t('好的，去', 'Great, ') + t(destinationInfo[id].name) + t('。', '. ') + question(step.value)) }
}
function setTravelers(count: number, fromChat = false) {
  draft.travelerCount = count
  if (fromChat) { messages.value.push({ role: 'user', content: count === 1 ? t('就我一个', 'Just me') : (locale.value === 'zh-CN' ? count + ' 人' : count + ' people') }); flash(['travelers']); say(question(step.value)) }
}
function matchPreset(city: string, country?: string): DestinationId|null {
  const value = city.trim().toLowerCase()
  if (/^(瑞士|switzerland|schweiz|suisse|svizzera)$/.test(value) || (country === 'CH' && /瑞士|swiss/.test(value))) return 'swiss'
  if (/^(巴塞罗那|barcelona)$/.test(value)) return 'barcelona'
  if (/^(维也纳|vienna|wien)$/.test(value)) return 'vienna'
  return null
}
/** Resolve a city the assistant heard into a destination the trip can store. */
async function applyCity(city: string, country?: string): Promise<string|null> {
  const preset = matchPreset(city, country)
  if (preset) { pickPreset(preset); return null }
  if (!country) return t('没能确定「', 'I could not tell which country “') + city + t('」在哪个国家，能再说一下吗？', '” is in. Could you tell me?')
  if (!EUROPE_COUNTRY_CODES.has(country)) return t('目前只支持欧洲城市，换一个欧洲目的地吧。', 'Only European cities are supported for now. Try a European destination.')
  customCity.value = city; customCountry.value = country
  draft.place = { id: 'custom', city, country, timeZone: '', latitude: null, longitude: null }
  try {
    const found = await api<{ point: { latitude: number; longitude: number }|null; timeZone?: string }>('/journey/location', { city, country }, { timeoutMs: 15000 })
    if (draft.place?.city !== city) return null
    if (found.point && found.timeZone) { draft.place = { ...draft.place, timeZone: found.timeZone, latitude: found.point.latitude, longitude: found.point.longitude }; timeZoneMissing.value = false }
    else timeZoneMissing.value = true
  } catch { if (draft.place?.city === city) timeZoneMissing.value = true }
  return null
}

async function applyFields(fields: SetupFields): Promise<{ changed: string[]; problem: string|null }> {
  const changed: string[] = []; let problem: string|null = null
  if (fields.city) { problem = await applyCity(fields.city, fields.country); if (!problem) changed.push('place') }
  if (fields.startDate) { draft.startDate = fields.startDate; changed.push('dates') }
  if (fields.endDate && fields.endDate >= draft.startDate) { draft.endDate = fields.endDate; changed.push('dates') }
  if (fields.travelerCount) { draft.travelerCount = fields.travelerCount; changed.push('travelers') }
  if (fields.pace) { draft.pace = fields.pace; changed.push('pace') }
  if (fields.budget !== undefined) { draft.budget = fields.budget; changed.push('budget') }
  if (fields.currency) { draft.currency = fields.currency; changed.push('budget') }
  if (fields.departure) { draft.departure = fields.departure; changed.push('departure') }
  if (fields.needs) { draft.needs = fields.needs.slice(0, 3000); changed.push('needs') }
  if (changed.some(key => ['pace', 'budget', 'departure', 'needs'].includes(key))) moreOpen.value = true
  return { changed, problem }
}

function currentFields(): SetupFields {
  const fields: SetupFields = { pace: draft.pace }
  if (draft.place) { fields.city = placeName(draft.place); fields.country = draft.place.country }
  if (draft.startDate) fields.startDate = draft.startDate
  if (draft.endDate) fields.endDate = draft.endDate
  if (draft.travelerCount) fields.travelerCount = draft.travelerCount
  if (draft.budget !== null) fields.budget = draft.budget
  if (draft.currency) fields.currency = draft.currency
  if (draft.departure) fields.departure = draft.departure.slice(0, 200)
  if (draft.needs) fields.needs = draft.needs.slice(0, 1000)
  return fields
}

async function send(text = input.value) {
  const message = text.trim()
  if (!message || thinking.value) return
  input.value = ''; error.value = ''
  if (ready.value && /^(?:(?:好的?|可以|行|没有了?|没了)[，,。！!\s]*)?(?:就这样|直接)?(?:创建|建吧|开始吧|create(?: it| the trip)?|go ahead)[吧。！!.]*$/i.test(message)) {
    messages.value.push({ role: 'user', content: message }); say(t('好的，正在创建旅行…', 'Creating your trip…')); void create(); return
  }
  const history = messages.value.slice(-8).map(entry => ({ role: entry.role, content: entry.content.slice(0, 1200) }))
  messages.value.push({ role: 'user', content: message }); void scrollChat()
  thinking.value = true; controller = new AbortController()
  try {
    const turn = await api<{ reply: string; fields: SetupFields }>('/setup/turn', { message: message.slice(0, 2000), currentDate: today.value, locale: locale.value, fields: currentFields(), next: step.value, history }, { signal: controller.signal, timeoutMs: 30000 })
    const { changed, problem } = await applyFields(turn.fields)
    if (changed.length) flash(changed)
    // Ask the deterministic next question when the reply did not move the conversation on.
    say(problem || (changed.length && step.value !== 'extras' && !/[？?]/.test(turn.reply) ? [turn.reply, question(step.value)].filter(Boolean).join(' ') : turn.reply || question(step.value)))
  } catch (cause) {
    if (controller?.signal.aborted) say(t('已停止。你可以重新说，或直接在旅行卡片里填写。', 'Stopped. Say it again, or fill in the card directly.'))
    else say(t('AI 助手暂时没有回应。你可以再试一次，或者直接在旅行卡片里填写。', 'The assistant did not respond. Try again, or fill in the card directly.') + (cause instanceof Error && cause.message ? ' (' + cause.message + ')' : ''))
  } finally { thinking.value = false; controller = null; void nextTick(() => composer.value?.focus()) }
}
function stop() { controller?.abort() }
function onKey(event: KeyboardEvent) { if (event.key === 'Enter' && !event.shiftKey && !composing.value && !event.isComposing) { event.preventDefault(); void send() } }

function chooseDestination(value: string) {
  if (value === '') { draft.place = null; return }
  if (value === 'custom') { draft.place = { id: 'custom', city: customCity.value, country: customCountry.value, timeZone: '', latitude: null, longitude: null }; timeZoneMissing.value = false; return }
  pickPreset(value as DestinationId)
}
async function confirmCustomCity() {
  const city = customCity.value.trim()
  if (!city) { draft.place = { id: 'custom', city: '', country: customCountry.value, timeZone: '', latitude: null, longitude: null }; return }
  const problem = await applyCity(city, customCountry.value)
  if (problem) error.value = problem
}
watch(() => draft.startDate, start => { if (start && draft.endDate && draft.endDate < start) draft.endDate = '' })

async function create() {
  if (!ready.value || !draft.place || busy.value) return
  busy.value = true; error.value = ''
  try {
    const place = draft.place, form = newTrip(place.id, draft.startDate, draft.endDate)
    form.title = (draft.title.trim() || autoTitle.value).slice(0, 120)
    form.travelerCount = draft.travelerCount!; form.pace = draft.pace; form.budget = draft.budget
    form.currency = draft.currency || destinationInfo[place.id].currency
    form.departure = draft.departure.trim().slice(0, 200); form.needs = draft.needs.trim().slice(0, 3000)
    if (place.id === 'custom') { form.timeZone = place.timeZone; form.customDestination = { city: place.city, country: place.country, timeZone: place.timeZone, latitude: place.latitude, longitude: place.longitude } }
    const trip = await saveTrip(form, null, draft.groupId)
    await router.push('/travel/' + trip.id + '?tab=places')
  } catch (cause) { error.value = cause instanceof Error ? t(cause.message) : t('创建暂未完成，请重试。', 'The trip was not created. Try again.') }
  finally { busy.value = false }
}

onMounted(async () => {
  void groups.loadMyGroups().catch(() => undefined)
  const initial = String(route.query.destination || '')
  if (presets.includes(initial as DestinationId)) pickPreset(initial as DestinationId)
  const textParam = (key: string) => typeof route.query[key] === 'string' ? String(route.query[key]).trim() : ''
  const initialCity = textParam('city').slice(0, 100)
  const initialCountry = textParam('country')
  if (!draft.place && initialCity && EUROPE_COUNTRY_CODES.has(initialCountry)) await applyCity(initialCity, initialCountry)
  else if (!draft.place && initialCity) customCity.value = initialCity
  const start = textParam('start'), end = textParam('end')
  if (/^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end) && start >= today.value) {
    try { if (datesBetween(start, end).length) { draft.startDate = start; draft.endDate = end } } catch { /* User can still choose dates. */ }
  }
  draft.departure = textParam('departure').slice(0, 200)
  if (draft.departure) moreOpen.value = true
  say(t('你好！我来帮你建好这次旅行，只需要三件事：去哪、什么时候、几个人。', 'Hi! I will set up this trip with you. I only need three things: where, when and how many people.') + ' ' + question(step.value))
  const first = String(route.query.q || '').trim()
  if (first) { void router.replace({ query: { ...route.query, q: undefined } }); void send(first) }
  else void nextTick(() => composer.value?.focus())
})
onBeforeUnmount(() => controller?.abort())
</script>

<template>
  <div class="travel-page setup">
    <RouterLink to="/home" class="back-link"><TravelIcon name="back" :size="15" />{{ t('我的旅行', 'My trips') }}</RouterLink>
    <GuideTip tip="trip" icon="bag" :title="t('创建旅程的小提示', 'Tips for creating a trip')" :points="[
      t('先告诉 AI 目的地、日期和人数，其余可以之后再补。', 'Start with a destination, dates and travelers; add the rest later.'),
      t('想和同学一起去，就在「和小队同行」里选择你的小组，成员会收到邀请并一起排行程。', 'To travel together, choose your group under Travel with a group; members are invited to plan with you.'),
      t('也可以在 Codex / Claude Desktop 里用 cems-travel Skill 创建旅程，回到这里确认。', 'You can also create trips from Codex or Claude Desktop with the cems-travel skill, then confirm here.'),
    ]" />
    <header class="setup-head">
      <span class="eyebrow">PLAN A TRIP</span>
      <h1>{{ t('和 AI 聊几句，旅行就建好了。', 'A few lines with AI, and your trip is ready.') }}</h1>
      <p class="muted">{{ t('只需要目的地、日期和人数。其他都可以之后在旅行里慢慢补充。', 'Only a destination, dates and travellers are needed. Everything else can be added later.') }}</p>
    </header>

    <div class="setup-grid">
      <!-- AI conversation -->
      <section class="chat panel" :aria-label="t('AI 规划助手', 'AI planning assistant')">
        <div class="chat-title"><span class="ai-dot" aria-hidden="true"><TravelIcon name="message" :size="15" /></span><div><strong>{{ t('AI 规划助手', 'AI planning assistant') }}</strong><small>{{ t('说出你的想法，我会帮你填好旅行卡片', 'Tell me your idea and I will fill in the card') }}</small></div></div>
        <div ref="chatLog" class="chat-log" role="log" aria-live="polite">
          <p v-for="(entry, index) in messages" :key="index" class="bubble" :class="entry.role">{{ entry.content }}</p>
          <div v-if="thinking" class="thinking" role="status"><span class="dots" aria-hidden="true"><i /><i /><i /></span>{{ t('正在理解你的回答…', 'Reading your answer…') }}<button type="button" class="stop" @click="stop">{{ t('停止', 'Stop') }}</button></div>
        </div>
        <div v-if="!thinking" class="quick" :aria-label="t('快捷回答', 'Quick answers')">
          <button v-for="chip in chips" :key="chip.label" type="button" class="quick-chip" @click="chip.run()">{{ chip.label }}</button>
        </div>
        <form class="composer" @submit.prevent="send()">
          <textarea ref="composer" v-model="input" rows="1" maxlength="2000" :placeholder="t('例如：12 月中和室友两个人去布拉格玩 4 天', 'e.g. Prague for 4 days in mid-December with my roommate')" :aria-label="t('告诉 AI 你的旅行想法', 'Tell the AI about your trip')" @keydown="onKey" @compositionstart="composing = true" @compositionend="composing = false" />
          <button type="submit" class="send" :disabled="thinking || !input.trim()" :aria-label="t('发送', 'Send')"><TravelIcon name="arrow" :size="18" /></button>
        </form>
      </section>

      <!-- Live trip draft: also the manual form -->
      <form class="draft panel" @submit.prevent="create">
        <div class="draft-photo"><img v-if="photo" :src="photo" :alt="placeName(draft.place) || t('欧洲', 'Europe')" width="650" height="300" /><input v-model.trim="draft.title" class="title-input" maxlength="120" :placeholder="autoTitle" :aria-label="t('旅行名称', 'Trip name')" /></div>
        <div class="draft-body">
          <div class="item" :class="{ done: draft.place, flash: flashed.includes('place') }">
            <span class="item-icon"><TravelIcon :name="draft.place ? 'check' : 'pin'" :size="15" /></span>
            <label class="item-field">{{ t('目的地', 'Destination') }}
              <select :value="draft.place?.id ?? ''" @change="chooseDestination(($event.target as HTMLSelectElement).value)">
                <option value="">{{ t('选择或告诉 AI', 'Choose, or tell the AI') }}</option>
                <option v-for="id in presets" :key="id" :value="id">{{ t(destinationInfo[id].name) }}</option>
                <option value="custom">{{ t('其他欧洲城市', 'Another European city') }}</option>
              </select>
            </label>
          </div>
          <div v-if="draft.place?.id === 'custom'" class="custom-city">
            <input v-model.trim="customCity" maxlength="120" :placeholder="t('城市，例如 布拉格', 'City, e.g. Prague')" :aria-label="t('城市', 'City')" @change="confirmCustomCity" />
            <select v-model="customCountry" :aria-label="t('国家', 'Country')" @change="confirmCustomCity"><option v-for="country in countries" :key="country.code" :value="country.code">{{ country.name }}</option></select>
            <label v-if="timeZoneMissing" class="tz">{{ t('没能自动识别时区，请确认：', 'Time zone not found. Please confirm:') }}<input v-model.trim="draft.place.timeZone" placeholder="Europe/Prague" @change="timeZoneMissing = !draft.place?.timeZone" /></label>
          </div>

          <div class="item" :class="{ done: tripDays, flash: flashed.includes('dates') }">
            <span class="item-icon"><TravelIcon :name="tripDays ? 'check' : 'calendar'" :size="15" /></span>
            <div class="item-field">{{ t('日期', 'Dates') }}<span v-if="tripDays" class="days">{{ locale === 'zh-CN' ? `共 ${tripDays} 天` : `${tripDays} days` }}</span>
              <div class="date-pair"><input v-model="draft.startDate" type="date" :aria-label="t('出发日期', 'Start date')" /><span aria-hidden="true">→</span><input v-model="draft.endDate" type="date" :min="draft.startDate" :aria-label="t('结束日期', 'End date')" /></div>
            </div>
          </div>

          <div class="item" :class="{ done: draft.travelerCount, flash: flashed.includes('travelers') }">
            <span class="item-icon"><TravelIcon :name="draft.travelerCount ? 'check' : 'users'" :size="15" /></span>
            <div class="item-field">{{ t('人数', 'Travellers') }}
              <div class="stepper"><button type="button" :aria-label="t('减少人数', 'Fewer')" :disabled="!draft.travelerCount || draft.travelerCount <= 1" @click="draft.travelerCount = Math.max(1, (draft.travelerCount || 1) - 1)">−</button><output>{{ draft.travelerCount ?? '–' }}</output><button type="button" :aria-label="t('增加人数', 'More')" :disabled="(draft.travelerCount || 0) >= 100" @click="draft.travelerCount = Math.min(100, (draft.travelerCount || 0) + 1)">+</button></div>
            </div>
          </div>

          <details class="more" :open="moreOpen" @toggle="moreOpen = ($event.target as HTMLDetailsElement).open">
            <summary>{{ t('更多偏好', 'More preferences') }} <small>{{ t('可选', 'optional') }}</small></summary>
            <div class="more-grid">
              <label class="field" :class="{ flash: flashed.includes('departure') }">{{ t('从哪里出发', 'Leaving from') }}<input v-model.trim="draft.departure" maxlength="200" :placeholder="t('城市、车站或机场', 'City, station or airport')" /></label>
              <div class="field" :class="{ flash: flashed.includes('pace') }">{{ t('节奏', 'Pace') }}
                <div class="seg" role="radiogroup" :aria-label="t('节奏', 'Pace')"><button v-for="option in (['relaxed','balanced','active'] as const)" :key="option" type="button" role="radio" :aria-checked="draft.pace === option" :class="{ on: draft.pace === option }" @click="draft.pace = option">{{ { relaxed: t('轻松', 'Relaxed'), balanced: t('均衡', 'Balanced'), active: t('充实', 'Full') }[option] }}</button></div>
              </div>
              <label class="field" :class="{ flash: flashed.includes('budget') }">{{ t('总预算', 'Total budget') }}<span class="budget"><input v-model.number="draft.budget" type="number" min="0" :placeholder="t('可留空', 'Optional')" /><select v-model="draft.currency" :aria-label="t('币种', 'Currency')"><option :value="null">{{ draft.place ? destinationInfo[draft.place.id].currency : 'EUR' }}</option><option v-for="code in (['CHF','EUR','CNY','GBP','USD'] as const)" :key="code" :value="code">{{ code }}</option></select></span></label>
              <label v-if="groups.myGroups.length" class="field">{{ t('和小队同行', 'Travel with a group') }}<select v-model="draft.groupId"><option :value="null">{{ t('不关联，之后可邀请', 'None — invite later') }}</option><option v-for="group in groups.myGroups" :key="group.id" :value="group.id">{{ group.group_name }}</option></select></label>
              <label class="field full" :class="{ flash: flashed.includes('needs') }">{{ t('兴趣与需要', 'Interests and needs') }}<textarea v-model.trim="draft.needs" maxlength="3000" rows="3" :placeholder="t('例如：喜欢湖山，一人希望少爬坡；住宿靠近车站。', 'e.g. we love lakes and mountains, one of us prefers less climbing.')" /></label>
            </div>
          </details>

          <p v-if="error" class="error" role="alert">{{ error }}</p>
          <button class="btn primary create" type="submit" :disabled="!ready || busy">{{ busy ? t('正在创建…', 'Creating…') : t('创建旅行，开始选地点', 'Create trip and pick places') }}<TravelIcon v-if="!busy" name="arrow" :size="17" /></button>
          <p class="create-hint muted">{{ missing.length ? t('还差：', 'Still needed: ') + missing.join(locale === 'zh-CN' ? '、' : ', ') : timeZoneMissing ? t('请先确认目的地时区。', 'Confirm the destination time zone first.') : t('创建后可以继续邀请同行人、挑选景点和排每天的行程。', 'Next you can invite companions, pick places and plan each day.') }}</p>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
.setup{max-width:1180px;margin:0 auto}
.back-link{display:inline-flex;align-items:center;gap:6px;color:var(--tt-text-secondary);font-size:12px;text-decoration:none}
.setup-head{margin:18px 0 24px}.setup-head h1{margin:6px 0 4px}.setup-head p{margin:0}
.setup-grid{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(320px,1fr);gap:24px;align-items:start}
.panel.chat{padding:0;display:flex;flex-direction:column;height:min(640px,calc(100vh - 210px));min-height:460px;overflow:hidden}
.chat-title{display:flex;gap:12px;align-items:center;padding:16px 20px;border-bottom:1px solid var(--tt-border)}.chat-title strong{display:block;font-size:14px}.chat-title small{display:block;color:var(--tt-text-secondary);font-size:11px;margin-top:2px}
.ai-dot{display:grid;place-items:center;width:32px;height:32px;border-radius:50%;background:var(--tt-primary);color:var(--tt-on-primary);flex:none}
.chat-log{flex:1;overflow-y:auto;padding:20px;display:flex;flex-direction:column;gap:10px}
.bubble{max-width:82%;margin:0;padding:10px 14px;border-radius:14px;font-size:13px;line-height:1.7;white-space:pre-wrap;overflow-wrap:anywhere}
.bubble.assistant{align-self:flex-start;background:var(--tt-surface-soft);border:1px solid var(--tt-border);border-bottom-left-radius:4px}
.bubble.user{align-self:flex-end;background:var(--tt-primary);color:var(--tt-on-primary);border-bottom-right-radius:4px}
.thinking{display:flex;align-items:center;gap:10px;font-size:12px;color:var(--tt-text-secondary)}
.dots{display:inline-flex;gap:3px}.dots i{width:5px;height:5px;border-radius:50%;background:currentColor;animation:blink 1.2s infinite}.dots i:nth-child(2){animation-delay:.2s}.dots i:nth-child(3){animation-delay:.4s}
@keyframes blink{0%,80%,100%{opacity:.25}40%{opacity:1}}
.stop{border:1px solid var(--tt-border);background:var(--tt-surface);color:var(--tt-ink);border-radius:999px;padding:3px 10px;font:600 11px var(--tt-font-sans);cursor:pointer}
.quick{display:flex;gap:8px;flex-wrap:wrap;padding:0 20px 12px}
.quick-chip{border:1px solid var(--tt-border);background:var(--tt-surface);color:var(--tt-ink);border-radius:999px;padding:7px 13px;font:500 12px var(--tt-font-sans);cursor:pointer;transition:border-color .15s,background .15s}
.quick-chip:hover,.quick-chip:focus-visible{border-color:var(--tt-primary);background:var(--tt-surface-soft)}
.composer{display:flex;gap:10px;align-items:flex-end;padding:12px 16px 16px;border-top:1px solid var(--tt-border)}
.travel-page .composer textarea{flex:1;min-height:44px;max-height:120px;resize:none;border-radius:22px;padding:11px 16px;line-height:1.5;field-sizing:content}
.send{display:grid;place-items:center;width:44px;height:44px;flex:none;border:0;border-radius:50%;background:var(--tt-accent);color:#16284B;cursor:pointer}
.draft{padding:0;overflow:hidden;position:sticky;top:90px}
.draft-photo{position:relative;height:150px;background:var(--tt-story)}.draft-photo img{width:100%;height:100%;object-fit:cover;display:block}
.draft-photo::after{content:'';position:absolute;inset:0;background:linear-gradient(transparent 35%,rgb(16 31 58 / .75))}
.travel-page input.title-input{position:absolute;left:14px;right:14px;bottom:12px;z-index:1;background:transparent;border:1px solid transparent;color:#fff;font:600 20px var(--tt-font-sans);padding:6px 8px;min-height:0}
.travel-page input.title-input::placeholder{color:rgb(255 255 255 / .92)}.travel-page input.title-input:hover,.travel-page input.title-input:focus{border-color:rgb(255 255 255 / .45)}
.draft-body{padding:18px 20px 20px}
.item{display:flex;gap:12px;padding:12px 0;border-bottom:1px solid var(--tt-border);border-radius:6px;transition:background .3s}
.item-icon{display:grid;place-items:center;width:28px;height:28px;margin-top:22px;flex:none;border-radius:50%;border:1px dashed var(--tt-border);color:var(--tt-text-secondary)}
.item.done .item-icon{border-style:solid;border-color:var(--tt-primary);background:var(--tt-primary);color:var(--tt-on-primary)}
.item-field{flex:1;display:flex;flex-direction:column;gap:7px;font-size:12px;font-weight:600;min-width:0}
.days{position:absolute;right:0;font-weight:500;color:var(--tt-text-secondary)}.item-field{position:relative}
.date-pair{display:flex;align-items:center;gap:8px}.date-pair span{color:var(--tt-text-secondary)}
.custom-city{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:10px 0 12px 40px;border-bottom:1px solid var(--tt-border)}.tz{grid-column:1/-1;display:flex;flex-direction:column;gap:6px;font-size:11px;color:#AB4334}
.stepper{display:inline-flex;align-items:center;border:1px solid var(--tt-border);border-radius:6px;width:max-content}.stepper button{width:40px;height:40px;border:0;background:none;color:var(--tt-ink);font-size:18px;cursor:pointer}.stepper output{min-width:36px;text-align:center;font:600 15px var(--tt-font-sans)}
.more{margin-top:6px}.more summary{font-weight:600}.more summary small{color:var(--tt-text-secondary);font-weight:400;margin-left:4px}
.more-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:4px 0 8px}.more-grid .field{display:flex;flex-direction:column;gap:7px;font-size:12px;font-weight:600;border-radius:6px}.more-grid .full{grid-column:1/-1}
.seg{display:flex;border:1px solid var(--tt-border);border-radius:6px;overflow:hidden}.seg button{flex:1;min-height:42px;border:0;background:var(--tt-surface);color:var(--tt-ink);font:500 12px var(--tt-font-sans);cursor:pointer}.seg button+button{border-left:1px solid var(--tt-border)}.seg button.on{background:var(--tt-primary);color:var(--tt-on-primary)}
.budget{display:flex;gap:6px}.budget select{width:92px;flex:none}
.flash{animation:flash 1.8s ease-out}
@keyframes flash{0%,30%{background:color-mix(in srgb,var(--tt-accent) 22%,transparent)}100%{background:transparent}}
.create{width:100%;margin-top:16px;min-height:48px;font-size:13px}.create-hint{text-align:center;margin:8px 0 0}
@media(max-width:900px){.setup-grid{grid-template-columns:1fr}.draft{position:static}.panel.chat{height:auto;min-height:0}.chat-log{max-height:46vh;min-height:220px}}
@media(max-width:430px){.more-grid,.custom-city{grid-template-columns:1fr}.custom-city{padding-left:0}.bubble{max-width:90%}.date-pair{flex-wrap:wrap}.date-pair input{flex:1 1 130px}}
@media(prefers-reduced-motion:reduce){.flash,.dots i{animation:none}}
</style>

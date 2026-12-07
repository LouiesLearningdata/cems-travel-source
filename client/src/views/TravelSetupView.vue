<script setup lang="ts">
import { takeWelcomeRequest } from "@/utils/welcomeRequest"
import { travellerContext } from '@/onboarding/service'
import { t, locale } from '@/i18n'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useGroupStore } from '@/stores/group'
import { newTrip, destinationInfo, datesBetween, localDate, type DestinationId } from '../../../server/shared/travel'
import { EUROPE_COUNTRY_CODES } from '../../../server/shared/coordination'
import { api, saveTrip } from '@/travel/service'
import TravelIcon from '@/components/common/TravelIcon.vue'
import PageGuide from '@/onboarding/PageGuide.vue'
import { useStartGuide } from '@/onboarding/startGuide'
import { resolveTripCover } from '@/utils/tripCover'
import { catalogFor } from '../../../server/shared/catalog'
import type { Place as TripPlace } from '../../../server/shared/travel'
import '@/travel/travel.css'

type Step = 'destination'|'sights'|'dates'|'travelers'|'extras'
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
/** The chat is the main way in; the full form stays one click away. */
const manual = ref(false)
const startGuide = useStartGuide()
/** What onboarding already told us, so the chat neither asks for it nor offers it as a quick reply. */
const known = reactive({ pace: false, interests: false, budget: false })
const summaryRows = computed(() => {
  const paceLabel = { relaxed: t('轻松', 'Relaxed'), balanced: t('均衡', 'Balanced'), active: t('充实', 'Full') }[draft.pace]
  const rows = [
    { key: 'place', label: t('目的地', 'Destination'), value: placeName(draft.place) },
    { key: 'dates', label: t('日期', 'Dates'), value: tripDays.value ? `${draft.startDate} → ${draft.endDate} · ${locale.value === 'zh-CN' ? tripDays.value + ' 天' : tripDays.value + (tripDays.value === 1 ? ' day' : ' days')}` : '' },
    { key: 'travelers', label: t('人数', 'Travellers'), value: draft.travelerCount ? String(draft.travelerCount) : '' },
  ]
  const extra = [
    { key: 'departure', label: t('出发地', 'Leaving from'), value: draft.departure },
    { key: 'pace', label: t('节奏', 'Pace'), value: paceLabel },
    { key: 'budget', label: t('预算', 'Budget'), value: draft.budget ? draft.budget + ' ' + (draft.currency || (draft.place ? destinationInfo[draft.place.id].currency : 'EUR')) : '' },
    { key: 'needs', label: t('兴趣与需要', 'Interests and needs'), value: draft.needs },
  ].filter(row => row.value)
  return [...rows, ...extra]
})
// Sights first: the user can pick sights before dates; the days are then suggested from the picks.
const order = ref<'dates'|'sights'>('dates'), sightsDone = ref(false), sightsLoading = ref(false), sightsError = ref('')
const sightOptions = ref<TripPlace[]>([]), picked = ref<string[]>([])
const MAX_SIGHTS = 12
const sightName = (place: TripPlace) => locale.value === 'zh-CN' ? place.name : (place.localName || place.name)
const pickedPlaces = computed(() => picked.value.map(id => sightOptions.value.find(p => p.id === id)).filter((p): p is TripPlace => !!p))
/** Days the picked sights need at the chosen pace (sightseeing minutes per day). */
const suggestedDays = computed(() => {
  if (!pickedPlaces.value.length) return null
  const perDay = { relaxed: 300, balanced: 420, active: 540 }[draft.pace]
  const minutes = pickedPlaces.value.reduce((sum, p) => sum + (p.durationMinutes || 120) + 45, 0)
  return Math.min(14, Math.max(1, Math.ceil(minutes / perDay)))
})

const presets: DestinationId[] = ['swiss', 'barcelona', 'vienna']
const placeName = (place: Place|null) => !place ? '' : place.id === 'custom' ? place.city : t(destinationInfo[place.id].name)
const countries = computed(() => { const names = new Intl.DisplayNames([locale.value], { type: 'region' }); return [...EUROPE_COUNTRY_CODES].map(code => ({ code, name: names.of(code) || code })).sort((a, b) => a.name.localeCompare(b.name, locale.value)) })
const tripDays = computed(() => { try { return draft.startDate && draft.endDate ? datesBetween(draft.startDate, draft.endDate).length : null } catch { return null } })
const autoTitle = computed(() => draft.place ? placeName(draft.place) + (locale.value === 'zh-CN' ? '之旅' : ' trip') : t('我的新旅行', 'My new trip'))
const missing = computed(() => [!draft.place && t('目的地', 'destination'), !tripDays.value && t('日期', 'dates'), !draft.travelerCount && t('人数', 'travellers')].filter(Boolean) as string[])
const step = computed<Step>(() => !draft.place ? 'destination' : order.value === 'sights' && !sightsDone.value ? 'sights' : !tripDays.value ? 'dates' : !draft.travelerCount ? 'travelers' : 'extras')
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
    sights: t('在右边的卡片里点选想去的景点，或者直接告诉我名字。选好了点「选好了」，我会按景点算出需要几天。', 'Tap the sights you want on the card, or tell me their names. When you are done, tap “Done picking” and I will work out how many days you need.'),
    dates: suggestedDays.value
      ? (locale.value === 'zh-CN' ? `你选的 ${picked.value.length} 个景点大约需要 ${suggestedDays.value} 天。打算哪天出发？` : `Your ${picked.value.length} sights need about ${suggestedDays.value} ${suggestedDays.value === 1 ? 'day' : 'days'}. When do you leave?`)
      : t('打算哪天出发、玩几天？比如「12 月 20 号走，玩 5 天」。', 'When do you leave and for how many days? For example, “leave 20 December for 5 days”.'),
    travelers: t('一共几个人去？', 'How many people are travelling?'),
    extras: extrasQuestion(),
  }[next]
}
const chips = computed<{ label: string; run: () => void }[]>(() => {
  if (step.value === 'destination') return [...presets.map(id => ({ label: t(destinationInfo[id].name), run: () => pickPreset(id, true) })), { label: t('其他欧洲城市…', 'Another European city…'), run: () => { input.value = t('我想去 ', 'I want to go to '); void nextTick(() => composer.value?.focus()) } }]
  if (step.value === 'sights') return [
    ...sightOptions.value.filter(p => !picked.value.includes(p.id)).slice(0, 3).map(p => ({ label: '+ ' + sightName(p), run: () => toggleSight(p.id, true) })),
    ...(picked.value.length ? [{ label: t('选好了', 'Done picking'), run: () => finishSights(true) }] : []),
    { label: t('还是先定日期', 'Choose dates first instead'), run: () => setOrder('dates', true) },
  ]
  if (step.value === 'dates') {
    const days = suggestedDays.value
    const chips = days
      ? [locale.value === 'zh-CN' ? `这个周六出发，玩 ${days} 天` : `Leave this Saturday for ${days} ${days === 1 ? 'day' : 'days'}`, locale.value === 'zh-CN' ? `下个月中旬，玩 ${days} 天` : `Mid next month, ${days} ${days === 1 ? 'day' : 'days'}`].map(label => ({ label, run: () => void send(label) }))
      : [t('这个周末，玩 2 天', 'This weekend, 2 days'), t('下个月中旬，玩一周', 'Mid next month, one week')].map(label => ({ label, run: () => void send(label) }))
    return order.value === 'dates' && !picked.value.length ? [...chips, { label: t('先选景点', 'Pick sights first'), run: () => setOrder('sights', true) }] : chips
  }
  if (step.value === 'travelers') return [1, 2, 3, 4].map(count => ({ label: count === 1 ? t('就我一个', 'Just me') : (locale.value === 'zh-CN' ? count + ' 人' : count + ' people'), run: () => setTravelers(count, true) }))
  return [
    { label: t('直接创建', 'Create the trip'), run: () => void create() },
    ...(!known.pace ? [{ label: t('节奏轻松一点', 'Keep it relaxed'), run: () => void send(t('节奏轻松一点', 'Keep it relaxed')) }] : []),
    ...(!known.interests ? [{ label: t('喜欢自然风光', 'We love nature'), run: () => void send(t('我们喜欢自然风光', 'We love nature')) }] : []),
    ...(!known.budget ? [{ label: t('预算有限', 'On a budget'), run: () => void send(t('预算有限，尽量省钱', 'We are on a budget')) }] : []),
  ]
})
/** The last question only offers what is still open; what onboarding filled in is shown on the card instead. */
function extrasQuestion(): string {
  const open = [!draft.departure && t('出发城市', 'a departure city'), !known.pace && t('节奏', 'pace'), !known.budget && t('预算', 'budget'), !known.interests && t('兴趣', 'interests')].filter(Boolean) as string[]
  if (!open.length) return t('基本信息齐了，你在引导里填的偏好也已带上。可以直接创建，或告诉我要改什么。', 'The basics are in, along with the preferences from your setup. Create the trip now, or tell me what to change.')
  return locale.value === 'zh-CN' ? `基本信息齐了。还想补充${open.join('、')}吗？也可以直接创建。` : `The basics are in. Add ${open.join(', ')} — or create the trip now.`
}

function say(content: string) { messages.value.push({ role: 'assistant', content }); void scrollChat() }
async function scrollChat() { await nextTick(); chatLog.value?.scrollTo({ top: chatLog.value.scrollHeight, behavior: 'smooth' }) }
function flash(keys: string[]) { flashed.value = keys; window.setTimeout(() => { if (flashed.value === keys) flashed.value = [] }, 1800) }

function setOrder(next: 'dates'|'sights', fromChat = false) {
  order.value = next
  if (next === 'sights') sightsDone.value = false
  if (fromChat) { messages.value.push({ role: 'user', content: next === 'sights' ? t('先选景点', 'Pick sights first') : t('先定日期', 'Choose dates first') }); say(question(step.value)) }
  if (next === 'sights') void loadSights()
}
function toggleSight(id: string, fromChat = false) {
  const on = picked.value.includes(id)
  if (!on && picked.value.length >= MAX_SIGHTS) { error.value = t('一次最多选 ' + MAX_SIGHTS + ' 个景点。', 'Pick up to ' + MAX_SIGHTS + ' sights for now.'); return }
  picked.value = on ? picked.value.filter(x => x !== id) : [...picked.value, id]
  flash(['sights'])
  const place = sightOptions.value.find(p => p.id === id)
  if (fromChat && place) { messages.value.push({ role: 'user', content: '+ ' + sightName(place) }); say((locale.value === 'zh-CN' ? `已加入${sightName(place)}，共 ${picked.value.length} 个，约 ${suggestedDays.value} 天。` : `Added ${sightName(place)}. ${picked.value.length} picked, about ${suggestedDays.value} ${suggestedDays.value === 1 ? 'day' : 'days'}.`) + ' ' + t('还要加吗？选好了就说「选好了」。', 'Anything else? Say “done” when you are ready.')) }
}
function finishSights(fromChat = false) {
  if (!picked.value.length) { say(t('还没有选景点。点卡片上的景点，或者直接说名字。', 'No sights picked yet. Tap them on the card or tell me their names.')); return }
  sightsDone.value = true
  if (fromChat) messages.value.push({ role: 'user', content: t('选好了', 'Done picking') })
  say(question(step.value))
}
let sightsFor = ''
async function loadSights() {
  const place = draft.place
  if (!place || (place.id === 'custom' && !place.timeZone)) return
  const key = place.id + ':' + place.city + ':' + locale.value
  if (sightsFor === key && sightOptions.value.length) return
  sightsFor = key; sightsError.value = ''
  if (place.id !== 'custom') { sightOptions.value = catalogFor(place.id); return }
  sightsLoading.value = true
  try {
    const found = await api<{ places: TripPlace[] }>('/planning/options', { destination: 'custom', customDestination: { city: place.city, country: place.country, timeZone: place.timeZone, latitude: place.latitude, longitude: place.longitude }, locale: locale.value }, { timeoutMs: 30000 })
    if (sightsFor === key) sightOptions.value = found.places.slice(0, 20)
  } catch (cause) { if (sightsFor === key) { sightsFor = ''; sightsError.value = cause instanceof Error ? cause.message : t('景点暂未加载', 'Sights could not be loaded') } }
  finally { if (sightsFor === key || !sightsFor) sightsLoading.value = false }
}
watch(() => [draft.place?.id, draft.place?.city, draft.place?.timeZone, locale.value], () => {
  if (draft.place?.city + '' !== sightsFor.split(':')[1]) { picked.value = []; sightsDone.value = false }
  if (order.value === 'sights') void loadSights()
})
/** Picks sights the user names in chat during the sights step. */
function sightsFromText(message: string): string[] {
  const text = message.toLowerCase()
  return sightOptions.value.filter(p => [p.name, p.localName].some(name => name && name.length > 2 && text.includes(name.toLowerCase()))).map(p => p.id)
}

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
  if (ready.value && /^(?:(?:好的?|可以|行|没有了?|没了)[，,。！!\s]*)?(?:就这样|直接)?(?:创建|建吧|开始吧|create(?: it| the trip)?(?: now)?|go ahead(?: and create it)?|that'?s all)[吧。！!.]*$/i.test(message)) {
    messages.value.push({ role: 'user', content: message }); say(t('好的，正在创建旅行…', 'Creating your trip…')); void create(); return
  }
  if (draft.place && /(?:先|想先)(?:选|挑|看)景点|sights? first|pick (?:the )?sights|choose (?:the )?sights/i.test(message) && step.value !== 'sights') {
    messages.value.push({ role: 'user', content: message }); order.value = 'sights'; sightsDone.value = false; void loadSights(); say(question(step.value)); return
  }
  if (step.value === 'sights') {
    const ids = sightsFromText(message).filter(id => !picked.value.includes(id))
    const done = /^(?:好了|选好了|就这些|done|that'?s (?:it|all)|finished)[。.!！]*$/i.test(message) || /(?:选好了|就这些|done picking)/i.test(message)
    if (ids.length || done) {
      messages.value.push({ role: 'user', content: message })
      const room = MAX_SIGHTS - picked.value.length
      picked.value = [...picked.value, ...ids.slice(0, Math.max(0, room))]; if (ids.length) flash(['sights'])
      const names = ids.slice(0, Math.max(0, room)).map(id => sightName(sightOptions.value.find(p => p.id === id)!)).join(t('、', ', '))
      if (done) { if (names) say(t('已加入', 'Added ') + names + t('。', '.')); finishSights(); return }
      say((locale.value === 'zh-CN' ? `已加入${names}，共 ${picked.value.length} 个，约 ${suggestedDays.value} 天。` : `Added ${names}. ${picked.value.length} picked, about ${suggestedDays.value} ${suggestedDays.value === 1 ? 'day' : 'days'}.`) + ' ' + t('还要加吗？选好了就说「选好了」。', 'Anything else? Say “done” when you are ready.'))
      return
    }
  }
  const history = messages.value.slice(-8).map(entry => ({ role: entry.role, content: entry.content.slice(0, 1200) }))
  messages.value.push({ role: 'user', content: message }); void scrollChat()
  thinking.value = true; controller = new AbortController()
  try {
    const turn = await api<{ reply: string; fields: SetupFields; create?: boolean }>('/setup/turn', { message: message.slice(0, 2000), currentDate: today.value, locale: locale.value, fields: currentFields(), next: step.value === 'sights' ? 'dates' : step.value, history, traveller: await travellerContext() }, { signal: controller.signal, timeoutMs: 30000 })
    const { changed, problem } = await applyFields(turn.fields)
    if (changed.length) flash(changed)
    if (turn.create && !problem && ready.value) { say(t('好的，正在创建旅行…', 'Creating your trip…')); void create(); return }
    if (turn.create && !problem) { say(t('还差', 'I still need ') + missing.value.join(t('、', ', ')) + t('。', '. ') + question(step.value)); return }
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
// A city whose time zone could not be found needs the form to confirm it.
watch(timeZoneMissing, missingZone => { if (missingZone) manual.value = true })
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
    // Sights picked before the dates become must-sees in the new trip.
    form.selected = Object.fromEntries(pickedPlaces.value.map(p => [p.id, 'must' as const]))
    if (place.id === 'custom') { form.timeZone = place.timeZone; form.customDestination = { city: place.city, country: place.country, timeZone: place.timeZone, latitude: place.latitude, longitude: place.longitude } }
    const trip = await saveTrip(form, null, draft.groupId)
    // From onboarding, open the assistant so it keeps guiding the first trip.
    const guided = String(route.query.from || '').startsWith('onboarding')
    await router.push('/travel/' + trip.id + '?tab=places' + (guided ? '&assistant=open&guide=first' : ''))
  } catch (cause) { error.value = cause instanceof Error ? t(cause.message) : t('创建暂未完成，请重试。', 'The trip was not created. Try again.') }
  finally { busy.value = false }
}

/** Opening line: name only what is still missing, and say what was carried over from onboarding. */
function greeting(destinationComing: boolean): string {
  const zh = locale.value === 'zh-CN'
  const carried = [draft.departure && (zh ? '从' + draft.departure.split(',')[0] + '出发' : 'leaving from ' + draft.departure.split(',')[0]),
    known.pace && (zh ? '节奏' + { relaxed: '轻松', balanced: '均衡', active: '充实' }[draft.pace] : { relaxed: 'a relaxed', balanced: 'a balanced', active: 'a full' }[draft.pace] + ' pace'),
    known.budget && t('控制花费', 'an eye on costs')].filter(Boolean) as string[]
  const intro = carried.length ? (zh ? `已按你的引导资料带上：${carried.join('、')}。` : `I have carried over your setup: ${carried.join(', ')}.`) : ''
  if (draft.place || destinationComing) {
    const where = draft.place ? placeName(draft.place) : ''
    const lead = zh ? `你好！我们来建${where ? '去' + where + '的' : '这次'}旅行。` : `Hi! Let's set up your ${where ? where + ' ' : ''}trip.`
    return [lead, intro, destinationComing && !draft.place ? '' : question(step.value)].filter(Boolean).join(' ')
  }
  return [t('你好！我来帮你建好这次旅行，只需要三件事：去哪、什么时候、几个人。', 'Hi! I will set up this trip with you. I only need three things: where, when and how many people.'), intro, question(step.value)].filter(Boolean).join(' ')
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
  // Preferences carried over from onboarding, so the user is not asked again.
  const pace = textParam('pace'); if (pace === 'relaxed' || pace === 'balanced' || pace === 'active') draft.pace = pace
  const currency = textParam('currency'); if (['CHF', 'EUR', 'CNY', 'GBP', 'USD'].includes(currency)) draft.currency = currency as Currency
  const budget = Number(textParam('budget')); if (textParam('budget') && Number.isFinite(budget) && budget > 0) draft.budget = Math.round(budget)
  const needs = textParam('needs'); if (needs) draft.needs = needs.slice(0, 3000)
  if (draft.departure || draft.needs || draft.budget) moreOpen.value = true
  known.pace = Boolean(pace)
  known.interests = /^(Interests: |喜欢：)/.test(draft.needs) || /[;；] ?(Interests: |喜欢：)/.test(draft.needs)
  known.budget = Boolean(draft.budget) || /Keep costs low|Comfort first|尽量省钱|舒适优先/.test(draft.needs)
  if (textParam('order') === 'sights') { order.value = 'sights'; void loadSights() }
  const first = takeWelcomeRequest(route.query.welcome) || String(route.query.q || '').trim()
  say(greeting(Boolean(first)))
  if (first) { void router.replace({ query: { ...route.query, welcome: undefined, q: undefined } }); void send(first) }
  else void nextTick(() => composer.value?.focus())
})
onBeforeUnmount(() => controller?.abort())
</script>

<template>
  <div class="travel-page setup">
    <RouterLink v-if="!startGuide.state.value.firstRun" to="/home" class="back-link"><TravelIcon name="back" :size="15" />{{ t('我的旅行', 'My trips') }}</RouterLink>
    <PageGuide id="trip-setup" :title="t('建一次旅行', 'Set up your trip')" :purpose="t('告诉 Agent 什么时候去、几个人，它会帮你填好右边的旅行卡片。', 'Tell the Agent when you go and how many people. It fills in the trip card on the right.')" :steps="[
      t('在对话里回答，比如「下周六出发，玩 2 天，就我一个」。', 'Answer in the chat, e.g. “Next Saturday, 2 days, just me”.'),
      t('想先挑景点？把「先定」切换到「景点」。', 'Want to choose sights first? Switch “Start with” to Sights.'),
      t('卡片填好后，说「创建」或点下面的按钮。', 'When the card is complete, say “create it” or tap the button.'),
    ]" :agent="t('从你的话里读出日期、人数和偏好，并帮你创建旅行。', 'Reads dates, travellers and preferences from what you say, and creates the trip for you.')" />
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
          <dl v-if="!manual" class="summary">
            <div v-for="row in summaryRows" :key="row.key" :class="{ done: row.value, flash: flashed.includes(row.key) }"><dt>{{ row.label }}</dt><dd>{{ row.value || t('跟助手说一下', 'Tell the assistant') }}</dd></div>
          </dl>
          <template v-else>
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

          </template>
          <div v-if="draft.place" class="order" role="radiogroup" :aria-label="t('先定什么', 'What to choose first')">
            <span>{{ t('先定', 'Start with') }}</span>
            <button type="button" role="radio" :aria-checked="order === 'dates'" :class="{ on: order === 'dates' }" @click="setOrder('dates')">{{ t('日期', 'Dates') }}</button>
            <button type="button" role="radio" :aria-checked="order === 'sights'" :class="{ on: order === 'sights' }" @click="setOrder('sights')">{{ t('景点', 'Sights') }}</button>
          </div>
          <div v-if="draft.place && (order === 'sights' || picked.length)" class="item sights" :class="{ done: sightsDone || (order === 'dates' && picked.length), flash: flashed.includes('sights') }">
            <span class="item-icon"><TravelIcon :name="sightsDone || (order === 'dates' && picked.length) ? 'check' : 'pin'" :size="15" /></span>
            <div class="item-field">{{ t('想去的景点', 'Sights you want') }}<span v-if="suggestedDays" class="days">{{ locale === 'zh-CN' ? `${picked.length} 个 · 约 ${suggestedDays} 天` : `${picked.length} picked · ~${suggestedDays} ${suggestedDays === 1 ? 'day' : 'days'}` }}</span>
              <p v-if="sightsLoading" class="sight-note">{{ t('正在从 Google 地图查找景点…', 'Finding sights on Google Maps…') }}</p>
              <p v-else-if="sightsError" class="sight-note error">{{ sightsError }} <button type="button" class="link" @click="loadSights">{{ t('重试', 'Retry') }}</button></p>
              <p v-else-if="draft.place.id === 'custom' && !draft.place.timeZone" class="sight-note">{{ t('先确认城市，景点会自动出现。', 'Confirm the city first and sights will appear.') }}</p>
              <div v-else class="sight-list">
                <button v-for="p in (sightsDone ? pickedPlaces : sightOptions)" :key="p.id" type="button" class="sight" :class="{ on: picked.includes(p.id) }" :aria-pressed="picked.includes(p.id)" :disabled="sightsDone" @click="toggleSight(p.id)">{{ sightName(p) }}<small v-if="p.durationMinutes">{{ Math.round(p.durationMinutes / 30) / 2 }} h</small></button>
              </div>
              <button v-if="!sightsDone && order === 'sights' && picked.length" type="button" class="btn small" @click="finishSights(true)">{{ t('选好了，定日期', 'Done picking — choose dates') }}</button>
              <button v-else-if="sightsDone" type="button" class="link" @click="sightsDone = false">{{ t('修改景点', 'Change sights') }}</button>
            </div>
          </div>
          <template v-if="manual">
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
          </template>
          <button type="button" class="link manual-toggle" @click="manual = !manual">{{ manual ? t('收起表单', 'Hide the form') : t('自己填写', 'Edit details yourself') }}</button>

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
.send{display:grid;place-items:center;width:44px;height:44px;flex:none;border:0;border-radius:50%;background:var(--tt-accent);color:var(--tt-ink);cursor:pointer}
.draft{padding:0;overflow:hidden;position:sticky;top:90px}
.draft-photo{position:relative;height:150px;background:var(--tt-story)}.draft-photo img{width:100%;height:100%;object-fit:cover;display:block}
.draft-photo::after{content:'';position:absolute;inset:0;background:linear-gradient(transparent 35%,rgb(28 14 8 / .75))}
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
.order{display:flex;align-items:center;gap:6px;padding:12px 0 0;font-size:12px;color:var(--tt-text-secondary)}.order button{border:1px solid var(--tt-border);background:var(--tt-surface);color:var(--tt-ink);border-radius:999px;padding:5px 12px;font:500 12px var(--tt-font-sans);cursor:pointer}.order button.on{background:var(--tt-primary);border-color:var(--tt-primary);color:var(--tt-on-primary)}
.sight-list{display:flex;flex-wrap:wrap;gap:6px;max-height:210px;overflow-y:auto}.sight{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--tt-border);background:var(--tt-surface);color:var(--tt-ink);border-radius:999px;padding:6px 11px;font:500 12px var(--tt-font-sans);cursor:pointer;text-align:left}.sight small{color:var(--tt-text-secondary);font-weight:400}.sight.on{background:var(--tt-primary);border-color:var(--tt-primary);color:var(--tt-on-primary)}.sight.on small{color:inherit;opacity:.8}.sight:disabled{cursor:default}
.sight-note{margin:0;font-weight:400;color:var(--tt-text-secondary)}.link{border:0;background:none;padding:0;color:var(--tt-ink);font:600 12px var(--tt-font-sans);cursor:pointer;text-decoration:underline;align-self:flex-start}
.budget{display:flex;gap:6px}.budget select{width:92px;flex:none}
.flash{animation:flash 1.8s ease-out}
@keyframes flash{0%,30%{background:color-mix(in srgb,var(--tt-accent) 22%,transparent)}100%{background:transparent}}
.summary{margin:0;padding:4px 0}.summary>div{display:grid;grid-template-columns:110px minmax(0,1fr);gap:12px;padding:10px 0;border-bottom:1px solid var(--tt-border);font-size:13px;border-radius:6px}.summary dt{color:var(--tt-text-secondary)}.summary dd{margin:0;overflow-wrap:anywhere;color:var(--tt-text-secondary);font-style:italic}.summary .done dd{color:var(--tt-ink);font-style:normal;font-weight:600}
.manual-toggle{margin-top:10px}
.create{width:100%;margin-top:16px;min-height:48px;font-size:13px}.create-hint{text-align:center;margin:8px 0 0}
@media(max-width:900px){.setup-grid{grid-template-columns:1fr}.draft{position:static}.panel.chat{height:auto;min-height:0}.chat-log{max-height:46vh;min-height:220px}}
@media(max-width:430px){.more-grid,.custom-city{grid-template-columns:1fr}.custom-city{padding-left:0}.bubble{max-width:90%}.date-pair{flex-wrap:wrap}.date-pair input{flex:1 1 130px}}
@media(prefers-reduced-motion:reduce){.flash,.dots i{animation:none}}
</style>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { locale, t } from '@/i18n'
import { useAuthStore } from '@/stores/auth'
import TravelIcon from '@/components/common/TravelIcon.vue'
import SemesterExplorer from '@/semester/SemesterExplorer.vue'
import * as semester from '@/semester/service'
import { loadOnboarding, lookupExchangeBase, onboardingEnabled, onboardingRequest } from '@/onboarding/service'
import { useScopedTask } from '@/team/useScopedTask'
import { exchangeCountryOptions } from '../../../server/shared/exchangeIdeas'
import { onboardingInterests, type OnboardingRecommendation, type OnboardingRecord } from '../../../server/shared/onboarding'
import { amountToMinor, minorToAmount, newSemester, parseSemester, type SemesterProfile, type SemesterRecord } from '../../../server/shared/semester'
import { normalizeSemesterRanks, rankSemesterWishes } from '../../../server/shared/semesterPlaces'
import { clone } from '../../../server/shared/travel'
import '@/travel/travel.css'

const ExchangeIdeas = defineAsyncComponent(() => import('@/onboarding/ExchangeIdeas.vue'))
const auth = useAuthStore()
const router = useRouter()
const task = useScopedTask(() => auth.uid, semester.semesterError)
const { busy, error } = task
const record = ref<SemesterRecord | null>(null)
const setup = ref<OnboardingRecord | null>(null)
const draftId = ref('')
const calendarVersion = ref(0)
const saved = ref(newSemester())
const draft = ref(newSemester())
const estimates = ref<Record<string, string>>({})
const homeSchool = ref('')
const months = ref({ start: '', end: '' })
const exchange = ref(newSemester())
const editing = ref(false)
const loaded = ref(false)
const exchangeMessage = ref('')
const wishMessage = ref('')
const ideasMessage = ref('')
const ideasRevision = ref(0)

const fields = [
  { key: 'home', icon: 'book', zh: '母校', en: 'Home university' },
  { key: 'school', icon: 'users', zh: '交换院校', en: 'Exchange university' },
  { key: 'city', icon: 'pin', zh: '交换城市', en: 'Exchange city' },
  { key: 'dates', icon: 'calendar', zh: '交换时间', en: 'Exchange dates' },
] as const
const display = computed(() => {
  const p = !record.value || record.value.id === setup.value?.semesterId ? setup.value?.profile : undefined
  return {
    home: setup.value?.profile.homeSchool,
    school: saved.value.schoolName,
    city: saved.value.city,
    dates: [saved.value.startDate || p?.startMonth, saved.value.endDate || p?.endMonth]
      .flatMap(date => date ? [locale.value === 'zh-CN' ? date.replaceAll('-', '.') : date] : [])
      .join(' — '),
  }
})
const countries = computed(() => exchangeCountryOptions(locale.value, exchange.value.countryCode))
const semesterLink = computed(() => ({ path: '/semester', query: { brief: record.value?.id } }))
const ideasReady = computed(() => loaded.value && saved.value.city.trim() !== '' && saved.value.countryCode !== '')
const ideaInterests = computed(() => onboardingInterests.filter(item =>
  saved.value.interests.some(interest => [item.id, item.zh, item.en.toLowerCase()].includes(interest.toLowerCase()))
).map(item => item.id))
const selectedIds = computed(() => saved.value.wishes.flatMap(wish => wish.location ? ['google:' + wish.location.placeId] : []))
const selectedNames = computed(() => saved.value.wishes.map(wish => wish.destination))
const wishDirty = computed(() => JSON.stringify(draft.value.wishes) !== JSON.stringify(saved.value.wishes) ||
  draft.value.wishes.some(wish => (estimates.value[wish.id] || '') !== minorToAmount(wish.estimateMinor)))
const savedMonths = computed(() => {
  const p = !record.value || record.value.id === setup.value?.semesterId ? setup.value?.profile : undefined
  return { start: saved.value.startDate ? '' : p?.startMonth ?? '', end: saved.value.endDate ? '' : p?.endMonth ?? '' }
})
const monthsDirty = computed(() => months.value.start !== savedMonths.value.start || months.value.end !== savedMonths.value.end)
const exchangeDirty = computed(() => editing.value && (homeSchool.value !== (setup.value?.profile.homeSchool ?? '') ||
  monthsDirty.value || JSON.stringify(exchange.value) !== JSON.stringify(saved.value)))

function wishFromIdea(place: OnboardingRecommendation) {
  return {
    id: crypto.randomUUID(), destination: place.name, experience: place.description,
    priority: 'want' as const, topRank: null, estimateMinor: null, location: { ...place.place, query: place.name },
  }
}

function seed(state: OnboardingRecord | null) {
  const p = state?.profile
  const base = newSemester(p?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
  if (!p) return base
  return {
    ...base, schoolName: p.hostSchool, city: p.hostCity, countryCode: p.hostCountryCode,
    startDate: p.startDate, endDate: p.endDate, interests: p.interests, currency: p.currency, pace: p.pace,
    transport: p.transport === 'unknown' ? base.transport : p.transport, availabilityNote: p.busyNote,
    calendarCoverage: p.calendarReviewed ? 'reviewed' as const : 'unknown' as const,
    budgetMinor: p.budgetScope === 'semester' ? p.budgetAmountMinor : null, reserveMinor: p.reserveMinor,
    locations: {
      ...(p.cityPlace ? { city: { ...p.cityPlace, query: [p.hostCity, p.hostCountryCode].filter(Boolean).join(', ') } } : {}),
      ...(p.hostPlace ? { school: { ...p.hostPlace, query: [p.hostSchool, p.hostCity, p.hostCountryCode].filter(Boolean).join(', ') } } : {}),
    },
    wishes: normalizeSemesterRanks(p.selectedPlaces.map(wishFromIdea)),
  }
}

function apply(value: SemesterProfile, keepWishes = false) {
  const wishes = keepWishes ? draft.value.wishes : rankSemesterWishes(value.wishes)
  saved.value = { ...value, wishes: rankSemesterWishes(value.wishes) }
  draft.value = { ...clone(saved.value), wishes: clone(wishes) }
  if (!keepWishes) estimates.value = Object.fromEntries(wishes.map(wish => [wish.id, minorToAmount(wish.estimateMinor)]))
}

async function load() {
  await task.run(async signal => {
    const [items, state] = await Promise.all([semester.listSemesters(), onboardingEnabled ? loadOnboarding(signal) : null])
    const target = items.find(item => item.id === state?.semesterId) ?? items[0]
    const brief = target ? await semester.getSemester(target.id) : null
    if (brief && brief.ownerId !== auth.uid) throw Error('SEMESTER_NOT_FOUND')
    return { state, brief, version: brief?.calendarVersion ?? await semester.calendarVersion() }
  }, ({ state, brief, version }) => {
    record.value = brief
    setup.value = state
    calendarVersion.value = version
    apply(brief?.data ?? seed(state))
    loaded.value = true
    editing.value = false
    ideasRevision.value++
  })
}

function reload() {
  if ((wishDirty.value || exchangeDirty.value) && !window.confirm(
    t('重新载入会放弃未保存的修改，是否继续？', 'Reload and discard unsaved edits?')
  )) return
  void load()
}

function editExchange() {
  exchange.value = clone(saved.value)
  homeSchool.value = setup.value?.profile.homeSchool ?? ''
  months.value = { ...savedMonths.value }
  exchangeMessage.value = ''
  error.value = ''
  editing.value = true
}

function save(value: SemesterProfile, kind: 'exchange' | 'wishes' | 'idea') {
  if (busy.value || !loaded.value) return
  exchangeMessage.value = ''
  wishMessage.value = ''
  ideasMessage.value = ''
  const home = kind === 'exchange' ? homeSchool.value.trim() : undefined
  return task.run(async signal => {
    const id = record.value?.id ?? draftId.value
    const version = record.value?.version ?? 0
    const previous = saved.value
    value = parseSemester(value)
    if (kind === 'exchange') {
      const baseChanged = value.city !== previous.city || value.countryCode !== previous.countryCode
      if (baseChanged) {
        delete value.locations?.city
        delete value.locations?.school
        if (onboardingEnabled && value.city && value.countryCode) {
          const place = await lookupExchangeBase(value.city, value.countryCode, signal).catch(() => null)
          signal.throwIfAborted()
          if (place) {
            value.locations = { ...value.locations, city: { ...place.place, query: [value.city, value.countryCode].join(', ') } }
            if (value.timeZone === previous.timeZone && place.timeZone) value.timeZone = place.timeZone
          }
        }
      } else if (value.schoolName !== previous.schoolName) {
        delete value.locations?.school
      }
      if (baseChanged || value.schoolName !== previous.schoolName || value.timeZone !== previous.timeZone ||
        value.startDate !== previous.startDate || value.endDate !== previous.endDate || monthsDirty.value) value.calendarCoverage = 'unknown'
    }
    const submit = record.value?.status === 'ready' && !!(value.schoolName && value.city && value.countryCode &&
      value.startDate && value.endDate && value.budgetMinor !== null && value.wishes.some(wish => wish.priority !== 'skip'))
    const result = onboardingEnabled
      ? await onboardingRequest<{semester: SemesterRecord; onboarding: OnboardingRecord}>('/profile-semester', {
        id, version, data: value, submit, calendarVersion: calendarVersion.value, onboardingVersion: setup.value?.version ?? 0,
        homeSchool: home, months: kind === 'exchange' ? months.value : undefined,
      }, signal)
      : { semester: await semester.saveSemester(id, version, value, submit, calendarVersion.value), onboarding: null }
    if (result.semester.ownerId !== auth.uid) throw Error('SEMESTER_NOT_FOUND')
    return result
  }, result => {
    const wasConfirmed = record.value?.status === 'ready'
    const keepWishes = kind === 'exchange' && wishDirty.value
    record.value = result.semester
    setup.value = result.onboarding
    calendarVersion.value = result.semester.calendarVersion
    apply(result.semester.data, keepWishes)
    const savedAsDraft = wasConfirmed && result.semester.status === 'draft'
    if (kind === 'exchange') {
      editing.value = false
      ideasRevision.value++
      exchangeMessage.value = savedAsDraft
        ? t('交换资料已保存为草稿。补齐后可在交换学期重新确认。', 'Saved as a draft. Complete the details and reconfirm in your exchange semester.')
        : t('交换资料已保存。', 'Exchange details saved.')
    } else if (kind === 'wishes') {
      wishMessage.value = savedAsDraft
        ? t('心愿单已保存，交换学期已转为草稿。', 'Wishlist saved. Your exchange semester is now a draft.')
        : t('心愿单已保存。', 'Wishlist saved.')
    } else {
      ideasMessage.value = t('已加入心愿单。', 'Added to your wishlist.')
    }
  })
}

function saveExchange() {
  const value = clone(exchange.value)
  void save(value, 'exchange')
}

function saveWishes() {
  try {
    const wishes = normalizeSemesterRanks(rankSemesterWishes(draft.value.wishes)).map(wish => {
      const destination = wish.destination.trim()
      if (!destination) throw Error('INVALID_WISH')
      return { ...wish, destination, estimateMinor: amountToMinor(estimates.value[wish.id] || '') }
    })
    void save({ ...clone(saved.value), wishes }, 'wishes')
  } catch (cause) {
    error.value = semester.semesterError(cause)
  }
}

function addIdea(place: OnboardingRecommendation) {
  if (wishDirty.value || busy.value || saved.value.wishes.length >= 50) return
  if (saved.value.wishes.some(wish => wish.location?.placeId === place.place.placeId ||
    wish.destination.trim().toLowerCase() === place.name.trim().toLowerCase())) return
  void save({ ...clone(saved.value), wishes: normalizeSemesterRanks([...saved.value.wishes, wishFromIdea(place)]) }, 'idea')
}

onBeforeRouteLeave(() => !(wishDirty.value || exchangeDirty.value) || window.confirm(
  t('还有未保存的交换资料或心愿单修改，是否离开？', 'Leave with unsaved exchange details or wishlist changes?')
))
watch(() => auth.uid, uid => {
  task.invalidate()
  record.value = null
  setup.value = null
  draftId.value = crypto.randomUUID()
  loaded.value = false
  editing.value = false
  exchangeMessage.value = wishMessage.value = ideasMessage.value = ''
  apply(newSemester())
  if (uid) void load()
}, { immediate: true })
</script>

<template>
  <section class="profile-panel" aria-labelledby="profile-exchange-title">
    <header class="profile-panel-head">
      <h2 id="profile-exchange-title">{{ t('我的交换资料', 'My exchange details') }}</h2>
      <button v-if="!editing" type="button" class="btn small" :disabled="!loaded || busy" @click="editExchange">
        {{ t('编辑', 'Edit') }}
      </button>
    </header>
    <dl v-if="!editing" class="profile-exchange-summary">
      <div v-for="field in fields" :key="field.key">
        <dt><TravelIcon :name="field.icon" :size="18" />{{ t(field.zh, field.en) }}</dt>
        <dd>{{ display[field.key] || '—' }}</dd>
      </div>
    </dl>
    <form v-else class="profile-exchange-form" @submit.prevent="saveExchange">
      <fieldset class="profile-exchange-fields" :disabled="busy">
        <label v-if="onboardingEnabled" class="field">{{ t('母校', 'Home university') }}<input v-model.trim="homeSchool" maxlength="160" /></label>
        <label class="field">{{ t('交换院校', 'Exchange university') }}<input v-model.trim="exchange.schoolName" maxlength="160" /></label>
        <label class="field">{{ t('交换城市', 'Exchange city') }}<input v-model.trim="exchange.city" maxlength="120" /></label>
        <label class="field">{{ t('国家', 'Country') }}
          <select v-model="exchange.countryCode">
            <option value="">{{ t('请选择', 'Choose') }}</option>
            <option v-for="country in countries" :key="country.code" :value="country.code">{{ country.name }}</option>
          </select>
        </label>
        <label class="field">{{ t('交换开始', 'Exchange starts') }}<input v-model="exchange.startDate" type="date" /></label>
        <label class="field">{{ t('交换结束', 'Exchange ends') }}<input v-model="exchange.endDate" type="date" /></label>
        <label v-if="onboardingEnabled && !exchange.startDate" class="field">{{ t('开始月份（日期未定）', 'Start month if date is unknown') }}<input v-model="months.start" type="month" /></label>
        <label v-if="onboardingEnabled && !exchange.endDate" class="field">{{ t('结束月份（日期未定）', 'End month if date is unknown') }}<input v-model="months.end" type="month" /></label>
        <label class="field">{{ t('出发地时区', 'Exchange city time zone') }}<input v-model.trim="exchange.timeZone" maxlength="100" placeholder="Europe/Zurich" required /></label>
      </fieldset>
      <div class="profile-panel-actions">
        <button type="submit" class="btn primary small" :disabled="busy || !exchangeDirty">{{ t('保存交换资料', 'Save exchange details') }}</button>
        <button type="button" class="btn small" :disabled="busy" @click="editing = false">{{ t('取消', 'Cancel') }}</button>
      </div>
    </form>
    <p v-if="!loaded && busy" class="muted" role="status">{{ t('正在读取交换资料…', 'Loading exchange details…') }}</p>
    <div class="profile-exchange-link">
      <RouterLink :to="semesterLink">{{ t('我的交换学期', 'My exchange semester') }} <TravelIcon name="arrow" :size="16" /></RouterLink>
      <p v-if="exchangeMessage" class="profile-success" role="status">{{ exchangeMessage }}</p>
    </div>
  </section>

  <div v-if="error" class="profile-panel profile-error" role="alert">
    <p>{{ error }}</p>
    <button v-if="!loaded || wishDirty || exchangeDirty" class="btn small" type="button"
      @click="reload">{{ t('重新载入', 'Reload') }}</button>
  </div>

  <section class="profile-panel">
    <SemesterExplorer :key="auth.uid + ':' + draftId" v-model="draft" v-model:estimates="estimates"
      :disabled="!loaded || busy" compact />
    <div v-if="wishDirty" class="profile-panel-actions">
      <button type="button" class="btn primary small" :disabled="busy" @click="saveWishes">{{ t('保存心愿单', 'Save wishlist') }}</button>
      <button type="button" class="btn small" :disabled="busy" @click="apply(saved)">{{ t('取消修改', 'Discard edits') }}</button>
    </div>
    <p v-if="wishMessage" class="profile-success" role="status">{{ wishMessage }}</p>
  </section>

  <section v-if="onboardingEnabled" class="profile-panel">
    <template v-if="ideasReady">
      <p v-if="wishDirty" class="muted">{{ t('保存心愿单的修改后，可以继续收藏推荐城市。', 'Save your wishlist edits to add suggested cities.') }}</p>
      <p v-else-if="saved.wishes.length >= 50" class="muted">{{ t('心愿单已满，移除一个城市后可以继续添加。', 'Remove a city from your full wishlist to add another.') }}</p>
      <ExchangeIdeas :key="auth.uid" :semester-id="record?.id" :base-name="saved.city" :revision="ideasRevision"
        :interests="ideaInterests" :selected-ids="selectedIds" :selected-names="selectedNames"
        :selection-disabled="busy || wishDirty || saved.wishes.length >= 50" profile-layout edit-timetable
        @toggle="addIdea" @edit="step => step === 0 ? editExchange() : router.push('/schedule')" />
      <p v-if="ideasMessage" class="profile-success" role="status">{{ ideasMessage }}</p>
    </template>
    <template v-else>
      <header class="profile-panel-head"><h2>{{ t('从交换地出发', 'Ideas from your exchange base') }}</h2></header>
      <p class="muted">{{ t('保存交换城市和国家后，就能查看火车与直飞推荐。', 'Save your exchange city and country to explore train and nonstop flight ideas.') }}</p>
      <button v-if="!editing" type="button" class="btn small" :disabled="!loaded || busy" @click="editExchange">{{ t('填写交换城市', 'Edit exchange city') }}</button>
    </template>
  </section>
</template>

<style scoped>
.profile-panel { min-width: 0; padding: 18px 22px; border: 1px solid var(--tt-border); border-radius: var(--tt-radius-lg); background: var(--tt-surface); }
.profile-panel-head { display: flex; justify-content: space-between; align-items: center; gap: 14px; margin-bottom: 14px; }
.profile-panel-head h2 { margin: 0; font-size: 23px; font-weight: 750; color: var(--tt-ink); }
.profile-exchange-summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px 18px; margin: 0; padding: 16px 0; border-top: 1px solid var(--tt-border); }
.profile-exchange-summary div + div { padding-left: 18px; border-left: 1px solid var(--tt-border); }
.profile-exchange-summary dt, .profile-exchange-link a { display: flex; align-items: center; gap: 8px; }
.profile-exchange-summary dt { font-size: 13px; color: var(--tt-text-secondary); }
.profile-exchange-summary dt svg, .profile-exchange-link a { color: var(--tt-success); }
.profile-exchange-summary dd { margin: 8px 0 0; font-size: 17px; font-weight: 700; overflow-wrap: anywhere; }
.profile-exchange-link { display: flex; flex-wrap: wrap; gap: 12px 22px; align-items: center; padding-top: 12px; border-top: 1px solid var(--tt-border); font-size: 13px; }
.profile-exchange-link a { font-weight: 700; text-decoration: none; }
.profile-exchange-link a:hover { text-decoration: underline; }
.profile-exchange-fields { margin: 0; padding: 0; border: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 16px; }
.profile-exchange-fields input, .profile-exchange-fields select { min-width: 0; width: 100%; }
.profile-panel-actions { margin: 12px 0; display: flex; flex-wrap: wrap; gap: 8px; }
.profile-success { color: var(--tt-success); margin: 0; font-size: 13px; }
.profile-error { color: var(--tt-danger); }
.profile-error p, .profile-panel > .muted { font-size: 13px; }
@media (max-width: 760px) {
  .profile-panel { padding: 15px; }
  .profile-panel-head h2 { font-size: 20px; }
  .profile-exchange-summary, .profile-exchange-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .profile-exchange-summary div:nth-child(odd) { padding-left: 0; border: 0; }
  .profile-exchange-summary dd { font-size: 15px; }
}
</style>

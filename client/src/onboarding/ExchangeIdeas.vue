<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { t, locale } from '@/i18n'
import TravelIcon from '@/components/common/TravelIcon.vue'
import ExchangeIdeaPhoto from './ExchangeIdeaPhoto.vue'
import ExchangeIdeasMap from './ExchangeIdeasMap.vue'
import { onboardingRequest } from './service'
import { citiesPerIdeaBatch, exchangeCountryOptions, flightMinutesByTier, ideaDays, ideaTiers, maxIdeaHistory, type ExchangeIdeasResult, type IdeaPhoto, type IdeaRoute, type IdeaTier, type IdeaWindow } from '../../../server/shared/exchangeIdeas'
import type { OnboardingProfile, OnboardingRecommendation } from '../../../server/shared/onboarding'

const props = defineProps<{
  baseName: string
  interests: OnboardingProfile['interests']
  selectedIds: string[]
  revision: number
  semesterId?: string
  editTimetable?: boolean
  /** Onboarding: the timetable is added after the first trip, so do not send the user there now. */
  timetableLater?: boolean
  profileLayout?: boolean
  selectedNames?: string[]
  selectionDisabled?: boolean
  /** Onboarding phone layout: segmented ranges, swipeable cards with a heart, and one ticket for the chosen city. */
  compact?: boolean
}>()
const emit = defineEmits<{
  toggle: [place: OnboardingRecommendation]
  ideas: [places: OnboardingRecommendation[]]
  edit: [step: number]
}>()
const tier = ref<IdeaTier>('rail')
const destinationCountry = ref('')
const result = shallowRef<ExchangeIdeasResult | null>(null)
const busy = ref(false)
const refreshing = ref(false)
const message = ref('')
type SearchOptions = {date?: string; more?: boolean; retry?: boolean}
const failedSearch = ref<SearchOptions | null>(null)
const cityId = ref('')
const profileDetails = ref(false)
const sightId = ref('')
const mapMode = ref<'route' | 'city'>('route')
const daysByTier = ref({ ...ideaDays })
const durationDays = computed(() => daysByTier.value[tier.value])
const showMoreDates = ref(false)
const zoomedPhoto = ref<IdeaPhoto>()
const dialog = ref<HTMLDialogElement>()
let lastTrigger: HTMLElement | null = null
let controller: AbortController | undefined
let pending: ReturnType<typeof setTimeout> | undefined
const cache = new Map<string, ExchangeIdeasResult>()
const shortLimit = flightMinutesByTier.short_flight[1] / 60
const longLimit = flightMinutesByTier.long_flight[1] / 60
const featuredCountries = ['GB','IS']
const countries = computed(() => exchangeCountryOptions(locale.value, destinationCountry.value)
  .filter(option => !featuredCountries.includes(option.code)))
const tiers = computed(() => props.compact ? {
  rail: { label: t('火车当日往返', 'Same-day train'), detail: '' },
  short_flight: { label: t(`直飞 ≤${shortLimit} 小时`, `Nonstop ≤${shortLimit} h`), detail: '' },
  long_flight: { label: t(`${shortLimit}–${longLimit} 小时航班`, `${shortLimit}–${longLimit} h flight`), detail: '' },
} : {
  rail: { label: t('火车当日往返', 'Same-day train'), detail: t('单程 ≤ 4 小时，往返 ≤ 8 小时', 'Up to 4 hr each way, 8 hr return') },
  short_flight: { label: t(`直飞 ${shortLimit} 小时以内`, `Nonstop · up to ${shortLimit} hr`), detail: t('适合几天的短假', 'For a short break') },
  long_flight: { label: t(`直飞 ${shortLimit}–${longLimit} 小时`, `Nonstop · ${shortLimit}–${longLimit} hr`), detail: t(`超过 ${shortLimit} 小时，适合长假`, `Over ${shortLimit} hr, for a longer break`) },
})
const cities = computed(() => result.value?.ideas || [])
const routePreviews = computed(() => result.value?.routePreviews || [])
const resultCount = computed(() => cities.value.length + routePreviews.value.length)
const active = computed(() => cities.value.find(idea => idea.wish.id === cityId.value) || cities.value[0])
const sight = computed(() => active.value?.sights.find(sight => sight.id === sightId.value) || active.value?.sights[0])
const durationChoices = computed(() => tier.value === 'short_flight' ? [2, 3, 4, 5] : [4, 5, 6, 7, 10])
const currentRoute = computed(() => active.value?.route ?? routePreviews.value[0]?.route)
const dates = computed(() => {
  const windows = result.value?.availability.windows || []
  const route = currentRoute.value
  const months = route?.mode === 'flight' ? route.months : undefined
  return months ? windows.filter(window => months.includes(monthOf(window.from)) && months.includes(monthOf(window.to))) : windows
})
const displayedDates = computed(() => dates.value.slice(0, showMoreDates.value ? 12 : 3))
const hasPublishedRail = computed(() => currentRoute.value?.mode === 'rail' && !currentRoute.value.date)
const calendarMessage = computed(() => {
  const availability = result.value?.availability
  if (!availability) return ''
  if (props.timetableLater && (availability.status === 'review_needed' || availability.status === 'dates_needed')) return t('先按示例日期查看路线；保存第一份行程后，可以再加课表来筛选日期。', 'Routes use an example date. After your first trip is saved, you can add your timetable to find dates that fit.')
  if (availability.status === 'review_needed') return t('确认课表后，这里会显示可考虑的日期。', 'Review your timetable to see dates you could consider.')
  if (availability.status === 'dates_needed') return t('填写交换起止时间后，即可筛选日期。', 'Add your exchange dates to find possible travel windows.')
  if (availability.status === 'outside_coverage') return t('当前课表没有覆盖接下来的日期。', 'Your reviewed timetable does not cover any upcoming dates.')
  if (!availability.windows.length) return t('在已核对的日期内，暂时没有这么长的连续空档。', 'No break of this length was found in your reviewed dates.')
  if (!dates.value.length) return t('课表空档与这条航线已公布的运营月份未重合。', 'Your open dates fall outside the published service months for this route.')
  if (hasPublishedRail.value) return t('以下是课表空档。选择日期可尝试核对当天班次。', 'These windows fit your timetable. Pick one to try checking trains for that date.')
  return tier.value === 'rail'
    ? t('点击日期，重查当天去程和回程。', 'Select a date to check trains in both directions.')
    : t('以下是课表空档。出发和返程班次需要按日期核对。', 'These windows fit your timetable. Check outbound and return flights for your dates.')
})
const railWindowsUnavailable = computed(() => tier.value === 'rail' && dates.value.length > 0 &&
  !displayedDates.value.some(window => canSearchRailDate(window.from)))

function monthOf(date: string) { return Number(date.slice(5, 7)) }
function dateLabel(date: string) {
  return new Intl.DateTimeFormat(locale.value, { month: 'short', day: 'numeric', weekday: 'short', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'))
}
function dateRange(window: IdeaWindow) {
  return window.from === window.to ? dateLabel(window.from) : dateLabel(window.from) + ' – ' + dateLabel(window.to)
}
function clock(instant: string) {
  return new Intl.DateTimeFormat(locale.value, { hour: '2-digit', minute: '2-digit', timeZone: result.value?.base?.timeZone, hourCycle: 'h23' }).format(new Date(instant))
}
function duration(minutes: number) {
  const hours = Math.floor(minutes / 60), remainder = minutes % 60
  return [hours ? t(hours + ' 小时', hours + ' hr') : '', remainder ? t(remainder + ' 分钟', remainder + ' min') : ''].filter(Boolean).join(' ')
}
function country(code: string) {
  return new Intl.DisplayNames([locale.value], { type: 'region' }).of(code) || code
}
function monthLabel(month: number) {
  return new Intl.DateTimeFormat(locale.value, {month: 'short', timeZone: 'UTC'}).format(new Date(Date.UTC(2026, month - 1, 1)))
}
function routeLabel(route: IdeaRoute) {
  return route.mode === 'rail'
    ? t('往返 ' + duration(route.outbound.minutes + route.inbound.minutes), duration(route.outbound.minutes + route.inbound.minutes) + ' return')
    : route.origin.code + ' → ' + route.destination.code + ' · ' + t('约 ', 'Approx. ') + duration(route.minutes)
}
/** One-way time for a card, e.g. "1 hr 53 min by train". */
function cardLabel(route: IdeaRoute) {
  return route.mode === 'rail'
    ? t('火车 ' + duration(route.outbound.minutes), duration(route.outbound.minutes) + ' by train')
    : t('直飞 ' + duration(route.minutes), duration(route.minutes) + ' nonstop')
}
function chooseCity(id: string) {
  cityId.value = id
  sightId.value = cities.value.find(idea => idea.wish.id === id)?.sights[0]?.id || ''
}
function showCityDetails(id: string) {
  profileDetails.value = !profileDetails.value || active.value?.wish.id !== id
  chooseCity(id)
  mapMode.value = 'route'
}
function isSelected(place: OnboardingRecommendation) {
  return props.selectedIds.includes(place.id) || props.selectedNames?.some(name =>
    name.trim().toLowerCase() === place.name.trim().toLowerCase())
}
function chooseSight(id: string) {
  sightId.value = id
  mapMode.value = 'city'
}
function useResult(value: ExchangeIdeasResult, preserve: boolean) {
  result.value = value
  if (!preserve || !value.ideas.some(idea => idea.wish.id === cityId.value)) chooseCity(value.ideas[0]?.wish.id || '')
  emit('ideas', value.ideas.slice(-citiesPerIdeaBatch).map(idea => idea.wish))
}
function key(date?: string) {
  return [props.revision, props.baseName, locale.value, ...props.interests.slice().sort(),
    tier.value, tier.value === 'rail' ? '' : destinationCountry.value, durationDays.value, date].join('|')
}
async function load({date, more, retry}: SearchOptions = {}) {
  clearTimeout(pending)
  controller?.abort()
  message.value = ''
  failedSearch.value = null
  refreshing.value = false
  if (!props.baseName.trim()) {
    result.value = null
    busy.value = false
    return
  }
  const cacheKey = key(date)
  const saved = cache.get(cacheKey)
  if (saved && !more && !retry) {
    useResult(saved, true)
    busy.value = false
    return
  }
  const request = new AbortController()
  controller = request
  busy.value = true
  const previous = result.value
  const appending = Boolean(more && previous && resultCount.value)
  refreshing.value = appending
  const existing = appending && previous ? previous.ideas : []
  const existingReferences = appending && previous ? previous.routePreviews ?? [] : []
  const ids = new Set(existing.map(idea => idea.wish.id))
  const cityKeys = new Set([...existing,...existingReferences].map(idea => idea.cityKey))
  if (!more && !date) { result.value = null; emit('ideas', []) }
  try {
    const value = await onboardingRequest<ExchangeIdeasResult>('/exchange-ideas', {
      tier: tier.value, locale: locale.value, interests: props.interests, date, days: durationDays.value,
      semesterId: props.semesterId, more: Boolean(more),
      destinationCountry: tier.value === 'rail' ? undefined : destinationCountry.value || undefined,
      exclude: [...ids].slice(-maxIdeaHistory),
      excludeCities: [...cityKeys].slice(-maxIdeaHistory),
    }, request.signal)
    request.signal.throwIfAborted()
    if (appending && previous) {
      if (['temporarily_unavailable','no_airport','base_unresolved'].includes(value.status)) throw new Error('Could not load more cities')
      const ideas = value.ideas.filter(idea => !ids.has(idea.wish.id) && !cityKeys.has(idea.cityKey))
      const references = (value.routePreviews ?? []).filter(idea => !cityKeys.has(idea.cityKey))
      if (!ideas.length && !references.length) {
        message.value = t('这次暂未核实到更多符合条件的路线，已有结果已保留。', 'No more routes were verified this time. Your current results are still available.')
        return
      }
      const next = { ...value, ideas: [...existing,...ideas], routePreviews: [...existingReferences,...references] }
      cache.set(cacheKey, next)
      cache.set(key(value.sampleDate), next)
      if (previous?.sampleDate === cache.get(key())?.sampleDate) cache.set(key(), next)
      useResult(next, true)
    } else {
      if (value.status === 'temporarily_unavailable') failedSearch.value = { date, more, retry: true }
      if (value.status === 'ready') cache.set(cacheKey, value)
      useResult(value, true)
    }
  } catch {
    if (!request.signal.aborted) {
      message.value = t('这次查询没完成，可以重试。', 'The search did not finish. Try again.')
      failedSearch.value = { date, more, retry: true }
    }
  } finally {
    if (controller === request) { busy.value = false; refreshing.value = false }
  }
}
function changeTier(id: IdeaTier) {
  if (tier.value === id) return
  tier.value = id
  profileDetails.value = false
  showMoreDates.value = false
  mapMode.value = 'route'
  void load()
}
function changeDays(event: Event) {
  daysByTier.value[tier.value] = Number((event.target as HTMLSelectElement).value)
  void load()
}
function changeCountry(event: Event) {
  destinationCountry.value = (event.target as HTMLSelectElement).value
  profileDetails.value = false
  mapMode.value = 'route'
  void load()
}
function showPhoto(photo: IdeaPhoto, event: MouseEvent) {
  lastTrigger = event.currentTarget as HTMLElement
  zoomedPhoto.value = photo
  dialog.value?.showModal()
}
function closePhoto() {
  zoomedPhoto.value = undefined
  lastTrigger?.focus()
  lastTrigger = null
}
function canSearchRailDate(date: string) {
  const cutoff = new Date()
  cutoff.setUTCDate(cutoff.getUTCDate() + 90)
  return date <= cutoff.toISOString().slice(0, 10)
}
function selectDate(date: string) {
  if (date === result.value?.sampleDate && result.value.status === 'ready' && !hasPublishedRail.value) return
  if (!canSearchRailDate(date)) return
  mapMode.value = 'route'
  void load({ date })
}
watch(() => [props.baseName, props.revision, locale.value], () => {
  cache.clear()
  result.value = null
  cityId.value = ''
  profileDetails.value = false
  emit('ideas', [])
  void load()
}, { immediate: true })
watch(() => props.interests.join(','), () => {
  controller?.abort()
  clearTimeout(pending)
  pending = setTimeout(() => { void load() }, 300)
})
onBeforeUnmount(() => { clearTimeout(pending); controller?.abort() })
</script>

<template>
  <section class="exchange-ideas" :class="{ 'exchange-profile': profileLayout, compact }" aria-labelledby="exchange-ideas-title" :aria-busy="busy">
    <header v-if="!compact" class="exchange-ideas-header">
      <div class="exchange-ideas-title">
        <h2 id="exchange-ideas-title">{{ t('从交换地出发', 'Ideas from your exchange base') }}</h2>
        <span v-if="baseName"><TravelIcon name="pin" :size="16" />{{ result?.base?.name || baseName }}</span>
      </div>
    </header>

    <div class="exchange-tiers" :aria-label="t('出行方式', 'Travel range')" role="group">
      <button v-for="id in ideaTiers" :key="id" :aria-pressed="tier === id" type="button" @click="changeTier(id)">
        <TravelIcon v-if="!compact" :name="id === 'rail' ? 'train' : id === 'short_flight' ? 'plane' : 'globe'" :size="19" />
        <span><strong>{{ tiers[id].label }}</strong><small v-if="tiers[id].detail">{{ tiers[id].detail }}</small></span>
      </button>
    </div>

    <div v-if="tier !== 'rail'" class="exchange-destination-filter">
      <label>{{ t('目的地国家', 'Destination country') }}
        <select :value="destinationCountry" @change="changeCountry">
          <option value="">{{ t('全部国家', 'All countries') }}</option>
          <option v-for="code in featuredCountries" :key="code" :value="code">{{ country(code) }}</option>
          <option v-for="item in countries" :key="item.code" :value="item.code">{{ item.name }}</option>
        </select>
      </label>
      <span v-if="!compact">{{ t('按单程飞行时间分档，机场接驳另计。', 'Ranges use one-way flight time. Airport transfers are separate.') }}</span>
    </div>

    <div v-if="busy && compact && !refreshing" class="exchange-skeletons" role="status">
      <span class="exchange-sr">{{ t('正在核对路线…', 'Checking routes…') }}</span><i /><i /><i />
    </div>
    <div v-else-if="busy" class="exchange-status" role="status">
      <span class="exchange-spinner" />{{ refreshing ? t('正在查找更多路线…', 'Finding more routes…') : tier === 'rail'
        ? t('正在核对火车去程、回程和景点…', 'Checking trains in both directions and finding sights…')
        : t('正在查机场接驳、直飞航线和景点…', 'Checking airport transfers, nonstop routes and sights…') }}
    </div>
    <div v-if="(!baseName || result?.status === 'no_base') && !busy" class="exchange-status">
      {{ t('先保存交换城市、国家和时区。', 'Save your exchange city, country and time zone first.') }}
      <button v-if="!semesterId" type="button" class="exchange-link" @click="emit('edit', 0)">{{ t('填写交换城市', 'Edit exchange city') }}</button>
    </div>
    <div v-else-if="result?.status === 'base_unresolved' && !busy" class="exchange-status" role="status">
      {{ t('暂时找不到交换城市的位置。请核对城市和国家，或重试定位。', 'Your exchange city could not be located. Check the city and country or try again.') }}
      <button type="button" class="exchange-link" @click="load({ retry: true })">{{ t('重试定位', 'Retry location') }}</button>
    </div>
    <div v-else-if="result?.status === 'no_airport' && !busy" class="exchange-status" role="status">
      {{ t('暂未核实到三小时内能用公共交通到达的机场。', 'No airport with a public transport transfer within three hours could be verified.') }}
      <button type="button" class="exchange-link" @click="load({ retry: true })">{{ t('重查接驳', 'Check airport transfers again') }}</button>
      <button type="button" class="exchange-link" @click="changeTier('rail')">{{ t('查看火车路线', 'See train routes') }}</button>
    </div>
    <div v-if="message || result?.status === 'temporarily_unavailable'" class="exchange-status" role="status">
      {{ message || t('旅行资料暂时没加载出来。', 'Travel information is temporarily unavailable.') }}
      <button v-if="failedSearch" type="button" class="exchange-link" :disabled="busy" @click="load(failedSearch)">{{ t('重试', 'Retry') }}</button>
    </div>
    <div v-else-if="result?.status === 'no_routes' && !busy" class="exchange-status" role="status">
      {{ t('这次暂未核实到符合当前范围的路线。', 'No routes in this range could be verified this time.') }}
      <button type="button" class="exchange-link" @click="load({ more: true, date: result.sampleDate })">{{ t('扩大搜索', 'Search more cities') }}</button>
      <button v-if="tier !== 'rail' && destinationCountry" type="button" class="exchange-link"
        @click="changeTier(tier === 'short_flight' ? 'long_flight' : 'short_flight')">{{ t('查看另一档直飞', 'Check the other flight range') }}</button>
    </div>

    <section v-if="result?.base && !compact" class="exchange-dates" :aria-label="t('课表空档', 'Timetable windows')">
      <TravelIcon name="calendar" :size="22" />
      <div class="exchange-dates-copy">
        <strong>{{ t('课表空档', 'Timetable windows') }}</strong>
        <p>{{ calendarMessage }}</p>
        <template v-if="displayedDates.length">
          <div v-if="tier === 'rail' && !railWindowsUnavailable" class="exchange-date-options">
            <button v-for="window in displayedDates" :key="window.from" type="button"
              :disabled="busy || !canSearchRailDate(window.from)" :aria-pressed="window.from === result.sampleDate" @click="selectDate(window.from)">{{ dateRange(window) }}</button>
          </div>
          <div v-else class="exchange-date-options"><span v-for="window in displayedDates" :key="window.from">{{ dateRange(window) }}</span></div>
          <button v-if="dates.length > 3" type="button" class="exchange-link" :aria-expanded="showMoreDates"
            @click="showMoreDates = !showMoreDates">{{ showMoreDates ? t('收起日期', 'Show fewer dates') : t('更多日期', 'More dates') }}</button>
          <p v-if="railWindowsUnavailable">{{ t('这些日期还太远，先参考下面的近期班次。', 'These dates are beyond the train search window. The routes below use a nearer example date.') }}</p>
        </template>
        <button v-if="!timetableLater && result.availability.status !== 'reviewed' && (!semesterId || editTimetable)" type="button" class="exchange-link" @click="emit('edit', 1)">{{ t('查看我的课表', 'Review my timetable') }}</button>
      </div>
      <label v-if="tier !== 'rail'" class="exchange-duration">{{ t('连休天数', 'Days off') }}
        <select :value="durationDays" @change="changeDays">
          <option v-for="days in durationChoices" :key="days" :value="days">{{ days }} {{ t('天', 'days') }}</option>
        </select>
      </label>
    </section>

    <template v-if="active && result?.base">
      <div v-if="profileLayout" class="exchange-profile-cities" :aria-label="t('推荐城市', 'Suggested cities')" role="group">
        <article v-for="idea in cities" :key="idea.wish.id" class="exchange-profile-city">
          <ExchangeIdeaPhoto v-if="idea.photo" :photo="idea.photo" :width="480" />
          <a v-else class="exchange-photo-fallback" :href="idea.wish.sourceUrl" target="_blank" rel="noopener noreferrer">
            <TravelIcon name="map" :size="21" />{{ t('查看城市地图', 'Open city map') }}
          </a>
          <div class="exchange-profile-city-copy">
            <button type="button" class="exchange-profile-city-name"
              :aria-expanded="profileDetails && active.wish.id === idea.wish.id"
              aria-controls="exchange-profile-route-details" @click="showCityDetails(idea.wish.id)">
              {{ idea.wish.name }} <TravelIcon name="chevron" :size="14" />
            </button>
            <p v-if="idea.sights[0]"><TravelIcon name="pin" :size="15" />{{ idea.sights[0].name }}</p>
            <p><TravelIcon :name="idea.route.mode === 'rail' ? 'train' : 'plane'" :size="15" />{{ idea.route.mode === 'rail' ? t('火车往返', 'Return by train') : routeLabel(idea.route) }}</p>
            <button type="button" class="exchange-save" :aria-pressed="Boolean(isSelected(idea.wish))"
              :aria-label="(isSelected(idea.wish) ? t('已加入', 'Added') : t('加入心愿', 'Add to wish list')) + ' · ' + idea.wish.name"
              :disabled="selectionDisabled || isSelected(idea.wish)" @click="emit('toggle', idea.wish)">
              <TravelIcon :name="isSelected(idea.wish) ? 'check' : 'heart'" :size="16" />
              {{ isSelected(idea.wish) ? t('已加入', 'Added') : t('加入心愿', 'Add to wish list') }}
            </button>
          </div>
        </article>
      </div>
      <div v-else :key="cities[0]?.wish.id" class="exchange-cities" :aria-label="t('推荐城市', 'Suggested cities')" role="group">
        <article v-for="idea in cities" :key="idea.wish.id" class="exchange-city-card" :class="{ current: idea.wish.id === active.wish.id }">
          <div class="exchange-city-image">
            <ExchangeIdeaPhoto v-if="idea.photo" :photo="idea.photo" :width="480" eager />
            <div v-else class="exchange-photo-fallback"><TravelIcon name="map" :size="23" /></div>
            <button v-if="compact" type="button" class="exchange-heart" :aria-pressed="selectedIds.includes(idea.wish.id)"
              :aria-label="(selectedIds.includes(idea.wish.id) ? t('从心愿清单移除', 'Remove from wishlist') : t('加入心愿清单', 'Save to wishlist')) + ' · ' + idea.wish.name"
              @click="emit('toggle', idea.wish)"><TravelIcon name="heart" :size="18" /></button>
          </div>
          <button type="button" :aria-pressed="idea.wish.id === active.wish.id" @click="chooseCity(idea.wish.id)">
            <span>{{ country(idea.wish.country) }}<TravelIcon v-if="!compact && selectedIds.includes(idea.wish.id)" name="heart" :size="15" /></span>
            <strong>{{ idea.wish.name }}</strong>
            <small>{{ compact ? cardLabel(idea.route) : routeLabel(idea.route) }}</small>
          </button>
        </article>
      </div>

      <Transition name="exchange-swap" mode="out-in">
      <article v-if="compact" :key="active.wish.id" class="exchange-ticket" :aria-label="active.wish.name">
        <header>
          <h3>{{ active.wish.name }}</h3>
          <button type="button" class="exchange-wish" :aria-pressed="selectedIds.includes(active.wish.id)" @click="emit('toggle', active.wish)">
            <TravelIcon :name="selectedIds.includes(active.wish.id) ? 'check' : 'heart'" :size="15" />
            {{ selectedIds.includes(active.wish.id) ? t('已在心愿清单', 'On your wishlist') : t('加入心愿清单', 'Save to wishlist') }}
          </button>
        </header>
        <dl v-if="active.route.mode === 'rail'">
          <div><dt>{{ t('去程', 'Out') }}</dt><dd><strong>{{ active.route.date ? clock(active.route.outbound.departure) + ' → ' + clock(active.route.outbound.arrival) : duration(active.route.outbound.minutes) }}</strong><small>{{ active.route.outbound.from }} → {{ active.route.outbound.to }}<template v-if="active.route.outbound.lines.length"> · {{ active.route.outbound.lines.join(' / ') }}</template></small></dd></div>
          <div><dt>{{ t('回程', 'Back') }}</dt><dd><strong>{{ active.route.date ? clock(active.route.inbound.departure) + ' → ' + clock(active.route.inbound.arrival) : duration(active.route.inbound.minutes) }}</strong><small>{{ active.route.inbound.from }} → {{ active.route.inbound.to }}<template v-if="active.route.inbound.lines.length"> · {{ active.route.inbound.lines.join(' / ') }}</template></small></dd></div>
        </dl>
        <dl v-else>
          <div><dt>{{ t('航班', 'Flight') }}</dt><dd><strong>{{ active.route.origin.code }} → {{ active.route.destination.code }} · {{ duration(active.route.minutes) }}</strong><small>{{ t('到机场', 'To airport') }} {{ duration(active.route.access.minutes) }} · {{ active.route.access.lines.join(' / ') }}</small></dd></div>
        </dl>
        <p><template v-if="active.route.mode === 'rail' && active.route.visitMinutes !== null">{{ t('当地停留 ' + duration(active.route.visitMinutes), duration(active.route.visitMinutes) + ' in town') }} · </template>{{ active.wish.description }}</p>
        <footer>
          <span v-if="active.route.mode === 'rail' && active.route.date">{{ result.sampleInCalendar ? t('来自课表空档', 'From your timetable') : t('示例日期 ' + dateLabel(active.route.date), 'Sample date ' + dateLabel(active.route.date)) }}</span>
          <a :href="active.route.source.url" target="_blank" rel="noopener noreferrer">{{ active.route.mode === 'rail' && active.route.date ? t('查交通', 'View transit') : active.route.source.label }} ↗</a>
        </footer>
      </article>
      </Transition>
      <div v-if="!compact && (!profileLayout || profileDetails)" :id="profileLayout ? 'exchange-profile-route-details' : undefined">
      <div class="exchange-explore">
        <article class="exchange-city-detail" :aria-label="active.wish.name">
          <header>
            <div><span>{{ country(active.wish.country) }}</span><h3>{{ active.wish.name }}</h3></div>
            <button v-if="!profileLayout" type="button" class="exchange-save" :aria-pressed="selectedIds.includes(active.wish.id)"
              :disabled="Boolean(semesterId && selectedIds.includes(active.wish.id))" @click="emit('toggle', active.wish)">
              <TravelIcon :name="selectedIds.includes(active.wish.id) ? 'check' : 'heart'" :size="17" />
              {{ selectedIds.includes(active.wish.id) ? t('已加入心愿', 'On your wish list') : t('加入心愿', 'Add to wish list') }}
            </button>
          </header>
          <p>{{ active.wish.description }}</p>
          <div v-if="active.route.mode === 'rail'" class="exchange-journey">
            <div class="exchange-journey-head">
              <strong>{{ t('火车往返','By train') }}<template v-if="active.route.date"> · {{ dateLabel(active.route.date) }}</template></strong>
              <span>{{ active.route.date ? result.sampleInCalendar ? t('来自课表空档', 'From your timetable') : t('参考日', 'Sample date') : t('运营方公布用时', 'Published journey time') }}</span>
            </div>
            <dl>
              <div><dt>{{ t('去程', 'Outbound') }}</dt><dd><strong v-if="active.route.date">{{ clock(active.route.outbound.departure) }}–{{ clock(active.route.outbound.arrival) }} · </strong>{{ duration(active.route.outbound.minutes) }}<small>{{ active.route.outbound.from }} → {{ active.route.outbound.to }}<template v-if="active.route.outbound.lines.length"> · {{ active.route.outbound.lines.join(' / ') }}</template></small></dd></div>
              <div><dt>{{ t('回程', 'Return') }}</dt><dd><strong v-if="active.route.date">{{ clock(active.route.inbound.departure) }}–{{ clock(active.route.inbound.arrival) }} · </strong>{{ duration(active.route.inbound.minutes) }}<small>{{ active.route.inbound.from }} → {{ active.route.inbound.to }}<template v-if="active.route.inbound.lines.length"> · {{ active.route.inbound.lines.join(' / ') }}</template></small></dd></div>
            </dl>
            <div class="exchange-journey-links">
              <span v-if="active.route.visitMinutes !== null">{{ t('当地停留', 'Time in town') }} {{ duration(active.route.visitMinutes) }}</span>
              <a :href="active.route.source.url" target="_blank" rel="noopener noreferrer">{{ active.route.date ? t('查交通', 'View transit') : active.route.source.label }} ↗</a>
              <a v-if="active.route.operator" :href="active.route.operator.url" target="_blank" rel="noopener noreferrer">{{ active.route.operator.label }} ↗</a>
            </div>
          </div>
          <div v-else class="exchange-journey">
            <div class="exchange-journey-head"><strong>{{ t('直飞', 'Nonstop') }} · {{ duration(active.route.minutes) }}</strong><span>{{ active.route.origin.code }} → {{ active.route.destination.code }}</span></div>
            <dl><div><dt>{{ t('到机场', 'To airport') }}</dt><dd>{{ active.route.access.encodedPath ? result.base.name : active.route.access.from }} → {{ active.route.origin.code }} · {{ duration(active.route.access.minutes) }}<small>{{ active.route.access.lines.join(' / ') }} · {{ t('公共交通用时参考', 'Typical public transit time') }}</small></dd></div></dl>
            <p v-if="active.route.months?.length" class="exchange-season">{{ t('公布的运营月份', 'Published service months') }} · {{ active.route.months.map(monthLabel).join(' · ') }}</p>
            <div class="exchange-journey-links">
              <a :href="active.route.accessSource.url" target="_blank" rel="noopener noreferrer">{{ t('查机场接驳', 'Check airport transfer') }} ↗</a>
              <a :href="active.route.source.url" target="_blank" rel="noopener noreferrer">{{ active.route.source.label }} ↗</a>
            </div>
          </div>
          <button v-if="active.photo" type="button" class="exchange-link exchange-city-photo-link" @click="showPhoto(active.photo, $event)"><TravelIcon name="image" :size="16" />{{ t('放大城市照片', 'Open city photo') }}</button>
          <a v-else class="exchange-link exchange-city-photo-link" :href="active.wish.sourceUrl" target="_blank" rel="noopener noreferrer">{{ t('在地图上查看城市', 'Open city in Maps') }} ↗</a>
        </article>

        <ExchangeIdeasMap :base="result.base" :ideas="cities" :active="active" :sight-id="sight?.id || ''" :mode="mapMode"
          @city="chooseCity" @sight="chooseSight" @mode="mapMode = $event" />
      </div>

      <section v-if="active.sights.length" class="exchange-sights" :aria-label="t('代表景点', 'Highlights')">
        <header><h3>{{ t('到了可以玩什么？', 'What to see and do') }}</h3><a :href="active.wish.sourceUrl" target="_blank" rel="noopener noreferrer">{{ t('在 Google 地图查看城市', 'Open city in Google Maps') }} ↗</a></header>
        <div class="exchange-sight-grid">
          <article v-for="(item, index) in active.sights" :key="item.id" :class="{ current: item.id === sight?.id && mapMode === 'city' }">
            <div v-if="item.photo" class="exchange-sight-image">
              <ExchangeIdeaPhoto :photo="item.photo" :width="480" />
              <button type="button" :aria-label="t('放大照片', 'Open photo') + ' · ' + item.name" @click="showPhoto(item.photo, $event)"><TravelIcon name="image" :size="17" /></button>
            </div>
            <button type="button" :aria-pressed="item.id === sight?.id && mapMode === 'city'" class="exchange-sight-title" @click="chooseSight(item.id)">
              <span>{{ index + 1 }}</span><strong>{{ item.name }}</strong><TravelIcon name="pin" :size="17" />
            </button>
            <p>{{ item.description }}</p>
            <a :href="item.mapsUrl" target="_blank" rel="noopener noreferrer">{{ t('查看景点', 'Open sight') }} ↗</a>
          </article>
        </div>
      </section>
      </div>
    </template>

    <section v-if="routePreviews.length" class="exchange-route-references">
      <h3>{{ t('交通路线参考', 'Transport route references') }}</h3>
      <p>{{ t('城市详情暂未加载。按出行日期核对去程、回程和接驳。', 'City details are unavailable. Check both directions and connections for your dates.') }}</p>
      <ul>
        <li v-for="entry in routePreviews" :key="entry.cityKey">
          <TravelIcon :name="entry.route.mode === 'rail' ? 'train' : 'plane'" :size="18" />
          <div>
            <strong>{{ entry.name }}</strong> <small>{{ country(entry.country) }}</small>
            <p>{{ routeLabel(entry.route) }}</p>
          </div>
          <a v-if="entry.route.mode === 'flight'" :href="entry.route.accessSource.url" target="_blank" rel="noopener noreferrer">{{ t('查机场接驳', 'Check airport transfer') }} ↗</a>
          <a :href="entry.route.source.url" target="_blank" rel="noopener noreferrer">{{ entry.route.source.label }} ↗</a>
        </li>
      </ul>
    </section>
    <div v-if="resultCount" class="exchange-more">
      <span role="status">{{ t(`已找到 ${resultCount} 个目的地`, `${resultCount} destinations found`) }}</span>
      <button v-if="resultCount < maxIdeaHistory" type="button" class="exchange-more-button"
        :disabled="busy" :aria-busy="refreshing" @click="load({ more: true, date: result?.sampleDate })">
        <span>{{ refreshing ? t('加载中…', 'Loading…') : t('查看更多城市', 'See more cities') }}</span>
        <span class="exchange-more-icon" aria-hidden="true">
          <span v-if="refreshing" class="exchange-spinner" />
          <TravelIcon v-else name="down" :size="15" />
        </span>
      </button>
    </div>

    <dialog ref="dialog" class="exchange-photo-dialog" :aria-label="zoomedPhoto?.subject" @close="closePhoto">
      <form method="dialog"><button type="submit" class="btn small" :aria-label="t('关闭照片', 'Close photo')"><TravelIcon name="close" :size="19" /></button></form>
      <ExchangeIdeaPhoto v-if="zoomedPhoto" :photo="zoomedPhoto" :width="1120" eager />
      <p>{{ zoomedPhoto?.subject }}</p>
    </dialog>
  </section>
</template>

<style scoped>
.exchange-destination-filter, .exchange-more { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 16px; font-size: 12px; color: var(--tt-text-secondary); }
.exchange-destination-filter label { display: inline-flex; align-items: center; gap: 8px; font-weight: 650; color: var(--tt-ink); }
.exchange-destination-filter select { max-width: 185px; min-height: 34px; padding: 5px 8px; border: 1px solid var(--tt-border); border-radius: var(--tt-radius-sm); background: var(--tt-surface); color: var(--tt-ink); font: inherit; }
.exchange-more {
  justify-content: space-between;
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--tt-border-light);
}
.exchange-more-button {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-block-size: 44px;
  min-inline-size: 10rem;
  padding: 5px 7px 5px 15px;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-full);
  background: var(--tt-success-bg);
  color: var(--tt-success);
  font: 650 13px/1.4 var(--tt-font-sans);
  cursor: pointer;
  transition: background-color var(--tt-transition-fast), border-color var(--tt-transition-fast);
}
.exchange-more-button:hover:not(:disabled) {
  background: var(--tt-surface-hover);
  border-color: var(--tt-success);
}
.exchange-more-button:focus-visible {
  outline: 2px solid var(--tt-success);
  outline-offset: 3px;
}
.exchange-more-button:disabled { cursor: default; }
.exchange-more-button[aria-busy=true] { cursor: progress; }
.exchange-more-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--tt-surface);
}
.exchange-more-icon .exchange-spinner { border-color: var(--tt-border-strong); border-top-color: currentColor; }
.exchange-photo-fallback { display: flex; align-items: center; justify-content: center; gap: 6px; background: var(--tt-surface-soft); color: var(--tt-ink); height: 100%; min-height: 80px; text-decoration: none; font-size: 12px; }
.exchange-route-references { padding-top: 12px; font-size: 13px; }
.exchange-route-references h3 { margin: 0; }
.exchange-route-references p { margin: 4px 0 0; color: var(--tt-text-secondary); }
.exchange-route-references ul { margin: 8px 0 0; padding: 0; list-style: none; }
.exchange-route-references li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 0; border-top: 1px solid var(--tt-border); }
.exchange-route-references li div { flex: 1; min-width: 135px; }
.exchange-route-references small, .exchange-route-references a { font-size: 12px; }
.exchange-ideas.exchange-profile {
  --ideas-surface: var(--tt-surface);
  --ideas-green: var(--tt-success);
  --ideas-line: var(--tt-border);
  --ideas-muted: var(--tt-text-secondary);
  --ideas-bg: var(--tt-surface);
  padding: 0;
  margin: 0;
  border: 0;
  background: var(--tt-surface);
}
.exchange-profile .exchange-ideas-title h2 { font-size: 23px; font-weight: 750; }
.exchange-profile .exchange-ideas-title span { padding: 4px 10px; border-radius: 999px; background: var(--tt-success-bg); }
.exchange-profile .exchange-tiers button { min-height: 54px; }
.exchange-profile .exchange-tiers button[aria-pressed=true],
.exchange-profile .exchange-tiers button[aria-pressed=true] svg { color: var(--tt-surface); }
.exchange-profile-cities {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin: 12px 0;
}
.exchange-profile-city {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
  min-height: 158px;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-md);
  overflow: hidden;
}
.exchange-profile-city :deep(.idea-photo img) { position: absolute; inset: 0; }
.exchange-profile-city-copy { min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 8px; padding: 12px; }
.exchange-profile-city-name { display: flex; align-items: center; justify-content: space-between; gap: 3px; text-align: left; padding: 0; border: 0; background: transparent; color: var(--tt-ink); font: 750 18px var(--tt-font-sans); cursor: pointer; overflow-wrap: anywhere; }
.exchange-profile-city-copy p { margin: 0; display: flex; align-items: start; gap: 6px; font-size: 12px; color: var(--tt-text-secondary); }
.exchange-profile-city-copy svg { flex-shrink: 0; }
.exchange-profile-city-copy .exchange-save { min-height: 34px; padding: 5px; margin-top: 2px; background: var(--tt-surface); border-color: var(--tt-success); white-space: normal; }
.exchange-profile-city-copy .exchange-save[aria-pressed=true] { background: var(--tt-success-bg); border-color: transparent; }
@media (max-width: 760px) {
  .exchange-profile .exchange-ideas-title h2 { font-size: 20px; }
  .exchange-profile .exchange-tiers button { min-height: 78px; }
  .exchange-profile-cities { grid-template-columns: minmax(0, 1fr); }
}
.exchange-ideas{--ideas-line:#d7ded6;--ideas-green:#285e55;--ideas-surface:var(--tt-surface);min-width:0;margin:26px 0 24px;color:var(--tt-ink)}
.exchange-ideas-header,.exchange-ideas-title{display:flex;align-items:center;justify-content:space-between;gap:10px 20px;flex-wrap:wrap}
.exchange-ideas-title h2{font-size:clamp(21px,2.6vw,30px);line-height:1.3;margin:0}
.exchange-ideas-title span{display:inline-flex;align-items:center;gap:4px;color:var(--ideas-green);font-size:14px;font-weight:650}
.exchange-tiers{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:15px 0}
.exchange-tiers button{min-width:0;min-height:68px;padding:11px 14px;border:1px solid var(--ideas-line);background:var(--ideas-surface);border-radius:9px;display:flex;align-items:center;text-align:left;gap:11px;font:inherit;color:inherit;cursor:pointer}
.exchange-tiers svg{flex:none;color:var(--ideas-green)}
.exchange-tiers button[aria-pressed=true]{color:#fff;background:var(--ideas-green);border-color:var(--ideas-green)}
.exchange-tiers button[aria-pressed=true] svg{color:#f2dfa9}
.exchange-tiers strong,.exchange-tiers small{display:block;line-height:1.44}
.exchange-tiers strong{font-size:14px}
.exchange-tiers small{font-size:11px;margin-top:3px;opacity:.9}
.exchange-status,.exchange-dates{display:flex;align-items:flex-start;gap:10px;flex-wrap:wrap;padding:14px 16px;border:1px solid var(--ideas-line);border-radius:9px;background:var(--ideas-surface);font-size:13px;margin:10px 0 15px}
.exchange-status{align-items:center;line-height:1.55}
.exchange-link{border:0;background:none;color:var(--ideas-green);cursor:pointer;text-decoration:underline;text-underline-offset:3px;font:inherit;font-weight:650;padding:4px 0}
.exchange-link:disabled{opacity:.6;cursor:default}
.exchange-spinner{width:15px;height:15px;border-radius:50%;border:2px solid #d7ded6;border-top-color:var(--ideas-green);animation:exchange-spin .85s linear infinite}
@keyframes exchange-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.exchange-spinner{animation:none}}
.exchange-dates{background:#eaf0e9;align-items:flex-start;gap:7px 12px}
.exchange-dates>svg{color:var(--ideas-green);flex:none}
.exchange-dates-copy{flex:1;min-width:min(220px,70%)}
.exchange-dates-copy p{margin:4px 0;font-size:12px;line-height:1.5}
.exchange-date-options{display:flex;gap:5px;flex-wrap:wrap;margin-top:7px}
.exchange-date-options button,.exchange-date-options span,.exchange-duration select{background:var(--ideas-surface);min-height:34px;border:1px solid var(--ideas-line);border-radius:6px;color:inherit;font:inherit;font-size:12px;padding:6px 9px}
.exchange-date-options span{display:flex;align-items:center}
.exchange-date-options button{cursor:pointer}
.exchange-date-options button[aria-pressed=true]{color:white;background:var(--ideas-green)}
.exchange-duration{display:flex;align-items:center;gap:6px;font-size:12px;white-space:nowrap}
.exchange-duration select{min-width:67px}
.exchange-cities{display:grid;grid-auto-columns:minmax(175px,1fr);grid-auto-flow:column;overflow-x:auto;gap:12px;scroll-snap-type:x proximity;padding:4px 2px 8px;margin:0 -2px 9px}
.exchange-city-card,.exchange-sight-grid article{min-width:0;border:1px solid var(--ideas-line);border-radius:10px;background:var(--ideas-surface);overflow:hidden}
.exchange-city-card{scroll-snap-align:start}
.exchange-city-card.current,.exchange-sight-grid article.current{border-color:var(--ideas-green);box-shadow:0 0 0 1px var(--ideas-green)}
.exchange-city-image{height:clamp(108px,15vw,166px)}
.exchange-city-card button,.exchange-sight-title{border:0;color:inherit;width:100%;background:transparent;text-align:left;cursor:pointer;font:inherit;padding:10px 13px}
.exchange-city-card button:focus-visible,.exchange-sight-title:focus-visible{outline-offset:-4px}
.exchange-city-card button span{display:flex;align-items:center;gap:5px;color:var(--ideas-green);font-size:11px}
.exchange-city-card button strong,.exchange-city-card button small{display:block;line-height:1.36;overflow-wrap:anywhere}
.exchange-city-card button strong{font-size:20px;margin:3px 0}
.exchange-city-card button small{font-size:11px;color:var(--tt-text-secondary);margin:5px 0 1px}
.exchange-explore{border:1px solid var(--ideas-line);border-radius:12px;overflow:hidden;background:var(--ideas-surface);display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.12fr);align-items:stretch}
.exchange-city-detail{min-width:0;padding:clamp(16px,2.1vw,27px)}
.exchange-city-detail>header,.exchange-sights>header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
.exchange-city-detail>header span{font-size:11px;color:var(--ideas-green)}
.exchange-city-detail h3{margin:2px 0 0;font-size:clamp(24px,3vw,36px);line-height:1.22;overflow-wrap:anywhere}
.exchange-city-detail>p{font-size:14px;line-height:1.65;margin:12px 0 17px}
.exchange-save{min-height:42px;flex-shrink:0;display:flex;gap:6px;align-items:center;justify-content:center;color:var(--ideas-green);font:inherit;font-size:12px;font-weight:650;background:#eaf0e9;border:1px solid var(--ideas-line);border-radius:7px;padding:7px 11px;cursor:pointer}
.exchange-save[aria-pressed=true]{background:var(--ideas-green);color:#fff}
.exchange-journey{border-top:1px solid var(--ideas-line);padding-top:14px;font-size:12px}
.exchange-journey-head,.exchange-journey-links{display:flex;gap:5px 12px;flex-wrap:wrap;align-items:center}
.exchange-journey-head strong{font-size:13px}
.exchange-journey-head span{color:var(--ideas-green)}
.exchange-journey dl{margin:7px 0 11px}
.exchange-journey dl>div{display:grid;grid-template-columns:minmax(50px,auto) minmax(0,1fr);gap:9px;border-bottom:1px solid var(--ideas-line);padding:7px 0;line-height:1.5}
.exchange-journey dd{margin:0}
.exchange-journey small{display:block;color:var(--tt-text-secondary);font-size:11px;overflow-wrap:anywhere}
.exchange-journey-links a,.exchange-sights a{color:var(--ideas-green);font-size:12px;text-underline-offset:3px}
.exchange-season{margin:0 0 8px;color:var(--tt-text-secondary)}
.exchange-city-photo-link{display:inline-flex;align-items:center;gap:5px;margin-top:13px;font-size:12px}
.exchange-sights{margin-top:20px}
.exchange-sights h3{margin:0;font-size:20px}
.exchange-sight-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:12px;margin-top:12px}
.exchange-sight-image{height:clamp(112px,15vw,166px);position:relative}
.exchange-sight-image>button{position:absolute;right:8px;top:8px;border:0;border-radius:7px;color:var(--tt-ink);background:var(--ideas-surface);display:grid;place-items:center;min-height:36px;min-width:36px;cursor:pointer}
.exchange-sight-title{display:flex;align-items:center;gap:8px;padding-bottom:4px}
.exchange-sight-title strong{font-size:14px;flex:1;overflow-wrap:anywhere}
.exchange-sight-title>span{display:grid;place-items:center;border-radius:50%;height:22px;min-width:22px;background:#eaf0e9;color:var(--ideas-green);font-size:12px;font-weight:700}
.exchange-sight-title svg{color:var(--ideas-green);flex:none}
.exchange-sight-grid p{font-size:12px;line-height:1.6;padding:0 13px;margin:4px 0 7px}
.exchange-sight-grid article>a{display:inline-block;margin:0 13px 12px}
.exchange-photo-dialog{width:min(840px,calc(100vw - 28px));max-height:88dvh;border:0;border-radius:12px;padding:0;background:var(--ideas-surface);color:var(--tt-ink);overflow:auto}
.exchange-photo-dialog::backdrop{background:#102033ce}
.exchange-photo-dialog form{position:absolute;z-index:1;right:8px;top:8px}
.exchange-photo-dialog .idea-photo{height:min(72vh,620px)}
.exchange-photo-dialog :deep(img){object-fit:contain;background:#192742}
.exchange-photo-dialog p{margin:0;padding:10px 14px;font-size:14px}
@media(max-width:820px){.exchange-explore{grid-template-columns:1fr}.exchange-city-detail{order:1}.exchange-explore>:deep(.exchange-map){border-bottom:1px solid var(--ideas-line)}}
@media(max-width:580px){.exchange-tiers button{flex-direction:column;align-items:flex-start;padding:9px 8px;gap:6px;min-height:86px}.exchange-tiers strong{font-size:12px}.exchange-tiers small{font-size:10px}.exchange-cities{grid-auto-columns: minmax(145px,62%);gap:8px}.exchange-cities:has(.exchange-city-card:only-child){grid-auto-columns:1fr}.exchange-sight-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.exchange-sight-title{padding-left:7px;padding-right:7px;gap:4px}.exchange-sight-title strong{font-size:12px}.exchange-sight-title svg{width:12px}.exchange-sight-grid p{padding:0 8px}.exchange-sight-grid article>a{margin-left:8px}.exchange-dates{padding:11px}.exchange-dates-copy{min-width:min(205px,70%)}}
/* Compact onboarding layout (OnboardingView step 2) */
.exchange-ideas.compact{margin:4px 0 16px;color:var(--tt-ink)}
.compact .exchange-tiers{gap:4px;padding:4px;margin:8px 0 14px;border-radius:var(--tt-radius-lg);background:var(--tt-surface-soft)}
.compact .exchange-tiers button{min-height:44px;padding:0 6px;justify-content:center;text-align:center;border:0;border-radius:var(--tt-radius-sm);background:none;color:var(--tt-text-secondary);transition:background-color var(--tt-transition-fast),color var(--tt-transition-fast)}
.compact .exchange-tiers button[aria-pressed=true]{background:var(--tt-surface);color:var(--tt-ink);box-shadow:var(--tt-shadow-sm)}
.compact .exchange-tiers strong{font-size:13px;line-height:1.25;white-space:nowrap}
.compact .exchange-status{border-color:var(--tt-border);background:var(--tt-surface);border-radius:var(--tt-radius-lg);font-size:14px}
.compact .exchange-link{color:var(--tt-primary-active)}
.compact .exchange-destination-filter{margin-bottom:12px;font-size:14px}
.compact .exchange-destination-filter label{color:var(--tt-text-secondary)}
.compact .exchange-destination-filter select{min-height:40px;border-color:var(--tt-border);background:var(--tt-surface);color:var(--tt-ink)}
.exchange-skeletons{display:grid;grid-auto-flow:column;grid-auto-columns:150px;gap:12px;overflow:hidden;margin-bottom:12px}
.exchange-skeletons i{height:178px;border-radius:var(--tt-radius-xl);background:linear-gradient(90deg,var(--tt-surface-soft) 0%,var(--tt-surface) 50%,var(--tt-surface-soft) 100%);background-size:200% 100%;animation:exchange-shimmer 1.2s linear infinite}
.exchange-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
@keyframes exchange-shimmer{to{background-position:-200% 0}}
.compact .exchange-cities{grid-auto-columns:150px;gap:12px;margin:0 -20px 14px;padding:3px 20px 6px;scroll-padding-inline:20px;scrollbar-width:none}
.compact .exchange-city-card{border-color:var(--tt-border);border-radius:var(--tt-radius-xl);background:var(--tt-surface);transition:border-color var(--tt-transition-fast),box-shadow var(--tt-transition-fast),transform var(--tt-press-out)}
.compact .exchange-city-card.current{border-color:var(--tt-primary);box-shadow:0 0 0 1px var(--tt-primary)}
.compact .exchange-city-card:active{transform:scale(var(--tt-press-scale));transition:transform var(--tt-press-in)}
.compact .exchange-city-image{position:relative;height:96px}
.compact .exchange-city-card>button{padding:8px 12px 12px}
.compact .exchange-city-card>button span{color:var(--tt-text-muted);font-size:12px}
.compact .exchange-city-card>button strong{font-size:17px;margin:2px 0 0;color:var(--tt-ink)}
.compact .exchange-city-card>button small{font-size:13px;color:var(--tt-info);margin-top:2px;font-variant-numeric:tabular-nums}
.compact .exchange-city-card .exchange-heart{position:absolute;top:8px;right:8px;display:grid;place-items:center;width:36px;height:36px;border:0;border-radius:50%;background:var(--tt-surface);color:var(--tt-ink);box-shadow:var(--tt-shadow-sm);cursor:pointer}
.exchange-heart::before{content:'';position:absolute;inset:-4px}
.compact .exchange-city-card .exchange-heart[aria-pressed=true]{color:var(--tt-primary-active)}
.exchange-heart[aria-pressed=true] :deep(svg){fill:currentColor;animation:exchange-pop .3s var(--tt-press-out) 1}
@keyframes exchange-pop{0%{transform:scale(1)}45%{transform:scale(1.2)}100%{transform:scale(1)}}
.exchange-ticket{padding:16px 18px;border:1px solid var(--tt-border);border-radius:var(--tt-radius-xl);background:var(--tt-surface);box-shadow:var(--tt-shadow-lg)}
.exchange-ticket header{display:flex;align-items:center;justify-content:space-between;gap:10px;padding-bottom:12px;border-bottom:2px dashed var(--tt-border)}
.exchange-ticket h3{margin:0;color:inherit;font-size:21px;line-height:1.25;overflow-wrap:anywhere}
.exchange-wish{flex:none;display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 12px;border:1px solid var(--tt-border);border-radius:var(--tt-radius-full);background:var(--tt-surface);color:var(--tt-ink);font:600 13px var(--tt-font-sans);cursor:pointer}
.exchange-wish[aria-pressed=true]{border-color:transparent;background:var(--tt-success-bg);color:var(--tt-success)}
.exchange-ticket dl{margin:10px 0 6px}
.exchange-ticket dl>div{display:grid;grid-template-columns:44px minmax(0,1fr);gap:8px;align-items:baseline;padding:6px 0}
.exchange-ticket dt{font-size:13px;color:var(--tt-text-muted)}
.exchange-ticket dd{margin:0}
.exchange-ticket dd strong{display:block;font-size:17px;font-variant-numeric:tabular-nums}
.exchange-ticket dd small{display:block;font-size:13px;color:var(--tt-text-secondary);overflow-wrap:anywhere}
.exchange-ticket>p{margin:4px 0 8px;font-size:14px;line-height:1.5;color:var(--tt-text-secondary)}
.exchange-ticket footer{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px 12px;font-size:13px;color:var(--tt-text-muted)}
.exchange-ticket footer a{color:var(--tt-info);text-underline-offset:3px}
.exchange-swap-enter-active,.exchange-swap-leave-active{transition:opacity var(--tt-transition)}
.exchange-swap-enter-from,.exchange-swap-leave-to{opacity:0}
.compact .exchange-more{border-top-color:var(--tt-border);color:var(--tt-text-secondary);font-size:13px}
.compact .exchange-more-button{background:var(--tt-surface);border-color:var(--tt-border);color:var(--tt-ink)}
.compact .exchange-route-references li{border-top-color:var(--tt-border)}
@media(prefers-reduced-motion:reduce){.exchange-skeletons i,.exchange-heart :deep(svg){animation:none!important}.compact .exchange-city-card{transition:none;transform:none!important}.exchange-swap-enter-active,.exchange-swap-leave-active{transition:none}}
</style>

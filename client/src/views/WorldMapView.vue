<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { t, locale } from '@/i18n'
import { useAuthStore } from '@/stores/auth'
import TravelIcon from '@/components/common/TravelIcon.vue'
import { useStartGuide } from '@/onboarding/startGuide'
import SwissMountainExplorer from '@/components/worldmap/SwissMountainExplorer.vue'
import ExchangeMapCanvas, { type ExchangeLine, type ExchangePin } from '@/exchange/ExchangeMapCanvas.vue'
import {
  airportCityZh, countryCode, exchangeBaseExample, flightPath, flightReferences, knowledgePlaces, matchingPlace,
  preferredAirports, releasePoints, sameName, seasonFor, type Circle, type ExchangePlace, type FlightReference,
} from '@/exchange/model'
import { readyDestinations, findDestination } from '@/data/cems-destinations'
import { loadJSON, type TravelPlace } from '@/utils/worldTravel'
import { searchPlace, type NearbyPoi } from '@/utils/places'
import { getSemester, listSemesters, saveSemester, semesterError } from '@/semester/service'
import { routeReleases } from '@/stories/service'
import { normalizeSemesterRanks, rankSemesterWishes } from '../../../server/shared/semesterPlaces'
import type { SemesterRecord, SemesterSummary } from '../../../server/shared/semester'
import type { RouteRelease } from '../../../server/shared/routeStories'
import type { IndexedAirport } from '../../../server/shared/exchangeCatalog'
import { ideaDays, type IdeaTier } from '../../../server/shared/exchangeIdeas'
import { kmBetween, localDate, shiftDate } from '../../../server/shared/travel'
import { referenceAirportTransfers, referenceRailRoutes } from '../../../server/shared/exchangeRailReferences'

const route = useRoute(), router = useRouter(), auth = useAuthStore(), startGuide = useStartGuide()
const map = ref<InstanceType<typeof ExchangeMapCanvas>>()
const layers = ref({ wishes: true, routes: true, season: true })
const circle = ref<Circle | 'all'>('all')
const month = ref(new Date().getMonth() + 1)
/** Layers sheet (Figma 11 · R5): toggles, legend dots and the season month in one place. */
const layersOpen = ref(false)
const monthOrder = Array.from({ length: 12 }, (_, index) => (new Date().getMonth() + index) % 12 + 1)
const monthName = (number: number) => new Intl.DateTimeFormat(locale.value, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, number - 1, 1)))
const searchInput = ref<HTMLInputElement>()
const rows = ref<TravelPlace[]>([])
const releases = ref<RouteRelease[]>([])
const semesters = ref<SemesterSummary[]>([])
const semester = ref<SemesterRecord | null>(null)
const semesterId = ref('')
const dataErrors = ref({ wishes: false, routes: false, season: false })
const busy = ref(false), wishesBusy = ref(false), saving = ref(false)
const error = ref(''), notice = ref('')
const query = ref(''), searchOpen = ref(false), remoteBusy = ref(false), searched = ref(false)
const remote = ref<ExchangePlace[]>([])
const selected = ref<ExchangePlace | null>(null)
const selectedRouteId = ref('')
const airportCode = ref('')
const travelDate = ref('')
const dateOpen = ref(false)
let loadSeq = 0, semesterSeq = 0, searchSeq = 0
let searchController: AbortController | undefined
let routesTimer: ReturnType<typeof setInterval> | undefined

interface MapPreference { airport?: string; dates: Record<string, string>; circles: Record<string, Circle> }
const emptyPreferences = (): MapPreference => ({ dates: {}, circles: {} })
const preferences = ref<MapPreference>(emptyPreferences())
const preferenceKey = computed(() => semester.value && auth.uid
  ? 'cems:exchange-map:' + auth.uid + ':' + semester.value.id : '')
function readPreferences() {
  preferences.value = emptyPreferences()
  if (!preferenceKey.value) return
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey.value) || 'null') as Partial<MapPreference> | null
    if (saved) preferences.value = { ...emptyPreferences(), ...saved }
  } catch { /* Local preferences are optional. */ }
}
function persistPreferences() {
  if (!preferenceKey.value) return
  try { localStorage.setItem(preferenceKey.value, JSON.stringify(preferences.value)) }
  catch { /* Keep the current selection in memory when storage is disabled. */ }
}
watch(preferenceKey, readPreferences, { flush: 'sync' })

const circles = computed(() => [
  { id: 'rail', name: t('一日游', 'Day trips') },
  { id: 'short_flight', name: t('周末游', 'Weekends') },
  { id: 'long_flight', name: t('假期', 'Breaks') },
  { id: 'all', name: t('我的心愿', 'My wishes') + (wishes.value.length ? ' ' + wishes.value.length : '') },
  { id: 'unassigned', name: t('未分圈', 'Unassigned') },
] as const)
const layerOptions = computed(() => [
  { id: 'routes', name: t('同学路线', 'Classmates’ routes') },
  { id: 'wishes', name: t('我想去的地方', 'Places I want to go') },
  { id: 'season', name: t('最佳季节', 'Best season') },
] as const)
const circleName = (value: Circle) => circles.value.find(option => option.id === value)?.name || ''
const placeName = (place: ExchangePlace) => locale.value === 'zh-CN' ? place.zh || place.name : place.name
const airportName = (item: IndexedAirport) => (locale.value === 'zh-CN' && airportCityZh(item)) || item.city
const displayRegions = computed(() => new Intl.DisplayNames([locale.value], { type: 'region' }))
const countryName = (code: string) => code ? displayRegions.value.of(code) || code : ''
const minutesLabel = (minutes: number) => locale.value === 'zh-CN'
  ? [Math.floor(minutes / 60) ? Math.floor(minutes / 60) + ' 小时' : '', minutes % 60 ? minutes % 60 + ' 分' : ''].filter(Boolean).join(' ')
  : [Math.floor(minutes / 60) ? Math.floor(minutes / 60) + 'h' : '', minutes % 60 ? minutes % 60 + 'm' : ''].filter(Boolean).join(' ')

const cities = computed(() => knowledgePlaces(rows.value))
const base = computed<ExchangePlace | null>(() => {
  const data = semester.value?.data
  if (!data?.city) return null
  const known = matchingPlace(data.city, cities.value, data.countryCode)
  const position = data.locations?.city || data.locations?.school || known
  // The city is typed by the student (often in Chinese); show the catalogue's English name where it has one.
  return position ? { ...position, id: 'base', name: known?.name || data.city, zh: known?.zh || data.city, country: data.countryCode } : null
})
const example = computed(() => !busy.value && !wishesBusy.value && !semester.value && !dataErrors.value.wishes)
const mapBase = computed(() => base.value || (example.value ? { ...exchangeBaseExample, id: 'base' } : null))
const airports = computed(() => preferredAirports(mapBase.value))
const airport = computed(() => airports.value.find(item => item.code === airportCode.value)
  || airports.value.find(item => item.code === preferences.value.airport) || airports.value[0] || null)
function setAirport(event: Event) {
  airportCode.value = (event.target as HTMLSelectElement).value
  preferences.value.airport = airportCode.value
  persistPreferences()
}
const flightRows = computed(() => flightReferences(airport.value))
const transportBase = computed(() => mapBase.value ? { ...mapBase.value, timeZone: semester.value?.data.timeZone || 'Europe/Zurich' } : null)
const railRows = computed(() => transportBase.value ? referenceRailRoutes(transportBase.value, mapBase.value!.country) : [])
const transfer = computed(() => transportBase.value && airport.value
  ? referenceAirportTransfers(transportBase.value, mapBase.value!.country).find(item => item.airport.code === airport.value?.code)
  : undefined)
const visibleRail = computed(() => layers.value.wishes && ['all', 'rail'].includes(circle.value) ? railRows.value : [])
const railPlaces = computed<ExchangePlace[]>(() => railRows.value.map(({ city }) => ({ ...city, id: 'rail:' + city.name })))
const railFor = (place: ExchangePlace) => railRows.value.find(({ city }) => place.country === city.country &&
  [place.name, place.zh].some(name => name && [city.name, city.zh].some(alias => alias && sameName(name, alias))))
const activeRail = computed(() => selected.value ? railFor(selected.value) : undefined)
const flightPlaces = computed(() => flightRows.value.map(flight => ({
  ...(matchingPlace(flight.name, cities.value, flight.airport.country) || {
    ...flight.airport, name: flight.name,
  }),
  zh: matchingPlace(flight.name, cities.value, flight.airport.country)?.zh || flight.zh,
  country: flight.airport.country, id: 'flight:' + flight.to,
})))
const visibleFlights = computed(() => {
  if (!layers.value.wishes || circle.value === 'rail' || circle.value === 'unassigned') return []
  const matches = flightRows.value.filter(flight => circle.value === 'all' || flight.tier === circle.value)
  const nordic = matches.filter(flight => ['TOS', 'KEF', 'OSL', 'ARN', 'CPH'].includes(flight.to))
  return nordic.length >= 2 && circle.value === 'all' ? nordic : matches.slice(0, 10)
})
const extent = computed(() => [mapBase.value, airport.value, ...visibleFlights.value.map(flight => flight.airport)].filter(item => item !== null))
const rings = computed(() => !layers.value.wishes ? []
  : circle.value === 'all' ? [180000, 1550000, 2950000]
  : circle.value === 'unassigned' ? []
  : [{ rail: 180000, short_flight: 1550000, long_flight: 2950000 }[circle.value]])
const wishes = computed(() => rankSemesterWishes(semester.value?.data.wishes || []).filter(wish => wish.priority !== 'skip'))
const wishPlaces = computed(() => wishes.value.flatMap(wish => {
  const match = matchingPlace(wish.destination, cities.value)
  const point = wish.location || match
  return point ? [{
    ...point, id: 'wish:' + wish.id, name: wish.destination, zh: match?.zh,
    country: match?.country || countryCode(wish.location?.query.split(',').at(-1)?.trim() || ''),
  }] : []
}))
function flightsFor(place: ExchangePlace) {
  return flightRows.value.filter(flight => (
    place.id === 'flight:' + flight.to
    || place.country === flight.airport.country && (
      sameName(place.name, flight.name) || Boolean(flight.zh && sameName(place.name, flight.zh))
      || flight.airport.country !== 'IS' && kmBetween(place, flight.airport) < 32
    )
  ))
}
function wishCircle(id: string, place?: ExchangePlace): Circle {
  return preferences.value.circles[id] || (place && railFor(place) ? 'rail' : place ? flightsFor(place)[0]?.tier : undefined) || 'unassigned'
}
const wishFor = (place: ExchangePlace) => wishes.value.find(wish => place.id === 'wish:' + wish.id
  || wish.location && place.id === 'google:' + wish.location.placeId
  || [place.name, place.zh].some(name => name && sameName(wish.destination, name)))
const activeWish = computed(() => selected.value ? wishFor(selected.value) : undefined)
const activeFlight = computed(() => selected.value ? flightsFor(selected.value)[0] : undefined)
const activeCircle = computed(() => activeWish.value ? wishCircle(activeWish.value.id, selected.value || undefined) : activeRail.value ? 'rail' : activeFlight.value?.tier)
const distance = computed(() => base.value && selected.value ? Math.round(kmBetween(base.value, selected.value)) : null)

const routePoints = computed(() => new Map(releases.value.map(release => [release.id, releasePoints(release)])))
const activeRoute = computed(() => releases.value.find(release => release.id === selectedRouteId.value))
const relatedRoutes = computed(() => selected.value ? releases.value.filter(release => release.id === activeRoute.value?.id ||
  routePoints.value.get(release.id)?.some(point => selected.value && kmBetween(point, selected.value) < 32)).slice(0, 4) : [])
const activeRoutePoints = computed(() => activeRoute.value ? routePoints.value.get(activeRoute.value.id) || [] : [])
const selectedSeason = computed(() => selected.value ? seasonFor(selected.value, rows.value, month.value) : null)
const seasonPins = computed<ExchangePin[]>(() => {
  if (!layers.value.season) return []
  const result = new Map<string, ExchangePin>()
  const priority = { best: 2, caution: 3, unknown: 1 }
  for (const place of cities.value) {
    const status = seasonFor(place, rows.value, month.value).status
    const key = Math.round(place.latitude / 2.5) + ':' + Math.round(place.longitude / 3.6)
    const previous = result.get(key)
    if (previous && priority[previous.kind as keyof typeof priority] >= priority[status]) continue
    result.set(key, { ...place, kind: status, label: placeName(place) })
  }
  return [...result.values()]
})
const pins = computed<ExchangePin[]>(() => {
  const result = [...seasonPins.value]
  if (layers.value.routes) {
    for (const release of releases.value) {
      const points = routePoints.value.get(release.id) || []
      const shown = release.id === activeRoute.value?.id ? points : points.slice(0, 1)
      result.push(...shown.map(point => ({ ...point, kind: 'route' as const, label: point.name })))
    }
  }
  if (layers.value.wishes) {
    for (const place of wishPlaces.value) {
      if (circle.value === 'all' || wishCircle(place.id.slice(5), place) === circle.value)
        result.push({ ...place, kind: 'wish', label: placeName(place) })
    }
    for (const flight of visibleFlights.value) {
      const place = flightPlaces.value.find(item => item.id === 'flight:' + flight.to)!
      result.push({ ...flight.airport, id: place.id, kind: flight.tier as 'short_flight' | 'long_flight',
        label: placeName(place) + ' · ' + minutesLabel(flight.minutes), caption: ['TOS', 'KEF', 'OSL', 'ARN', 'CPH'].includes(flight.to) ? 'flight' : undefined })
    }
    for (const { city } of visibleRail.value) {
      const place = railPlaces.value.find(item => item.id === 'rail:' + city.name)!
      result.push({ ...place, kind: 'rail', label: placeName(place) })
    }
    if (mapBase.value) result.push({ ...mapBase.value, kind: 'base', label: placeName(mapBase.value), caption: 'base' })
    if (airport.value && visibleFlights.value.length)
      result.push({ ...airport.value, id: 'airport', kind: 'airport', label: airportName(airport.value) + ' · ' + airport.value.code, caption: 'airport' })
  }
  if (selected.value && !result.some(pin => pin.id === selected.value?.id))
    // A wish outside the active circle stays visible as the selection, but not styled as part of that circle.
    result.push({ ...selected.value, label: placeName(selected.value), kind: activeWish.value && layers.value.wishes && circle.value === 'all' ? 'wish' : 'unknown' })
  return result
})
const lines = computed<ExchangeLine[]>(() => {
  const result: ExchangeLine[] = []
  if (layers.value.routes && activeRoutePoints.value.length > 1) result.push({ kind: 'route', points: activeRoutePoints.value })
  if (mapBase.value) for (const { city } of visibleRail.value) result.push({
    kind: 'rail', points: [mapBase.value, city], id: 'rail:' + city.name,
  })
  const origin = airport.value
  if (origin && visibleFlights.value.length) {
    if (mapBase.value) result.push({ kind: 'access', points: [mapBase.value, origin] })
    for (const flight of visibleFlights.value) result.push({
      kind: flight.tier as 'short_flight' | 'long_flight', points: flightPath(origin, flight.airport), id: 'flight:' + flight.to,
    })
  }
  return result
})

const guide = computed(() => {
  const name = selected.value?.name || ''
  const place = selected.value
  return readyDestinations.find(guide => [guide.name, guide.english].some(alias => sameName(alias, name) || Boolean(place?.zh && sameName(alias, place.zh))))
})
function findGuidePlace(id: unknown) {
  const guide = findDestination(id)
  if (guide?.id === 'swiss') return { id: 'guide:swiss', name: guide.english, zh: guide.name, country: 'CH', latitude: 46.8, longitude: 8.23 }
  return guide ? matchingPlace(guide.name, cities.value) || matchingPlace(guide.english, cities.value) : undefined
}

/** ♥ in the search row: save the place in view, otherwise search for one to add. */
function wishButton() {
  if (selected.value && !activeWish.value) { void addWish(); return }
  searchOpen.value = true
  searchInput.value?.focus()
}
function choosePlace(place: ExchangePlace, clearRoute = true) {
  selected.value = place
  if (clearRoute) selectedRouteId.value = ''
  searchOpen.value = false
  travelDate.value = activeWish.value ? preferences.value.dates[activeWish.value.id] || '' : ''
  dateOpen.value = false
  map.value?.focus(place)
}
function selectPin(id: string) {
  if (id === 'airport') return
  if (id === 'base' && mapBase.value) { choosePlace(mapBase.value); return }
  if (id.startsWith('peer:')) {
    const release = releases.value.find(item => id.startsWith('peer:' + item.id + ':'))
    const place = release && routePoints.value.get(release.id)?.find(point => point.id === id)
    if (release && place) { selectedRouteId.value = release.id; choosePlace(place, false) }
    return
  }
  const p = [...wishPlaces.value, ...flightPlaces.value, ...railPlaces.value, ...cities.value].find(place => place.id === id)
  if (p) choosePlace(p)
}
function selectRoute(id: string) {
  const point = routePoints.value.get(id)?.[0]
  selectedRouteId.value = id
  if (point) choosePlace(point, false)
}

const localResults = computed(() => {
  const input = query.value.trim().toLocaleLowerCase()
  if (!input) return wishPlaces.value.slice(0, 10)
  return cities.value.filter(place => [place.name, place.zh, countryName(place.country)].some(name => name?.toLocaleLowerCase().includes(input))).slice(0, 12)
})
const googlePlaces = new Map<string, { poi: NearbyPoi; query: string }>()
watch(query, () => {
  searchSeq++; searchController?.abort(); remote.value = []; searched.value = false; remoteBusy.value = false
})
async function lookup() {
  const text = query.value.trim()
  if (!text) return
  const request = ++searchSeq
  searchController?.abort()
  searchController = new AbortController()
  searched.value = true
  remoteBusy.value = true
  try {
    const result = await searchPlace({ text, limit: 6 }, searchController.signal)
    if (searchSeq !== request) return
    remote.value = result.items.map(poi => {
      const id = 'google:' + poi.placeId
      const country = (poi.address || '').split(',').map(part => countryCode(part.trim())).filter(Boolean).at(-1) || ''
      googlePlaces.set(id, { poi, query: text })
      return { id, name: poi.name, country, latitude: poi.lat, longitude: poi.lon }
    })
  } catch { /* Local search remains usable if Places is unavailable. */ }
  finally { if (request === searchSeq) remoteBusy.value = false }
}

async function loadSemester(id: string) {
  const request = ++semesterSeq
  airportCode.value = ''
  travelDate.value = ''
  wishesBusy.value = Boolean(id)
  if (semester.value?.id !== id) {
    if (selected.value?.id.startsWith('wish:')) selected.value = null
    semester.value = null
  }
  if (!id) return
  try {
    const result = await getSemester(id)
    if (request === semesterSeq) semester.value = result
  } catch { if (request === semesterSeq) dataErrors.value.wishes = true }
  finally { if (request === semesterSeq) wishesBusy.value = false }
}
async function refreshRoutes(uid: string) {
  try {
    const result = await routeReleases()
    if (auth.uid !== uid) return
    releases.value = result
    dataErrors.value.routes = false
    if (selectedRouteId.value && !result.some(item => item.id === selectedRouteId.value)) {
      selectedRouteId.value = ''
      if (selected.value?.id.startsWith('peer:')) selected.value = null
    }
  } catch {
    if (auth.uid !== uid) return
    releases.value = []
    selectedRouteId.value = ''
    if (selected.value?.id.startsWith('peer:')) selected.value = null
    dataErrors.value.routes = true
  }
}
async function load(uid: string) {
  const request = ++loadSeq
  busy.value = true
  error.value = ''
  selected.value = null
  selectedRouteId.value = ''
  releases.value = []
  semester.value = null
  semesterSeq++
  airportCode.value = ''
  dataErrors.value = { wishes: false, routes: false, season: false }
  const [places, own] = await Promise.allSettled([
    loadJSON<TravelPlace[]>('destinations'), uid ? listSemesters() : Promise.resolve([]),
    uid ? refreshRoutes(uid) : Promise.resolve(),
  ])
  if (request !== loadSeq) return
  if (places.status === 'fulfilled') rows.value = places.value
  else dataErrors.value.season = true
  if (own.status === 'fulfilled') {
    semesters.value = own.value
    const today = new Date().toISOString().slice(0, 10)
    const active = own.value.find(item => item.startDate && item.endDate && item.startDate <= today && item.endDate >= today)
    semesterId.value = active?.id || own.value[0]?.id || ''
    await loadSemester(semesterId.value)
  } else dataErrors.value.wishes = true
  if (request !== loadSeq) return
  busy.value = false
  const initial = findGuidePlace(route.query.destination) || wishPlaces.value[0] || (example.value ? findGuidePlace('vienna') : undefined)
  if (initial && !selected.value) choosePlace(initial)
}
watch(() => auth.uid, uid => {
  clearInterval(routesTimer)
  void load(uid)
  if (uid) routesTimer = setInterval(() => void refreshRoutes(uid), 45000)
}, { immediate: true })
watch(() => route.query.destination, id => {
  const place = findGuidePlace(id)
  if (place) choosePlace(place)
})
if (route.query.plan === '1') void router.replace({ path: '/travel/new', query: { destination: findDestination(route.query.destination)?.id } })
onBeforeUnmount(() => { loadSeq++; semesterSeq++; searchController?.abort(); clearInterval(routesTimer) })

async function addWish() {
  const place = selected.value, current = semester.value
  if (!place || activeWish.value || saving.value) return
  if (!current) { void router.push('/semester'); return }
  const oldUid = auth.uid
  const google = googlePlaces.get(place.id)
  const location = google ? {
    source: 'google_places' as const, placeId: google.poi.placeId, name: google.poi.name,
    query: [google.query, place.country].filter(Boolean).join(', '), latitude: place.latitude, longitude: place.longitude,
    resolvedAt: new Date().toISOString(),
  } : undefined
  const ranked = rankSemesterWishes(current.data.wishes)
  const previous = ranked.find(wish => wish.priority === 'skip' && [place.name, place.zh].some(name => name && sameName(name, wish.destination)))
  const updated = previous ? ranked.map(wish => wish.id === previous.id ? { ...wish, priority: 'want' as const } : wish)
    : [...ranked, { id: crypto.randomUUID(), destination: placeName(place).slice(0, 160), experience: '',
      priority: 'want' as const, topRank: null, estimateMinor: null, ...(location ? { location } : {}),
    }]
  const data = { ...current.data, wishes: normalizeSemesterRanks(updated) }
  saving.value = true
  error.value = ''; notice.value = ''
  try {
    const record = await saveSemester(current.id, current.version, data, current.status === 'ready', current.calendarVersion)
    if (auth.uid === oldUid && semester.value?.id === current.id) {
      semester.value = record
      notice.value = t('已保存到你的交换学期心愿单。', 'Saved to your semester wishlist.')
    }
  } catch (cause) { if (auth.uid === oldUid) error.value = semesterError(cause) }
  finally { saving.value = false }
}
function setCircle(event: Event) {
  if (!activeWish.value) return
  preferences.value.circles[activeWish.value.id] = (event.target as HTMLSelectElement).value as Circle
  persistPreferences()
}
function setDate() {
  if (!activeWish.value) return
  if (travelDate.value) preferences.value.dates[activeWish.value.id] = travelDate.value
  else delete preferences.value.dates[activeWish.value.id]
  persistPreferences()
}
const dates = computed(() => {
  const start = travelDate.value
  if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return null
  const day = new Date(start + 'T12:00:00Z')
  if (!Number.isFinite(+day) || day.toISOString().slice(0, 10) !== start) return null
  const tier = activeCircle.value
  return { start, end: shiftDate(start, (tier && tier !== 'unassigned' ? ideaDays[tier] : 1) - 1) }
})
const conflict = computed(() => {
  const range = dates.value
  if (!range || !semester.value) return null
  return semester.value.data.protectedPeriods.find(period => period.startDate <= range.end && period.endDate >= range.start)
})
const today = computed(() => localDate(new Date(), semester.value?.data.timeZone || 'Europe/Zurich'))
function plan() {
  const place = selected.value
  if (!place) return
  void router.push({ path: '/travel/new', query: {
    destination: guide.value?.id, city: placeName(place), country: place.country || undefined,
    start: dates.value?.start, end: dates.value?.end, departure: semester.value?.data.city || undefined,
  } })
}
function airline(flight: FlightReference) { return flight.label + ' · ' + flight.from + ' → ' + flight.to }
</script>

<template>
  <section class="exchange-page">
    <header class="exchange-heading">
      <div>
        <h1>{{ t('交换地图', 'Exchange map') }}</h1>
        <div class="exchange-base">
          <TravelIcon name="pin" :size="16" />
          <span v-if="mapBase"><span class="exchange-base-label">{{ example ? t('示例出发地', 'Example base') : t('交换城市', 'Exchange city') }} </span><b>{{ placeName(mapBase) }}</b></span>
          <RouterLink v-else to="/semester">{{ semester?.data.city || t('设置交换城市', 'Set exchange city') }}</RouterLink>
          <select v-if="semesters.length > 1" v-model="semesterId" :aria-label="t('交换学期','Exchange semester')" :disabled="saving || wishesBusy" @change="loadSemester(semesterId)">
            <option v-for="item in semesters" :key="item.id" :value="item.id">{{ item.title || item.city || item.startDate }}</option>
          </select>
          <label v-if="airport" class="exchange-airport"><span class="exchange-base-label">{{ t('出发机场', 'Departure airport') }}</span>
            <select :value="airport.code" :aria-label="t('出发机场', 'Departure airport')" @change="setAirport">
              <option v-for="item in airports" :key="item.code" :value="item.code">{{ airportName(item) }} {{ item.code }}</option>
            </select>
          </label>
          <span v-if="airport && !flightRows.length" class="exchange-hint">{{ t('该机场暂无直飞航线参考','No published nonstop routes from this airport yet') }}</span>
          <a v-if="transfer" :href="transfer.source.url" target="_blank" rel="noopener"><span class="exchange-base-label">{{ t('机场接驳约','Airport transfer about') + ' ' }}</span>{{ minutesLabel(transfer.access.minutes) }}<span class="exchange-base-short">{{ t(' 到机场',' to the airport') }}</span></a>
        </div>
      </div>
</header>

    <div class="exchange-bar">
      <form class="exchange-search" role="search" @submit.prevent="lookup">
        <TravelIcon name="search" :size="18" />
        <input ref="searchInput" v-model="query" type="search" maxlength="120" :placeholder="t('搜索地点', 'Search places')" :aria-label="t('搜索地点','Search places')" :aria-expanded="searchOpen" @focus="searchOpen = true" @keydown.esc="searchOpen = false" />
      </form>
      <button type="button" class="exchange-round" :disabled="saving" :aria-label="selected && !activeWish ? t('把这里加入心愿','Add this place to my wishes') : t('添加心愿','Add a wish')" :title="selected && !activeWish ? t('把这里加入心愿','Add this place to my wishes') : t('添加心愿','Add a wish')" @click="wishButton"><TravelIcon name="heart" :size="17" /></button>
      <button type="button" class="exchange-round" :aria-pressed="layersOpen" :aria-label="t('图层','Layers')" :title="t('图层','Layers')" @click="layersOpen = !layersOpen"><TravelIcon name="layers" :size="17" /></button>
      <el-popover trigger="click" placement="bottom-end" :width="300" popper-class="exchange-help-popper" @show="startGuide.markTip('map')">
        <template #reference><button type="button" class="exchange-round" :aria-label="t('这张地图怎么用','How this map works')">?</button></template>
        <strong class="exchange-help-title">{{ t('三个圈 + 心愿单，怎么用？', 'How the three circles and your wishlist work') }}</strong>
        <ul class="exchange-help">
          <li>{{ t('三个虚线圈以交换城市为圆心：内圈一日游（火车当天往返），中圈周末游（直飞 3 小时内），外圈学期假期（直飞 3–7 小时）。', 'The dashed circles center on your exchange city: inner for day trips by train, middle for weekends within a 3-hour nonstop flight, outer for semester breaks of 3–7 hours.') }}</li>
          <li>{{ t('点上方的「一日游 / 周末游 / 假期」只看这一圈的目的地和航线。', 'Use Day trips / Weekends / Breaks to show one circle at a time.') }}</li>
          <li>{{ t('点地图上的地点，按 ♥ 加入心愿单，再给它选一个圈和出发日期。', 'Tap a place, press ♥ to add it to your wishlist, then pick its circle and a date.') }}</li>
          <li>{{ t('心愿可以分享给旅行小组，大家据此挑下一次一起去哪。', 'Share wishes with your travel group to pick where to go together next.') }}</li>
          <li>{{ t('圈线为示意，航程只计直飞航段。', 'Circles are approximate; flight times count nonstop segments only.') }}</li>
        </ul>
      </el-popover>
      <div v-if="searchOpen && (localResults.length || remote.length || query.trim())" class="exchange-results">
        <ul v-if="localResults.length || remote.length">
          <li v-for="place in [...localResults, ...remote]" :key="place.id"><button type="button" @click="choosePlace(place)">{{ placeName(place) }} <small>{{ countryName(place.country) }}</small></button></li>
        </ul>
        <p v-else-if="searched && !remoteBusy">{{ t('没有找到地点，试试当地名称。','No places found. Try the local name.') }}</p>
        <div class="exchange-results-actions">
          <button v-if="query.trim()" type="button" class="exchange-text" :disabled="remoteBusy" @click="lookup">{{ remoteBusy ? t('正在搜索…','Searching…') : t('搜索更多地点','Search more places') }}</button>
          <button type="button" class="exchange-text" @click="searchOpen = false">{{ t('关闭','Close') }}</button>
        </div>
      </div>
    </div>
    <div v-if="layers.wishes" class="exchange-circles" role="group" :aria-label="t('筛选心愿圈','Filter circles')">
      <button v-for="item in circles" :key="item.id" type="button" :aria-pressed="circle === item.id" @click="circle = item.id">{{ item.name }}</button>
    </div>
    <p v-if="busy || wishesBusy" class="exchange-notice" role="status">{{ t('正在加载交换地图…','Loading your exchange map…') }}</p>
    <p v-if="Object.values(dataErrors).some(Boolean)" class="exchange-notice" role="status">{{ t('部分图层暂未加载。','Some layers could not load.') }} <button type="button" @click="load(auth.uid)">{{ t('重试','Retry') }}</button></p>
    <p v-if="error || notice" class="exchange-notice" :role="error ? 'alert' : 'status'">{{ error || notice }}</p>

    <div class="exchange-layout">
      <div class="exchange-map-panel">
        <ExchangeMapCanvas ref="map" :pins="pins" :lines="lines" :base="mapBase" :rings="rings" :extent="extent" :selected="selected?.id || ''" @select="selectPin" />
        <div class="exchange-zoom">
          <button type="button" :aria-label="t('放大地图','Zoom in')" @click="map?.zoomBy(1)">+</button>
          <button type="button" :aria-label="t('缩小地图','Zoom out')" @click="map?.zoomBy(-1)">−</button>
          <button type="button" :aria-label="t('查看欧洲全图','Fit Europe')" @click="map?.fit()"><TravelIcon name="compass" :size="18" /></button>
        </div>
        <section v-if="layersOpen" class="exchange-layers" :aria-label="t('图层','Layers')" @keydown.esc="layersOpen = false">
          <button type="button" class="exchange-grabber" :aria-label="t('收起图层','Close layers')" @click="layersOpen = false"></button>
          <h2>{{ t('图层','Layers') }}</h2>
          <div v-for="item in layerOptions" :key="item.id" class="exchange-layer">
            <div class="exchange-layer-row">
              <span :class="['layer-dot', item.id]" aria-hidden="true"></span>
              <span :id="'layer-' + item.id">{{ item.name }}</span>
              <button type="button" role="switch" class="exchange-switch" :aria-checked="layers[item.id]" :aria-labelledby="'layer-' + item.id" @click="layers[item.id] = !layers[item.id]"><span></span></button>
            </div>
            <div v-if="item.id === 'wishes' && layers.wishes && visibleFlights.length" class="layer-key">
              <span><i class="short"></i>{{ t('周末 · 直飞 3 小时以内','Weekends · nonstop up to 3 h') }}</span>
              <span><i class="long"></i>{{ t('假期 · 直飞 3–7 小时','Breaks · nonstop 3–7 h') }}</span>
            </div>
            <div v-if="item.id === 'season' && layers.season" class="layer-key">
              <span><i class="dot best"></i>{{ t('最佳季节','Best season') }}</span>
              <span><i class="dot caution"></i>{{ t('行前核查','Check before travel') }}</span>
              <span><i class="dot unknown"></i>{{ t('暂无建议','No advice') }}</span>
            </div>
          </div>
          <template v-if="layers.season">
            <p class="layer-label">{{ t('季节月份','Season month') }}</p>
            <div class="exchange-months" role="group" :aria-label="t('季节月份','Season month')">
              <button v-for="number in monthOrder" :key="number" type="button" :aria-pressed="month === number" @click="month = number">{{ monthName(number) }}</button>
            </div>
          </template>
        </section>
      </div>

      <aside class="exchange-details" :aria-label="t('地点与路线','Place and routes')">
        <template v-if="selected">
          <figure v-if="guide" class="exchange-photo"><img :src="guide.image" :alt="t(guide.imageAlt)" /><figcaption><a :href="guide.photoUrl" target="_blank" rel="noopener">{{ guide.photoCredit }}</a></figcaption></figure>
          <div class="exchange-details-body">
            <header class="place-title">
              <div><span>{{ countryName(selected.country) }}</span><h2>{{ placeName(selected) }}</h2><RouterLink v-if="guide" :to="'/destinations/' + guide.id">{{ t('查看目的地攻略','Read the destination guide') }}</RouterLink></div>
              <button class="exchange-button wish-icon" type="button" :disabled="Boolean(activeWish) || saving" :aria-label="activeWish ? t('已加入心愿','Saved to wishlist') : t('加入心愿','Add to wishlist')" @click="addWish"><TravelIcon :name="activeWish ? 'check' : 'heart'" :size="19" /></button>
            </header>
            <div v-if="layers.wishes" class="exchange-detail-row">
              <span class="detail-icon wishes"><TravelIcon name="heart" :size="18" /></span>
              <div>
                <h3>{{ t('我的心愿','My wish') }} <small v-if="activeCircle">{{ circleName(activeCircle) }}</small></h3>
                <p v-if="distance !== null">{{ t('直线距离','Straight-line distance') }} · {{ new Intl.NumberFormat(locale).format(distance) }} km</p>
                <label v-if="activeWish" class="exchange-field">{{ t('心愿圈','Wish circle') }}
                  <select :value="activeCircle" :aria-label="t('心愿圈', 'Wish circle')" @change="setCircle"><option v-for="item in circles.filter(option => option.id !== 'all')" :key="item.id" :value="item.id">{{ item.name }}</option></select>
                </label>
                <button v-if="!dateOpen" class="exchange-text" type="button" @click="dateOpen = true"><TravelIcon name="calendar" :size="15" />{{ travelDate || t('选择出发日期','Choose a departure date') }}</button>
                <input v-else v-model="travelDate" type="date" :min="today" :aria-label="t('出发日期','Departure date')" @change="setDate" />
                <p v-if="conflict" class="exchange-conflict" role="status">{{ t('与学期保留时间重叠','Overlaps protected semester time') }} · {{ conflict.label }}</p>
                <template v-if="activeRail">
                  <a class="exchange-text" :href="activeRail.route.source.url" target="_blank" rel="noopener">{{ activeRail.route.source.label }} · {{ t('火车单程约','One-way train about') }} {{ minutesLabel(activeRail.route.outbound.minutes) }}</a>
                  <p>{{ t('请按出发日期核对返程班次。','Check the return schedule for your date.') }}</p>
                </template>
                <template v-if="activeFlight">
                  <a class="exchange-text" :href="activeFlight.url" target="_blank" rel="noopener">{{ airline(activeFlight) }} · {{ minutesLabel(activeFlight.minutes) }}</a>
                  <p v-if="activeFlight.months?.length">{{ t('航线覆盖月份','Published route months') }} · {{ activeFlight.months.join(', ') }}</p>
                  <a v-if="base && airport" class="exchange-text" :href="'https://www.google.com/maps/dir/?api=1&origin=' + encodeURIComponent(semester?.data.city || '') + '&destination=' + encodeURIComponent(airport.code + ' Airport') + '&travelmode=transit'" target="_blank" rel="noopener">{{ t('查看去机场的接驳','Check the airport transfer') }}</a>
                </template>
              </div>
            </div>
            <div v-if="layers.routes" class="exchange-detail-row">
              <span class="detail-icon routes"><TravelIcon name="map" :size="18" /></span>
              <div><h3>{{ t('学长姐路线','Peer routes') }}</h3>
                <template v-if="relatedRoutes.length">
                  <div v-for="release in relatedRoutes" :key="release.id" class="exchange-route-item">
                    <button type="button" class="exchange-text" @click="selectRoute(release.id)">{{ release.data.title }}</button>
                    <p>{{ release.data.author }} · {{ release.data.days }} {{ t('天','days') }} · {{ release.data.month }}</p>
                    <RouterLink v-if="activeRoute?.id === release.id" class="exchange-text" :to="'/route-map/' + release.id">{{ t('查看逐日路线','View the day-by-day route') }} <TravelIcon name="arrow" :size="14" /></RouterLink>
                  </div>
                </template>
                <p v-else>{{ t('附近暂无可查看的分享。','No visible shared routes nearby.') }}</p>
              </div>
            </div>
            <div v-if="layers.season && selectedSeason" class="exchange-detail-row">
              <span class="detail-icon season"><TravelIcon name="sun" :size="18" /></span>
              <div><h3>{{ month }} {{ t('月季节建议','· Seasonal advice') }}
                <small :class="selectedSeason.status">{{ selectedSeason.status === 'best' ? t('最佳赏味期','Best season') : selectedSeason.status === 'caution' ? t('行前核查','Check before travel') : t('暂无建议','No advice') }}</small>
              </h3>
              <p v-if="selectedSeason.best.length">{{ t('推荐月份','Recommended months') }} · {{ selectedSeason.best[0].best }}</p>
              <p v-for="row in selectedSeason.warnings.slice(0, 2)" :key="row.id">{{ row.avoidReason }}</p>
              <div v-for="advice in selectedSeason.advice" :key="advice.id" class="season-advice">
                <p><strong>{{ t(advice.title.zh, advice.title.en) }}</strong> · {{ t(advice.action.zh, advice.action.en) }}</p>
                <a v-for="source in advice.sources" :key="source.url" class="exchange-text" :href="source.url" target="_blank" rel="noopener">{{ source.title }}</a>
              </div></div>
            </div>
            <button type="button" class="exchange-button primary exchange-plan" @click="plan">{{ t('开始规划','Start planning') }} <TravelIcon name="arrow" :size="17" /></button>
          </div>
        </template>
        <div v-else class="exchange-details-body exchange-overview">
          <h2>{{ t('下一站去哪？','Where next?') }}</h2>
          <p v-if="example">{{ t('你正在查看圣加仑和苏黎世机场的示例。','You’re viewing an example from St. Gallen and Zurich Airport.') }} <RouterLink to="/semester">{{ t('设置我的交换学期','Set up my exchange semester') }}</RouterLink></p>
          <template v-if="layers.wishes && wishes.length">
            <h3>{{ t('我的心愿','My wishes') }}</h3>
            <ul class="exchange-list">
              <li v-for="wish in wishes" :key="wish.id">
                <button type="button" @click="wishPlaces.some(place => place.id === 'wish:' + wish.id) ? selectPin('wish:' + wish.id) : (query = wish.destination, searchOpen = true)">{{ wish.destination }}</button>
              </li>
            </ul>
          </template>
          <template v-if="visibleRail.length"><h3>{{ t('一日游火车参考','Day-trip rail references') }}</h3>
            <ul class="exchange-list"><li v-for="place in railPlaces" :key="place.id"><button type="button" @click="choosePlace(place)">{{ placeName(place) }}</button></li></ul>
          </template>
          <template v-if="layers.wishes && visibleFlights.length">
            <h3>{{ t('直飞航线参考','Published nonstop routes') }}</h3>
            <ul class="exchange-list"><li v-for="flight in visibleFlights" :key="flight.to"><button type="button" @click="selectPin('flight:' + flight.to)">{{ placeName(flightPlaces.find(place => place.id === 'flight:' + flight.to)!) }} <small>{{ minutesLabel(flight.minutes) }}</small></button></li></ul>
            <p>{{ t('航线与参考时长以航空公司发布为准。','Check the airline for flight schedules and duration.') }}</p>
          </template>
          <template v-if="layers.routes && releases.length"><h3>{{ t('学长姐路线','Peer routes') }}</h3>
            <ul class="exchange-list"><li v-for="release in releases.slice(0, 5)" :key="release.id"><button type="button" @click="selectRoute(release.id)">{{ release.data.title }}</button></li></ul>
          </template>
          <h3>{{ t('目的地攻略','Destination guides') }}</h3>
          <ul class="exchange-list"><li v-for="item in readyDestinations" :key="item.id"><RouterLink :to="'/destinations/' + item.id">{{ t(item.name) }}</RouterLink></li></ul>
        </div>
      </aside>
    </div>
    <SwissMountainExplorer v-if="guide?.id === 'swiss'" />
  </section>
</template>

<style src="../exchange/exchange-map.css" scoped></style>
<style>
/* The ? popover is teleported to <body>, outside the scoped page styles. */
.exchange-help-popper.el-popover.el-popper{background:var(--tt-surface);border-color:var(--tt-border);color:var(--tt-ink);box-shadow:var(--tt-shadow-lg)}
.exchange-help-popper.el-popper .el-popper__arrow::before{background:var(--tt-surface);border-color:var(--tt-border)}
.exchange-help-popper .exchange-help-title{display:block;margin-bottom:6px;font-size:14px;color:var(--tt-ink)}
.exchange-help-popper .exchange-help{margin:0;padding-left:18px;font-size:13px;line-height:1.55;color:var(--tt-text-secondary)}
.exchange-help-popper .exchange-help li+li{margin-top:6px}
</style>

<template>
  <div class="intrip" :data-view="view" :style="viewportStyle">
    <header class="intrip-top">
      <button type="button" class="back" :aria-label="tr('返回工作台', 'Back to trip planner')" @click="goBack"><TravelIcon name="back" :size="22" /></button>
      <div class="trip-heading">
        <span><i></i>{{ previewMode ? tr('行前预览') : tr('旅行中') }}</span>
        <h1>{{ proposal?.destination || tr('旅行中') }}</h1>
      </div>
      <button type="button" class="location-shortcut" :aria-label="tr('在地图上查看我的位置', 'Show my location on the map')" :disabled="intripStore.locating" @click="locateOnMap">
        <TravelIcon name="compass" :size="19" /><span>{{ intripStore.locating ? tr('定位中…') : tr('定位', 'Locate') }}</span>
      </button>
    </header>

    <div class="intrip-body">
      <section class="intrip-map-panel" :aria-label="tr('旅行中地图')">
        <InTripMap
          :visible="view === 'map' || wideScreen"
          :center="mapCenter"
          :me="fixLatLon"
          :accuracy="intripStore.fix?.accuracy ?? 0"
          :plan-points="planPoints"
          :pois="intripStore.scored"
          :selected-id="selectedId"
          :locating="intripStore.locating"
          :follow="intripStore.follow"
          :pick-mode="pickMode"
          :focus="focusTarget"
          :route="activeRoute?.geometry ?? (mapItem?.id === progress.nextItem?.id ? leg?.geometry : null)"
          :highlight-id="progress.nextItem?.id ?? null"
          @select-stop="showStopOnMap"
          @select-poi="onSelectPoi"
          @recenter="onRecenter"
          @toggle-follow="onToggleFollow"
          @enter-pick="enterPick"
          @cancel-pick="pickMode = false"
          @confirm-pick="onConfirmPick"
        />
        <ManualPickHint v-if="locateFailed && !pickMode && !routeSheetOpen" class="live-location-help" :reason="intripStore.locateError" @start="enterPick" @retry="onRecenter" />
        <div v-if="mapDestination && !routeSheetOpen && !pickMode" class="map-stop">
          <div><span>{{ !selectedPoi && (!focusTarget || mapStopId !== null) && mapItem?.id === progress.nextItem?.id && mapItem ? tr('下一站', 'Next stop') : tr('目的地', 'Destination') }}</span><strong>{{ mapDestination.label }}</strong></div>
          <a class="navigate-button" :href="mapDestination.url" target="_blank" rel="noopener noreferrer"><TravelIcon name="plane" :size="16" />{{ tr('导航', 'Navigate') }}</a>
        </div>
        <RouteSheet
          v-if="routeSheetOpen"
          :target-name="routeTargetName"
          :options="routeOptions"
          :selected-id="selectedOptionId"
          :recommended-id="recommendedOptionId"
          :loading="routeLoading"
          :note="routeNote"
          :navigation-urls="navigationUrls"
          @select="onPickOption"
          @close="closeRouteSheet"
        />
      </section>

      <nav class="live-nav" :aria-label="tr('旅行中功能', 'On-trip views')">
        <button v-for="tab in tabs" :key="tab.id" type="button" :class="[`nav-${tab.id}`, { current: view === tab.id || (wideScreen && view === 'map' && tab.id === 'plan') }]" :aria-pressed="view === tab.id || (wideScreen && view === 'map' && tab.id === 'plan')" @click="changeView(tab.id)">
          <TravelIcon :name="tab.icon" :size="20" />{{ tr(tab.label, tab.en) }}<i v-if="tab.id === 'assistant' && pendingActions.length" class="change-dot"></i>
        </button>
      </nav>

      <div class="live-panel">
        <section v-show="view === 'plan' || (wideScreen && view === 'map')" class="plan-view" :aria-label="tr('当天行程', 'Day itinerary')">
          <InTripWeather v-if="proposal" :date="today" :point="weatherPoint" :locating="loadingPlan || resolvingDestination" :preview="previewMode" />
          <TodayStrip v-if="previewMode" :date="today" :day-index="dayIndex" :items="todayItems" :days="previewDays" summary-only @select-day="selectPreviewDay" />
          <div v-else class="plan-heading">
            <div><p>{{ tr('第', 'Day') }} {{ dayIndex }}{{ locale === 'zh-CN' ? ' 天' : '' }} · {{ dayLabel }}</p><h2>{{ tr('今天的行程', 'Today’s itinerary') }}</h2></div>
            <div class="progress-count"><strong>{{ progress.done }} / {{ progress.total }}</strong><span>{{ tr('站已处理', 'stops handled') }}</span></div>
          </div>
          <progress v-if="!previewMode && progress.total" class="day-progress" :aria-label="tr('今天的进度', 'Today’s progress')" :value="progress.done" :max="progress.total" />
          <p v-if="usingDraft" class="inline-notice">{{ tr('正在参考已保存的 AI 攻略。工作台应用到正式行程后，就可以记录到访和调整安排。', 'You’re viewing a saved AI draft. Apply it in the trip planner to track visits and adjust stops.') }}</p>
          <article v-if="progress.nextItem && !previewMode" class="next-stop">
            <div class="next-stop-label"><TravelIcon name="pin" :size="19" />{{ tr('下一站', 'Next stop') }}</div>
            <h3>{{ progress.nextItem.content }}</h3>
            <p v-if="leg && leg.durationSeconds">{{ tr(leg.modeLabel) }} · {{ formatShortDuration(leg.durationSeconds) }}</p>
            <div class="next-actions">
              <a v-if="stopNavigation(progress.nextItem)" class="navigate-button" :href="stopNavigation(progress.nextItem)" target="_blank" rel="noopener noreferrer"><TravelIcon name="plane" :size="17" />{{ tr('开始导航', 'Start navigation') }}</a>
              <button v-if="stopNavigation(progress.nextItem)" type="button" @click="onChangeLeg(progress.nextItem)">{{ tr('路线选项', 'Route options') }}</button>
              <button v-if="!readOnly" type="button" :disabled="writeBusy" @click="onArrive(progress.nextItem)">{{ tr('已到达') }}</button>
            </div>
          </article>
          <p v-else-if="!loadingPlan && !previewMode" class="inline-notice">{{ progress.total ? tr('今天的站点都处理完了。', 'All of today’s stops have been handled.') : tr('今天还没有安排，可以从附近添加地点，或请助手帮你计划。', 'Today is open. Add a nearby place or ask the assistant to plan a stop.') }}</p>
          <p v-if="loadingPlan" class="inline-notice" role="status">{{ tr('正在加载行程…', 'Loading itinerary…') }}</p>
          <ol v-if="todayItems.length" class="stop-list">
            <li v-for="(item, index) in todayItems" :key="item.id" :class="{ 'is-next': progress.nextItem?.id === item.id, 'is-handled': visitStatus(item) !== 'pending' }">
              <span class="stop-index" aria-hidden="true"><TravelIcon v-if="visitStatus(item) === 'visited'" name="check" :size="16" /><template v-else>{{ index + 1 }}</template></span>
              <div class="stop-copy">
                <a v-if="stopNavigation(item)" :href="stopNavigation(item)" target="_blank" rel="noopener noreferrer">{{ item.content }}</a>
                <strong v-else>{{ item.content }}</strong>
                <small>{{ stopLabel(item) }}</small>
              </div>
              <a v-if="stopNavigation(item)" class="stop-nav" :href="stopNavigation(item)" target="_blank" rel="noopener noreferrer" :aria-label="navigationLabel(item.content)"><TravelIcon name="plane" :size="17" />{{ tr('导航', 'Navigate') }}</a>
              <button v-if="progress.nextItem?.id === item.id && !readOnly" type="button" class="stop-skip" :disabled="writeBusy" :aria-label="tr(`跳过 ${item.content}`, `Skip ${item.content}`)" @click="onSkip(item)">{{ tr('跳过') }}</button>
            </li>
          </ol>
        </section>

        <section v-show="view === 'nearby'" class="nearby-view" :aria-label="tr('附近地点')">
          <div class="panel-heading"><div><h2>{{ tr('附近地点') }}</h2><p>{{ locationStatus }}</p></div><button type="button" :disabled="intripStore.locating" @click="onRecenter">{{ tr('定位', 'Locate') }}</button></div>
          <NearbyDrawer
            :kind="intripStore.prefs.kind"
            :radius="intripStore.prefs.radius"
            :open-now="intripStore.prefs.openNow"
            :pois="intripStore.scored"
            :loading="intripStore.loading"
            :notice="intripStore.notice"
            :added="todayPlaceIds"
            :date="today"
            :adding-id="addingId"
            :detail-id="detailId"
            :detail="detail"
            :read-only="readOnly"
            :busy="writeBusy"
            embedded
            @update:kind="onKind"
            @update:radius="onRadius"
            @update:open-now="onOpenNow"
            @add="onAdd"
            @detail="onToggleDetail"
          />
        </section>

        <section v-show="view === 'assistant'" class="assistant-view" :aria-label="tr('随行助手')">
          <div class="panel-heading assistant-heading">
            <div><h2>{{ tr('随行助手') }}</h2><p>{{ readOnly ? tr('行前预览与草稿可以讨论路线。', 'Discuss routes in a preview or draft.') : tr('根据当前位置和行程进度调整接下来的安排。', 'Adjust what’s next based on your location and progress.') }}</p></div>
            <button v-if="pendingActions.length" type="button" class="review-shortcut" @click="chatBox?.scrollToReview()">{{ tr(`${pendingActions.length} 项待确认`, `${pendingActions.length} to review`) }}</button>
            <TravelIcon v-else name="compass" :size="25" />
          </div>
          <details class="live-sharing">
            <summary>{{ tr('位置设置', 'Location settings') }}</summary>
            <div class="location-settings">
              <span role="status">{{ locationStatus }}</span>
              <button type="button" :disabled="intripStore.locating" @click="onToggleFollow">{{ intripStore.follow ? tr('停止实时定位') : tr('开启实时定位', 'Enable live location') }}</button>
              <LocationDiagnostics v-if="intripStore.locateError" :detail="intripStore.locateDetail" />
              <label><input v-model="shareLocation" type="checkbox" />{{ tr('提问时向助手共享当前定位或手动选点', 'Share current or manually chosen location with the assistant') }}</label>
            </div>
          </details>
          <AskBar ref="chatBox" :review-count="pendingActions.length" :messages="chatMessages" :error="agentError" :loading="agentLoading" :editable="!readOnly" :visible="view === 'assistant'" @ask="onAsk" @stop="stopAgent">
            <section v-if="pendingActions.length" class="live-pending-actions" :aria-label="tr('待确认的行程调整', 'Itinerary changes to review')">
              <h3>{{ tr('确认行程调整', 'Review itinerary changes') }}</h3>
              <article v-for="change in pendingActions" :key="change.key" class="change-card">
                <strong>{{ changeLabel(change) }}</strong>
                <p v-if="change.error" role="alert">{{ change.error }}</p>
                <div>
                  <button type="button" :disabled="writeBusy" @click="dismissChange(change.key)">{{ tr('忽略', 'Dismiss') }}</button>
                  <button type="button" class="save-change" :disabled="readOnly || writeBusy" @click="confirmAgentAction(change)">{{ savingKey === change.key ? tr('保存中…') : tr('确认并保存', 'Confirm & save') }}</button>
                </div>
              </article>
            </section>
          </AskBar>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { t as tr, locale, formatDate } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import InTripMap, { type PlanPointLite } from '@/components/intrip/InTripMap.vue'
import NearbyDrawer from '@/components/intrip/NearbyDrawer.vue'
import ManualPickHint from '@/components/intrip/ManualPickHint.vue'
import TodayStrip from '@/components/intrip/TodayStrip.vue'
import InTripWeather from '@/components/intrip/InTripWeather.vue'
import RouteSheet from '@/components/intrip/RouteSheet.vue'
import AskBar, { type TravelChatMessage } from '@/components/intrip/AskBar.vue'
import LocationDiagnostics from '@/components/intrip/LocationDiagnostics.vue'
import TravelIcon from '@/components/common/TravelIcon.vue'
import { directionsUrl, validCoordinates, type NavigationTarget } from '@/utils/navigation'
import { useToday } from '@/composables/useToday'
import { appNow } from '@/utils/clock'
import { dateOffset, travelDay } from '@/utils/tripTiming'
import { useAgentStore } from '@/stores/agent'
import { useAuthStore } from '@/stores/auth'
import { liveOutlineItems, assistantLocation } from '@/utils/liveTravel'
import { useGroupStore, type TravelItineraryItem } from '@/stores/group'
import { useInTripStore } from '@/stores/intrip'
import { searchGeo } from '@/utils/agentApi'
import { fetchPoiDetail, type PoiDetail, type PoiKind } from '@/utils/places'
import { poiToItem } from '@/utils/poiToItem'
import type { LatLon } from '@/utils/geoLocation'
import type { ScoredPoi } from '@/utils/rankPoi'
import { planTripOptions, type TripOption } from '@/utils/route'
import { runInTripAgent, InTripAgentError, type AgentAction } from '@/utils/intripAgent'
import { approachPatch, dayProgress, formatShortDuration, legPatch, legTo, visitStatus, type TripLeg } from '@/utils/tripProgress'
import { buildLivePlanChange } from '@/utils/intripPlanEdit'
import type { InTripPlanEdit } from '../../../server/shared/intripPlan'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const group = useGroupStore()
const intripStore = useInTripStore()
const proposalId = computed(() => Number(route.params.proposalId))
const proposal = computed(() => group.proposals.find(p => p.id === proposalId.value))
const deviceToday = useToday()
const loadingPlan = ref(true)
const previewMode = computed(() => Boolean(proposal.value && deviceToday.value < proposal.value.start_date))
const previewDay = computed(() => {
  const day = typeof route.query.day === 'string' ? route.query.day : ''
  const p = proposal.value
  return p && /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= p.start_date && day <= p.end_date ? day : p?.start_date ?? ''
})
const today = computed(() => previewMode.value ? previewDay.value : deviceToday.value)
const dayLabel = computed(() => formatDate(`${today.value}T12:00:00`, { weekday: 'short', month: 'short', day: 'numeric' }))
const draftItems = ref<TravelItineraryItem[]>([])
const formalItems = computed(() => group.itinerary.filter(i => i.proposal_id === proposalId.value)
  .sort((a, b) => a.itinerary_date.localeCompare(b.itinerary_date) || a.sort_order - b.sort_order || a.id - b.id))
const usingDraft = computed(() => !formalItems.value.length && Boolean(draftItems.value.length))
const readOnly = computed(() => loadingPlan.value || !proposal.value || previewMode.value || usingDraft.value || deviceToday.value > proposal.value.end_date)
const items = computed(() => usingDraft.value ? draftItems.value : formalItems.value)
const todayItems = computed(() => items.value.filter(i => i.itinerary_date === today.value))
const todayPlaceIds = computed(() => todayItems.value.flatMap(item => typeof item.detail?.placeId === 'string' ? [item.detail.placeId] : []))
const dayIndex = computed(() => proposal.value ? travelDay(proposal.value, today.value) : 0)
const previewDays = computed(() => {
  const p = proposal.value
  if (!p || p.end_date < p.start_date) return []
  const counts = new Map<string, number>()
  for (const item of items.value) counts.set(item.itinerary_date, (counts.get(item.itinerary_date) ?? 0) + 1)
  const days: { date: string; index: number; count: number }[] = []
  for (let d = p.start_date, n = 1; d <= p.end_date && n <= 60; d = dateOffset(d, 1), n++) days.push({ date: d, index: n, count: counts.get(d) ?? 0 })
  return days
})
function selectPreviewDay(day: string) {
  if (previewMode.value && day !== today.value) void router.replace({ query: { ...route.query, day } })
}
function goBack() {
  const gid = proposal.value?.group_id
  void router.replace(gid ? `/group/${gid}/trip/${proposalId.value}` : `/trip/${proposalId.value}`)
}

const tabs = [
  { id: 'plan', icon: 'calendar', label: '行程', en: 'Itinerary' },
  { id: 'map', icon: 'map', label: '地图', en: 'Map' },
  { id: 'nearby', icon: 'search', label: '附近', en: 'Nearby' },
  { id: 'assistant', icon: 'message', label: '助手', en: 'Assistant' },
] as const
const view = ref<(typeof tabs)[number]['id']>('plan')
const desktop = window.matchMedia('(min-width: 761px)')
const wideScreen = ref(desktop.matches)
const viewportStyle = ref<Record<string, string>>({})
function syncVisibleViewport() {
  const viewport = window.visualViewport
  viewportStyle.value = viewport && viewport.scale === 1 && view.value === 'assistant' && !wideScreen.value
    ? { '--live-viewport-height': `${viewport.height}px`, '--live-viewport-top': `${viewport.offsetTop}px` }
    : {}
}
watch([view, wideScreen], syncVisibleViewport, { flush: 'post' })
function onScreenChange(event: MediaQueryListEvent) { wideScreen.value = event.matches }
function changeView(tab: typeof view.value) {
  view.value = tab
  if (tab !== 'map') closeRouteSheet()
}

const progress = computed(() => dayProgress(todayItems.value.filter(item => item.category !== 'note')))
const leg = computed(() => legTo(progress.value.nextItem, progress.value.prevItem))
const nextStop = computed(() => itemCoord(progress.value.nextItem))
const plannedMap = computed(() => {
  const map = new Map<string, { date: string; itemId: number }>()
  for (const item of items.value) {
    const key = item.content.trim().toLowerCase()
    if (key && (!map.has(key) || item.itinerary_date === today.value)) map.set(key, { date: item.itinerary_date, itemId: item.id })
  }
  return map
})
function itemCoord(item: TravelItineraryItem | null): LatLon | null {
  const lat = item?.detail?.lat, lon = item?.detail?.lon
  return validCoordinates(lat, lon) ? { lat: lat as number, lon: lon as number } : null
}
function itemTarget(item: TravelItineraryItem): NavigationTarget | null {
  const coord = itemCoord(item)
  const address = typeof item.detail?.address === 'string' ? item.detail.address.trim() : ''
  if (item.category === 'note' || (item.category === 'transport' && !coord && !address)) return null
  const searchName = typeof item.detail?.search_query === 'string' ? item.detail.search_query.trim() : ''
  const placeId = typeof item.detail?.placeId === 'string' ? item.detail.placeId : undefined
  const name = address || [searchName || item.content.trim(), proposal.value?.destination].filter(Boolean).join(', ')
  return name ? { name: name.slice(0, 400), latitude: coord?.lat, longitude: coord?.lon, placeId } : null
}
const stopLinks = computed(() => new Map(todayItems.value.flatMap(item => {
  const target = itemTarget(item)
  return target ? [[item.id, directionsUrl(target, null)] as const] : []
})))
function stopNavigation(item: TravelItineraryItem) { return stopLinks.value.get(item.id) }
function navigationLabel(name: string) { return tr(`导航到 ${name}`, `Navigate to ${name}`) }
const categoryLabels = {
  attraction: ['景点', 'Sight'], food: ['餐饮', 'Food'], accommodation: ['住宿', 'Stay'],
  transport: ['交通', 'Transport'], note: ['备注', 'Note'],
} as const
function stopLabel(item: TravelItineraryItem) {
  const status = visitStatus(item)
  const category = categoryLabels[item.category]
  const duration = item.detail?.visit_duration
  return [category ? tr(category[0], category[1]) : '', status === 'visited' ? tr('已到达') : status === 'skipped' ? tr('已跳过', 'Skipped') : '',
    status === 'pending' && typeof duration === 'string' ? duration : ''].filter(Boolean).join(' · ')
}

const planPoints = computed<PlanPointLite[]>(() => todayItems.value.flatMap((item, index) => {
  const point = itemCoord(item)
  return point && item.category !== 'note' ? [{ ...point, id: item.id, name: item.content, category: item.category, index: index + 1 }] : []
}))
const geoCenter = ref<(LatLon & { destination: string }) | null>(null)
const resolvingDestination = ref(false)
const weatherPoint = computed(() => {
  const placed = planPoints.value.filter(point => point.lat !== 0 || point.lon !== 0)
  const stop = placed.find(point => point.category !== 'transport') ?? placed[0]
  if (stop) return { latitude: stop.lat, longitude: stop.lon, label: tr(`${stop.name}附近`, `Near ${stop.name}`) }
  const center = geoCenter.value
  return center && center.destination === proposal.value?.destination
    ? { latitude: center.lat, longitude: center.lon, label: center.destination }
    : null
})
watch([() => proposal.value?.destination, () => !loadingPlan.value && !planPoints.value.some(point => point.lat !== 0 || point.lon !== 0)],
  async ([destination, needsCenter], _previous, onCleanup) => {
    let active = true
    onCleanup(() => { active = false })
    resolvingDestination.value = false
    if (!destination || !needsCenter || geoCenter.value?.destination === destination) return
    resolvingDestination.value = true
    try {
      const { items } = await searchGeo(destination, 1)
      const hit = items.find(point => validCoordinates(point.lat, point.lon) && (point.lat !== 0 || point.lon !== 0))
      if (active && hit) geoCenter.value = { lat: hit.lat, lon: hit.lon, destination }
    } catch {
      // A missing fallback coordinate must not turn the default map center into a forecast.
    } finally {
      if (active) resolvingDestination.value = false
    }
  })
const fixLatLon = computed<LatLon | null>(() => intripStore.fix ? { lat: intripStore.fix.lat, lon: intripStore.fix.lon } : null)
const mapCenter = computed<LatLon>(() => fixLatLon.value ?? planPoints.value[0] ?? geoCenter.value ?? { lat: 48.8566, lon: 2.3522 })
const pickMode = ref(false)
const selectedId = ref<string | null>(null)
const mapStopId = ref<number | null>(null)
const mapItem = computed(() => todayItems.value.find(item => item.id === mapStopId.value) ?? progress.value.nextItem)
const selectedPoi = computed(() => intripStore.scored.find(poi => poi.placeId === selectedId.value))
const focusTarget = ref<{ lat: number; lon: number; name?: string; pin?: boolean } | null>(null)
const mapDestination = computed(() => {
  const poi = selectedPoi.value
  if (poi && validCoordinates(poi.lat, poi.lon)) return { label: poi.name, url: directionsUrl({ name: poi.name, latitude: poi.lat, longitude: poi.lon, placeId: poi.placeId }, null) }
  if (focusTarget.value?.name && mapStopId.value == null) {
    const point = focusTarget.value
    return { label: point.name, url: directionsUrl({ name: point.name!, latitude: point.lat, longitude: point.lon }, null) }
  }
  const item = mapItem.value
  const url = item && stopNavigation(item)
  return url ? { label: item.content, url } : null
})
const locateFailed = computed(() => Boolean(intripStore.locateError) && !intripStore.fix)
const locationStatus = computed(() => {
  if (intripStore.locating) return tr('正在获取位置…', 'Finding your location…')
  if (intripStore.locateError) return tr(intripStore.locateError)
  if (!intripStore.fix) return tr('开启定位后查看周边。', 'Enable location to find nearby places.')
  if (intripStore.fix.source === 'manual') return tr('正在使用手动选点。', 'Using the point you chose on the map.')
  return `${intripStore.follow ? tr('实时跟随中', 'Following your location') : tr('位置已获取', 'Location found')} · ${tr(intripStore.accuracyLabel)}`
})
function enterPick() { closeRouteSheet(); pickMode.value = true }
function showStopOnMap(id: number) {
  if (pickMode.value) return
  const item = todayItems.value.find(stop => stop.id === id)
  if (!item) return
  closeRouteSheet()
  mapStopId.value = id
  selectedId.value = null
  activeRoute.value = null
  const point = itemCoord(item)
  focusTarget.value = point ? { ...point, name: item.content, pin: false } : null
}
function onSelectPoi(placeId: string) {
  if (pickMode.value) return
  closeRouteSheet()
  mapStopId.value = null
  focusTarget.value = null
  selectedId.value = placeId
  activeRoute.value = null
}
function onConfirmPick(center: LatLon) {
  intripStore.setManualFix(center)
  pickMode.value = false
}
function locateOnMap() { changeView('map'); void onRecenter() }
async function onRecenter() {
  if (intripStore.locating) return
  await intripStore.locate(true)
}
async function onToggleFollow() {
  if (intripStore.follow) { intripStore.stopFollow(); return }
  await onRecenter()
  if (alive && intripStore.fix && !intripStore.locateError && !intripStore.follow) intripStore.toggleFollow()
}

const addingId = ref<string | null>(null)
const detailId = ref<string | null>(null)
const detail = ref<PoiDetail | null>(null)
async function runSearch(force = false) { await intripStore.search({ planned: plannedMap.value, nextStop: nextStop.value, force }) }
function onKind(kind: PoiKind) { intripStore.setKind(kind); void runSearch(true) }
function onRadius(radius: number) { intripStore.setRadius(radius); void runSearch(true) }
function onOpenNow(value: boolean) { intripStore.setOpenNow(value); void runSearch(true) }
async function onToggleDetail(poi: ScoredPoi) {
  if (detailId.value === poi.placeId) { detailId.value = null; detail.value = null; return }
  detailId.value = poi.placeId
  detail.value = null
  const result = await fetchPoiDetail(poi.placeId)
  if (detailId.value === poi.placeId) detail.value = result
}

const manualWrite = ref(false)
const savingKey = ref<number | null>(null)
const writeBusy = computed(() => manualWrite.value || savingKey.value !== null)
function errorMessage(error: unknown, fallback: string) {
  return error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' ? tr(error.message) : fallback
}
async function onAdd(poi: ScoredPoi) {
  if (readOnly.value || writeBusy.value) return
  const id = proposalId.value, date = today.value, uid = auth.uid
  manualWrite.value = true
  addingId.value = poi.placeId
  try {
    await group.loadProposalContext(id)
    if (!alive || readOnly.value || uid !== auth.uid || date !== today.value) return
    const draft = poiToItem(poi)
    const { fields } = buildLivePlanChange({ type: 'add_to_today', name: draft.content, lat: poi.lat, lon: poi.lon, placeId: poi.placeId }, null, formalItems.value, date, proposal.value!.end_date, '')
    await group.saveLiveItineraryItem(id, null, { ...fields, ...draft })
    ElMessage.success(tf('已加入今天：{0}', [draft.content]))
  } catch (error) {
    ElMessage.error(errorMessage(error, tr('加入失败', 'Could not add this stop')))
  } finally {
    addingId.value = null
    manualWrite.value = false
  }
}
async function markVisit(item: TravelItineraryItem, status: 'visited' | 'skipped') {
  if (readOnly.value || writeBusy.value || item.id <= 0) return
  manualWrite.value = true
  try {
    const change = buildLivePlanChange({ type: 'set_visit_status', itemId: item.id, status }, item, formalItems.value, today.value, proposal.value!.end_date, new Date().toISOString())
    await group.saveLiveItineraryItem(proposalId.value, change.before, change.fields)
  } catch (error) {
    ElMessage.error(errorMessage(error, tr('更新失败', 'Could not update progress')))
  } finally { manualWrite.value = false }
}
function onArrive(item: TravelItineraryItem) { void markVisit(item, 'visited') }
function onSkip(item: TravelItineraryItem) { void markVisit(item, 'skipped') }

const routeSheetOpen = ref(false)
const routeTarget = ref<{ itemId: number | null; label: string; target: NavigationTarget } | null>(null)
const routeTargetName = computed(() => routeTarget.value?.label ?? '')
const routeOptions = ref<TripOption[]>([])
const activeRoute = ref<TripOption | null>(null)
const routeLoading = ref(false)
const routeNote = ref('')
const selectedOptionId = ref<string | null>(null)
const recommendedOptionId = ref<string | null>(null)
let routeVersion = 0
const navigationUrls = computed((): Record<string, string> => {
  const target = routeTarget.value?.target
  if (!target) return {}
  const origin = intripStore.fix?.source === 'manual' ? fixLatLon.value : null
  return { walk: directionsUrl(target, origin, 'walking'), transit: directionsUrl(target, origin, 'transit'), car: directionsUrl(target, origin, 'driving') }
})
function closeRouteSheet() { routeVersion++; routeSheetOpen.value = false; routeLoading.value = false }
function onChangeLeg(item: TravelItineraryItem) {
  const target = itemTarget(item)
  if (!target) return
  showStopOnMap(item.id)
  void openRouteSheet({ itemId: item.id, label: item.content, target })
}
async function openRouteSheet(target: NonNullable<typeof routeTarget.value>, recommendation?: string, requestLocation = true) {
  const version = ++routeVersion
  view.value = 'map'
  routeTarget.value = target
  routeSheetOpen.value = true
  routeOptions.value = []
  routeNote.value = ''
  routeLoading.value = false
  selectedOptionId.value = target.itemId === progress.value.nextItem?.id ? leg.value?.mode ?? null : null
  recommendedOptionId.value = recommendation ?? null
  const { latitude, longitude } = target.target
  if (!validCoordinates(latitude, longitude)) {
    routeNote.value = tr('可在 Google Maps 按地点名称查找路线。', 'Google Maps can find directions using the place name.')
    return
  }
  routeLoading.value = true
  try {
    if (!fixLatLon.value && requestLocation) await onRecenter()
    if (version !== routeVersion) return
    const origin = fixLatLon.value
    if (!origin) {
      routeNote.value = tr('你可以在 Google Maps 用设备定位作为起点，或回地图手动选点。', 'Use your device location in Google Maps or choose a starting point on this map.')
      return
    }
    const options = await planTripOptions(origin, { lat: latitude!, lon: longitude! }, { city: proposal.value?.destination })
    if (version !== routeVersion) return
    routeOptions.value = options
    routeNote.value = intripStore.fix?.source === 'manual' ? tr('起点为手动参考点。', 'Starting from your manually chosen point.') : tr('起点为你当前的位置。', 'Starting from your current location.')
  } catch {
    if (version === routeVersion) routeNote.value = tr('站内路线暂不可用，可直接用 Google Maps 导航。', 'In-app routes are unavailable. Open Google Maps for directions.')
  } finally {
    if (version === routeVersion) routeLoading.value = false
  }
}
async function onPickOption(option: TripOption) {
  if (writeBusy.value) return
  const next = progress.value.nextItem
  const target = routeTarget.value
  activeRoute.value = option
  selectedOptionId.value = option.id
  if (readOnly.value || !next || target?.itemId !== next.id) return
  const stored: TripLeg = {
    mode: option.id, modeLabel: option.label, durationSeconds: option.durationSeconds,
    distanceMeters: option.distanceMeters, costText: option.costText, summary: option.summary,
    lines: option.lines, geometry: option.geometry, source: option.source, toName: next.content,
  }
  const prev = progress.value.prevItem
  const alternatives = routeOptions.value.filter(o => o.id !== option.id).map(o => ({ id: o.id, label: o.label, durationSeconds: o.durationSeconds, costText: o.costText }))
  manualWrite.value = true
  try {
    const item = prev ?? next
    const patch = prev ? legPatch(stored, next.content, alternatives) : approachPatch(stored)
    await group.saveLiveItineraryItem(proposalId.value, item, { detail: { ...item.detail, ...patch } })
    ElMessage.success(tf('已记录前往方式：{0}', [option.label]))
  } catch (error) { ElMessage.error(errorMessage(error, tr('保存失败', 'Could not save the route option'))) }
  finally { manualWrite.value = false }
}

interface PendingChange {
  key: number
  action: InTripPlanEdit
  before: TravelItineraryItem | null
  date: string
  proposalId: number
  uid: string | null
  error?: string
}
const agentError = ref<string | null>(null)
const agentLoading = ref(false)
const agentHistory = ref<{ role: 'user' | 'assistant'; content: string }[]>([])
const chatMessages = ref<TravelChatMessage[]>([])
const chatBox = ref<InstanceType<typeof AskBar>>()
const pendingActions = ref<PendingChange[]>([])
const shareLocation = ref(false)
let changeKey = 0
let agentController: AbortController | null = null
let alive = true
let resumeFollow = false
function stopAgent() {
  agentController?.abort()
  agentController = null
  agentLoading.value = false
  agentError.value = tr('已停止，可以继续提问。', 'Stopped. You can send another message.')
}
function visibilityChanged() {
  if (document.visibilityState === 'hidden') {
    resumeFollow = intripStore.follow
    intripStore.stopFollow()
  } else if (resumeFollow) {
    resumeFollow = false
    intripStore.toggleFollow()
  }
}
function dismissChange(key: number) { pendingActions.value = pendingActions.value.filter(change => change.key !== key) }
function changeLabel({ action, before }: PendingChange) {
  const name = before?.content ?? ''
  if (action.type === 'add_to_today') return tr(`加入今天：${action.name}`, `Add today: ${action.name}`)
  if (action.type === 'replace_stop') return tr(`将 ${name} 换成 ${action.name}`, `Replace ${name} with ${action.name}`)
  if (action.type === 'move_stop') return tr(`将 ${name} 移到 ${action.date}`, `Move ${name} to ${action.date}`)
  if (action.type === 'make_next') return tr(`将 ${name} 设为下一站`, `Make ${name} the next stop`)
  if (action.status === 'visited') return tr(`标记 ${name} 为已到达`, `Mark ${name} as visited`)
  if (action.status === 'skipped') return tr(`跳过 ${name}`, `Skip ${name}`)
  return tr(`恢复 ${name} 为待去`, `Restore ${name} to upcoming`)
}
async function confirmAgentAction(change: PendingChange) {
  if (readOnly.value || writeBusy.value || !pendingActions.value.some(item => item.key === change.key)) return
  const sameTrip = () => alive && !readOnly.value && change.uid === auth.uid && change.date === today.value && change.proposalId === proposalId.value
  if (!sameTrip()) return
  savingKey.value = change.key
  change.error = undefined
  try {
    await group.loadProposalContext(change.proposalId)
    if (!sameTrip()) return
    const update = buildLivePlanChange(change.action, change.before, formalItems.value, change.date, proposal.value!.end_date, new Date().toISOString())
    if (Object.keys(update.fields).length) await group.saveLiveItineraryItem(change.proposalId, update.before, update.fields)
    if (!sameTrip()) return
    dismissChange(change.key)
    const saved = tr(`行程已更新 · ${changeLabel(change)}`, `Itinerary updated · ${changeLabel(change)}`)
    chatMessages.value.push({ role: 'assistant', content: saved })
    agentHistory.value = [...agentHistory.value.slice(-5), { role: 'assistant', content: saved }]
  } catch (error) {
    if (sameTrip()) change.error = errorMessage(error, tr('保存失败，请重试。', 'Could not save. Please try again.'))
  } finally { savingKey.value = null }
}

async function onAsk(text: string) {
  if (agentLoading.value || loadingPlan.value || !text.trim() || !proposal.value) return
  const controller = new AbortController()
  agentController = controller
  const dates = proposal.value
  const date = today.value
  const uid = auth.uid
  const before = todayItems.value.filter(item => item.category !== 'note').map(item => ({ ...item, detail: item.detail == null ? null : JSON.parse(JSON.stringify(item.detail)) }) as TravelItineraryItem)
  chatMessages.value.push({ role: 'user', content: text })
  agentLoading.value = true
  agentError.value = null
  try {
    if (shareLocation.value && intripStore.fix?.source !== 'manual' && !assistantLocation(intripStore.fix, true)) await onRecenter()
    if (controller.signal.aborted) return
    const clock = appNow()
    const localTime = `${String(clock.getHours()).padStart(2, '0')}:${String(clock.getMinutes()).padStart(2, '0')}`
    const result = await runInTripAgent(
      [previewMode.value ? '这是行前预览，不要把预览日期描述成今天。' : '', intripStore.fix?.source === 'manual' && shareLocation.value ? '位置来自用户手动参考点。' : '', text].filter(Boolean).join('\n'),
      {
        destination: dates.destination,
        date,
        dayIndex: dayIndex.value,
        here: assistantLocation(intripStore.fix, shareLocation.value),
        todayPlan: before.map(item => {
          const point = itemCoord(item), status = visitStatus(item)
          const duration = typeof item.detail?.visit_duration === 'string' ? item.detail.visit_duration.slice(0, 80) : undefined
          return { id: item.id, name: item.content, lat: point?.lat, lon: point?.lon, visited: status !== 'pending', status, category: item.category, duration }
        }),
        progress: { done: progress.value.done, total: progress.value.total },
        city: dates.destination,
        plan: { editable: !readOnly.value, startDate: dates.start_date, endDate: dates.end_date, localTime },
      },
      agentHistory.value,
      controller.signal,
    )
    if (agentController !== controller || controller.signal.aborted || date !== today.value || uid !== auth.uid) return
    chatMessages.value.push({ role: 'assistant', content: result.reply, tools: result.toolLog })
    agentHistory.value = [...agentHistory.value.slice(-4), { role: 'user', content: text }, { role: 'assistant', content: result.reply }]
    showAgentActions(result.actions, before, date, uid)
  } catch (error) {
    if (controller.signal.aborted || agentController !== controller) return
    agentError.value = error instanceof InTripAgentError ? error.message : errorMessage(error, tr('随行助手暂时没响应，请重试。', 'The assistant is temporarily unavailable. Try again.'))
  } finally {
    if (agentController === controller) { agentLoading.value = false; agentController = null }
  }
}
function showAgentActions(actions: AgentAction[], items: TravelItineraryItem[], date: string, uid: string | null) {
  const edits = actions.filter((action): action is InTripPlanEdit => action.type !== 'focus_place' && action.type !== 'suggest_next_step')
  if (!readOnly.value && edits.length) {
    const byStop = new Map<string | number, PendingChange>()
    for (const action of edits) {
      const before = 'itemId' in action ? items.find(item => item.id === action.itemId) : null
      if ('itemId' in action && !before) continue
      byStop.set(before?.id ?? ('name' in action ? action.name : ''), { key: ++changeKey, action, before: before ?? null, date, uid, proposalId: proposalId.value })
    }
    const changeKeyFor = (change: PendingChange) => change.before?.id ?? ('name' in change.action ? change.action.name : '')
    pendingActions.value = [...pendingActions.value.filter(change => !byStop.has(changeKeyFor(change))), ...byStop.values()]
  }
  for (const action of actions) {
    if (action.type !== 'focus_place' && action.type !== 'suggest_next_step') continue
    const item = todayItems.value.find(stop => stop.content === action.name)
    if (item) showStopOnMap(item.id)
    else if (validCoordinates(action.lat, action.lon)) {
      mapStopId.value = null
      selectedId.value = null
      activeRoute.value = null
      focusTarget.value = { lat: action.lat!, lon: action.lon!, name: action.name }
    }
    if (action.type === 'suggest_next_step' && !edits.length && view.value === 'assistant') {
      const target = item ? itemTarget(item) : validCoordinates(action.lat, action.lon)
        ? { name: action.name, latitude: action.lat, longitude: action.lon, placeId: action.placeId } : null
      if (target) void openRouteSheet({ itemId: item?.id ?? null, label: action.name, target }, action.optionId, false)
    }
  }
}

onMounted(async () => {
  desktop.addEventListener('change', onScreenChange)
  window.visualViewport?.addEventListener('resize', syncVisibleViewport)
  window.visualViewport?.addEventListener('scroll', syncVisibleViewport)
  document.addEventListener('visibilitychange', visibilityChanged)
  await intripStore.bootstrap()
  try {
    await group.loadProposalContext(proposalId.value)
    if (!alive) return
    const p = proposal.value
    if (!p || p.end_date < deviceToday.value || (p.start_date > deviceToday.value && route.query.preview !== '1')) {
      ElMessage.info(tr('这次旅行还没开始或已经结束了'))
      goBack()
      return
    }
    if (!formalItems.value.length) {
      const saved = await useAgentStore().loadOutline(proposalId.value)
      if (alive && saved) draftItems.value = liveOutlineItems(saved.outline, proposalId.value)
    }
  } catch (error) {
    if (!alive) return
    ElMessage.error(errorMessage(error, tr('加载行程失败')))
    goBack()
  } finally { loadingPlan.value = false }
})
watch(() => intripStore.fix, () => { if (intripStore.fix && document.visibilityState !== 'hidden') void runSearch() })
watch(() => formalItems.value.map(item => `${item.id}:${item.content}:${item.itinerary_date}`).join('|'), () => {
  if (intripStore.fix) void runSearch(true)
})
watch(() => [progress.value.nextItem?.id, progress.value.nextItem?.content].join(':'), () => {
  activeRoute.value = null
  mapStopId.value = null
  selectedId.value = null
  focusTarget.value = null
  closeRouteSheet()
})
watch(today, (_day, old) => {
  if (!old) return
  pendingActions.value = []
  agentController?.abort()
  agentController = null
  agentLoading.value = false
  chatMessages.value = []
  agentHistory.value = []
  focusTarget.value = null
  mapStopId.value = null
  activeRoute.value = null
  closeRouteSheet()
})
watch(deviceToday, date => { if (proposal.value && date > proposal.value.end_date) { intripStore.stopFollow(); goBack() } })
onBeforeUnmount(() => {
  alive = false
  closeRouteSheet()
  intripStore.clearLocation()
  agentController?.abort()
  desktop.removeEventListener('change', onScreenChange)
  window.visualViewport?.removeEventListener('resize', syncVisibleViewport)
  window.visualViewport?.removeEventListener('scroll', syncVisibleViewport)
  document.removeEventListener('visibilitychange', visibilityChanged)
})
</script>

<style scoped>
.intrip {
  position: fixed; inset: 0; z-index: 1200; display: flex; flex-direction: column;
  min-width: 0; background: var(--tt-bg); color: var(--tt-ink);
}
.intrip-top {
  display: flex; align-items: center; gap: 12px; flex: 0 0 auto;
  min-height: 76px; padding: calc(10px + env(safe-area-inset-top, 0px)) max(24px, env(safe-area-inset-right, 0px)) 10px max(24px, env(safe-area-inset-left, 0px));
  background: var(--tt-surface); border-bottom: 1px solid var(--tt-border);
}
button, .navigate-button, .stop-nav { font-family: inherit; touch-action: manipulation; }
button { color: inherit; cursor: pointer; }
button:disabled { opacity: .54; cursor: default; }
.back, .location-shortcut {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-width: 44px; min-height: 44px; border: 1px solid var(--tt-border); background: var(--tt-surface);
  border-radius: 10px; color: var(--tt-primary); font-size: 13px; font-weight: 700;
}
.location-shortcut { padding: 0 10px; }
.trip-heading { flex: 1; min-width: 0; }
.trip-heading span { display: flex; align-items: center; gap: 6px; color: var(--tt-text-secondary); font-size: 12px; font-weight: 650; }
.trip-heading i { width: 7px; height: 7px; background: var(--tt-accent); border-radius: 50%; }
.trip-heading h1 { margin: 3px 0 0; font-size: clamp(19px, 2.4vw, 25px); line-height: 1.22; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.intrip-body {
  display: grid; grid-template: min-content minmax(0, 1fr) / minmax(0, 1fr) clamp(355px, 36vw, 520px);
  grid-template-areas: 'map nav' 'map panel'; flex: 1; min-height: 0;
}
.intrip-map-panel { grid-area: map; position: relative; isolation: isolate; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--tt-surface-soft); }
.map-stop, .live-location-help { position: absolute; left: 12px; right: 12px; bottom: 24px; }
.map-stop {
  display: flex; justify-content: space-between; align-items: center; gap: 10px; z-index: 600;
  background: var(--tt-surface); border: 1px solid var(--tt-border); border-radius: 13px; padding: 10px 12px;
  box-shadow: 0 5px 22px rgb(22 40 75 / 16%);
}
.map-stop span { display: block; font-size: 12px; color: var(--tt-text-secondary); }
.map-stop strong { display: block; overflow-wrap: anywhere; }
.live-location-help { z-index: 800; bottom: 103px; }
.live-nav {
  grid-area: nav; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 4px;
  padding: 7px 12px; background: var(--tt-surface); border-inline-start: 1px solid var(--tt-border); border-bottom: 1px solid var(--tt-border);
}
.live-nav button {
  position: relative; display: flex; gap: 6px; align-items: center; justify-content: center;
  min-height: 48px; padding: 4px 2px; border: 0; border-radius: 9px; background: transparent;
  color: var(--tt-text-secondary); font-size: 13px; font-weight: 650;
}
.live-nav button.current { background: var(--tt-primary-soft); color: var(--tt-primary); }
.live-nav .nav-map { display: none; }
.change-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--tt-accent); }
.live-panel { grid-area: panel; min-width: 0; min-height: 0; border-inline-start: 1px solid var(--tt-border); }
.live-panel > section { height: 100%; min-height: 0; overflow: auto; overscroll-behavior: contain; }
.plan-view { padding: 20px; }
.plan-view :deep(.today-strip) { border: 1px solid var(--tt-border); border-radius: 12px; }
.plan-heading, .panel-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.plan-heading p, .panel-heading p { margin: 0; color: var(--tt-text-secondary); font-size: 13px; line-height: 1.45; }
.plan-heading h2, .panel-heading h2 { margin: 3px 0; color: var(--tt-ink); font-size: 22px; line-height: 1.2; }
.progress-count { display: grid; flex: none; justify-items: end; font-size: 12px; color: var(--tt-text-secondary); }
.progress-count strong { color: var(--tt-primary); font-size: 17px; font-variant-numeric: tabular-nums; }
.day-progress { appearance: none; width: 100%; height: 5px; margin: 10px 0 14px; border: 0; border-radius: 4px; background: var(--tt-primary-soft); vertical-align: middle; }
.day-progress::-webkit-progress-bar { background: var(--tt-primary-soft); border-radius: 4px; }
.day-progress::-webkit-progress-value { background: var(--tt-accent); border-radius: 4px; }
.day-progress::-moz-progress-bar { background: var(--tt-accent); border-radius: 4px; }
.next-stop { padding: 15px; border-radius: 14px; background: var(--tt-primary); color: var(--tt-on-primary); }
.next-stop-label { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 700; }
.next-stop-label svg { color: var(--tt-accent); }
.next-stop h3 { color: inherit; margin: 7px 0; font-size: clamp(20px, 3vw, 27px); line-height: 1.25; overflow-wrap: anywhere; }
.next-stop p { margin: 0; font-size: 13px; }
.next-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 12px; }
.next-actions > *, .navigate-button, .stop-nav, .stop-skip, .panel-heading button, .location-settings button, .change-card button {
  display: inline-flex; justify-content: center; align-items: center; gap: 5px; min-height: 44px;
  padding: 5px 10px; border: 1px solid var(--tt-border); border-radius: 8px; background: var(--tt-surface);
  font-size: 13px; font-weight: 700; text-decoration: none; color: var(--tt-primary);
}
.next-actions button { background: transparent; color: inherit; border-color: currentColor; }
.next-actions .navigate-button { background: var(--tt-accent-light); color: var(--tt-accent-ink); border-color: transparent; }
.map-stop .navigate-button, .change-card .save-change { background: var(--tt-primary); color: var(--tt-on-primary); border-color: transparent; }
.stop-list { list-style: none; margin: 14px 0 0; padding: 0; display: grid; gap: 7px; }
.stop-list li {
  display: grid; grid-template-columns: 28px minmax(0, 1fr) auto; align-items: center; gap: 9px;
  min-width: 0; min-height: 63px; padding: 7px 10px; border: 1px solid var(--tt-border); border-radius: 10px; background: var(--tt-surface);
}
.stop-list li:has(.stop-skip):has(.stop-nav) { grid-template-columns: 28px minmax(0, 1fr) auto auto; }
.stop-list li.is-next { border-color: var(--tt-primary-border); }
.stop-index { display: grid; place-items: center; height: 26px; border-radius: 50%; background: var(--tt-primary-soft); color: var(--tt-primary); font-size: 12px; font-weight: 750; }
.is-handled .stop-index { background: var(--tt-surface-soft); color: var(--tt-text-secondary); }
.stop-copy { display: grid; min-width: 0; }
.stop-copy a, .stop-copy strong { color: var(--tt-ink); font-size: 14px; font-weight: 700; line-height: 1.38; overflow-wrap: anywhere; }
.stop-copy a { display: flex; align-items: end; min-height: 28px; text-decoration: none; }
.stop-copy a:hover { text-decoration: underline; }
.stop-copy small { color: var(--tt-text-secondary); font-size: 12px; line-height: 1.45; }
.stop-nav, .stop-skip { padding-inline: 7px; }
.stop-skip { min-width: 44px; color: var(--tt-text-secondary); }
.inline-notice { margin: 8px 0 13px; padding: 10px 12px; background: var(--tt-surface-soft); border-radius: 8px; color: var(--tt-text-secondary); font-size: 13px; line-height: 1.5; }
.nearby-view, .assistant-view { background: var(--tt-surface); }
.panel-heading { padding: 16px 18px 11px; }
.assistant-heading .review-shortcut { flex: none; background: var(--tt-accent-light); color: var(--tt-accent-ink); border-color: transparent; }
.assistant-heading svg { flex: none; color: var(--tt-accent-ink); }
.assistant-view { display: flex; flex-direction: column; }
.assistant-view > .panel-heading, .live-sharing { flex: none; }
.live-sharing { padding: 0 18px; border-bottom: 1px solid var(--tt-border); font-size: 12px; color: var(--tt-text-secondary); }
.live-sharing summary { display: list-item; align-content: center; padding: 7px 0; min-height: 36px; cursor: pointer; color: var(--tt-primary); font-weight: 700; }
.location-settings { display: grid; gap: 8px; padding-bottom: 10px; }
.location-settings label { display: flex; align-items: center; gap: 5px; line-height: 1.45; min-height: 38px; }
.location-settings button { justify-self: start; }
.live-pending-actions { margin: 0 0 8px; display: grid; gap: 8px; }
.live-pending-actions h3 { margin: 0; font-size: 15px; }
.change-card { border: 1px solid var(--tt-primary-border); border-radius: 10px; padding: 10px; background: var(--tt-primary-soft); }
.change-card strong { font-size: 14px; overflow-wrap: anywhere; }
.change-card p { color: var(--tt-danger); overflow-wrap: anywhere; font-size: 13px; }
.change-card div { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 6px; margin-top: 7px; }
.intrip :is(button, a, summary):focus-visible { outline: 2px solid var(--tt-accent); outline-offset: 2px; }
@media (max-width: 760px) {
  .intrip[data-view='assistant'] { top: var(--live-viewport-top, 0px); bottom: auto; height: var(--live-viewport-height, 100dvh); }
  .intrip-top { min-height: 66px; padding: calc(8px + env(safe-area-inset-top, 0px)) max(12px, env(safe-area-inset-right, 0px)) 8px max(12px, env(safe-area-inset-left, 0px)); gap: 9px; }
  .intrip-body { grid-template: minmax(0, 1fr) min-content / minmax(0, 1fr); grid-template-areas: 'panel' 'nav'; }
  .intrip-map-panel { display: none; }
  .intrip[data-view='map'] .intrip-body { grid-template-areas: 'map' 'nav'; }
  .intrip[data-view='map'] .intrip-map-panel { display: flex; }
  .intrip[data-view='map'] .live-panel { display: none; }
  .live-nav, .live-panel { border-inline-start: 0; }
  .live-nav { padding: 5px max(8px, env(safe-area-inset-right, 0px)) calc(5px + env(safe-area-inset-bottom, 0px)) max(8px, env(safe-area-inset-left, 0px)); border-top: 1px solid var(--tt-border); border-bottom: 0; }
  .live-nav button, .live-nav .nav-map { display: flex; flex-direction: column; gap: 2px; font-size: 11px; }
  .change-dot { position: absolute; top: 5px; left: calc(50% + 9px); }
  .plan-view { padding: 15px max(12px, env(safe-area-inset-right, 0px)) 18px max(12px, env(safe-area-inset-left, 0px)); }
  .panel-heading { padding-inline: 13px; }
}
</style>

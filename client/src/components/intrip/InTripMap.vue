<template>
  <div class="intrip-map-wrap">
    <div ref="mapEl" class="intrip-map" />
    <div v-if="basemapState !== 'ready' && !pickMode" class="map-service-state" role="status">
      <span>{{ basemapState === 'loading' ? tr('地图加载中…', 'Loading map…') : tr('底图暂不可用', 'Basemap unavailable') }}</span>
      <button v-if="basemapState === 'failed'" type="button" @click="mountBaseMap">{{ tr('重试') }}</button>
    </div>
    <div v-if="pickMode" class="pick-overlay" aria-hidden="true">
      <div class="pick-crosshair" />
      <p>{{ tr('拖动地图，把中心对准你的位置') }}</p>
    </div>
    <div class="map-tools">
      <button type="button" :disabled="locating" @click="emit('recenter')">
        {{ locating ? tr('定位中…') : tr('📍 我的位置') }}
      </button>
      <button type="button" :aria-pressed="follow" @click="emit('toggle-follow')">
        {{ follow ? tr('● 跟随中') : tr('○ 跟随') }}
      </button>
      <button v-if="!pickMode" type="button" @click="emit('enter-pick')">{{ tr('手动选点') }}</button>
      <template v-else>
        <button type="button" class="is-primary" @click="emit('confirm-pick', centerOf())">{{ tr('用这里') }}</button>
        <button type="button" @click="emit('cancel-pick')">{{ tr('取消') }}</button>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { onBeforeUnmount, onMounted, ref, watch, nextTick } from 'vue'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { mapPlaceLabel } from '@/utils/mapPlaces'
import { getTileProvider, resolveTileConfig, type TileConfig } from '@/utils/mapTile'
import type { LatLon } from '@/utils/geoLocation'
import type { ScoredPoi } from '@/utils/rankPoi'

export interface PlanPointLite {
  id: number
  name: string
  lat: number
  lon: number
  category?: string
  index: number
}

const props = withDefaults(
  defineProps<{
    center: LatLon
    visible?: boolean
    me?: LatLon | null
    accuracy?: number
    planPoints?: PlanPointLite[]
    pois?: ScoredPoi[]
    selectedId?: string | null
    locating?: boolean
    follow?: boolean
    pickMode?: boolean
    /** LLM 定位到某个地方后要聚焦的目标（地图飞过去 + 大号标点） */
    focus?: { lat: number; lon: number; name?: string; pin?: boolean } | null
    /** 当前选中路线的几何：画 negr 前往下一站的动线 */
    route?: [number, number][] | null
    /** 今天的下一站：高亮该行程点，便于一眼看出要去哪 */
    highlightId?: number | null
  }>(),
  {
    visible: true,
    planPoints: () => [],
    pois: () => [],
    selectedId: null,
    locating: false,
    follow: false,
    pickMode: false,
    me: null,
    accuracy: 0,
    focus: null,
    route: null,
    highlightId: null,
  }
)

const emit = defineEmits<{
  (e: 'select-stop', id: number): void
  (e: 'cancel-pick'): void
  (e: 'select-poi', placeId: string): void
  /** 地图中心变化（moveend），用于手动选点与「是否已经走偏」判断 */
  (e: 'center-change', center: LatLon): void
  (e: 'recenter'): void
  (e: 'toggle-follow'): void
  (e: 'enter-pick'): void
  (e: 'confirm-pick', center: LatLon): void
}>()

const mapEl = ref<HTMLElement>()
const basemapState = ref<'loading' | 'ready' | 'failed'>('loading')
let map: L.Map | null = null
let tileLayer: L.TileLayer | null = null
let meLayer: L.LayerGroup | null = null
let planLayer: L.LayerGroup | null = null
let poiLayer: L.LayerGroup | null = null
let focusLayer: L.LayerGroup | null = null
let routeLayer: L.LayerGroup | null = null
let moveTimer: number | undefined

function tooltipText(label: string) {
  const node = document.createElement('span')
  node.textContent = label
  return node
}

/**
 * ⚠️ 不能把 `undefined` 透传进 L.tileLayer：Leaflet 会用 undefined 覆盖内部默认值，
 * 导致 subdomains.length 抛错、zoomOffset 变 NaN（瓦片 URL 里的 {z} 变 "NaN" 全 404）。
 * 与 TripMapView 的处理保持一致。
 */
function tileLayerOptions(cfg: TileConfig): L.TileLayerOptions {
  const options: L.TileLayerOptions = { attribution: cfg.attribution, maxZoom: cfg.maxZoom }
  if (cfg.subdomains !== undefined) options.subdomains = cfg.subdomains
  if (cfg.tileSize !== undefined) options.tileSize = cfg.tileSize
  if (cfg.zoomOffset !== undefined) options.zoomOffset = cfg.zoomOffset
  return options
}

async function mountBaseMap() {
  if (!map) return
  basemapState.value = 'loading'
  try {
    const { cfg } = await resolveTileConfig('light', getTileProvider())
    if (!map) return
    if (tileLayer) map.removeLayer(tileLayer)
    const layer = L.tileLayer(cfg.url, tileLayerOptions(cfg))
    layer.on('tileload', () => { if (tileLayer === layer) basemapState.value = 'ready' })
    layer.on('load', () => { if (tileLayer === layer && basemapState.value === 'loading') basemapState.value = 'failed' })
    tileLayer = layer
    layer.addTo(map)
  } catch {
    if (map) basemapState.value = 'failed'
  }
}

function centerOf(): LatLon {
  const c = map?.getCenter() ?? L.latLng(props.center.lat, props.center.lon)
  return { lat: c.lat, lon: c.lng }
}

function drawMe() {
  if (!map) return
  if (meLayer) map.removeLayer(meLayer)
  meLayer = L.layerGroup().addTo(map)
  if (!props.me) return
  const { lat, lon } = props.me
  L.circle([lat, lon], {
    radius: Math.max(props.accuracy, 60),
    color: '#1d7afc',
    weight: 1,
    fillColor: '#1d7afc',
    fillOpacity: 0.12,
  }).addTo(meLayer)
  L.marker([lat, lon], {
    icon: L.divIcon({
      className: 'it-me-wrap',
      html: '<div class="it-me-dot"></div>',
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    }),
    zIndexOffset: 1000,
    interactive: false,
    keyboard: false,
  })
    .bindTooltip(props.accuracy ? `${tr('我的位置', 'My location')} (±${Math.round(props.accuracy)} m)` : tr('我的位置', 'My location'), {
      direction: 'top',
      offset: [0, -12],
    })
    .addTo(meLayer)
}

function drawPlan() {
  if (!map || !planLayer) return
  planLayer.clearLayers()
  for (const point of props.planPoints) {
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue
    const isNext = props.highlightId === point.id
    const label = mapPlaceLabel(point.name, locale.value)
    const number = document.createElement('span')
    number.textContent = String(point.index)
    const marker = L.marker([point.lat, point.lon], {
      icon: L.divIcon({ className: `it-plan-point${isNext ? ' is-next' : ''}`, html: number, iconSize: [44, 44], iconAnchor: [22, 22] }),
      zIndexOffset: isNext ? 850 : 750,
    })
    marker.bindTooltip(tooltipText(label), { direction: 'top', offset: [0, -17] })
      .on('click', () => emit('select-stop', point.id)).addTo(planLayer)
    marker.getElement()?.setAttribute('aria-label', label)
  }
}

/** LLM 定位结果 / 用户选中的目标：大号图钉，区别于已规划的站点 */
function drawFocus() {
  if (!map || !focusLayer) return
  focusLayer.clearLayers()
  if (!props.focus || props.focus.pin === false) return
  const { lat, lon, name } = props.focus
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return
  L.marker([lat, lon], {
    icon: L.divIcon({
      className: 'it-focus-wrap',
      html: `<div class="it-focus-pin">🎯</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 28],
    }),
    zIndexOffset: 950,
    interactive: false,
    keyboard: false,
  })
    .bindTooltip(tooltipText(mapPlaceLabel(name || tr('目的地', 'Destination'), locale.value)), { direction: 'top', offset: [0, -26] })
    .addTo(focusLayer)
}

/** 前往下一站的路线折线 */
function drawRoute() {
  if (!map || !routeLayer) return
  routeLayer.clearLayers()
  if (!props.route?.length) return
  const line = L.polyline(props.route, { color: '#ff385c', weight: 5, opacity: 0.85 })
  line.addTo(routeLayer)
  try {
    map.fitBounds(line.getBounds(), { padding: [48, 48], maxZoom: 16 })
  } catch {
    /* 几何异常时不做视野调整 */
  }
}

function drawPois() {
  if (!map || !poiLayer) return
  poiLayer.clearLayers()
  for (const poi of props.pois) {
    if (!Number.isFinite(poi.lat) || !Number.isFinite(poi.lon)) continue
    const active = props.selectedId && props.selectedId === poi.placeId
    L.marker([poi.lat, poi.lon], {
      icon: L.divIcon({
        className: `it-poi-wrap${active ? ' is-active' : ''}`,
        html: `<div class="it-poi-pin">${poi.inPlan ? '✓' : ''}</div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      }),
      zIndexOffset: active ? 900 : 400,
    })
      .bindTooltip(tooltipText(mapPlaceLabel(poi.name, locale.value)), { direction: 'top', offset: [0, -12] })
      .on('click', () => emit('select-poi', poi.placeId))
      .addTo(poiLayer)
  }
}

function onMoveEnd() {
  if (moveTimer) clearTimeout(moveTimer)
  moveTimer = window.setTimeout(() => emit('center-change', centerOf()), 300)
}

function initMap() {
  if (!mapEl.value || map) return
  map = L.map(mapEl.value, { zoomControl: true, attributionControl: true }).setView(
    [props.center.lat, props.center.lon],
    props.me ? 15 : 13
  )
  void mountBaseMap()
  meLayer = L.layerGroup().addTo(map)
  planLayer = L.layerGroup().addTo(map)
  poiLayer = L.layerGroup().addTo(map)
  focusLayer = L.layerGroup().addTo(map)
  routeLayer = L.layerGroup().addTo(map)
  map.on('moveend', onMoveEnd)
  drawMe()
  drawPlan()
  drawPois()
  drawFocus()
  drawRoute()
}

/** 我的位置变化时把视图带过去（首次进入或点了「我的位置」） */
function flyToMe() {
  if (!map || !props.me) return
  map.setView([props.me.lat, props.me.lon], Math.max(map.getZoom(), 15))
}

onMounted(() => { if (props.visible) initMap() })
watch(() => props.visible, async visible => {
  if (!visible) return
  await nextTick()
  initMap()
  map?.invalidateSize({ pan: false })
  if (map && props.focus) map.setView([props.focus.lat, props.focus.lon], 16)
})
onBeforeUnmount(() => {
  if (moveTimer) clearTimeout(moveTimer)
  map?.off('moveend', onMoveEnd)
  map?.remove()
  map = null
})

watch(() => props.me && `${props.me.lat},${props.me.lon}`, () => {
  drawMe()
  if (props.follow || !props.pickMode) flyToMe()
})
watch(() => props.planPoints, drawPlan, { deep: true })
watch(() => props.pois, drawPois, { deep: true })
watch(
  () => props.selectedId,
  () => drawPois()
)
watch(
  () => props.highlightId,
  () => drawPlan()
)
watch(
  () => props.focus,
  () => {
    drawFocus()
    if (map && props.focus) map.setView([props.focus.lat, props.focus.lon], 16)
  }
)
watch(() => props.route, drawRoute, { deep: true })
watch(
  () => `${props.center.lat},${props.center.lon}`,
  (v, old) => {
    if (!map || !old) return
    map.panTo([props.center.lat, props.center.lon])
  }
)
</script>

<style scoped>
.intrip-map-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
}
.intrip-map {
  position: absolute;
  inset: 0;
}
.map-service-state { position: absolute; top: 86px; left: 12px; z-index: 450; display: flex; align-items: center; gap: 6px; padding: 4px 8px; border: 1px solid var(--tt-border); border-radius: 8px; background: var(--tt-surface); color: var(--tt-text-secondary); font-size: 12px; }
.map-service-state button { padding: 0 5px; min-height: 44px; border: 0; background: transparent; color: var(--tt-primary); font: inherit; text-decoration: underline; cursor: pointer; }
.map-tools {
  position: absolute;
  right: 12px;
  top: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 500;
}
.map-tools button {
  border: 1px solid var(--tt-border, #ebe3e0);
  background: var(--tt-surface);
  border-radius: 10px;
  min-height: 44px;
  color: var(--tt-primary);
  padding: 8px 12px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.12);
}
.map-tools button.is-primary {
  background: var(--tt-primary, var(--tt-primary));
  color: var(--tt-on-primary);
  border-color: transparent;
}
.pick-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  z-index: 400;
}
.pick-crosshair {
  width: 26px;
  height: 26px;
  border: 2px solid var(--tt-primary, var(--tt-primary));
  border-radius: 50%;
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.9);
}
.pick-overlay p {
  margin: 10px 0 0;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
  font-size: 12px;
}
</style>

<style>
.it-me-dot { width: 18px; height: 18px; border: 3px solid #fff; border-radius: 50%; background: #1d7afc; box-shadow: 0 2px 7px #16284b55; }
.it-plan-point { display: grid; place-items: center; background: transparent; border: 0; }
.it-plan-point span { display: grid; place-items: center; width: 27px; height: 27px; border: 2px solid var(--tt-surface); border-radius: 50%; background: var(--tt-primary); color: var(--tt-on-primary); box-shadow: 0 2px 6px #0005; font-size: 12px; font-weight: 750; }
.it-plan-point.is-next span { width: 33px; height: 33px; background: var(--tt-accent-light); color: var(--tt-accent-ink); }
.it-poi-wrap {
  display: grid;
  place-items: center;
}
.it-poi-pin {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--tt-surface);
  border: 3px solid var(--tt-primary, var(--tt-primary));
  color: var(--tt-primary);
  font-size: 10px;
  line-height: 12px;
  text-align: center;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
}
.it-poi-wrap.is-active .it-poi-pin {
  width: 24px;
  height: 24px;
  border-width: 4px;
}
.it-focus-wrap {
  display: grid;
  place-items: center;
}
.it-focus-pin {
  font-size: 18px;
  line-height: 26px;
  filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.3));
}
</style>

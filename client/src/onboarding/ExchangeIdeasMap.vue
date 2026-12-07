<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { t } from '@/i18n'
import { decodePolyline } from '@/utils/googlemaps'
import { resolveTileConfig } from '@/utils/mapTile'
import TravelIcon from '@/components/common/TravelIcon.vue'
import type { ExchangeIdea, IdeaBase, IdeaPoint } from '../../../server/shared/exchangeIdeas'

const props = defineProps<{
  base: IdeaBase
  ideas: ExchangeIdea[]
  active: ExchangeIdea
  sightId: string
  mode: 'route' | 'city'
}>()
const emit = defineEmits<{
  mode: [value: 'route' | 'city']
  city: [id: string]
  sight: [id: string]
}>()
const host = ref<HTMLElement>()
const tileError = ref(false)
let map: L.Map | undefined
let scene: L.LayerGroup | undefined
let tiles: L.TileLayer | undefined
let observer: ResizeObserver | undefined
let bounds: L.LatLngBounds | undefined
let lastView = ''
let tileRequest = 0

function fit() {
  if (map && bounds?.isValid()) map.fitBounds(bounds, { padding: [42, 53], maxZoom: 14, animate: false })
}
function draw() {
  if (!map || !scene) return
  scene.clearLayers()
  bounds = L.latLngBounds([])
  const active = props.active
  const anchor = props.mode === 'route' ? props.base.longitude : active.wish.place.longitude
  const wrapped = (lat: number, lng: number): L.LatLngTuple => [lat, anchor + ((((lng - anchor + 180) % 360) + 360) % 360) - 180]
  const location = (point: IdeaPoint) => wrapped(point.latitude, point.longitude)
  const marker = (point: IdeaPoint, label: string, text: string, kind: string, inFrame = true, select?: () => void) => {
    if (!scene || !bounds) return
    const icon = document.createElement('span')
    icon.className = 'exchange-map-pin ' + kind
    icon.textContent = text
    const tooltip = document.createElement('span')
    tooltip.textContent = label
    const pin = L.marker(location(point), {
      title: label, keyboard: true, zIndexOffset: kind === 'active' ? 500 : 10,
      icon: L.divIcon({ html: icon, className: 'exchange-map-marker', iconSize: [34, 32], iconAnchor: [17, 31] }),
    }).bindTooltip(tooltip, { direction: 'top', offset: [0, -26] }).addTo(scene)
    if (select) pin.on('click', select)
    if (inFrame) bounds.extend(location(point))
  }
  const line = (path: L.LatLngTuple[], color: string, dashed = false) => {
    if (!scene || !bounds || path.length < 2) return
    L.polyline(path, { color, weight: dashed ? 3 : 4, dashArray: dashed ? '6 7' : undefined, opacity: .88, interactive: false }).addTo(scene)
    for (const p of path) bounds.extend(p)
  }
  const path = (encoded: string) => decodePolyline(encoded).map(([lat, lng]) => wrapped(lat, lng))

  if (props.mode === 'city') {
    for (const [index, sight] of active.sights.entries()) {
      marker(sight, sight.name, String(index + 1), props.sightId === sight.id ? 'active' : 'sight', true, () => emit('sight', sight.id))
    }
  } else {
    const route = active.route
    if (route.mode === 'rail') {
      const outbound = path(route.outbound.encodedPath)
      const inbound = path(route.inbound.encodedPath)
      line(inbound, '#729989', true)
      line(outbound.length ? outbound : [location(props.base), location(active.wish.place)], '#236e68', !outbound.length)
    } else {
      const access = path(route.access.encodedPath)
      line(access.length ? access : [location(props.base), location(route.origin)], '#236e68', !access.length)
      line([location(route.origin), location(route.destination)], '#826339', true)
      marker(route.origin, route.origin.city + ' · ' + route.origin.code, route.origin.code, 'airport')
      marker(route.destination, route.destination.city + ' · ' + route.destination.code, route.destination.code, 'airport')
    }
    marker(props.base, props.base.name, t('出发', 'Base'), 'base')
    for (const [index, idea] of props.ideas.entries()) {
      const selected = idea.wish.id === active.wish.id
      const focus = () => selected ? emit('mode', 'city') : emit('city', idea.wish.id)
      marker(idea.wish.place, idea.wish.name, String(index + 1), selected ? 'active' : 'sight', selected, focus)
    }
  }
  const view = props.mode + ':' + active.wish.id + ':' + (active.route.mode === 'rail' ? active.route.date : active.route.origin.code)
  if (lastView !== view) {
    lastView = view
    fit()
  }
}

async function loadTiles() {
  if (!map) return
  const sequence = ++tileRequest
  tileError.value = false
  try {
    const { cfg } = await resolveTileConfig('light', 'google-roadmap')
    if (!map || sequence !== tileRequest) return
    tiles?.remove()
    // A few missing tiles should not obscure the route or the working map controls.
    let loaded = false
    tiles = L.tileLayer(cfg.url, { attribution: cfg.attribution, maxZoom: cfg.maxZoom })
      .on('tileload', () => { loaded = true; tileError.value = false })
      .on('tileerror', () => { if (!loaded) tileError.value = true })
      .addTo(map)
  } catch {
    if (map && sequence === tileRequest) tileError.value = true
  }
}

onMounted(() => {
  if (!host.value) return
  map = L.map(host.value, { minZoom: 2, maxZoom: 19, scrollWheelZoom: false, zoomControl: false })
    .setView([props.base.latitude, props.base.longitude], 5)
  L.control.zoom({ position: 'topright', zoomInTitle: t('放大', 'Zoom in'), zoomOutTitle: t('缩小', 'Zoom out') }).addTo(map)
  scene = L.layerGroup().addTo(map)
  observer = new ResizeObserver(() => { map?.invalidateSize(); fit() })
  observer.observe(host.value)
  draw()
  void loadTiles()
})

watch(() => [props.base, props.ideas, props.active, props.mode, props.sightId], draw)
onBeforeUnmount(() => {
  observer?.disconnect()
  map?.remove()
  map = undefined
})
</script>

<template>
  <section class="exchange-map" :aria-label="t('路线与景点地图', 'Route and sights map')">
    <div class="exchange-map-controls">
      <button type="button" :aria-pressed="mode === 'route'" @click="emit('mode', 'route')"><TravelIcon name="map" :size="16" />{{ t('出发路线', 'Route map') }}</button>
      <button type="button" :aria-pressed="mode === 'city'" @click="emit('mode', 'city')"><TravelIcon name="pin" :size="16" />{{ t('城市景点', 'City sights') }}</button>
    </div>
    <div ref="host" class="exchange-map-canvas" :aria-label="t('Google 地图', 'Google map')" />
    <div v-if="tileError" class="exchange-map-error" role="status">
      {{ t('底图暂时没加载出来。', 'The basemap is unavailable.') }}
      <button type="button" @click="loadTiles">{{ t('重试', 'Retry') }}</button>
    </div>
    <div class="exchange-map-legend">
      <span v-if="mode === 'route' && active.route.mode === 'flight'"><i class="dashed" />{{ t('直飞示意', 'Nonstop connection') }}</span>
      <span v-else-if="mode === 'route' && active.route.mode === 'rail' && !active.route.date"><i class="dashed" />{{ t('铁路连接示意', 'Rail connection') }}</span>
      <span v-else>{{ mode === 'city' ? active.wish.name : t('火车往返', 'Return by rail') }}</span>
      <button type="button" @click="fit">{{ t('适合窗口', 'Fit map') }}</button>
    </div>
  </section>
</template>

<style scoped>
.exchange-map{height:100%;min-height:355px;isolation:isolate;display:flex;flex-direction:column;position:relative;overflow:hidden;background:#e3eae6}
.exchange-map-canvas{min-height:325px;flex:1 1 auto;background:#e3eae6}
.exchange-map-controls{position:absolute;left:13px;top:13px;z-index:500;display:flex;gap:3px;padding:3px;background:var(--tt-surface);border:1px solid color-mix(in srgb, var(--tt-ink) 10%, transparent);border-radius:9px;box-shadow:0 2px 9px color-mix(in srgb, var(--tt-ink) 8%, transparent)}
.exchange-map-controls button,.exchange-map-legend button,.exchange-map-error button{display:inline-flex;align-items:center;gap:5px;border:0;border-radius:6px;padding:7px 10px;font:inherit;font-size:12px;color:var(--tt-ink);background:transparent;cursor:pointer;min-height:34px}
.exchange-map-controls button[aria-pressed=true]{background:var(--tt-primary);color:var(--tt-on-primary)}
.exchange-map-legend,.exchange-map-error{position:absolute;left:13px;bottom:23px;z-index:500;display:flex;gap:8px;align-items:center;background:var(--tt-surface);padding:1px 4px 1px 10px;border-radius:7px;font-size:11px;box-shadow:0 2px 9px color-mix(in srgb, var(--tt-ink) 8%, transparent)}
.exchange-map-legend i{display:inline-block;margin-right:6px;width:16px;border-top:2px dashed #826339;vertical-align:middle}
.exchange-map-error{bottom:auto;top:62px}
.exchange-map-legend button,.exchange-map-error button{text-decoration:underline;text-underline-offset:3px}
:deep(.exchange-map-pin){display:grid;place-items:center;min-width:28px;min-height:28px;padding:0 3px;background:var(--tt-surface);color:var(--tt-ink);border:2px solid var(--tt-surface);box-shadow:0 1px 6px color-mix(in srgb, var(--tt-ink) 40%, transparent);border-radius:50%;font:700 11px var(--tt-font-sans);white-space:nowrap}
:deep(.exchange-map-pin.base){background:#285e55;color:#fff;border-radius:7px;font-size:10px}
:deep(.exchange-map-pin.airport){background:#eadaa9;color:#29200d;border-radius:7px;font-size:10px}
:deep(.exchange-map-pin.active){background:var(--tt-ink);color:#fff;border-color:var(--tt-accent)}
@media(max-width:700px){.exchange-map{min-height:300px}.exchange-map-canvas{min-height:300px}}
</style>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { t } from '@/i18n'
import { loadWorldGeo } from '@/utils/boundaries'
import type { IdeaPoint } from '../../../server/shared/exchangeIdeas'

export interface ExchangePin extends IdeaPoint {
  id: string
  label: string
  kind: 'base' | 'airport' | 'wish' | 'route' | 'rail' | 'short_flight' | 'long_flight' | 'best' | 'caution' | 'unknown'
  caption?: string
}
export interface ExchangeLine {
  points: IdeaPoint[]
  kind: 'short_flight' | 'long_flight' | 'route' | 'rail' | 'access'
  id?: string
}
const props = defineProps<{
  pins: ExchangePin[]
  lines: ExchangeLine[]
  base: IdeaPoint | null
  rings: readonly number[]
  extent: IdeaPoint[]
  selected: string
}>()
const emit = defineEmits<{ select: [id: string] }>()
const host = ref<HTMLElement>()
const fault = ref(false)
let map: L.Map | undefined
let overlay: L.LayerGroup | undefined
let observer: ResizeObserver | undefined
let labels: { tooltip: L.Tooltip; pin: ExchangePin; selected: boolean }[] = []
let declutterFrame = 0
const europe = L.latLngBounds([36, -25], [71.5, 28])
const latLng = (point: IdeaPoint): L.LatLngTuple => [point.latitude, point.longitude]

function fit() {
  if (!map) return
  const bounds = L.latLngBounds(europe.getSouthWest(), europe.getNorthEast())
  for (const point of props.extent) bounds.extend(latLng(point))
  map.fitBounds(bounds, { padding: [23, 28], animate: false })
}
function zoomBy(value: number) {
  map?.setZoom(map.getZoom() + value)
}
function focus(point: IdeaPoint) {
  if (map && !map.getBounds().pad(-0.10).contains(latLng(point))) map.panTo(latLng(point))
}
type Side = 'top' | 'bottom' | 'left' | 'right'
const offsets: Record<Side, L.PointTuple> = { top: [0, -12], bottom: [0, 12], left: [-11, 0], right: [11, 0] }
const rank = (pin: ExchangePin, selected: boolean) => selected ? 0
  : ({ base: 1, airport: 2, wish: 3, long_flight: 4, short_flight: 4 } as Record<string, number>)[pin.kind] ?? 5
const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
// Permanent labels are placed in priority order; each tries the four sides and is hidden only if none fits.
function declutter() {
  const frame = host.value?.getBoundingClientRect()
  if (!map || !frame) return
  const controls = host.value!.parentElement?.querySelectorAll('.exchange-zoom, .exchange-layers') || []
  const taken = [...controls].map(element => element.getBoundingClientRect())
  for (const { tooltip, pin, selected } of [...labels].sort((a, b) => rank(a.pin, a.selected) - rank(b.pin, b.selected))) {
    const element = tooltip.getElement()
    if (!element || !tooltip.isOpen()) continue
    element.style.visibility = ''
    const sides: Side[] = pin.kind === 'base' || pin.kind === 'wish' ? ['top', 'bottom', 'right', 'left'] : ['right', 'left', 'top', 'bottom']
    const fits = sides.find(side => {
      tooltip.options.direction = side
      tooltip.options.offset = offsets[side]
      tooltip.update()
      const box = element.getBoundingClientRect()
      return box.left >= frame.left && box.right <= frame.right && box.top >= frame.top && box.bottom <= frame.bottom
        && !taken.some(other => overlaps(box, other))
    })
    if (!fits) {
      tooltip.options.direction = sides[0]
      tooltip.options.offset = offsets[sides[0]]
      tooltip.update()
      if (!selected) { element.style.visibility = 'hidden'; continue }
    }
    taken.push(element.getBoundingClientRect())
  }
}
function scheduleDeclutter() {
  cancelAnimationFrame(declutterFrame)
  declutterFrame = requestAnimationFrame(declutter)
}
function draw() {
  if (!overlay) return
  overlay.clearLayers()
  labels = []
  if (props.base) for (const radius of props.rings) {
    L.circle(latLng(props.base), {
      radius, className: 'exchange-ring', weight: 1.5, opacity: .5,
      fillOpacity: .02, dashArray: '6 6', interactive: false,
    }).addTo(overlay)
  }
  for (const line of props.lines) {
    if (line.points.length < 2) continue
    const path = L.polyline(line.points.map(latLng), {
      className: 'exchange-line ' + line.kind, weight: line.kind === 'route' ? 3.5 : 2.2,
      dashArray: line.kind === 'access' ? undefined : '6 5', interactive: Boolean(line.id), opacity: .85,
    }).addTo(overlay)
    if (line.id) path.on('click', () => emit('select', line.id!))
  }
  for (const pin of props.pins) {
    const selected = pin.id === props.selected
    const icon = document.createElement('span')
    icon.className = 'exchange-map-marker ' + pin.kind + (selected ? ' selected' : '')
    if (pin.kind === 'wish') icon.textContent = '♥'
    if (pin.kind === 'airport') icon.textContent = '✈'
    const isSeason = ['best', 'caution', 'unknown'].includes(pin.kind)
    const label = document.createElement('span')
    label.textContent = pin.label
    const marker = L.marker(latLng(pin), {
      icon: L.divIcon({ className: 'exchange-map-icon', html: icon, iconSize: [24, 24], iconAnchor: [12, 12] }),
      title: pin.label, alt: pin.label, keyboard: true,
      zIndexOffset: selected ? 650 : isSeason ? -110 : pin.kind === 'airport' ? 40 : 0,
    }).addTo(overlay)
    marker.on('click', () => emit('select', pin.id))
    marker.getElement()?.setAttribute('aria-label', pin.label)
    const permanent = selected || Boolean(pin.caption)
    marker.bindTooltip(label, {
      permanent,
      direction: pin.kind === 'base' || pin.kind === 'wish' ? 'top' : 'right',
      offset: pin.kind === 'base' || pin.kind === 'wish' ? [0, -12] : [11, 0],
      className: 'exchange-label ' + pin.kind + (selected ? ' selected' : ''),
    })
    const tooltip = marker.getTooltip()
    if (permanent && tooltip) labels.push({ tooltip, pin, selected })
  }
  scheduleDeclutter()
}
onMounted(async () => {
  if (!host.value) return
  map = L.map(host.value, { minZoom: 1, maxZoom: 13, zoomSnap: .25, zoomDelta: .75, scrollWheelZoom: false, zoomControl: false, attributionControl: false, fadeAnimation: false })
  overlay = L.layerGroup().addTo(map)
  map.on('zoomend moveend', scheduleDeclutter)
  fit()
  observer = new ResizeObserver(() => { map?.invalidateSize({ pan: false }); scheduleDeclutter() })
  observer.observe(host.value)
  draw()
  const world = await loadWorldGeo()
  if (!map) return
  if (world) L.geoJSON(world, { interactive: false, style: {
    className: 'exchange-land', weight: 1, fillOpacity: 1,
  }}).addTo(map).bringToBack()
  else fault.value = true
})
watch(() => [props.pins, props.lines, props.base, props.rings, props.selected], draw)
onBeforeUnmount(() => { cancelAnimationFrame(declutterFrame); observer?.disconnect(); map?.remove(); map = undefined })
defineExpose({ fit, focus, zoomBy })
</script>

<template>
  <div ref="host" class="exchange-canvas" :aria-label="t('欧洲交换地图','European exchange map')"></div>
  <p v-if="fault" class="map-fault" role="status">{{ t('底图暂未加载，地点与路线仍可查看。','The basemap could not load. Places and routes are still available.') }}</p>
</template>

<style scoped>
.exchange-canvas{position:absolute;inset:0;background:var(--tt-map-ground);isolation:isolate}
.map-fault{position:absolute;z-index:510;bottom:52px;left:12px;background:var(--tt-surface);padding:8px 10px;border-radius:8px;font-size:12px}
</style>
<style>
/* Map colours come from the palette (Figma 11 · R5): SVG paths take their stroke and fill from CSS. */
.exchange-land{stroke:var(--tt-map-border);fill:var(--tt-map-land)}
.exchange-ring{stroke:var(--tt-primary);fill:var(--tt-primary)}
.exchange-line.route{stroke:var(--tt-primary)}
.exchange-line.long_flight{stroke:var(--tt-info)}
.exchange-line.short_flight{stroke:var(--tt-accent-ink)}
.exchange-line.rail{stroke:var(--tt-ink-soft)}
.exchange-line.access{stroke:var(--tt-ink)}
.exchange-map-icon{display:grid;place-items:center;background:none;border:0}
.exchange-map-marker{display:grid;place-items:center;width:18px;height:18px;border-radius:50%;background:var(--tt-surface);color:var(--tt-ink);border:2px solid currentColor;font:700 12px var(--tt-font-sans);box-shadow:var(--tt-shadow-sm)}
.exchange-map-marker.base{width:16px;height:16px;background:var(--tt-ink);color:var(--tt-bg);box-shadow:0 0 0 3px color-mix(in srgb,var(--tt-ink) 25%,transparent)}
.exchange-map-marker.airport{color:var(--tt-ink);font-size:14px;width:23px;height:23px}
.exchange-map-marker.wish{background:var(--tt-accent-ink);border-color:var(--tt-accent-ink);color:var(--tt-surface);font-size:12px}
.exchange-map-marker.rail{color:var(--tt-ink-soft);width:14px;height:14px}
.exchange-map-marker.route{color:var(--tt-primary);width:15px;height:15px}
.exchange-map-marker.short_flight{color:var(--tt-accent-ink);width:16px;height:16px}
.exchange-map-marker.long_flight{color:var(--tt-info);width:17px;height:17px}
.exchange-map-marker.best,.exchange-map-marker.caution,.exchange-map-marker.unknown{width:8px;height:8px;border:1px solid var(--tt-surface);box-shadow:none;background:var(--tt-success)}
.exchange-map-marker.caution{background:var(--tt-accent)}.exchange-map-marker.unknown{background:var(--tt-text-muted)}
.exchange-map-marker.selected{width:24px;height:24px;box-shadow:0 0 0 5px color-mix(in srgb,var(--tt-primary) 25%,transparent)}
.exchange-label.leaflet-tooltip{padding:3px 7px;border-radius:6px;border:1px solid var(--tt-border);color:var(--tt-ink);background:var(--tt-surface);font:650 11px/1.4 var(--tt-font-sans);box-shadow:var(--tt-shadow-sm)}
.exchange-label.leaflet-tooltip::before{display:none}
.exchange-label.long_flight{background:var(--tt-info-bg);color:var(--tt-info)}.exchange-label.short_flight{background:var(--tt-warning-bg);color:var(--tt-accent-ink)}.exchange-label.selected{background:var(--tt-ink);color:var(--tt-bg)}
@media(max-width:700px){.exchange-label.short_flight:not(.selected){display:none}}
</style>

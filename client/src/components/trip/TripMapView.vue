<template>
  <div class="trip-map" :style="{ height }">
    <!-- 按日期查看景点与相邻点位的连线 -->
    <div class="tm-tabs">
      <button
        v-if="showDates"
        type="button"
        class="tm-tab"
        :class="{ on: localDate === '' }"
        @click="pickDate('')"
      > {{ tr('全部') }} </button>
      <button
        v-for="(d, i) in (showDates ? days : [])"
        :key="d.date"
        type="button"
        class="tm-tab"
        :class="{ on: localDate === d.date }"
        @click="pickDate(d.date)"
      >
        D{{ i + 1 }}
        <span class="tm-tab-date">{{ d.date.slice(5) }}</span>
      </button>

      <div class="tm-tools">
        <!-- 定位：把地图移到「我」当前所在位置 -->
        <button type="button" class="tm-tool" :disabled="geolocating" @click="locateMe">
          {{ geolocating ? tr('定位中…') : tr('📍 我的位置') }}
        </button>
        <!-- 底图切换：高德等国内底图在欧洲无细节，可在此换成 Google English maps -->
        <select v-model="provider" class="tm-base-select" @change="onProviderChange">
          <option v-for="p in providers" :key="p.id" :value="p.id">{{ tr(p.label) }}</option>
        </select>
      </div>
    </div>

    <div class="tm-body">
      <div ref="mapEl" class="tm-canvas"></div>

      <aside v-if="segmentPreview" class="tm-leg-preview" aria-live="polite">
        <div class="tm-leg-row"><span>From</span><strong>{{ englishMapPlaceLabel(segmentPreview.from) }}</strong></div>
        <div class="tm-leg-row"><span>To</span><strong>{{ englishMapPlaceLabel(segmentPreview.to) }}</strong></div>
        <p>{{ tr('点击虚线，在 Google Maps 查看交通', 'Select the dashed line for directions in Google Maps') }}</p>
      </aside>

      <!-- 选中地点的信息卡（可调整当天顺序） -->
      <div v-if="selected" class="tm-card">
        <div class="tm-card-head">
          <span class="tm-card-name">{{ selected.point.name }}</span>
          <button type="button" class="tm-card-close" :aria-label="tr('关闭地点详情')" @click="selected = null; emit('clear-selection')">✕</button>
        </div>
        <TravelPhoto :key="selected.point.name + ':' + selected.point.lat + ',' + selected.point.lon" class="tm-card-photo" :name="selected.point.name" :image="selected.point.image_url" :source="selected.point.image_url ? undefined : 'google'" :destination="destination || selected.point.name" :lat="selected.point.lat" :lon="selected.point.lon" />
        <div v-if="selected.point.visit_duration" class="tm-card-line">⏱ {{ selected.point.visit_duration }}</div>
        <p class="tm-card-desc">{{ selected.point.description || tr('地点介绍尚待补充，请结合官方资料核实。') }}</p>
        <div v-if="selected.point.tips" class="tm-card-tip">💡 {{ selected.point.tips }}</div>
        <div class="tm-card-actions">
          <button type="button" class="tm-card-btn" @click="openInMap">{{ tr('🗺 在地图中打开') }}</button>
          <DirectionsLink :target="{name:selected.point.name,latitude:selected.point.lat,longitude:selected.point.lon}" />
          <template v-if="movable">
            <button type="button" class="tm-card-btn" :disabled="selected.index === 0" @click="move(-1)">{{ tr('↑ 上移') }}</button>
            <button
              type="button"
              class="tm-card-btn"
              :disabled="selected.index >= selected.total - 1"
              @click="move(1)"
            >{{ tr('↓ 下移') }}</button>
          </template>
        </div>
      </div>

      <!-- 左下角：当日行程分析 + 缺坐标提示 -->
      <div class="tm-bottom">
        <!-- 缺坐标提示 + 一键补全（地图打点依赖 detail.lat/lon） -->
        <div v-if="!pointCount || missingCount > 0" class="tm-empty">
          <span>{{ emptyHint }}</span>
          <button
            v-if="missingCount > 0"
            type="button"
            class="tm-empty-btn"
            :disabled="locating"
            @click="emit('locate-missing')"
          >
            {{ locating ? tr('正在检索坐标…') : tr('📍 补全地图坐标') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import {
  availableProviders,
  getTileProvider,
  resolveTileConfig,
  setTileProvider,
  type TileConfig,
  type TileProvider,
} from '@/utils/mapTile'
import { mapMarkerUrl } from '@/utils/mapLink'
import { stayLabel } from '@/utils/lodging'
import DirectionsLink from '@/components/common/DirectionsLink.vue'
import { isSupported, locateOnce } from '@/utils/geoLocation'
import TravelPhoto from '@/components/common/TravelPhoto.vue'
import { segmentDirectionsUrl } from '@/utils/mapSegment'
import { isGeographicMapPlace, englishMapPlaceLabel } from '@/utils/mapPlaces'
import { validCoordinates } from '@/utils/navigation'
import type { TransportSegment } from '@/utils/agentApi'

export interface MapPoint {
  id?: number
  name: string
  lat: number
  lon: number
  category?: string
  description?: string
  search_query?: string
  visit_duration?: string
  tips?: string
  image_url?: string | null
  /** 到下一个地点的当地交通方式（有则在地图上标注） */
  transport_to_next?: TransportSegment | null
}

export interface MapDay {
  date: string
  theme?: string
  items: MapPoint[]
}

const props = withDefaults(
  defineProps<{
    days: MapDay[]
    destination?: string
    /** 受控的选中日期（'' = 全部）；为空时组件内部自管 */
    activeDate?: string
    selectedId?: number
    showDates?: boolean
    /** 是否允许在信息卡里调整当天顺序 */
    movable?: boolean
    height?: string
    /** 当前提案中「尚无坐标」的地点数量（用于提示与一键补全） */
    missingCount?: number
    /** 正在补全坐标（父组件透传，用于按钮 loading） */
    locating?: boolean
    /** AI 草案：标点画成虚线 */
    draft?: boolean
    /** 住处：定位过的地址画成 🏠，当天的出发和返回点 */
    lodgings?: { name: string; address: string; check_in?: string; check_out?: string; lat?: number | null; lon?: number | null }[]
  }>(),
  { showDates: true, activeDate: undefined, movable: false, height: '420px', missingCount: 0, locating: false, draft: false }
)

const emit = defineEmits<{
  (e: 'select-date', date: string): void
  (e: 'select-place', id: number): void
  (e: 'clear-selection'): void
  /** name 便于父组件在有坐标点与原始列表下标不一致时定位地点 */
  (e: 'move-place', payload: { date: string; index: number; direction: -1 | 1; name: string }): void
  /** 请求父组件为缺失坐标的行程条目做地理编码补全 */
  (e: 'locate-missing'): void
}>()

const mapEl = ref<HTMLElement>()
const localDate = ref<string>(props.activeDate ?? '')
/** 底图列表（天地图未配置 key 时自动隐藏） */
const providers = availableProviders()
const provider = ref<TileProvider>(getTileProvider())
const selected = ref<{
  point: MapPoint
  index: number
  total: number
  date: string
} | null>(null)
type SegmentPreview = { from: MapPoint; to: MapPoint }
const hoveredSegment = ref<SegmentPreview|null>(null), focusedSegment = ref<SegmentPreview|null>(null)
const segmentPreview = computed(() => hoveredSegment.value || focusedSegment.value)

let map: L.Map | null = null
let tileLayer: L.TileLayer | null = null
let layerGroup: L.LayerGroup | null = null
let resizeObserver: ResizeObserver | null = null
/** 「我的位置」图层（定位按钮触发） */
let meLayer: L.LayerGroup | null = null
/** 底图令牌：异步换取 Google session 期间若又切换底图则丢弃旧结果 */
let baseMapToken = 0

const geolocating = ref(false)

/** 空态文案：区分「没有地点」与「有地点但缺坐标」 */
const emptyHint = computed(() =>
  props.missingCount > 0
    ? tf('有 {0} 个地点缺少坐标，未显示在地图上', [props.missingCount])
    : '当天暂无地点'
)

const CAT_COLOR: Record<string, string> = {
  attraction: '#4f7cff',
  food: '#e67e22',
  accommodation: '#9b59b6',
  transport: '#1abc9c',
  note: '#6a6a6a',
}
const CAT_EMOJI: Record<string, string> = {
  attraction: '🏛️',
  food: '🍽️',
  accommodation: '🏨',
  transport: '🚆',
  note: '📝',
}

/** 当前展示的「天 → 地点」列表 */
const activeDays = computed<MapDay[]>(() => {
  if (!props.days.length) return []
  if (!localDate.value) return props.days
  const hit = props.days.find((d) => d.date === localDate.value)
  return hit ? [hit] : []
})

const pointCount = computed(() =>
  activeDays.value.reduce((n, d) => n + validPoints(d).length, 0)
)

function validPoints(day: MapDay): MapPoint[] {
  return day.items.filter(p => validCoordinates(p.lat, p.lon) && isGeographicMapPlace(p))
}

/**
 * 底图配置 → Leaflet 选项。
 * ⚠️ 不能把 `undefined` 直接透传给 L.tileLayer：Leaflet 的 setOptions 会用 undefined 覆盖默认值，
 * 导致 subdomains.length 抛 TypeError（整层瓦片不渲染、连版权信息都不显示）、
 * zoomOffset 变 NaN（瓦片 URL 里的 {z} 变成 "NaN"，全部 404）。因此只传有值的键。
 */
function tileLayerOptions(cfg: TileConfig): L.TileLayerOptions {
  const options: L.TileLayerOptions = { attribution: cfg.attribution, maxZoom: cfg.maxZoom }
  if (cfg.subdomains !== undefined) options.subdomains = cfg.subdomains
  if (cfg.tileSize !== undefined) options.tileSize = cfg.tileSize
  if (cfg.zoomOffset !== undefined) options.zoomOffset = cfg.zoomOffset
  return options
}

/** Only English Google basemaps are eligible for fallback. */
const FALLBACK_PROVIDERS: TileProvider[] = ['google-roadmap', 'google-satellite']
/** 连续多少张瓦片失败就判定该底图不可用 */
const TILE_ERROR_THRESHOLD = 3

function providerLabel(id: TileProvider): string {
  return providers.find((p) => p.id === id)?.label ?? id
}

/** 装配底图瓦片层（切换底图时整体替换；Google 需先异步换 session） */
async function applyBaseMap(preferred: TileProvider = provider.value) {
  if (!map) return
  const token = ++baseMapToken
  const candidates = [preferred, ...FALLBACK_PROVIDERS.filter((p) => p !== preferred)]

  for (const candidate of candidates) {
    try {
      const { cfg, used } = await resolveTileConfig('light', candidate)
      if (!map || token !== baseMapToken) return
      if (await mountBaseMap(cfg)) {
        if (!map || token !== baseMapToken) return
        if (used !== preferred) {
          provider.value = used
          setTileProvider(used)
          ElMessage.warning(`${providerLabel(preferred)} is unavailable. Switched to ${providerLabel(used)}.`)
        }
        return
      }
    } catch (error) {
      if (!map || token !== baseMapToken) return
      console.warn('[map] English basemap unavailable:', error instanceof Error ? error.message : error)
    }
  }
  if (map && token === baseMapToken) ElMessage.error('The English basemap could not load. Check your connection and select a map again.')
}

/** 挂载一层瓦片并探测可用性：首张瓦片加载成功即可用，连续失败超过阈值则卸载并返回 false */
function mountBaseMap(cfg: TileConfig): Promise<boolean> {
  return new Promise((resolve) => {
    if (!map) return resolve(false)
    if (tileLayer) {
      map.removeLayer(tileLayer)
      tileLayer = null
    }

    const layer = L.tileLayer(cfg.url, tileLayerOptions(cfg))
    let settled = false
    let errors = 0
    let timer: number | undefined

    const stop = (ok: boolean) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      layer.off('tileload', onLoad)
      layer.off('tileerror', onError)
      if (ok) tileLayer = layer
      else map?.removeLayer(layer)
      resolve(ok)
    }
    const onLoad = () => stop(true)
    const onError = () => {
      if (++errors >= TILE_ERROR_THRESHOLD) stop(false)
    }
    // 网络慢时不误判：超时前没有任何失败就认为可用
    timer = window.setTimeout(() => stop(errors === 0), 6000)
    layer.on('tileload', onLoad)
    layer.on('tileerror', onError)

    try {
      layer.addTo(map)
    } catch (error) {
      console.warn('[map] 底图挂载失败:', (error as Error).message)
      stop(false)
    }
  })
}

/**
 * 定位到「我」当前所在位置。
 * 具体定位能力已收敛到 `utils/geoLocation`（一次/Watch/缓存/手动选点统一出口），
 * 这里只负责把结果画到当前这张地图上——「旅行中」模式用的是同一个单例，避免两份实现行为不一致。
 */
function locateMe() {
  if (!map) return
  if (!isSupported()) {
    ElMessage.warning(tr('当前浏览器不支持定位'))
    return
  }
  geolocating.value = true
  locateOnce()
    .then((fix) => {
      if (!map) return
      drawMe(fix)
      map.setView([fix.lat, fix.lon], 15)
    })
    .catch((e: unknown) => {
      ElMessage.warning((e as Error).message || tr('定位失败，请检查系统定位与网络'))
    })
    .finally(() => {
      geolocating.value = false
    })
}

/** 画「我的位置」：精度圆 + 光点 marker */
function drawMe(fix: { lat: number; lon: number; accuracy: number }) {
  if (!map) return
  if (meLayer) map.removeLayer(meLayer)
  meLayer = L.layerGroup().addTo(map)
  L.circle([fix.lat, fix.lon], {
    radius: Math.max(fix.accuracy, 60),
    color: '#1d7afc',
    weight: 1,
    fillColor: '#1d7afc',
    fillOpacity: 0.12,
  }).addTo(meLayer)
  L.marker([fix.lat, fix.lon], {
    icon: L.divIcon({
      className: 'tm-me-wrap',
      html: '<div class="tm-me-dot"></div>',
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    }),
    zIndexOffset: 1000,
  })
    .bindTooltip(fix.accuracy ? `My location (±${Math.round(fix.accuracy)} m)` : 'My location', {
      direction: 'top',
      offset: [0, -12],
    })
    .addTo(meLayer)
}

function onProviderChange() {
  setTileProvider(provider.value)
  void applyBaseMap()
}

function initMap() {
  if (!mapEl.value || map) return
  map = L.map(mapEl.value, { zoomControl: true, attributionControl: true }).setView([48.8566, 2.3522], 5)
  void applyBaseMap()
  layerGroup = L.layerGroup().addTo(map)
  let previousWidth = 0, previousHeight = 0
  resizeObserver = new ResizeObserver(entries => {
    const { width, height } = entries[0].contentRect
    if (width > 0 && height > 0 && (width !== previousWidth || height !== previousHeight)) {
      map?.invalidateSize()
      render()
      syncSelected()
    }
    previousWidth = width
    previousHeight = height
  })
  resizeObserver.observe(mapEl.value)
}

function escapeAttr(value: string) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function render() {
  // A planner step can be hidden with v-show. Fitting bounds into zero pixels
  // produces an invalid Leaflet zoom and breaks the next stage on unmount.
  if (!map || !layerGroup || !mapEl.value?.clientWidth || !mapEl.value.clientHeight) return
  layerGroup.clearLayers()
  selected.value = null
  hoveredSegment.value = null
  focusedSegment.value = null

  const bounds: L.LatLngBounds = L.latLngBounds([])
  const singleDay = activeDays.value.length === 1

  activeDays.value.forEach((day, dayIdx) => {
    const points = validPoints(day)
    if (!points.length) return

    points.forEach((p, i) => {
      const color = CAT_COLOR[p.category || ''] || '#ff385c'
      const emoji = CAT_EMOJI[p.category || ''] || '📍'
      const showIndex = singleDay
      const icon = L.divIcon({
        className: 'tm-pin-wrap',
        html: `<div class="tm-pin${props.draft ? ' is-draft' : ''}" style="--pin:${color}" role="img" aria-label="${escapeAttr(englishMapPlaceLabel(p))}">${
          showIndex ? `<span class="tm-pin-idx">${i + 1}</span>` : ''
        }<span class="tm-pin-emoji">${emoji}</span></div>`,
        iconSize: [34, 34],
        iconAnchor: [17, 34],
      })
      // No `title`: the browser's own tooltip would show a second, unstyled label.
      const marker = L.marker([p.lat, p.lon], { icon, keyboard: true }).addTo(layerGroup!)
      const tooltipText = document.createElement('span')
      tooltipText.textContent = englishMapPlaceLabel(p)
      marker.bindTooltip(tooltipText, { direction: 'auto', offset: [0, -20], className: 'tm-point-tooltip' })
      marker.on('click', () => {
        selected.value = {
          point: p,
          index: i,
          total: points.length,
          date: day.date,
        }
        if (p.id !== undefined) emit('select-place', p.id)
      })
      bounds.extend([p.lat, p.lon])
    })

    // Straight dashed connectors show the order of stops, not estimated road routes.
    for (let i = 0; i < points.length - 1; i++) {
      const from = points[i], to = points[i + 1]
      const coordinates: L.LatLngTuple[] = [[from.lat, from.lon], [to.lat, to.lon]]
      const color = dayIdx % 2 === 0 ? '#16284B' : '#B49A58'
      L.polyline(coordinates, { color, weight: 3, opacity: 0.65, dashArray: '6 9', interactive: false }).addTo(layerGroup!)
      // A wider transparent stroke makes short segments easy to click and focus.
      const link = L.polyline(coordinates, { color, weight: 18, opacity: 0, className: 'tm-route-link' }).addTo(layerGroup!)
      const segment = from.transport_to_next
      const adjacent = day.items.indexOf(to) === day.items.indexOf(from) + 1
      const matching = (!segment?.from || segment.from === from.name) && (!segment?.to || segment.to === to.name)
      const mode = adjacent && matching ? segment?.mode : undefined
      const open = () => window.open(segmentDirectionsUrl(from, to, mode), '_blank', 'noopener,noreferrer')
      link.on('click', open)
      const preview = { from, to }
      link.on('mouseover', () => { hoveredSegment.value = preview })
      link.on('mouseout', () => { hoveredSegment.value = null })
      const label = 'From: ' + englishMapPlaceLabel(from) + ' → To: ' + englishMapPlaceLabel(to)
      const element = link.getElement()
      if (element) {
        element.setAttribute('role', 'link')
        element.setAttribute('tabindex', '0')
        element.setAttribute('aria-label', label)
        element.addEventListener('focus', () => { focusedSegment.value = preview })
        element.addEventListener('blur', () => { focusedSegment.value = null })
        element.addEventListener('keydown', event => {
          if ('key' in event && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); open() }
        })
      }
    }
  })

  // Stays: on a single day, only the one(s) covering that night; otherwise all located stays.
  for (const stay of props.lodgings || []) {
    if (!Number.isFinite(stay.lat) || !Number.isFinite(stay.lon)) continue
    const day = localDate.value
    if (day && stay.check_in && stay.check_out && !(stay.check_in.slice(0, 10) <= day && day <= stay.check_out.slice(0, 10))) continue
    const label = stayLabel(stay)
    const icon = L.divIcon({ className: 'tm-pin-wrap', html: `<div class="tm-home" role="img" aria-label="${escapeAttr(label)}">🏠</div>`, iconSize: [30, 30], iconAnchor: [15, 15] })
    const marker = L.marker([stay.lat as number, stay.lon as number], { icon, zIndexOffset: -100 }).addTo(layerGroup!)
    const tip = document.createElement('span')
    tip.textContent = label
    marker.bindTooltip(tip, { direction: 'auto', offset: [0, -14], className: 'tm-point-tooltip' })
    bounds.extend([stay.lat as number, stay.lon as number])
  }

  if (!bounds.isValid()) return
  if (bounds.getNorthEast().equals(bounds.getSouthWest())) {
    map.setView(bounds.getCenter(), 13)
  } else {
    map.fitBounds(bounds, { padding: [40, 40] })
  }
}

function syncSelected() {
  selected.value = null
  if (props.selectedId === undefined) return
  for (const day of activeDays.value) {
    const points = validPoints(day), index = points.findIndex(p => p.id === props.selectedId)
    if (index < 0) continue
    const point = points[index]
    selected.value = { point, index, total: points.length, date: day.date }
    map?.panTo([point.lat, point.lon], { animate: false })
    break
  }
}
watch(() => props.selectedId, syncSelected)

function pickDate(date: string) {
  localDate.value = date
  emit('select-date', date)
}

function openInMap() {
  if (!selected.value) return
  const p = selected.value.point
  window.open(mapMarkerUrl({ lat: p.lat, lon: p.lon, name: p.name }), '_blank', 'noopener')
}

function move(direction: -1 | 1) {
  if (!selected.value) return
  emit('move-place', {
    date: selected.value.date,
    index: selected.value.index,
    direction,
    name: selected.value.point.name,
  })
  const next = selected.value.index + direction
  if (next >= 0 && next < selected.value.total) selected.value.index = next
}

watch(
  () => props.activeDate,
  (v) => {
    if (v !== undefined && v !== localDate.value) localDate.value = v
  }
)

watch(
  () => [props.days, localDate.value, locale.value, props.draft, props.lodgings],
  async () => {
    await nextTick()
    render()
    syncSelected()
  },
  { deep: true }
)

onMounted(async () => {
  await nextTick()
  initMap()
  render()
  syncSelected()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  baseMapToken++ // 使飞行中的底图 session 请求结果失效
  map?.remove()
  map = null
  tileLayer = null
  meLayer = null
})
</script>

<style scoped>
.trip-map {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  min-height: 260px;
}
.tm-tabs {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.tm-tab {
  border: 1px solid var(--tt-border, #e6e6e6);
  background: var(--tt-surface, #fff);
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 12px;
  cursor: pointer;
  color: var(--tt-text-secondary, #666);
  font-family: inherit;
  transition: all 0.15s;
}
.tm-tab:hover {
  border-color: var(--tt-primary, var(--tt-primary));
}
.tm-tab.on {
  background: var(--tt-primary, var(--tt-primary));
  border-color: var(--tt-primary, var(--tt-primary));
  color: #fff;
  font-weight: 700;
}
.tm-tab-date {
  opacity: 0.75;
  margin-left: 4px;
}
/* 底图 / 定位工具栏 */
.tm-tools {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}
.tm-tool {
  font-family: inherit;
  font-size: 12px;
  color: var(--tt-ink, #333);
  background: var(--tt-surface, #fff);
  border: 1px solid var(--tt-border, #e6e6e6);
  border-radius: 999px;
  padding: 3px 10px;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s;
}
.tm-tool:hover:not(:disabled) {
  border-color: var(--tt-primary, var(--tt-primary));
  color: var(--tt-primary, var(--tt-primary));
}
.tm-tool:disabled {
  opacity: 0.6;
  cursor: progress;
}
.tm-base-select {
  font-family: inherit;
  font-size: 12px;
  color: var(--tt-ink, #333);
  background: var(--tt-surface, #fff);
  border: 1px solid var(--tt-border, #e6e6e6);
  border-radius: 999px;
  padding: 3px 8px;
  cursor: pointer;
  max-width: 210px;
}
.tm-base-select:hover {
  border-color: var(--tt-primary, var(--tt-primary));
}
.tm-body {
  position: relative;
  flex: 1;
  min-height: 200px;
  border-radius: var(--tt-radius-lg, 16px);
  overflow: hidden;
}
.tm-leg-preview{position:absolute;left:12px;bottom:12px;z-index:500;width:280px;max-width:calc(100% - 24px);box-sizing:border-box;padding:12px 14px;border:1px solid var(--tt-border,#DFDFD8);border-radius:8px;background:var(--tt-surface,#FFFDF8);box-shadow:0 4px 16px rgb(22 40 75 / .12);color:var(--tt-ink,#16284B);pointer-events:none}
.tm-leg-row{display:grid;grid-template-columns:38px minmax(0,1fr);gap:10px;align-items:start;margin:3px 0 9px}
.tm-leg-row>span{font-size:11px;line-height:1.6;color:var(--tt-text-secondary)}
.tm-leg-row>strong{font-size:13px;font-weight:600;line-height:1.5;white-space:normal;overflow-wrap:anywhere}
.tm-leg-preview p{margin:8px 0 0;padding-top:8px;border-top:1px solid var(--tt-border);font-size:10px;line-height:1.5;color:var(--tt-text-secondary)}
.tm-canvas {
  width: 100%;
  height: 100%;
  min-height: 200px;
}
/* 左下角浮层容器：行程分析 + 缺坐标提示 */
.tm-bottom {
  position: absolute;
  left: 8px;
  bottom: 8px;
  z-index: 400;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  max-width: calc(100% - 16px);
}
.tm-empty {
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  background: rgba(255, 255, 255, 0.94);
  border-radius: 10px;
  padding: 5px 10px;
  font-size: 12px;
  color: var(--tt-text-secondary, #717171);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.1);
}
.tm-empty-btn {
  border: 1px solid var(--tt-primary, var(--tt-primary));
  background: var(--tt-primary, var(--tt-primary));
  color: #fff;
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
}
.tm-empty-btn:disabled {
  opacity: 0.6;
  cursor: progress;
}
.tm-card {
  position: absolute;
  top: 8px;
  right: 8px;
  z-index: 500;
  width: min(280px, calc(100% - 40px));
  max-height: calc(100% - 16px);
  overflow-y: auto;
  background: rgba(255, 255, 255, 0.97);
  border: 1px solid var(--tt-border-light, #eee);
  border-radius: 12px;
  padding: 10px 12px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.12);
  font-size: 12px;
}
.tm-card-photo { margin-top: 10px; border-radius: 6px; }
.tm-card-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 6px;
}
.tm-card-name {
  font-weight: 800;
  font-size: 13px;
  color: var(--tt-ink, #222);
}
.tm-card-close {
  border: none;
  background: none;
  cursor: pointer;
  color: var(--tt-text-muted, #aaa);
  font-size: 12px;
  padding: 0;
}
.tm-card-line {
  color: var(--tt-text-muted, #999);
  margin-top: 3px;
}
.tm-card-desc {
  color: var(--tt-text-secondary, #666);
  line-height: 1.6;
  margin: 5px 0 0;
}
.tm-card-tip {
  color: #b26a00;
  background: #fff8e1;
  border-radius: 6px;
  padding: 4px 8px;
  margin-top: 5px;
  line-height: 1.5;
}
.tm-card-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 8px;
}
.tm-card-btn {
  border: 1px solid var(--tt-border, #e6e6e6);
  background: var(--tt-surface);
  border-radius: 999px;
  padding: 3px 9px;
  font-size: 11px;
  cursor: pointer;
  font-family: inherit;
  color: var(--tt-ink, #333);
}
.tm-card-btn:hover:not(:disabled) {
  border-color: var(--tt-primary, var(--tt-primary));
  color: var(--tt-primary, var(--tt-primary));
}
.tm-card-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>

<style>
/* 标点与连线标签（divIcon / tooltip 不是 scoped 子元素，需全局） */
.tm-pin {
  position: relative;
  width: 34px;
  height: 34px;
  border-radius: 50% 50% 50% 6px;
  background: var(--pin, var(--tt-primary));
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 15px;
  color: #fff;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
  transform: rotate(-45deg);
}
.tm-pin-emoji {
  transform: rotate(45deg);
}
.tm-pin-idx {
  position: absolute;
  top: -5px;
  right: -5px;
  transform: rotate(45deg);
  background: var(--tt-surface);
  color: var(--tt-ink);
  font-size: 10px;
  font-weight: 800;
  line-height: 1;
  border-radius: 50%;
  width: 15px;
  height: 15px;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
}
.tm-route-link { cursor: pointer; }
.tm-route-link:focus-visible { outline: none; stroke-opacity: .3; }
/* One horizontal line; long names end with an ellipsis instead of wrapping letter by letter. */
.tm-point-tooltip{max-width:min(260px,calc(100vw - 48px));white-space:nowrap;overflow:hidden;text-overflow:ellipsis;writing-mode:horizontal-tb}
/* Draft stops: dashed outline until the plan is applied. */
.tm-home{width:30px;height:30px;border-radius:50%;background:#fff;border:2px solid #16284b;display:flex;align-items:center;justify-content:center;font-size:15px;box-shadow:0 2px 6px rgba(0,0,0,.25)}
.tm-pin.is-draft{background:#fffaf0;color:var(--pin);border:2px dashed var(--pin);box-shadow:0 1px 4px rgba(0,0,0,.18)}
/* 「我的位置」光点 */
.tm-me-dot {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #1d7afc;
  border: 3px solid #fff;
  box-shadow: 0 0 0 3px rgba(29, 122, 252, 0.3), 0 1px 6px rgba(0, 0, 0, 0.3);
}
</style>

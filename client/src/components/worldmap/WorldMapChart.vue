<template>
  <div class="wm-chart">
    <div ref="el" class="wm-canvas" />

    <!-- 底图切换：Google 不可用（未启用 API / 超配额）时可手动切到其它全球底图 -->
    <select
      v-if="providers.length > 1"
      v-model="provider"
      class="wm-base-select"
      :title="t('切换底图')"
      @change="onProviderChange"
    >
      <option v-for="p in providers" :key="p.id" :value="p.id">{{ t(p.label) }}</option>
    </select>

    <div v-if="mapError" class="wm-chart-msg">{{ t("地图加载失败：") }}{{ t(mapError) }}</div>
    <div v-else-if="!bubbles.length && !spots.length" class="wm-chart-msg">{{ t("没有符合条件的旅行目的地，试试放宽筛选 ✈️") }}</div>
    <div v-else-if="regionLoading" class="wm-region-loading">{{ t("正在加载行政区域板块…") }}</div>
  </div>
</template>

<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
/**
 * 世界地图（Leaflet + Google 官方底图）。
 *
 * 底图走 Google Maps Platform 的 Map Tiles API（`@/utils/googlemaps` 换取 session，
 * `@/utils/mapTile` 拼装瓦片地址），未配置 key / 超配额时沿用统一的降级链路
 * （Google English map / satellite），并允许用户手动切换底图。
 *
 * 交互数据仍由父级传入：
 *   · world  层级 → 国家箭头标点（颜色按大洲、统一尺寸）
 *   · country 层级 → 城市点位（颜色按首个类别）
 * 瓦片底图没有矢量国界，「点击国家区域」由箭头点击替代。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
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
import {
  colorForCategory,
  colorForContinent,
  loadJSON,
  type CountryBubble,
  type CitySpot,
} from '@/utils/worldTravel'
import {
  isoForCountry,
  loadAdmin1,
  loadWorldGeo,
  normName,
  pointInFeature,
  regionName,
} from '@/utils/boundaries'

const props = withDefaults(
  defineProps<{
    bubbles: CountryBubble[]
    spots: CitySpot[]
    level: 'world' | 'country'
    /** 当前聚焦国家（中文名）：国家层级据此查一级行政区 */
    countryName?: string
    highlight?: { lat: number; lon: number; name: string } | null
  }>(),
  { highlight: null, countryName: '' },
)

const emit = defineEmits<{
  (e: 'select-country', name: string): void
  (e: 'select-city', city: string, country: string): void
}>()

/** 世界视野：赤道偏北，能同时看到欧洲与美洲 */
const WORLD_CENTER: L.LatLngTuple = [20, 10]
const WORLD_ZOOM = 2

const el = ref<HTMLElement | null>(null)
const mapError = ref('')
/** 行政区边界拉取中（国家层级才有） */
const regionLoading = ref(false)

let map: L.Map | null = null
let tileLayer: L.TileLayer | null = null
/** 气泡 / 点位图层 */
let dataLayer: L.LayerGroup | null = null
/** 高亮脉冲图层 */
let highlightLayer: L.LayerGroup | null = null
/** 地区板块图层（国家面 / 一级行政区面；无数据底噪层 + 有数据交互层） */
let regionLayer: L.FeatureGroup | null = null
/** 渲染令牌：边界数据是异步的，过期的结果直接丢弃 */
let renderToken = 0
let resizeObs: ResizeObserver | null = null
let themeObs: MutationObserver | null = null
/** 底图令牌：异步换取 Google session 期间若又切换底图则丢弃旧结果 */
let baseMapToken = 0
/** 是否已做过首次渲染（之后保持用户的缩放/平移位置） */
let inited = false
let renderedLevel: 'world' | 'country' = 'world'

function clearRegion() {
  if (!regionLayer) return
  regionLayer.remove()
  regionLayer = null
}

/* ---------------- 名称桥接 ---------------- */

let en2zhCache: Map<string, string> | null = null

/** Natural Earth 英文名 → 项目中文名（name_map.json） */
async function loadEn2Zh(): Promise<Map<string, string>> {
  if (en2zhCache) return en2zhCache
  try {
    const list = await loadJSON<{ zh: string; en: string }[]>('name_map')
    en2zhCache = new Map(list.map((m) => [m.en, m.zh]))
  } catch {
    en2zhCache = new Map()
  }
  return en2zhCache
}

const providers = availableProviders()
const provider = ref<TileProvider>(getTileProvider())

function currentTheme(): 'light' | 'dark' {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
}

interface Pal {
  bubbleBorder: string
  /** 无数据地区的填充 / 描边 */
  emptyFill: string
  emptyBorder: string
  /** 板块描边（贴合 Google 底图） */
  regionBorder: string
}
function palette(): Pal {
  const dark = currentTheme() === 'dark'
  return {
    bubbleBorder: dark ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.95)',
    emptyFill: dark ? '#2a2622' : '#eceff3',
    emptyBorder: dark ? 'rgba(255,255,255,.14)' : 'rgba(120,120,120,.28)',
    regionBorder: dark ? 'rgba(255,255,255,.6)' : 'rgba(255,255,255,.95)',
  }
}

/* ---------------- 底图 ---------------- */

/**
 * 底图配置 → Leaflet 选项。
 * ⚠️ 不能把 `undefined` 透传给 L.tileLayer：setOptions 会用 undefined 覆盖默认值，
 * 导致 subdomains.length 抛错（整层瓦片不渲染）、zoomOffset 变 NaN（{z} 变成 "NaN" 全部 404）。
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
      const { cfg, used } = await resolveTileConfig(currentTheme(), candidate)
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
      console.warn(t('[worldmap] 底图挂载失败:'), (error as Error).message)
      stop(false)
    }
  })
}

function onProviderChange() {
  setTileProvider(provider.value)
  void applyBaseMap()
}

/* ---------------- 数据图层 ---------------- */

function fitCountry() {
  if (!map) return
  const pts = props.spots.filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon))
  if (!pts.length) {
    map.setView(WORLD_CENTER, WORLD_ZOOM)
    return
  }
  map.fitBounds(L.latLngBounds(pts.map((s) => [s.lat, s.lon] as L.LatLngTuple)), {
    padding: [40, 40],
    maxZoom: 12,
  })
}

/** 无数据的地区（板块底噪）样式 */
function emptyRegionStyle(pal: Pal): L.PathOptions {
  return { color: pal.emptyBorder, weight: 0.6, fillColor: pal.emptyFill, fillOpacity: 0.55 }
}

/**
 * 建板块图层：无数据的地区单独一层且不可交互，有数据的地区一层可 hover / 点击。
 *
 * ⚠️ 两个细节：
 *   · `interactive` 必须给图层而不是 style（style 里的 interactive 不会被 Leaflet 采纳）
 *   · 先建空层再 addData：onEachFeature 在构造期间就执行，直接传数据会在回调里碰到未初始化的 layer 变量
 */
function buildRegionLayer(
  features: any[],
  pal: Pal,
  styleFor: (f: any) => L.PathOptions | null,
  bindFor: (f: any, l: L.Layer, reset: () => void) => void,
): L.FeatureGroup {
  const group = L.featureGroup()
  const miss = features.filter((f) => !styleFor(f))
  const hit = features.filter((f) => Boolean(styleFor(f)))
  const fc = (list: any[]) => ({ type: 'FeatureCollection', features: list }) as any

  if (miss.length) {
    L.geoJSON(fc(miss), {
      interactive: false,
      style: () => emptyRegionStyle(pal),
    }).addTo(group)
  }
  if (hit.length) {
    const hitLayer = L.geoJSON(undefined, {
      style: (f: any) => styleFor(f) ?? emptyRegionStyle(pal),
      onEachFeature: (f: any, l: L.Layer) => bindFor(f, l, () => hitLayer.resetStyle(l)),
    })
    // 先 addData 再入图层组：此时 hitLayer 已初始化，回调里可以安全引用它
    hitLayer.addData(fc(hit))
    hitLayer.addTo(group)
  }
  return group
}

/** 给板块挂 tooltip / 悬停高亮 / 点击回调 */
function bindRegion(l: L.Layer, text: string, baseFill: number, reset: () => void, onClick: () => void) {
  const tip = document.createElement('span')
  tip.textContent = text
  l.bindTooltip(tip, { className: 'wm-tip', sticky: true })
  l.on('mouseover', () => (l as L.Path).setStyle({ weight: 2.6, fillOpacity: Math.min(0.92, baseFill + 0.18) }))
  l.on('mouseout', reset)
  l.on('click', onClick)
}

/** 世界层级：国家板块着色（choropleth），有目的地的国家按大洲色 + 数量深浅填充 */
async function renderWorldRegions(token: number): Promise<boolean> {
  const geo = await loadWorldGeo()
  if (token !== renderToken || !map) return false
  if (!geo) return false

  const pal = palette()
  const byZh = new Map<string, CountryBubble>()
  const byEn = new Map<string, CountryBubble>()
  for (const b of props.bubbles) {
    byZh.set(b.name, b)
    const en = normName(b.nameEn)
    if (en) byEn.set(en, b)
  }
  // geojson 用 Natural Earth 英文名，项目数据用中文名：经 name_map 搭桥
  const en2zh = await loadEn2Zh()

  const maxCount = props.bubbles.reduce((m, b) => Math.max(m, b.count), 1)
  const fillFor = (b: CountryBubble) => 0.34 + 0.48 * Math.sqrt(b.count / maxCount)

  for (const f of geo.features as any[]) {
    const raw = String(f?.properties?.name ?? '')
    const zh = en2zh.get(raw) ?? ''
    const b = byEn.get(normName(raw)) ?? (zh ? byZh.get(zh) : undefined)
    f.properties._bubble = b ?? undefined
  }

  const group = buildRegionLayer(
    geo.features as any[],
    pal,
    (f) => {
      const b = f?.properties?._bubble as CountryBubble | undefined
      if (!b) return null
      const color = colorForContinent(b.continent)
      return { color, weight: 1.4, fillColor: color, fillOpacity: fillFor(b) }
    },
    (f, l, reset) => {
      const b = f?.properties?._bubble as CountryBubble | undefined
      if (!b) return
      bindRegion(
        l,
        `${b.nameEn || b.name} · ${b.count} places / ${b.cityCount} cities`,
        fillFor(b),
        reset,
        () => emit('select-country', b.name),
      )
    },
  )
  group.addTo(map)
  regionLayer = group
  return true
}

/** 国家层级：一级行政区板块着色（城市点落入哪个区，该区就上色） */
async function renderAdmin1Regions(token: number): Promise<boolean> {
  const zh = props.countryName || props.spots[0]?.country || ''
  const en = props.spots[0]?.countryEn || ''
  if (!zh && !en) return false

  regionLoading.value = true
  const iso = await isoForCountry(zh, en)
  const adm1 = iso ? await loadAdmin1(iso) : null
  if (token !== renderToken) return false
  regionLoading.value = false
  if (!adm1 || !map) return false

  const pal = palette()
  const cities = props.spots.filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon))
  // 区 → 落入其中的城市（用下标做 key，避免 feature 引用不一致）
  const byRegion = new Map<number, CitySpot[]>()
  const features = adm1.features as any[]
  features.forEach((f: any, i: number) => {
    const hit = cities.filter((s) => pointInFeature(s.lat, s.lon, f))
    f.properties._idx = i
    if (hit.length) byRegion.set(i, hit)
  })

  const fillFor = (list: CitySpot[]) => {
    const total = list.reduce((n, s) => n + s.count, 0)
    return Math.min(0.8, 0.36 + total * 0.08)
  }
  const colorFor = (list: CitySpot[]) => {
    const top = [...list].sort((a, b) => b.count - a.count)[0]
    return colorForCategory(top.categories[0]) || colorForContinent(top.continent)
  }

  const group = buildRegionLayer(
    features,
    pal,
    (f) => {
      const list = byRegion.get(f?.properties?._idx ?? -1)
      if (!list?.length) return null
      return {
        color: pal.regionBorder,
        weight: 1.2,
        fillColor: colorFor(list),
        fillOpacity: fillFor(list),
      }
    },
    (f, l, reset) => {
      const list = byRegion.get(f?.properties?._idx ?? -1)
      if (!list?.length) return
      const total = list.reduce((n, s) => n + s.count, 0)
      const top = [...list].sort((a, b) => b.count - a.count)[0]
      bindRegion(
        l,
        `${regionName(f)} · ${total} places${list.length > 1 ? ` / ${list.length} cities` : ''}`,
        fillFor(list),
        reset,
        () => emit('select-city', top.city, top.country),
      )
    },
  )
  group.addTo(map)
  group.bringToBack()
  regionLayer = group
  return true
}

/** 板块上的城市标记：尺寸随地点数递增，白边 + hover 放大，叠在色块上也好找 */
function renderCityDots() {
  if (!dataLayer) return
  const pal = palette()
  for (const s of props.spots) {
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue
    const color = colorForCategory(s.categories[0]) || colorForContinent(s.continent)
    const radius = Math.min(13, 7 + Math.sqrt(Math.max(1, s.count)) * 1.6)
    const dot = L.circleMarker([s.lat, s.lon], {
      radius,
      color: pal.bubbleBorder,
      weight: 2,
      fillColor: color,
      fillOpacity: 0.95,
    })
    const tip = document.createElement('span')
    tip.textContent = s.count > 1 ? `${s.city} · ${s.count} places` : s.city
    dot.bindTooltip(tip, { className: 'wm-tip', direction: 'top', offset: [0, -8], sticky: true })
    dot.on('mouseover', () => dot.setStyle({ radius: radius + 2, weight: 2.5 }))
    dot.on('mouseout', () => dot.setStyle({ radius, weight: 2 }))
    dot.on('click', () => emit('select-city', s.city, s.country))
    dot.bringToFront()
    dot.addTo(dataLayer)
  }
}

/** 边界数据不可用时的降级渲染：世界 → 水滴 pin，国家 → 气泡圆点 */
function renderFallbackMarkers(worldMode: boolean) {
  if (!dataLayer) return
  const pal = palette()
  if (worldMode) {
    for (const b of props.bubbles) {
      if (!Number.isFinite(b.lat) || !Number.isFinite(b.lon)) continue
      L.marker([b.lat, b.lon], {
        icon: L.divIcon({
          className: 'wm-pin-wrap',
          html: `<div class="wm-pin" style="--pin:${colorForContinent(b.continent)}"></div>`,
          iconSize: [22, 22],
          iconAnchor: [11, 27],
        }),
        title: b.nameEn || b.name,
        alt: b.nameEn || b.name,
        keyboard: false,
      })
        .bindTooltip(`${b.nameEn || b.name} (${b.count})`, { className: 'wm-tip', direction: 'top', offset: [0, -24], sticky: true })
        .on('click', () => emit('select-country', b.name))
        .addTo(dataLayer)
    }
    return
  }
  for (const s of props.spots) {
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue
    const color = colorForCategory(s.categories[0]) || colorForContinent(s.continent)
    L.circleMarker([s.lat, s.lon], {
      radius: Math.min(24, 8 + Math.sqrt(s.count) * 2.6) / 2,
      color: pal.bubbleBorder,
      weight: 1.2,
      fillColor: color,
      fillOpacity: 0.95,
    })
      .bindTooltip(s.count > 1 ? `${s.city} · ${s.count} places` : s.city, {
        className: 'wm-tip',
        direction: 'top',
        offset: [0, -4],
        sticky: true,
      })
      .on('click', () => emit('select-city', s.city, s.country))
      .addTo(dataLayer)
  }
}

async function render(force = false) {
  if (!map || !dataLayer || !highlightLayer) return
  const token = ++renderToken
  const levelChanged = renderedLevel !== props.level
  const worldMode = props.level === 'world'

  dataLayer.clearLayers()
  clearRegion()

  // 板块渲染失败必须降级到点位，不能把异常抛成 unhandled rejection
  let ok = false
  try {
    ok = worldMode ? await renderWorldRegions(token) : await renderAdmin1Regions(token)
  } catch (error) {
    console.warn(t('[worldmap] 板块渲染失败，降级为点位:'), (error as Error).stack || error)
    ok = false
  }
  if (token !== renderToken || !map) return

  if (!ok) renderFallbackMarkers(worldMode)
  else if (!worldMode) renderCityDots()

  // 高亮：脉冲光圈（对应旧版 echarts 的 effectScatter 涟漪）
  highlightLayer.clearLayers()
  if (props.highlight) {
    const { lat, lon } = props.highlight
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      L.marker([lat, lon], {
        interactive: false,
        zIndexOffset: 800,
        icon: L.divIcon({
          className: 'wm-pulse-wrap',
          html: '<div class="wm-pulse"></div>',
          iconSize: [16, 16],
          iconAnchor: [8, 8],
        }),
      }).addTo(highlightLayer)
    }
  }

  // 视野：世界态只在首次 / 切层级时重置；国家态聚焦到板块（失败则退回点位范围）
  if (worldMode) {
    if (!inited || force || levelChanged) map.setView(WORLD_CENTER, WORLD_ZOOM)
  } else if (regionLayer) {
    const bounds = regionLayer.getBounds()
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 9 })
  } else {
    fitCountry()
  }

  inited = true
  renderedLevel = props.level
}

// 只在数据"签名"变化时重绘：避免 deep watch 逐项深比较数百个对象
const dataSignature = () =>
  [
    props.level,
    props.countryName,
    props.bubbles.length,
    props.bubbles[0]?.name ?? '',
    props.bubbles[0]?.count ?? 0,
    props.spots.length,
    props.spots[0]?.city ?? '',
    props.highlight ? `${props.highlight.lat},${props.highlight.lon}` : '',
  ].join('|')

watch(dataSignature, () => render())

function initMap() {
  if (!el.value || map) return
  map = L.map(el.value, {
    minZoom: 1,
    maxZoom: 19,
    // 横向拖动跨过日界线时跳回，避免看到重复的"第二个世界"
    worldCopyJump: true,
    zoomControl: true,
    attributionControl: true,
  }).setView(WORLD_CENTER, WORLD_ZOOM)

  dataLayer = L.layerGroup().addTo(map)
  highlightLayer = L.layerGroup().addTo(map)
  void applyBaseMap()

  resizeObs = new ResizeObserver(() => map?.invalidateSize())
  resizeObs.observe(el.value)

  themeObs = new MutationObserver(() => {
    // Refresh map overlays when the interface theme changes.
    void applyBaseMap()
    render()
  })
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
}

onMounted(() => {
  try {
    initMap()
    render(true)
  } catch (e: any) {
    mapError.value = e?.message || t('未知错误')
  }
})

onBeforeUnmount(() => {
  resizeObs?.disconnect()
  resizeObs = null
  themeObs?.disconnect()
  themeObs = null
  baseMapToken++ // 使飞行中的底图 session 请求结果失效
  renderToken++ // 使飞行中的边界请求结果失效
  clearRegion()
  map?.remove()
  map = null
  tileLayer = null
  dataLayer = null
  highlightLayer = null
  inited = false
})
</script>

<style scoped>
.wm-chart {
  width: 100%;
  height: 100%;
  position: relative;
}
.wm-canvas {
  width: 100%;
  height: 100%;
  /* 底图瓦片到达前先铺一层主题底色，避免暗色模式下闪白 */
  background: var(--tt-surface-hover, #f3efec);
}
.wm-base-select {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 1100;
  font-family: var(--tt-font-sans, inherit);
  font-size: 12px;
  color: var(--tt-ink, #333);
  background: var(--tt-surface, #fff);
  border: 1px solid var(--tt-border, #e6e6e6);
  border-radius: 999px;
  padding: 4px 9px;
  max-width: 200px;
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
}
.wm-base-select:hover {
  border-color: var(--tt-primary, #ff385c);
}
.wm-region-loading {
  position: absolute;
  left: 50%;
  bottom: 16px;
  transform: translateX(-50%);
  z-index: 1100;
  font-size: 12px;
  color: var(--tt-ink, #333);
  background: var(--tt-surface, #fff);
  border: 1px solid var(--tt-border, #e6e6e6);
  border-radius: 999px;
  padding: 4px 12px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
  pointer-events: none;
}
.wm-chart-msg {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  color: var(--tt-text-secondary);
  font-size: 15px;
  padding: 24px;
  line-height: 1.8;
  pointer-events: none;
}
</style>

<style>
/* Leaflet 的 tooltip / divIcon 不受 scoped 约束，需全局定义 */
.wm-tip {
  background: var(--tt-surface, #fff);
  border: 1px solid var(--tt-border-light, #eee);
  border-radius: 8px;
  padding: 3px 9px;
  font-size: 12px;
  font-weight: 600;
  color: var(--tt-ink, #222);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.12);
}
.wm-tip::before {
  display: none;
}
[data-theme='dark'] .wm-tip {
  background: rgba(40, 34, 31, 0.95);
  border-color: rgba(255, 255, 255, 0.12);
  color: #f5f2f0;
}
.wm-pin-wrap {
  background: none;
  border: none;
}
.wm-pin {
  width: 22px;
  height: 22px;
  box-sizing: border-box;
  /* 左下角收成尖角，rotate(-45deg) 后朝下对准坐标点 */
  border-radius: 50% 50% 50% 5px;
  background: var(--pin, #ff385c);
  border: 2px solid rgba(255, 255, 255, 0.95);
  transform: rotate(-45deg);
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.3);
  transition: transform 0.15s ease, box-shadow 0.15s ease;
  cursor: pointer;
}
.wm-pin-wrap:hover .wm-pin {
  transform: rotate(-45deg) scale(1.18);
  box-shadow: 0 3px 9px rgba(0, 0, 0, 0.38);
}
.wm-pulse-wrap {
  background: none;
  border: none;
}
.wm-pulse {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #ff385c;
  border: 2px solid #fff;
  box-shadow: 0 0 0 0 rgba(255, 56, 92, 0.65);
  animation: wm-pulse 1.8s ease-out infinite;
}
@keyframes wm-pulse {
  0% {
    box-shadow: 0 0 0 0 rgba(255, 56, 92, 0.65);
  }
  70% {
    box-shadow: 0 0 0 18px rgba(255, 56, 92, 0);
  }
  100% {
    box-shadow: 0 0 0 0 rgba(255, 56, 92, 0);
  }
}
</style>

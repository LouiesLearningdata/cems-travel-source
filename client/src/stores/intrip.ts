import { defineStore } from 'pinia'
import { readCache, writeCache } from '@/utils/cache'
import {
  GeoLocationError,
  isSupported,
  locateOnce,
  manualFix,
  watchLocation,
  type GeoFix,
  type LatLon,
} from '@/utils/geoLocation'
import { reasonText, searchNearby, type NearbyPoi, type PoiKind } from '@/utils/places'
import { rankPois, type ScoredPoi } from '@/utils/rankPoi'

/** 上次选择的搜索条件：回到页面时恢复，避免每次重选半径 */
interface Prefs {
  kind: PoiKind
  radius: number
  openNow: boolean
}
const PREFS_KEY = 'intrip:prefs'
const DEFAULT_PREFS: Prefs = { kind: 'top_sights', radius: 1000, openNow: false }

interface State {
  /** 当前位置：once / watch / cache / manual 四种来源统一形态 */
  fix: GeoFix | null
  locating: boolean
  /** 定位失败原因：非 null 时 UI 展示手动选点引导 */
  locateError: string | null
  locateDetail: string
  follow: boolean
  prefs: Prefs
  pois: NearbyPoi[]
  scored: ScoredPoi[]
  loading: boolean
  /** 搜索失败的提示文案（成功且无结果时也会有对应文案） */
  notice: string | null
}

let unwatch: (() => void) | null = null
let locationVersion = 0
let searchVersion = 0
/** 相同参数的请求节流：避免切换 tab 回来就重新付费调一次 Places */
let lastQueryKey = ''
let lastQueryAt = 0
const THROTTLE_MS = 5000

function loadPrefs(): Prefs {
  return { ...DEFAULT_PREFS, ...(readCache<Partial<Prefs>>(PREFS_KEY) ?? {}) }
}

export const useInTripStore = defineStore('intrip', {
  state: (): State => ({
    fix: null,
    locating: false,
    locateError: null,
    locateDetail: '',
    follow: false,
    prefs: loadPrefs(),
    pois: [],
    scored: [],
    loading: false,
    notice: null,
  }),

  getters: {
    supported: () => isSupported(),
    hasFix: (s) => Boolean(s.fix),
    /** 地图标点时的精度文案：区分「准确定位」与「手动选点」 */
    accuracyLabel(s): string {
      if (!s.fix) return ''
      if (!s.fix.accuracy) return '手动选点'
      return s.fix.accuracy > 100 ? `信号偏弱（±${Math.round(s.fix.accuracy)} m）` : `±${Math.round(s.fix.accuracy)} m`
    },
  },

  actions: {
    /** 进入页面时清空上次位置，等待用户点击定位 */
    bootstrap() {
      this.clearLocation()
    },

    async locate(useFresh = false) {
      const version=++locationVersion
      if (!isSupported()) {
        this.locateError = '当前浏览器不支持定位，请手动选点'
        return
      }
      this.locating = true
      this.locateError = null
      this.locateDetail = ''
      try {
        const fix = await locateOnce({ useFresh, persist: false })
        if(version===locationVersion)this.fix=fix
      } catch (error) {
        if(version===locationVersion){
          this.locateError = (error as Error).message || '定位失败'
          this.locateDetail = error instanceof GeoLocationError ? error.detail : ''
        }
      } finally {
        if(version===locationVersion)this.locating = false
      }
    },

    /** 手动选点（地图中心），定位失败后的兜底入口 */
    setManualFix(center: LatLon) {
      locationVersion++
      this.stopFollow()
      this.locating = false
      this.fix = manualFix(center.lat, center.lon, { persist:false })
      this.locateError = null
      this.locateDetail = ''
      lastQueryAt = 0
    },

    /** 停止跟随（页面卸载时必须调用，否则 watchPosition 会常驻耗电） */
    stopFollow() {
      if (!this.follow) return
      unwatch?.()
      unwatch = null
      this.follow = false
    },

    toggleFollow() {
      if (this.follow) {
        unwatch?.()
        unwatch = null
        this.follow = false
        return
      }
      if (!isSupported()) {
        this.locateError = '当前浏览器不支持定位，请手动选点'
        return
      }
      this.follow = true
      this.locateError = null
      this.locateDetail = ''
      try { const stop = watchLocation(
        (fix) => {
          this.fix = fix
        },
        (error) => {
          this.locateError = error.message
          this.locateDetail = error.detail
          this.stopFollow()
        },
        { persist:false }
      ); unwatch=stop; if(!this.follow){stop();unwatch=null} } catch (error) { this.stopFollow(); this.locateError = error instanceof Error ? error.message : '定位暂不可用' }
    },

    setKind(kind: PoiKind) {
      this.prefs.kind = kind
      writeCache(PREFS_KEY, this.prefs)
    },
    setRadius(radius: number) {
      this.prefs.radius = radius
      writeCache(PREFS_KEY, this.prefs)
    },
    setOpenNow(openNow: boolean) {
      this.prefs.openNow = openNow
      writeCache(PREFS_KEY, this.prefs)
    },

    /**
     * 搜索周边。
     * @param planned 本次行程已有地点：name(小写) → { date, itemId }，用于打「已在计划」标记
     * @param nextStop 计划的下一站坐标，用于顺路加成
     */
    async search(opts?: { planned?: Map<string, { date: string; itemId: number }>; nextStop?: LatLon | null; force?: boolean }) {
      if (!this.fix) {
        this.notice = '还没有确定位置，请先定位或手动选点。'
        return
      }
      const here = { lat: this.fix.lat, lon: this.fix.lon }
      const key = `${here.lat.toFixed(4)},${here.lon.toFixed(4)},${this.prefs.kind},${this.prefs.radius},${this.prefs.openNow ? 1 : 0}`
      const now = Date.now()
      if (!opts?.force && key === lastQueryKey && now - lastQueryAt < THROTTLE_MS) return

      lastQueryKey = key
      lastQueryAt = now
      const version = ++searchVersion
      this.loading = true
      this.notice = null
      const result = await searchNearby({
        lat: here.lat,
        lon: here.lon,
        radius: this.prefs.radius,
        kind: this.prefs.kind,
        openNow: this.prefs.openNow,
      })
      if (version !== searchVersion) return
      this.loading = false
      this.pois = result.items
      if (result.source === 'none') {
        this.notice = reasonText(result.reason)
        this.scored = []
        return
      }
      this.scored = rankPois(result.items, { here, nextStop: opts?.nextStop ?? null, planned: opts?.planned })
      if (!this.scored.length) this.notice = '这个范围内暂时没有结果，试试放大半径或换一个分类。'
    },

    clearLocation() {
      locationVersion++
      searchVersion++
      lastQueryKey = ''
      lastQueryAt = 0
      this.stopFollow()
      Object.assign(this, { fix: null, locating: false, locateError: null, locateDetail: '', pois: [], scored: [], loading: false, notice: null })
    },

    reset() {
      this.clearLocation()
      this.$reset()
    },
  },
})

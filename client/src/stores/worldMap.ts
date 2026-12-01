import { defineStore } from 'pinia'
import { markRaw } from 'vue'
import {
  loadJSON,
  isMonthCovered,
  type TravelPlace,
  type TravelFestival,
  type TravelCountry,
  type CountryBubble,
  type CitySpot,
} from '@/utils/worldTravel'

interface TagItem {
  name: string
  count: number
}

/**
 * 查询索引（模块级、非响应式）。
 * 放在 Pinia state 外是为了避开 Vue 的 Proxy 包装——索引只被读取、从不变动，
 * 走响应式反而会让每次查询都多一层代理开销。数据加载后重建。
 */
let countryByName = new Map<string, TravelCountry>()
/** 国家级节庆：country → 覆盖月份集合 */
let nationalMonths = new Map<string, Set<number>>()
/** 城市级节庆：`country|city` → 覆盖月份集合 */
let cityMonths = new Map<string, Set<number>>()
/** 与 places 等长的预建搜索串（小写），避免每次筛选都重新拼接 + toLowerCase */
let searchHay: string[] = []

function buildIndexes(places: TravelPlace[], festivals: TravelFestival[], countries: TravelCountry[]) {
  countryByName = new Map(countries.map((c) => [c.name, c]))
  searchHay = places.map((p) =>
    `${p.name} ${p.city} ${p.country} ${p.intro} ${p.tags.join(' ')}`.toLowerCase(),
  )
  nationalMonths = new Map()
  cityMonths = new Map()
  for (const f of festivals) {
    const key = f.national ? f.country : `${f.country}|${f.city}`
    const target = f.national ? nationalMonths : cityMonths
    let set = target.get(key)
    if (!set) {
      set = new Set<number>()
      target.set(key, set)
    }
    for (const m of f.months || []) set.add(m)
  }
}

/** 该目的地在给定月份是否有节庆（国家级或本城市）→ O(1) 查表 */
function hasFestivalIn(p: TravelPlace, month: number): boolean {
  if (nationalMonths.get(p.country)?.has(month)) return true
  return !!cityMonths.get(`${p.country}|${p.city}`)?.has(month)
}

/** 筛选输入：state 的只读视图 */
interface FilterInput {
  ready: boolean
  keyword: string
  continent: string
  country: string
  month: number
  category: string
  tag: string
  places: TravelPlace[]
}

/** 应用全部筛选并剔除无坐标目的地（依赖索引，整体 O(n)） */
function filterDestinations(s: FilterInput): TravelPlace[] {
  if (!s.ready) return []
  const q = s.keyword.trim().toLowerCase()
  return s.places.filter((p, i) => {
    if (p.lat == null || p.lon == null) return false
    if (s.continent && p.continent !== s.continent) return false
    if (s.country && p.country !== s.country) return false
    if (s.category && p.category !== s.category) return false
    if (s.tag && !p.tags.includes(s.tag)) return false
    if (s.month) {
      if (!isMonthCovered(p.best, s.month) && !hasFestivalIn(p, s.month)) return false
    }
    if (q && !(searchHay[i] || '').includes(q)) return false
    return true
  })
}

export const useWorldMapStore = defineStore('worldMap', {
  state: () => ({
    ready: false,
    loading: false,
    error: '',
    places: [] as TravelPlace[],
    festivals: [] as TravelFestival[],
    countries: [] as TravelCountry[],
    /** GeoJSON region 英文名 → 中文（用于直接点击地图国家） */
    regionZh: {} as Record<string, string>,
    // 筛选条件
    keyword: '',
    continent: '',
    country: '',
    month: 0, // 0 = 不限
    category: '',
    tag: '',
  }),
  getters: {
    isFiltering(s) {
      return !!(s.keyword || s.continent || s.country || s.month || s.category || s.tag)
    },

    continents(s): string[] {
      const order = ['欧洲', '亚洲', '北美洲', '南美洲', '非洲', '大洋洲']
      const set = new Set(s.countries.map((c) => c.continent))
      return order.filter((c) => set.has(c)).concat([...set].filter((c) => !order.includes(c)))
    },

    categoryOptions(s): TagItem[] {
      const m = new Map<string, number>()
      for (const p of s.places) m.set(p.category, (m.get(p.category) || 0) + 1)
      return [...m.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count)
    },

    tagOptions(s): TagItem[] {
      const m = new Map<string, number>()
      for (const p of s.places) for (const t of p.tags) m.set(t, (m.get(t) || 0) + 1)
      return [...m.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 60)
    },

    countryOptions(s): { name: string; nameEn: string; continent: string; placeCount: number }[] {
      return s.countries
        .filter((c) => !s.continent || c.continent === s.continent)
        .map((c) => ({ name: c.name, nameEn: c.nameEn, continent: c.continent, placeCount: c.placeCount }))
        .sort((a, b) => b.placeCount - a.placeCount)
    },

    activeCountry(s): TravelCountry | null {
      if (!s.country) return null
      return s.countries.find((c) => c.name === s.country) || null
    },

    /** 应用全部筛选后的目的地（无坐标的排除） */
    filteredPlaces(s): TravelPlace[] {
      return filterDestinations(s)
    },

    /** 世界级气泡：按国家聚合筛选结果（复用 filteredPlaces，避免重复全量过滤） */
    bubbles(): CountryBubble[] {
      if (!this.ready) return []
      const sel = this.filteredPlaces
      const by = new Map<string, CountryBubble>()
      const citiesBy = new Map<string, Set<string>>()
      for (const p of sel) {
        const g = by.get(p.country)
        if (g) {
          g.count += 1
        } else {
          const co = countryByName.get(p.country)
          by.set(p.country, {
            name: p.country,
            nameEn: p.countryEn,
            continent: p.continent,
            lat: co?.lat ?? p.lat ?? 0,
            lon: co?.lon ?? p.lon ?? 0,
            count: 1,
            cityCount: 1,
          })
        }
        if (!citiesBy.has(p.country)) citiesBy.set(p.country, new Set())
        citiesBy.get(p.country)!.add(p.city)
      }
      for (const b of by.values()) b.cityCount = citiesBy.get(b.name)?.size ?? 1
      return [...by.values()].sort((a, b) => b.count - a.count)
    },

    /** 国家聚焦后的城市点位（同样复用 filteredPlaces） */
    spots(): CitySpot[] {
      if (!this.ready) return []
      const sel = this.filteredPlaces
      const by = new Map<string, CitySpot>()
      for (const p of sel) {
        const key = `${p.country}|${p.city}`
        const g = by.get(key)
        if (g) {
          g.count += 1
          if (!g.categories.includes(p.category)) g.categories.push(p.category)
        } else {
          by.set(key, {
            country: p.country,
            countryEn: p.countryEn,
            continent: p.continent,
            city: p.city,
            lat: p.lat ?? 0,
            lon: p.lon ?? 0,
            count: 1,
            categories: [p.category],
          })
        }
      }
      return [...by.values()]
    },
  },
  actions: {
    async load(force = false) {
      if (this.ready && !force) return
      if (this.loading) return
      this.loading = true
      this.error = ''
      try {
        const [places, festivals, countries, nameMap] = await Promise.all([
          loadJSON<TravelPlace[]>('destinations'),
          loadJSON<TravelFestival[]>('festivals'),
          loadJSON<TravelCountry[]>('countries'),
          loadJSON<{ zh: string; en: string }[]>('name_map'),
        ])
        // markRaw：这 4 份是加载后不再变动的只读数据集（655 目的地 + 545 节庆 + 115 国家），
        // 放进响应式 state 会被 Vue 逐层 Proxy 包装，每次筛选读取字段都要过一层代理。
        // 标记为原始对象后，赋值本身仍然触发 getter 重算，但读取不再有代理开销。
        this.places = markRaw(places)
        this.festivals = markRaw(festivals)
        this.countries = markRaw(countries)
        // 索引必须在 ready 置位前建好：getter 依赖 ready 触发重算
        buildIndexes(places, festivals, countries)
        const zh: Record<string, string> = {}
        for (const m of nameMap) zh[m.en] = m.zh
        this.regionZh = markRaw(zh)
        this.ready = true
      } catch (e: any) {
        this.error = e?.message || '数据加载失败，请稍后重试'
      } finally {
        this.loading = false
      }
    },
    resetFilters() {
      this.keyword = ''
      this.continent = ''
      this.country = ''
      this.month = 0
      this.category = ''
      this.tag = ''
    },
    clearCountry() {
      this.country = ''
    },
    festivalOfCountry(country: string): TravelFestival[] {
      return this.festivals.filter((f) => f.country === country)
    },
    festivalsOfPlace(country: string, city: string): TravelFestival[] {
      return this.festivals.filter(
        (f) => f.country === country && !f.national && f.city === city,
      )
    },
  },
})

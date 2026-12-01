import { t } from '@/i18n'
/**
 * 瑞士山区知识库（前端只读）。
 *
 * 数据文件：`public/data/travel/swiss-mountains/grisons.json`（州旅游局官方数据）。
 * 天气：不预先抓取，用户点开时才请求 /api/mountain/weather（官方页面优先、Open-Meteo 兜底）。
 */
export interface MountainTrailLite {
  id: string
  resortId: string
  resortNameZh: string
  nameZh: string
  nameEn: string
  sac: string | null
  distanceKm: number | null
  durationHours: number | null
  elevationGainM: number | null
  elevationLossM: number | null
  highestPointM: number | null
  liftStation: string | null
  bestMonths: number[] | null
  highlightsZh: string[]
  note: string | null
  lat: number | null
  lon: number | null
  url: string
}

export interface MountainResortLite {
  id: string
  nameZh: string
  nameLocal: string
  townZh: string
  altBaseM: number | null
  altTopM: number | null
  official: { siteUrl: string | null; weatherUrl: string | null; liftsUrl: string | null }
  accessZh: string
}

export interface SwissMountainResort extends MountainResortLite {
  trails: MountainTrailLite[]
  bestMonths?: number[]
  tags?: string[]
  introZh?: string
}

export interface SwissMountainKb {
  cantonNameZh: string
  cantonNameLocal: string
  updatedAt: string
  resorts: SwissMountainResort[]
}

interface KbFile {
  canton?: { nameZh?: string; nameLocal?: string }
  updatedAt?: string
  resorts: Array<SwissMountainResort>
}

const KB_URL = '/data/travel/swiss-mountains/grisons.json'
let cache: Promise<KbFile | null> | null = null

export function loadMountainKb(): Promise<KbFile | null> {
  if (!cache) {
    cache = fetch(KB_URL)
      .then((r) => (r.ok ? (r.json() as Promise<KbFile>) : null))
      .catch(() => null)
  }
  return cache
}

/** 按州（地区）维度读取知识库，供「地图 → 国家 → 地区 → 度假区 → 路线」浏览使用 */
export async function loadSwissMountains(): Promise<SwissMountainKb | null> {
  const kb = await loadMountainKb()
  if (!kb) return null
  return {
    cantonNameZh: kb.canton?.nameZh || '格劳宾登',
    cantonNameLocal: kb.canton?.nameLocal || 'Graubünden',
    updatedAt: kb.updatedAt || '',
    resorts: kb.resorts || [],
  }
}

/** 按 trail id 找到路线及其所属度假区 */
export async function findMountainTrail(
  trailId: string | null | undefined
): Promise<{ trail: MountainTrailLite; resort: MountainResortLite } | null> {
  if (!trailId) return null
  const kb = await loadMountainKb()
  if (!kb) return null
  for (const resort of kb.resorts) {
    const trail = resort.trails.find((t) => t.id === trailId)
    if (trail) {
      const { trails: _trails, ...rest } = resort
      return { trail, resort: rest }
    }
  }
  return null
}

export interface MountainWeatherDay {
  date?: string | null
  label?: string | null
  tempMax?: number | null
  tempMin?: number | null
  hourly?: { hour?: number; time?: string; temp?: number; tempMin?: number; tempMax?: number }[]
}

export interface MountainWeatherResult {
  resortId: string
  nameZh: string
  source: 'official' | 'open-meteo' | 'unavailable'
  note: string
  officialUrl: string | null
  liftsUrl: string | null
  siteUrl: string | null
  days: MountainWeatherDay[]
  stations?: { name: string | null; altitudeM: number | null; days: MountainWeatherDay[] }[]
  lifts?: { open: number; total: number } | null
  altitudeM?: number | null
  error?: string
}

/** 按需查询某度假区的天气（官方优先 + 兜底），失败时返回 source: 'unavailable' */
export async function fetchMountainWeather(resortId: string): Promise<MountainWeatherResult> {
  try {
    const res = await fetch(`/api/mountain/weather?resort=${encodeURIComponent(resortId)}`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json()) as MountainWeatherResult
  } catch (error) {
    return {
      resortId,
      nameZh: '',
      source: 'unavailable',
      note: (error as Error).message || '天气查询失败',
      officialUrl: null,
      liftsUrl: null,
      siteUrl: null,
      days: [],
    }
  }
}

/** 难度徽章文案 */
export function sacLabel(sac: string | null): string {
  if (sac === 'T1') return t('T1 轻松')
  if (sac === 'T2') return t('T2 中等')
  if (sac === 'T3') return t('T3 有挑战')
  return sac || t('未分级','Unrated')
}

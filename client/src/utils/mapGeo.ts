/**
 * 行程地点坐标补全（地理编码）。
 *
 * 地图模式打点依赖 `travel_itinerary.detail.lat/lon`；若生成时 LLM 未给出坐标、
 * 或数据来自坐标补全能力上线之前，地图上就没有任何标点（只剩底图）。
 * 这里按「search_query → 括号内外文名 → 去括号名称」×「带城市 / 不带城市」逐级检索。
 * 命中后还会做一次名称/地址重叠校验，避免地名过于宽泛时匹配到无关国家（实测过该问题）。
 */
import { searchGeo, type GeoPlace } from '@/utils/agentApi'

/** 地名中的通用词：这些词几乎所有地方都有，不能作为匹配依据 */
const GENERIC_WORDS = new Set([
  'district', 'museum', 'park', 'beach', 'castle', 'cathedral', 'monastery', 'airport',
  'palace', 'garden', 'gardens', 'square', 'market', 'street', 'house', 'gallery',
  'theatre', 'theater', 'tower', 'bridge', 'station', 'quarter', 'monument', 'church',
])

/** 去音标 + 转小写，便于比对（Gràcia ↔ gracia） */
function fold(s: string): string {
  return (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/**
 * 结果合理性校验：检索词里的「有辨识度的拉丁词」至少要有一个出现在结果名或地址里。
 * 纯中文检索词不做校验（无法可靠比对）。实测案例：「Gràcia District」经 Nominatim 检索
 * 会命中非洲某教堂，此类误匹配在此被拦下。
 *
 * Google（Places Text Search）结果可信度高，且会返回「中文名 + 本地化地址」
 * （如「圣家堂 / Carrer de Mallorca, 401, Barcelona」），拉丁词校验会误杀，故跳过。
 */
function isPlausible(query: string, hit: GeoPlace): boolean {
  if (hit.source === 'google') return true
  const words = fold(query)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 5 && !GENERIC_WORDS.has(w))
  if (!words.length) return true
  const target = fold(`${hit.name} ${hit.address}`)
  return words.some((w) => target.includes(w))
}

/**
 * 生成地理编码候选词（按命中概率从高到低）。
 * @param rawName 地点显示名，如「圣家堂 (Sagrada Família)」
 * @param city 所在城市（用于限定同名地点）
 * @param preferred 优先检索词（AI 生成的 search_query，通常是最规范的英文名）
 */
export function geoQueryCandidates(rawName: string, city = '', preferred = ''): string[] {
  const name = (rawName || '').trim()
  const pre = (preferred || '').trim()
  // 括号内的外文名：Nominatim 对中文名命中率低，外文名更准
  const foreign = [...name.matchAll(/[（(]([^）)]+)[）)]/g)]
    .map((m) => m[1].trim())
    .filter((s) => /[A-Za-z]/.test(s) && !/^https?:/i.test(s))
  const bare = name.replace(/[（(][^）)]*[）)]/g, '').trim()
  const cityTrim = (city || '').trim()

  const keys = [pre, ...foreign, bare].filter((k, i, arr) => k && arr.indexOf(k) === i)
  // 逐个词先带城市再做全局检索：既能消歧，又能在首个词即命中时少外呼
  const ordered: string[] = []
  for (const k of keys) {
    if (cityTrim) ordered.push(`${k}, ${cityTrim}`)
    ordered.push(k)
  }

  return ordered.filter((q, i, arr) => q && arr.indexOf(q) === i)
}

/** 逐级检索坐标；全部失败返回 null（不抛错，由调用方决定提示） */
export async function locatePlace(name: string, city = '', preferred = ''): Promise<GeoPlace | null> {
  for (const q of geoQueryCandidates(name, city, preferred)) {
    try {
      const res = await searchGeo(q, 1)
      const hit = res?.items?.[0]
      if (hit && Number.isFinite(hit.lat) && Number.isFinite(hit.lon) && isPlausible(q, hit)) return hit
    } catch {
      /* 单个候选词失败：继续尝试下一个 */
    }
  }
  return null
}

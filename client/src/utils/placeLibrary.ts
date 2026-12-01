import catalog from '../../../server/shared/place-catalog.json'
import { cemsDestinations } from '../data/cems-destinations'

/**
 * 平台资料库检索（旅行助手的首选信源）。
 *
 * 检索对象是平台已整理的地点知识库（已核实坐标、照片署名、官方来源）与目的地起步路线，
 * 全部本地完成、零配额。资料库没有覆盖的目的地或信息，由助手按 agentic 策略转 search_travel_info 兜底。
 */

export interface LibrarySource { name: string; url: string; kind: string; checkedAt: string }
export interface LibraryPhoto { url: string; page: string; author: string; license: string }
export interface LibraryPlace {
  id: string
  destination: string
  name: string
  localName: string
  region: string
  base: string
  description: string
  tags: string[]
  category: string
  indoor: boolean
  latitude: number | null
  longitude: number | null
  coordinateStatus: string
  durationMinutes: number
  seasons: number[]
  weatherSensitive: boolean
  source: LibrarySource
  photo?: LibraryPhoto
  price: string
  opening: string
  transport: string
  status: string
  missing: string[]
}
export interface LibraryGuide {
  id: string
  name: string
  kind: string
  headline: string
  days: { title: string; places: string[] }[]
  source: string
}

const DESTINATION_LABELS: Record<string, string> = { swiss: '瑞士', barcelona: '巴塞罗那', vienna: '维也纳' }
const places = catalog as unknown as LibraryPlace[]
export const libraryCoverage = Object.entries(DESTINATION_LABELS)
  .map(([id, label]) => `${label}（${places.filter(p => p.destination === id).length}）`)
  .join('、')

function tokens(value: string): string[] {
  return value.toLowerCase().split(/[\s,，、;；/]+/).filter(Boolean)
}

function placeMatches(place: LibraryPlace, tokens: string[]): number {
  const name = place.name.toLowerCase(), local = place.localName.toLowerCase()
  const region = `${place.region} ${place.base} ${DESTINATION_LABELS[place.destination] || ''} ${place.destination}`.toLowerCase()
  const tags = place.tags.join(' ').toLowerCase()
  const description = place.description.toLowerCase()
  let score = 0
  for (const token of tokens) {
    let hit = 0
    if (name === token) hit = 10
    else if (name.includes(token)) hit = 6
    else if (local.includes(token)) hit = 4
    else if (tags.split(' ').includes(token)) hit = 3
    else if (tags.includes(token)) hit = 2
    else if (region.includes(token)) hit = 2
    else if (description.includes(token)) hit = 1
    else if (place.category.toLowerCase() === token) hit = 3
    if (!hit) return 0
    score += hit
  }
  return score
}

function regionMatches(place: LibraryPlace, region: string): boolean {
  const r = region.trim().toLowerCase()
  if (!r) return true
  const haystack = `${place.destination} ${DESTINATION_LABELS[place.destination] || ''} ${place.region} ${place.base}`.toLowerCase()
  return haystack.includes(r)
}

/** 检索平台地点库；按相关度排序，最多返回 limit 条。无命中时返回空数组（助手据此转实时搜索）。 */
export function searchPlaceLibrary(query: string, region?: string, limit = 8): LibraryPlace[] {
  const words = tokens(query)
  if (!words.length) return []
  return places
    .filter(place => regionMatches(place, region || ''))
    .map(place => ({ place, score: placeMatches(place, words) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(item => item.place)
}

/** 检索目的地起步路线（平台编辑参考，非同学实测分享）。 */
export function searchDestinationGuides(query: string, region?: string): LibraryGuide[] {
  const words = [...tokens(query), ...tokens(region || '')]
  return cemsDestinations
    .filter(d => {
      if (!words.length) return false
      const haystack = [d.name, d.english, d.country, ...d.coverage, ...d.tags].join(' ').toLowerCase()
      return words.some(word => haystack.includes(word))
    })
    .map(d => ({
      id: d.id,
      name: d.name,
      kind: d.kind,
      headline: d.headline,
      days: d.days.map(day => ({ title: day.title, places: day.places })),
      source: d.source,
    }))
}

/** 模型可见的地点视图：保留溯源字段，去掉大图 URL（卡片按 id 自行取用，避免模型转述链接）。 */
export function toLibraryView(place: LibraryPlace) {
  return {
    id: place.id,
    name: place.name,
    localName: place.localName,
    destination: DESTINATION_LABELS[place.destination] || place.destination,
    region: place.region,
    base: place.base,
    description: place.description,
    tags: place.tags,
    category: place.category,
    indoor: place.indoor,
    latitude: place.latitude,
    longitude: place.longitude,
    durationMinutes: place.durationMinutes,
    seasons: place.seasons,
    weatherSensitive: place.weatherSensitive,
    source: place.source,
    photo: place.photo ? { page: place.photo.page, author: place.photo.author, license: place.photo.license } : null,
    price: place.price,
    opening: place.opening,
    transport: place.transport,
    missing: place.missing,
  }
}

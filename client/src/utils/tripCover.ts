import { getTravelMedia, mediaTitle, type TravelMedia } from './travelMedia'

/**
 * 目的地级封面：国家词条的主图通常是旗帜，不适合旅行封面，
 * 改用一个已核实有配图的代表性景观；来源标注会显示真实地点名。
 * 仅当用户没有写下任何具体地点时才会用到这一层。
 */
const COUNTRY_COVERS: Record<string, string> = {
  冰岛: 'Vatnajökull', iceland: 'Vatnajökull',
  意大利: 'Rome', italy: 'Rome',
  西班牙: 'Alhambra', spain: 'Alhambra',
  葡萄牙: 'Lisbon', portugal: 'Lisbon',
  法国: 'Mont Saint-Michel', france: 'Mont Saint-Michel',
  德国: 'Neuschwanstein Castle', germany: 'Neuschwanstein Castle',
  奥地利: 'Hallstatt', austria: 'Hallstatt',
  瑞士: 'Matterhorn', switzerland: 'Matterhorn',
  荷兰: 'Amsterdam', netherlands: 'Amsterdam', holland: 'Amsterdam',
  比利时: 'Bruges', belgium: 'Bruges',
  列支敦士登: 'Vaduz', liechtenstein: 'Vaduz',
  捷克: 'Prague', 'czech republic': 'Prague', czechia: 'Prague',
  匈牙利: 'Budapest', hungary: 'Budapest',
  斯洛伐克: 'High Tatras', slovakia: 'High Tatras',
  斯洛文尼亚: 'Lake Bled', slovenia: 'Lake Bled',
  克罗地亚: 'Dubrovnik', croatia: 'Dubrovnik',
  波黑: 'Mostar', 'bosnia and herzegovina': 'Mostar', bosnia: 'Mostar',
  黑山: 'Bay of Kotor', montenegro: 'Bay of Kotor',
  塞尔维亚: 'Belgrade', serbia: 'Belgrade',
  希腊: 'Santorini', greece: 'Santorini',
  土耳其: 'Cappadocia', turkey: 'Cappadocia', türkiye: 'Cappadocia',
  挪威: 'Geirangerfjord', norway: 'Geirangerfjord',
  瑞典: 'Stockholm', sweden: 'Stockholm',
  芬兰: 'Helsinki', finland: 'Helsinki',
  丹麦: 'Copenhagen', denmark: 'Copenhagen',
  爱尔兰: 'Cliffs of Moher', ireland: 'Cliffs of Moher',
  英国: 'Edinburgh', 'united kingdom': 'Edinburgh', uk: 'Edinburgh', 'great britain': 'Edinburgh',
  苏格兰: 'Isle of Skye', scotland: 'Isle of Skye',
  波兰: 'Kraków', poland: 'Kraków',
  爱沙尼亚: 'Tallinn', estonia: 'Tallinn',
  立陶宛: 'Vilnius', lithuania: 'Vilnius',
  俄罗斯: 'Saint Petersburg', russia: 'Saint Petersburg',
  马耳他: 'Valletta', malta: 'Valletta',
  摩纳哥: 'Monaco', monaco: 'Monaco',
}

export function countryCoverTitle(name: string): string {
  const title = name.trim().toLowerCase()
  const destination = title.replace(/(?:深度旅行|深度游|之旅|之行|旅行|旅游|行程|计划)$/u, '').trim()
  return COUNTRY_COVERS[title] || COUNTRY_COVERS[destination] || ''
}

export interface CoverTrip { id: number; destination: string }
export interface CoverPlan {
  goals?: string | null
  style?: unknown | null
  selected_pois?: string[] | null
}
export interface CoverItem { content: string }

/**
 * 封面地点候选，按具体程度从高到低：
 * 用户手写地区（补充地区/勾选地区）→ 旅行目标里的具体地点（剥掉目的地本身）
 * → 勾选景点第一站 → 正式行程第一站 → 目的地本身。
 */
export function coverCandidates(trip: CoverTrip, plan: CoverPlan | null, items: CoverItem[]): string[] {
  const destination = (trip.destination || '').trim()
  const style = plan?.style && typeof plan.style === 'object' ? plan.style as Record<string, unknown> : {}
  const planner = style.planner && typeof style.planner === 'object' ? style.planner as Record<string, unknown> : {}
  const texts = (value: unknown): string[] => Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : []
  const candidates: string[] = []
  const push = (value: unknown) => {
    const text = typeof value === 'string' ? value.trim() : ''
    if (text && !candidates.includes(text)) candidates.push(text)
  }
  push(planner.customArea)
  for (const area of texts(planner.areas)) push(area)
  const goals = typeof plan?.goals === 'string' ? plan.goals : ''
  for (const part of goals.split(/[\s,，、·;；]+/).map(part => part.trim()).filter(part => part && part !== destination)) push(part)
  push(texts(plan?.selected_pois)[0])
  push(items[0]?.content)
  push(destination)
  return candidates
}

/**
 * Wikimedia 只开放有限的标准缩略图尺寸（实测 500/960/1280/1920 可用）；
 * 摘要接口默认返回 330px，整卡封面改写到 1280px，并按宽度提供 srcset。
 */
const HERO_WIDTHS = [960, 1280, 1920]
function thumbSizedUrl(url: string, width: number): string {
  try {
    const parsed = new URL(url)
    if (!/\/(\d+)px-/.test(parsed.pathname)) return url
    parsed.pathname = parsed.pathname.replace(/\/(\d+)px-/, `/${width}px-`)
    return parsed.toString()
  } catch { return url }
}
export function heroImageUrl(url: string, width = 1280): string {
  return thumbSizedUrl(url, width)
}
export function heroSrcSet(url: string): string {
  if (!/\/(\d+)px-/.test(url)) return ''
  return HERO_WIDTHS.map(width => `${thumbSizedUrl(url, width)} ${width}w`).join(', ')
}

export interface TripCoverMedia extends TravelMedia { srcset: string }

/**
 * 逐个候选查找真实地点（词条带坐标）的照片，第一个命中即返回；
 * 任何候选都没有可用图片时返回 null（调用方保持无图版式，不替用其他地点图片）。
 */
export async function resolveTripCover(candidates: string[]): Promise<TripCoverMedia | null> {
  for (const candidate of candidates) {
    const titles = [countryCoverTitle(candidate), mediaTitle(candidate)].filter((title, index, all) => title && all.indexOf(title) === index)
    for (const title of titles) {
      const media = await getTravelMedia(title)
      // Trip covers must show a place: "Harpa" alone resolves to a sea-snail genus, not the concert hall.
      if (media?.place) return { ...media, url: heroImageUrl(media.url), srcset: heroSrcSet(media.url) }
    }
  }
  return null
}

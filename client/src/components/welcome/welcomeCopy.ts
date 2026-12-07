/** Welcome page copy and media (Figma section 12 · W2). Only our own photos and our own demo video. */
type Pair = readonly [string, string]

/** Hero carousel: file in brand/welcome-photos, Chinese place, English place. */
export const photos = [
  ['dolomites-ridge.jpg', '意大利 · 多洛米蒂', 'Dolomites, Italy'],
  ['swiss-first.jpg', '瑞士 · First 山', 'First, Switzerland'],
  ['val-di-funes.jpg', '意大利 · 富内斯山谷', 'Val di Funes, Italy'],
  ['tenerife.jpg', '西班牙 · 特内里费', 'Tenerife, Spain'],
  ['montenegro.jpg', '黑山', 'Montenegro'],
] as const

export const HERO_INTERVAL_MS = 5000

export const demoVideo = { src: 'welcome-video/sensetrip-demo.mp4', poster: 'welcome-video/poster.jpg' } as const

/** Chapter chips jump the demo video to these seconds (scene starts of welcome-video/sensetrip-demo.mp4). */
export const chapters: readonly { label: Pair; at: number }[] = [
  { label: ['组队', 'Team up'], at: 15 },
  { label: ['一起规划', 'Plan'], at: 21 },
  { label: ['各自路线', 'Routes'], at: 28.2 },
  { label: ['天气', 'Weather'], at: 34.2 },
  { label: ['实时调整', 'Adjust'], at: 38.6 },
  { label: ['回忆录', 'Memories'], at: 43.6 },
]

/** Swipe cards: one per capability. */
export const features: readonly { title: Pair; copy: Pair; image: string }[] = [
  { title: ['组队', 'Team up'], copy: ['建一个小队，朋友用六位邀请码加入。', 'Start a crew. Friends join with a six-letter code.'], image: 'welcome-photos/swiss-first.jpg' },
  { title: ['一起规划', 'Plan together'], copy: ['Sense 找出大家都有空的日子，起草整趟行程。', 'Sense finds the days everyone is free and drafts the trip.'], image: 'welcome-photos/dolomites-ridge.jpg' },
  { title: ['每个人的路线', 'Everyone’s way there'], copy: ['从每位朋友所在的城市，算出最快和最省的走法。', 'Fastest and cheapest route from each friend’s city.'], image: 'welcome-photos/montenegro.jpg' },
  { title: ['实时天气', 'Live weather'], copy: ['预报跟着每一站走，出门前就知道带什么。', 'The forecast follows every stop, so you know what to pack.'], image: 'swiss-demo/matterhorn-evening.jpg' },
  { title: ['计划会变', 'Plans change'], copy: ['下雪或晚点了？Sense 给出新的顺序，你确认后才改。', 'Snow or a late train? Sense suggests a new order; nothing changes until you confirm.'], image: 'swiss-demo/sunnegga-fog.jpg' },
  { title: ['旅行回忆录', 'Memories'], copy: ['把照片和路上的故事收进一本能分享的手记。', 'Photos and stories from the road, kept in a journal you can share.'], image: 'welcome-photos/val-di-funes.jpg' },
]

export const stages: readonly { name: Pair; title: Pair; copy: Pair; image: string }[] = [
  { name: ['出发前', 'Before'], title: ['同一个空闲周末。', 'One free weekend.'], copy: ['在课表之间找到大家都有空的周末。', 'Find a weekend between classes that works for everyone.'], image: 'swiss-demo/grindelwald-village.jpg' },
  { name: ['路上', 'On the road'], title: ['天气变了，行程跟着变。', 'Weather moves with you.'], copy: ['山口下雪？Sense 给出当天的新顺序，由你确认。', 'Snow at the pass? Sense offers a new order for the day — you confirm.'], image: 'swiss-demo/matterhorn-evening.jpg' },
  { name: ['回来后', 'After'], title: ['还记得这片风景吗？', 'Remember this view?'], copy: ['把照片和路上的小插曲收进一本可以分享的旅行手记。', 'Keep the photos and little detours in a journal you can share.'], image: 'welcome-photos/swiss-first.jpg' },
]

/** Chips fill the Ask Sense prompt; they do not send it. */
export const askChips: readonly Pair[] = [
  ['卢塞恩圣诞市集，三位朋友，每人 300 欧以内', 'Lucerne Christmas market for 3 friends, under €300 each'],
  ['坐火车玩三天，从圣加仑出发', '3 days by train from St. Gallen'],
  ['这个学期最便宜的周末出行', 'The cheapest weekend away this semester'],
]

/**
 * Reviews. `rating` (1–5) is the star rating that person gave SenseTrip, with their consent to publish it.
 * Leave it null until it is confirmed: the score summary only counts reviews with a rating and is hidden when none have one.
 */
export const reviews: readonly { name: string; school: Pair; quote: Pair; rating: number | null }[] = [
  { name: 'Fin', school: ['法国 HEC · 2027 春季', 'HEC, France · Spring 2027'], quote: ['还没出发，我已经想好了五趟旅行。SenseTrip 帮我留意到好多自己想不到的细节。', 'I haven’t left yet, and I already have five trips in mind. SenseTrip helped me spot details I’d never have thought of.'], rating: 5 },
  { name: 'Star', school: ['奥地利经济学院 · 2026 秋季', 'Economics exchange, Austria · Fall 2026'], quote: ['四个月里，我去了 20 多个国家、40 多座城市。用 SenseTrip 给大家排行程，省了我好多时间。', 'I visited 20+ countries and 40+ cities in four months. SenseTrip saved me hours of planning for the group.'], rating: 4.9 },
  { name: 'Louis', school: ['瑞士圣加仑 · 2026 秋季', 'St. Gallen, Switzerland · Fall 2026'], quote: ['我平时跟着朋友走。这四个月，我也能用 Sense 按喜好调整行程。大家少了争执，玩得更尽兴。', 'I usually leave planning to my friends. These past four months, I could tweak our trips with Sense, so we spent less time disagreeing.'], rating: 4.8 },
]

/** Average and 5→1 star counts from the reviews that carry a rating. */
export function ratingSummary(list: readonly { rating: number | null }[]) {
  const rated = list.map(r => r.rating).filter((r): r is number => typeof r === 'number' && r >= 1 && r <= 5)
  if (!rated.length) return null
  const counts = [5, 4, 3, 2, 1].map(star => ({ star, count: rated.filter(r => Math.round(r) === star).length }))
  return { average: rated.reduce((a, b) => a + b, 0) / rated.length, total: rated.length, counts }
}

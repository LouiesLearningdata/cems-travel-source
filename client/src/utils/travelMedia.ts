export interface TravelMedia {
  url: string
  page: string
  title: string
  source?: 'google'
  authors?: { name: string; url: string }[]
  /** The encyclopedia page has map coordinates, so it is a real place (not, say, a snail genus sharing the name). */
  place?: boolean
}

const aliases: [RegExp, string][] = [
  [/那不勒斯|Naples/i, 'Naples'],
  [/卡帕多奇亚|Cappadocia/i, 'Cappadocia'],
  [/伊斯坦布尔|Istanbul/i, 'Istanbul'],
  [/圣加仑|St\.? Gallen/i, 'St. Gallen'],
  [/Pizol|皮措尔/i, 'Pizol'],
  [/劳特布伦嫩|Lauterbrunnen/i, 'Lauterbrunnen'],
  [/因特拉肯|Interlaken/i, 'Interlaken'],
  [/卢塞恩|Lucerne|Luzern/i, 'Lucerne'],
  [/三峰|Tre Cime|Drei Zinnen/i, 'Tre Cime di Lavaredo'],
  [/富纳斯|Val di Funes/i, 'Villnöß'],
  [/布拉耶斯|Braies|Pragser/i, 'Pragser Wildsee'],
  [/密苏里纳|Misurina/i, 'Lake Misurina'],
  [/卡雷扎|Carezza|Karersee/i, 'Karersee'],
  [/瑟拉|Sella/i, 'Sella Pass'],
  [/加迪纳|Gardena/i, 'Gardena Pass'],
  [/休斯|Alpe di Siusi|Seiser Alm/i, 'Seiser Alm'],
  [/熏肉|Speck/i, 'Speck Alto Adige PGI'],
  [/烩饭|Risotto/i, 'Risotto'],
  [/苹果卷|Strudel/i, 'Apple strudel'],
  [/玉米糊|Polenta/i, 'Polenta'],
  [/斗兽场|Colosseum/i, 'Colosseum'],
  [/万神殿|Pantheon/i, 'Pantheon, Rome'],
  [/许愿池|Trevi/i, 'Trevi Fountain'],
  [/佛罗伦萨主教座堂|Florence Cathedral/i, 'Florence Cathedral'],
  [/老桥|Ponte Vecchio/i, 'Ponte Vecchio'],
  [/乌菲兹|Uffizi/i, 'Uffizi'],
  [/圣马可|Saint Mark|San Marco/i, "St Mark's Square"],
  [/里亚托|Rialto/i, 'Rialto Bridge'],
  [/多洛米蒂|多洛米堤|Dolomites/i, 'Dolomites'],
  [/科尔蒂纳|Cortina/i, "Cortina d'Ampezzo"],
  [/罗马|Rome/i, 'Rome'],
  [/佛罗伦萨|Florence/i, 'Florence'],
  [/威尼斯|Venice/i, 'Venice'],
  [/米兰|Milan/i, 'Milan'],
]

export function mediaTitle(name: string): string {
  const known = aliases.find(([pattern]) => pattern.test(name))
  if (known) return known[1]
  const foreign = name.match(/[（(]([^）)]+)[）)]/)?.[1]
  return (foreign || name).trim().slice(0, 150)
}

export function safeImageUrl(value: unknown): string {
  if (typeof value !== 'string') return ''
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && ['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(url.hostname) ? url.href : ''
  } catch { return '' }
}

const cache = new Map<string, Promise<TravelMedia | null>>()
let queue = Promise.resolve()
/** Public encyclopedia thumbnail, exact page title only. Never substitute another attraction. */
export function getTravelMedia(name: string): Promise<TravelMedia | null> {
  const title = mediaTitle(name)
  if (!title) return Promise.resolve(null)
  if (cache.has(title)) return cache.get(title)!
  const task = queue.then(async () => {
    try {
      const response = await fetch('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title), { signal: AbortSignal.timeout(8000) })
      if (!response.ok) return null
      const data = await response.json()
      if (data.type === 'disambiguation') return null
      const url = safeImageUrl(data.thumbnail?.source || data.originalimage?.source)
      const page = data.content_urls?.desktop?.page
      if (!url || typeof page !== 'string' || !page.startsWith('https://en.wikipedia.org/wiki/')) return null
      return { url, page, title: String(data.title || title), place: Boolean(data.coordinates) }
    } catch { return null }
  })
  // Limit bursts of image lookup requests; a page can contain many cards.
  queue = task.then(() => undefined, () => undefined)
  cache.set(title, task)
  return task
}

/**
 * 旅行助手兜底信源：多语言公开旅行资料检索（零密钥、零供应商账号）。
 *
 * 海外信息分散，单语言检索容易漏掉当地运营信息，因此一次查询会自动拿到
 * 中文 / 英文 / 当地语言三个层面的资料：
 *   1. Wikidata 实体解析：中文查询 → 实体 → 多语言标签、各语言维基 sitelink、
 *      经「实体 → 国家(P17) → 官方语言(P37) → 语言代码(P305)」推断当地语言；
 *   2. Wikivoyage 目的地指南（英文版必有 Get around 等结构段落，按问题意图切片）；
 *   3. 各语言维基百科（英文 + 中文 + 当地语言版）条目简介。
 *
 * 内部输入/输出对助手稳定：query → { items, topic, variants, fetchedAt }。
 * 所有结果带来源语言与链接；引用时必须说明来源与获取时间。
 */

export interface TravelInfoItem {
  title: string
  source: 'wikivoyage' | 'wikipedia'
  /** 内容语言代码：zh / en / sr（当地语言）… */
  lang: string
  link: string
  snippet: string
}
export interface LanguageVariant { lang: string; label: string }
export interface TravelInfoOutcome {
  items: TravelInfoItem[]
  /** 解析出的规范主题（如 Montenegro）；无法解析时为原始查询 */
  topic: string
  /** 实际检索用到的语言变体（含当地语言名称） */
  variants: LanguageVariant[]
  fetchedAt: string
}

export type TravelInfoErrorCode = 'network' | 'upstream'
export class TravelInfoError extends Error {
  code: TravelInfoErrorCode
  constructor(code: TravelInfoErrorCode, message: string) {
    super(message)
    this.name = 'TravelInfoError'
    this.code = code
  }
}

const TIMEOUT_MS = 12_000
const CACHE_TTL_MS = 60 * 60 * 1000
/** 请求间隔：Wikimedia 对突发请求会按 IP 限流，一次查询约 6–8 个请求，间隔放行更稳。 */
const REQUEST_SPACING_MS = 500
/** 命中 429 时退避重试：公共 API 的限流窗口通常只有几十秒，重试比直接失败更能拿到结果。 */
const RATE_LIMIT_RETRIES = 2
const RATE_LIMIT_BACKOFF_MS = 4_000
const cache = new Map<string, { at: number; value: TravelInfoOutcome }>()
const pending = new Map<string, Promise<TravelInfoOutcome>>()
/** 串行化请求，避免一次查询里的多次调用把公共 API 打满。 */
let queue = Promise.resolve()
const release = () => new Promise<void>(resolve => setTimeout(resolve, REQUEST_SPACING_MS))

async function jsonGet<T>(url: string): Promise<T> {
  const task = queue.then(async () => {
    let response: Response
    try {
      for (let retry = 0; ; retry++) {
        response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
        if (response.status !== 429 || retry >= RATE_LIMIT_RETRIES) break
        await new Promise(resolve => setTimeout(resolve, RATE_LIMIT_BACKOFF_MS))
      }
    } catch {
      throw new TravelInfoError('network', '公开资料服务超时或网络中断，请稍后重试')
    }
    if (!response.ok) throw new TravelInfoError('upstream', `公开资料服务返回 ${response.status}`)
    return (await response.json()) as T
  })
  // 失败也要放行后面的请求，单个来源故障不阻断其他来源
  queue = task.then(release, release)
  return task
}

interface Page_ { title?: string; extract?: string }
async function fetchExtract(host: string, title: string, introOnly = false): Promise<string> {
  const url = `https://${host}/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&origin=*`
    + (introOnly ? '&exintro=1' : '') + `&titles=${encodeURIComponent(title)}`
  const data = await jsonGet<{ query?: { pages?: Record<string, Page_> } }>(url)
  return Object.values(data.query?.pages || {})[0]?.extract || ''
}

async function searchWikidata(query: string, language: string): Promise<string | null> {
  const url = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(query)}&language=${language}&uselang=${language}&format=json&origin=*&limit=3`
  const data = await jsonGet<{ search?: { id?: string }[] }>(url)
  return data.search?.[0]?.id || null
}

interface ResolvedTopic {
  zh: string
  en: string
  /** 当地语言代码（如蒙特内哥罗实体 → ['sr', …]） */
  codes: string[]
  sitelinks: Record<string, { title: string }>
  variants: LanguageVariant[]
}

async function entityDetails(qid: string): Promise<ResolvedTopic | null> {
  const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=labels|sitelinks|claims&format=json&origin=*`
  const data = await jsonGet<{ entities?: Record<string, any> }>(url)
  const entity = data.entities?.[qid]
  if (!entity) return null
  const labels: Record<string, string> = {}
  for (const [lang, value] of Object.entries<any>(entity.labels || {})) labels[lang] = String(value?.value || '')
  const sitelinks: Record<string, { title: string }> = entity.sitelinks || {}
  const claims = entity.claims || {}
  const claimIds = (property: string): string[] => (claims[property] || [])
    .map((c: any) => c?.mainsnak?.datavalue?.value?.id)
    .filter((id: unknown): id is string => typeof id === 'string')
  // 当地语言：实体自称语言(P37)；城市等没有时走国家(P17)的官方语言，再取语言实体的代码(P305)
  let languageIds = claimIds('P37')
  if (!languageIds.length) {
    const country = claimIds('P17')[0]
    if (country && country !== qid) {
      const cu = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${country}&props=claims&format=json&origin=*`
      const cd = await jsonGet<{ entities?: Record<string, any> }>(cu)
      languageIds = ((cd.entities?.[country]?.claims?.P37) || [])
        .map((c: any) => c?.mainsnak?.datavalue?.value?.id)
        .filter((id: unknown): id is string => typeof id === 'string')
    }
  }
  const codes: string[] = []
  if (languageIds.length) {
    const lu = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${languageIds.slice(0, 8).join('|')}&props=claims&format=json&origin=*`
    const ld = await jsonGet<{ entities?: Record<string, any> }>(lu)
    for (const language of Object.values<any>(ld.entities || {})) {
      const code = ((language.claims?.P305) || []).map((c: any) => c?.mainsnak?.datavalue?.value).find((v: unknown) => typeof v === 'string')
      if (code && !codes.includes(code)) codes.push(code)
    }
  }
  const zh = labels['zh-cn'] || labels.zh || ''
  const en = labels.en || ''
  const variants: LanguageVariant[] = []
  if (zh) variants.push({ lang: 'zh', label: zh })
  if (en && en !== zh) variants.push({ lang: 'en', label: en })
  for (const code of codes) {
    const label = labels[code]
    if (label && !variants.some(v => v.label === label)) variants.push({ lang: code, label })
  }
  return { zh, en, codes, sitelinks, variants }
}

async function resolveTopic(query: string): Promise<ResolvedTopic | null> {
  const attempts: [string, string][] = [[query, 'zh'], [query, 'en']]
  for (const token of query.split(/[\s,，、;；]+/).filter(Boolean)) {
    if (token !== query && attempts.length < 5) attempts.push([token, 'zh'])
  }
  for (const [text, language] of attempts) {
    const qid = await searchWikidata(text, language)
    if (!qid) continue
    const topic = await entityDetails(qid)
    if (topic && (topic.zh || topic.en)) return topic
  }
  return null
}

/* ---------------- 段落切片：把长文章切成与问题相关的部分 ---------------- */

interface Section { heading: string; text: string }
const INTENTS: { match: RegExp; headings: RegExp }[] = [
  { match: /bus|train|ferry|boat|transit|transport|shuttle|交通|巴士|公交|火车|铁路|轮渡|渡轮|班车|机场|抵达|怎么去|如何去/i, headings: /get around|get in|by bus|by train|by boat|by ferry|by car|by plane|交通|抵达|进城|离开/ },
  { match: /eat|food|restaurant|cuisine|吃|美食|餐厅|餐饮|小吃/i, headings: /eat|drink|cuisine|餐饮|美食/ },
  { match: /sleep|hotel|stay|accommodation|住|酒店|住宿|民宿/i, headings: /sleep|stay|accommodation|住宿|酒店/ },
  { match: /see|sight|attraction|landmark|museum|景点|游览|参观|看点/i, headings: /^see$|^do$|sights|attractions|景点|游览/ },
  { match: /next|route|itinerary|路线|下一站|前往|去往/i, headings: /go next|路线|前往|下一站/ },
  { match: /city|cities|region|district|城市|地区|区域/i, headings: /cities|regions|other destinations|districts|城市|地区/ },
  { match: /weather|climate|season|天气|气候|季节|温度/i, headings: /climate|understand|天气|气候|季节|了解/ },
  { match: /money|price|cost|budget|费用|价格|票价|花费/i, headings: /buy|cost|money|budget|费用|价格|花费/ },
]
const DEFAULT_HEADINGS = /get around|get in|^see$|^do$/

function cap(text: string, max: number): string {
  const value = text.trim()
  return value.length <= max ? value : value.slice(0, max) + '…'
}

function sliceExtract(extract: string, query: string, maxTotal = 3200): string {
  const lines = extract.split('\n')
  const headingPattern = /^\s*=+\s*(.+?)\s*=+\s*$/
  const intro: string[] = []
  const sections: Section[] = []
  let current: Section | null = null
  for (const line of lines) {
    const matched = headingPattern.exec(line)
    if (matched) {
      if (current) sections.push(current)
      current = { heading: matched[1].trim(), text: '' }
    } else if (current) current.text += line + '\n'
    else intro.push(line)
  }
  if (current) sections.push(current)
  const lowered = query.toLowerCase()
  const wanted = INTENTS.filter(intent => intent.match.test(lowered)).map(intent => intent.headings)
  const picked: Section[] = []
  const push = (section: Section) => {
    if (picked.length < 3 && section.text.trim().length >= 60 && !picked.includes(section)) picked.push(section)
  }
  for (const headings of wanted) for (const section of sections) if (headings.test(section.heading.toLowerCase())) push(section)
  if (!picked.length) {
    for (const section of sections) if (DEFAULT_HEADINGS.test(section.heading.toLowerCase())) push(section)
    if (!picked.length) for (const section of sections.slice(0, 2)) push(section)
  }
  const parts: string[] = []
  if (intro.join('\n').trim()) parts.push(cap(intro.join('\n'), 600))
  for (const section of picked) parts.push(`【${section.heading}】` + cap(section.text, 1100))
  const joined = parts.join('\n').trim()
  return cap(joined || extract, maxTotal)
}

/* ---------------- 编排：解析主题 → 多语言取文 → 归一化 ---------------- */

function pageLink(host: string, title: string): string {
  return `https://${host}/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`
}

async function lookup(query: string): Promise<TravelInfoOutcome> {
  const fetchedAt = new Date().toISOString()
  let successes = 0, failures = 0, lastError: TravelInfoError | null = null
  const attempt = async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    try { const value = await fn(); successes++; return value }
    catch (error) {
      failures++
      if (error instanceof TravelInfoError) lastError = error
      return null
    }
  }

  const topic = await attempt(() => resolveTopic(query))
  const items: TravelInfoItem[] = []

  // Wikivoyage：英文版结构最全，其次中文版，再补至多一个其他语言版
  const voyages: { lang: string; title: string }[] = []
  if (topic) {
    const en = topic.sitelinks.enwikivoyage?.title || topic.en
    if (en) voyages.push({ lang: 'en', title: en })
    const zh = topic.sitelinks.zhwikivoyage?.title || topic.zh
    if (zh && zh !== en) voyages.push({ lang: 'zh', title: zh })
    for (const [key, value] of Object.entries(topic.sitelinks)) {
      if (!key.endsWith('wikivoyage') || voyages.length >= 3) continue
      const lang = key.slice(0, -'wikivoyage'.length)
      if (['en', 'zh'].includes(lang) || voyages.some(v => v.lang === lang)) continue
      voyages.push({ lang, title: value.title })
    }
  } else {
    const hit = await attempt(async () => {
      const url = `https://en.wikivoyage.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=3&format=json&origin=*`
      const data = await jsonGet<{ query?: { search?: { title?: string }[] } }>(url)
      return data.query?.search?.[0]?.title || ''
    })
    if (hit) voyages.push({ lang: 'en', title: hit })
  }
  for (const voyage of voyages) {
    const extract = await attempt(() => fetchExtract(`${voyage.lang}.wikivoyage.org`, voyage.title))
    if (!extract) continue
    items.push({ title: voyage.title, source: 'wikivoyage', lang: voyage.lang, link: pageLink(`${voyage.lang}.wikivoyage.org`, voyage.title), snippet: sliceExtract(extract, query) })
  }

  // 维基百科：英文 + 中文 + 当地语言版（按推断出的语言代码取 sitelink）
  const wikis: { lang: string; title: string }[] = []
  if (topic) {
    const en = topic.sitelinks.enwiki?.title || topic.en
    if (en) wikis.push({ lang: 'en', title: en })
    const zh = topic.sitelinks.zhwiki?.title || topic.zh
    if (zh) wikis.push({ lang: 'zh', title: zh })
    for (const code of topic.codes) {
      const site = topic.sitelinks[`${code}wiki`]
      if (site && !wikis.some(w => w.lang === code)) wikis.push({ lang: code, title: site.title })
    }
  }
  // 控制在 3 个版本以内：英文 + 中文 + 至多一个当地语言，控制请求量与限流风险
  for (const wiki of wikis.slice(0, 3)) {
    const intro = await attempt(() => fetchExtract(`${wiki.lang}.wikipedia.org`, wiki.title, true))
    if (!intro) continue
    items.push({ title: wiki.title, source: 'wikipedia', lang: wiki.lang, link: pageLink(`${wiki.lang}.wikipedia.org`, wiki.title), snippet: cap(intro, 900) })
  }

  if (!items.length && successes === 0 && failures > 0) {
    throw lastError || new TravelInfoError('network', '公开资料服务暂时不可用，请稍后重试')
  }
  return { items, topic: topic?.en || topic?.zh || query, variants: topic?.variants || [], fetchedAt }
}

/**
 * 多语言检索公开旅行资料。相同 query 在 TTL 内复用首次结果（保留 fetchedAt），
 * 并发相同 query 只查一次；全部来源不可用时抛出 TravelInfoError。
 */
export async function lookupTravelInfo(query: string, signal?: AbortSignal): Promise<TravelInfoOutcome> {
  const q = query.trim()
  if (!q || q.length > 200) throw new TravelInfoError('upstream', '检索词为空或过长')
  if (signal?.aborted) throw new DOMException('已停止', 'AbortError')
  const hit = cache.get(q)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value
  const inFlight = pending.get(q)
  if (inFlight) return inFlight
  const task = lookup(q).then(
    value => { cache.set(q, { at: Date.now(), value }); pending.delete(q); return value },
    error => { pending.delete(q); throw error },
  )
  pending.set(q, task)
  return task
}

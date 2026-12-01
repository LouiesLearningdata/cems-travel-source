import { config } from '../config.js'

/**
 * Free, reusable place photos, tried in order:
 * Wikipedia lead image → Wikidata image (P18) → Wikimedia Commons search → Unsplash → Pexels.
 * Only images that may be reused with attribution are returned, so results can be stored.
 */
export type FreePhotoSource = 'wikipedia' | 'commons' | 'unsplash' | 'pexels'
export interface FreePhoto { source: FreePhotoSource; url: string; pageUrl: string; credit: string; license: string; query: string }
export interface PhotoQuery { name: string; localName: string; city: string; latitude: number | null; longitude: number | null }

// Wikimedia gives identified clients normal limits: set WIKIMEDIA_CONTACT to a URL or email the operator monitors.
const UA = `CEMS-Travel/1.0 (travel planner; place photos${config.photos.wikimediaContact ? '; ' + config.photos.wikimediaContact : ''})`
const TIMEOUT = 10_000
const ALLOWED = /^https:\/\/((upload|thumb)\.wikimedia\.org|images\.unsplash\.com|images\.pexels\.com)\//
/** File names that are usually signs, maps or diagrams rather than a view of the place. */
// Underscores and digits separate words in file names ("Wappen_Erzbistum", "Kartewien2"), so \b is not enough here.
const NOT_A_VIEW = /(^|[^a-zäöü])((map|plan|lageplan|stadtplan|sign|schild|tafel|logo|diagram|coat[ _-]?of[ _-]?arms|arms|emblem|seal|flag|flagge|ticket|stamp|briefmarke|grundriss|floor|locator|location|übersicht)(?![a-zäöü])|karte|wappen)/i

/** Wikimedia throttles bursts: one request at a time, spaced out, one retry after a 429. */
let active = 0, lastStart = 0
const waiting: (() => void)[] = []
async function wikimediaSlot<T>(task: () => Promise<T>): Promise<T> {
  if (active >= 1) await new Promise<void>(resolve => waiting.push(resolve))
  active++
  const gap = lastStart + 300 - Date.now()
  if (gap > 0) await new Promise(resolve => setTimeout(resolve, gap))
  lastStart = Date.now()
  try { return await task() } finally { active--; waiting.shift()?.() }
}
async function json<T>(url: string, headers: Record<string, string> = {}): Promise<T | null> {
  const wikimedia = /^https:\/\/[\w.]*(wikipedia|wikimedia|wikidata)\.org\//.test(url)
  const attempt = async (): Promise<Response> => fetch(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA, ...headers }, signal: AbortSignal.timeout(TIMEOUT), redirect: 'error' })
  try {
    let res = wikimedia ? await wikimediaSlot(attempt) : await attempt()
    if (res.status === 429) {
      const wait = Math.min(15000, Math.max(1000, Number(res.headers.get('retry-after')) * 1000 || 3000))
      await new Promise(resolve => setTimeout(resolve, wait))
      res = wikimedia ? await wikimediaSlot(attempt) : await attempt()
    }
    return res.ok ? await res.json() as T : null
  } catch { return null }
}
function plain(value: unknown, max = 200): string {
  return typeof value === 'string' ? value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : ''
}
function distanceKm(a: [number, number], b: [number, number]): number {
  const rad = Math.PI / 180, dLat = (b[0] - a[0]) * rad, dLon = (b[1] - a[1]) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

interface CommonsInfo { title?: string; missing?: string; imageinfo?: { thumburl?: string; url?: string; descriptionurl?: string; mime?: string; width?: number; height?: number; extmetadata?: Record<string, { value?: unknown }> }[] }
function commonsPhoto(page: CommonsInfo, source: 'wikipedia' | 'commons', query: string): FreePhoto | null {
  const info = page.imageinfo?.[0]
  const url = info?.thumburl || info?.url || ''
  if (!info || !ALLOWED.test(url) || !['image/jpeg', 'image/webp'].includes(info.mime || '')) return null
  const meta = info.extmetadata || {}
  const license = plain(meta.LicenseShortName?.value, 120)
  // Non-free or unclear files are skipped; Commons hosts free-licensed and public-domain media.
  if (!license || /fair use|non-free/i.test(license)) return null
  const artist = plain(meta.Artist?.value, 160) || 'Wikimedia Commons'
  return { source, url, pageUrl: info.descriptionurl || '', credit: `${artist} · ${source === 'wikipedia' ? 'Wikipedia' : 'Wikimedia Commons'}`, license, query }
}
async function commonsFile(fileName: string): Promise<CommonsInfo | null> {
  const data = await json<{ query?: { pages?: Record<string, CommonsInfo> } }>('https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({
    action: 'query', format: 'json', titles: 'File:' + fileName, prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata', iiurlwidth: '1280',
  }))
  const page = Object.values(data?.query?.pages || {})[0]
  return page && page.missing === undefined ? page : null
}

type WikiPage = { title?: string; missing?: string; pageimage?: string; coordinates?: { lat: number; lon: number }[] }
function nearEnough(q: PhotoQuery, coords: { lat: number; lon: number } | undefined): boolean {
  if (q.latitude === null || q.longitude === null) return true
  return Boolean(coords) && distanceKm([q.latitude, q.longitude], [coords!.lat, coords!.lon]) <= 4
}
async function articlePhoto(q: PhotoQuery, titles: string[], query: string): Promise<FreePhoto | null> {
  if (!titles.length) return null
  // Title lookups are cheap; full-text search (generator=search) is heavily rate limited for anonymous clients.
  const data = await json<{ query?: { pages?: Record<string, WikiPage>; redirects?: { from: string; to: string }[] } }>('https://en.wikipedia.org/w/api.php?' + new URLSearchParams({
    action: 'query', format: 'json', redirects: '1', titles: titles.slice(0, 8).join('|'), prop: 'pageimages|coordinates', piprop: 'name', colimit: '8',
  }))
  const pages = Object.values(data?.query?.pages || {}).filter(page => page.missing === undefined)
  const resolved = (title: string) => data?.query?.redirects?.find(r => r.from === title)?.to || title
  const ordered = titles.map(resolved).map(title => pages.find(page => page.title === title)).filter((page): page is WikiPage => Boolean(page))
  for (const page of ordered) {
    if (!page.pageimage || NOT_A_VIEW.test(page.pageimage) || /\.svg$/i.test(page.pageimage) || !nearEnough(q, page.coordinates?.[0])) continue
    const file = await commonsFile(page.pageimage)
    const photo = file && commonsPhoto(file, 'wikipedia', query)
    if (photo) return { ...photo, pageUrl: photo.pageUrl || `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title || '')}` }
  }
  return null
}

/** Lead image of the matching Wikipedia article: exact titles first, then REST search; checked against coordinates. */
export async function wikipediaPhoto(q: PhotoQuery): Promise<FreePhoto | null> {
  const query = `${q.localName} ${q.city}`
  const base = q.localName.replace(new RegExp(`,\\s*${q.city}$`, 'i'), '').trim()
  const direct = await articlePhoto(q, [...new Set([q.localName, base, `${base}, ${q.city}`, `${base} (${q.city})`])], query)
  if (direct) return direct
  const found = await json<{ pages?: { key?: string; title?: string }[] }>('https://en.wikipedia.org/w/rest.php/v1/search/page?' + new URLSearchParams({ q: query, limit: '5' }))
  return articlePhoto(q, (found?.pages || []).map(page => page.title || '').filter(Boolean), query)
}

/** Representative image (P18) of the matching Wikidata item, checked against its coordinates (P625). */
export async function wikidataPhoto(q: PhotoQuery): Promise<FreePhoto | null> {
  const query = `${q.localName} ${q.city}`
  const base = q.localName.replace(new RegExp(`,\\s*${q.city}$`, 'i'), '').trim()
  const search = await json<{ search?: { id: string }[] }>('https://www.wikidata.org/w/api.php?' + new URLSearchParams({ action: 'wbsearchentities', format: 'json', language: 'en', type: 'item', limit: '5', search: base }))
  const ids = (search?.search || []).map(item => item.id).filter(id => /^Q\d+$/.test(id))
  if (!ids.length) return null
  type Claim = { mainsnak?: { datavalue?: { value?: unknown } } }
  const entities = await json<{ entities?: Record<string, { claims?: Record<string, Claim[]> }> }>('https://www.wikidata.org/w/api.php?' + new URLSearchParams({ action: 'wbgetentities', format: 'json', props: 'claims', ids: ids.join('|') }))
  for (const id of ids) {
    const claims = entities?.entities?.[id]?.claims
    const image = claims?.P18?.[0]?.mainsnak?.datavalue?.value
    const place = claims?.P625?.[0]?.mainsnak?.datavalue?.value as { latitude?: number; longitude?: number } | undefined
    if (typeof image !== 'string' || NOT_A_VIEW.test(image) || /\.svg$/i.test(image)) continue
    if (!nearEnough(q, place && typeof place.latitude === 'number' && typeof place.longitude === 'number' ? { lat: place.latitude, lon: place.longitude } : undefined)) continue
    const file = await commonsFile(image)
    const photo = file && commonsPhoto(file, 'commons', query)
    if (photo) return { ...photo, credit: photo.credit.replace('Wikimedia Commons', 'Wikidata / Commons') }
  }
  return null
}

/** Commons keyword search, skipping maps, signs and portrait-only crops. */
export async function commonsSearchPhoto(q: PhotoQuery): Promise<FreePhoto | null> {
  const query = `${q.localName} ${q.city}`
  const data = await json<{ query?: { pages?: Record<string, CommonsInfo & { index?: number }> } }>('https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({
    action: 'query', format: 'json', generator: 'search', gsrsearch: `${query} filetype:bitmap`, gsrnamespace: '6', gsrlimit: '10',
    prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata', iiurlwidth: '1280',
  }))
  const pages = Object.values(data?.query?.pages || {}).sort((a, b) => (a.index ?? 99) - (b.index ?? 99))
  for (const page of pages) {
    const info = page.imageinfo?.[0]
    if (!info || NOT_A_VIEW.test(page.title || '') || (info.width || 0) < 1000 || (info.width || 0) < (info.height || 0)) continue
    const photo = commonsPhoto(page, 'commons', query)
    if (photo) return photo
  }
  return null
}

const REFERRAL = 'utm_source=cems_travel&utm_medium=referral'
export async function unsplashPhoto(q: PhotoQuery): Promise<FreePhoto | null> {
  if (!config.photos.unsplashKey) return null
  const query = `${q.localName} ${q.city}`
  const data = await json<{ results?: { urls?: { regular?: string }; links?: { html?: string }; user?: { name?: string; links?: { html?: string } } }[] }>(
    'https://api.unsplash.com/search/photos?' + new URLSearchParams({ query, per_page: '1', orientation: 'landscape', content_filter: 'high' }),
    { Authorization: `Client-ID ${config.photos.unsplashKey}`, 'Accept-Version': 'v1' })
  const hit = data?.results?.[0], url = hit?.urls?.regular || ''
  if (!hit || !ALLOWED.test(url)) return null
  const author = plain(hit.user?.name, 120) || 'Unsplash'
  return { source: 'unsplash', url, pageUrl: hit.links?.html ? `${hit.links.html}?${REFERRAL}` : '', credit: `${author} · Unsplash`, license: 'Unsplash License', query }
}
export async function pexelsPhoto(q: PhotoQuery): Promise<FreePhoto | null> {
  if (!config.photos.pexelsKey) return null
  const query = `${q.localName} ${q.city}`
  const data = await json<{ photos?: { url?: string; photographer?: string; src?: { large?: string } }[] }>(
    'https://api.pexels.com/v1/search?' + new URLSearchParams({ query, per_page: '1', orientation: 'landscape' }),
    { Authorization: config.photos.pexelsKey })
  const hit = data?.photos?.[0], url = hit?.src?.large || ''
  if (!hit || !ALLOWED.test(url)) return null
  return { source: 'pexels', url, pageUrl: hit.url || '', credit: `${plain(hit.photographer, 120) || 'Pexels'} · Pexels`, license: 'Pexels License', query }
}

export async function findFreePhoto(q: PhotoQuery): Promise<FreePhoto | null> {
  for (const find of [wikipediaPhoto, wikidataPhoto, commonsSearchPhoto, unsplashPhoto, pexelsPhoto]) {
    const photo = await find(q).catch(() => null)
    if (photo) return photo
  }
  return null
}

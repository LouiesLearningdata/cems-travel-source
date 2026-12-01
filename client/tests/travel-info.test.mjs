import test from 'node:test'
import assert from 'node:assert/strict'
import { lookupTravelInfo, TravelInfoError } from '../src/utils/travelInfo.ts'

const originalFetch = globalThis.fetch
let calls = []

const ENTITY_Q236 = {
  entities: {
    Q236: {
      labels: { 'zh-cn': { value: '黑山' }, zh: { value: '蒙特內哥羅' }, en: { value: 'Montenegro' }, sr: { value: 'Crna Gora' } },
      sitelinks: {
        enwikivoyage: { title: 'Montenegro' }, zhwikivoyage: { title: '黑山' },
        enwiki: { title: 'Montenegro' }, zhwiki: { title: '蒙特內哥羅' }, srwiki: { title: 'Црна Гора' },
      },
      claims: { P17: [{ mainsnak: { datavalue: { value: { id: 'Q236' } } } }], P37: [{ mainsnak: { datavalue: { value: { id: 'Q9299' } } } }] },
    },
  },
}
const LANG_SR = { entities: { Q9299: { claims: { P305: [{ mainsnak: { datavalue: { value: 'sr' } } }] } } } }
const pages = (title, extract) => ({ query: { pages: { p1: { title, extract } } } })

function stub(routes) {
  calls = []
  globalThis.fetch = async (url) => {
    calls.push(url)
    const parsed = new URL(url)
    for (const [match, body] of routes) {
      if (match(parsed, url)) return { ok: true, status: 200, json: async () => body }
    }
    return { ok: true, status: 200, json: async () => ({}) }
  }
}

const routesMontenegro = [
  [p => p.searchParams.get('search') === '黑山', { search: [{ id: 'Q236' }] }],
  [p => p.searchParams.get('ids') === 'Q236', ENTITY_Q236],
  [p => p.searchParams.get('ids') === 'Q9299', LANG_SR],
  [(p, url) => url.includes('en.wikivoyage.org'), pages('Montenegro', 'Montenegro is a country in the Balkans.\n== Get around ==\nBuses connect coastal towns.\n=== By bus ===\nKotor to Virpazar buses run about hourly, roughly 2.5 hours, cheap fares.\n== See ==\nOld towns and mountains.')],
  [(p, url) => url.includes('zh.wikivoyage.org'), pages('黑山', '黑山是巴尔干半岛的国家。\n== 交通 ==\n沿海城镇之间有公交连接。')],
  [(p, url) => url.includes('en.wikipedia.org'), pages('Montenegro', 'Montenegro is a country in Southeastern Europe.')],
  [(p, url) => url.includes('zh.wikipedia.org'), pages('蒙特內哥羅', '黑山是位于巴尔干半岛的国家。')],
  [(p, url) => url.includes('sr.wikipedia.org'), pages('Црна Гора', 'Crna Gora je zemlja na Balkanu.')],
]

test.afterEach(() => { globalThis.fetch = originalFetch })

test('a Chinese query retrieves Chinese, English and local-language sources', async () => {
  stub(routesMontenegro)
  const result = await lookupTravelInfo('黑山')
  assert.equal(result.topic, 'Montenegro')
  assert.deepEqual(result.variants, [
    { lang: 'zh', label: '黑山' }, { lang: 'en', label: 'Montenegro' }, { lang: 'sr', label: 'Crna Gora' },
  ])
  const sources = result.items.map(i => `${i.source}:${i.lang}`)
  assert.ok(sources.includes('wikivoyage:en'))
  assert.ok(sources.includes('wikivoyage:zh'))
  assert.ok(sources.includes('wikipedia:en'))
  assert.ok(sources.includes('wikipedia:zh'))
  assert.ok(sources.includes('wikipedia:sr'))
  const sr = result.items.find(i => i.lang === 'sr')
  assert.equal(sr.title, 'Црна Гора')
  assert.ok(sr.link.startsWith('https://sr.wikipedia.org/wiki/'))
  for (const item of result.items) assert.ok(item.link.startsWith('https://') && item.snippet.length > 0)
  assert.match(result.fetchedAt, /^\d{4}-\d{2}-\d{2}T/)
})

test('a transport question slices the Get around / By bus sections of the guide', async () => {
  stub(routesMontenegro)
  const result = await lookupTravelInfo('黑山 巴士 时刻表')
  const voyage = result.items.find(i => i.source === 'wikivoyage' && i.lang === 'en')
  assert.ok(voyage.snippet.includes('【By bus】'))
  assert.ok(voyage.snippet.includes('hourly'))
  assert.ok(voyage.snippet.length <= 3200)
})

test('an unknown topic resolves through word tokens and stays empty when nothing exists', async () => {
  stub(routesMontenegro)
  const result = await lookupTravelInfo('黑山 天气 怎么样')
  assert.equal(result.topic, 'Montenegro')
  stub([[p => p.searchParams.get('search') === '亚特兰蒂斯', { search: [] }],
    [p => p.searchParams.get('search') === '亚特兰蒂斯', { search: [] }],
    [() => true, { query: { search: [] } }]])
  const none = await lookupTravelInfo('亚特兰蒂斯')
  assert.deepEqual(none.items, [])
  assert.equal(none.topic, '亚特兰蒂斯')
})

test('when every source is unavailable the lookup fails honestly instead of inventing data', async () => {
  calls = []
  globalThis.fetch = async () => { calls.push('x'); throw new Error('fetch failed') }
  await assert.rejects(lookupTravelInfo('黑山 巴士'), error => {
    assert.ok(error instanceof TravelInfoError)
    assert.equal(error.code, 'network')
    return true
  })
})

test('a repeated query is served from cache and concurrent queries share one lookup', async () => {
  stub(routesMontenegro)
  const [a, b] = await Promise.all([lookupTravelInfo('黑山 住宿'), lookupTravelInfo('黑山 住宿')])
  assert.equal(a.topic, b.topic)
  assert.equal(a.fetchedAt, b.fetchedAt)
  const before = calls.length
  const again = await lookupTravelInfo('黑山 住宿')
  assert.equal(again.fetchedAt, a.fetchedAt)
  assert.equal(calls.length, before)
})

test('empty or oversized queries never reach the providers', async () => {
  stub(routesMontenegro)
  await assert.rejects(lookupTravelInfo('   '), error => error instanceof TravelInfoError)
  await assert.rejects(lookupTravelInfo('x'.repeat(201)), error => error instanceof TravelInfoError)
  assert.equal(calls.length, 0)
})

test('a rate-limited request is retried with backoff instead of failing the whole lookup', async () => {
  let limited = 2
  globalThis.fetch = async (url) => {
    if (url.includes('wikidata.org') && limited > 0) {
      limited--
      return { ok: false, status: 429, json: async () => ({}) }
    }
    const parsed = new URL(url)
    for (const [match, body] of routesMontenegro) if (match(parsed, url)) return { ok: true, status: 200, json: async () => body }
    return { ok: true, status: 200, json: async () => ({}) }
  }
  const result = await lookupTravelInfo('黑山 徒步路线')
  assert.equal(result.topic, 'Montenegro')
  assert.ok(result.items.length > 0)
  globalThis.fetch = originalFetch
})

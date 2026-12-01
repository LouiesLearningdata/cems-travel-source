import test from 'node:test'
import assert from 'node:assert/strict'

process.env.YUANBAO_SEARCH_API_KEY = 'synthetic-api-key'
process.env.YUANBAO_SEARCH_SECRET_ID = ''
process.env.YUANBAO_SEARCH_SECRET_KEY = ''
const { searchYuanbao, isYuanbaoConfigured } = await import('../src/tools/yuanbaoSearch.js')

test('an API key alone enables search and is sent as a Bearer token to the API-key endpoint', async () => {
  assert.equal(isYuanbaoConfigured(), true)
  const calls: { url: string; init: RequestInit }[] = []
  const original = globalThis.fetch
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init })
    return new Response(JSON.stringify({ Response: { RequestId: 'r1', Version: 'standard', Query: 'TITSA ten+ móvil', Pages: [JSON.stringify({ title: 'ten+ móvil', url: 'https://titsa.com/app', passage: 'Buy guagua tickets in the app.', site: 'TITSA' })] } }), { status: 200 })
  }) as typeof fetch
  try {
    const result = await searchYuanbao({ query: 'TITSA ten+ móvil' })
    assert.equal(calls.length, 1)
    assert.equal(calls[0]!.url, 'https://api.wsa.cloud.tencent.com/SearchPro')
    const headers = calls[0]!.init.headers as Record<string, string>
    assert.equal(headers.Authorization, 'Bearer synthetic-api-key')
    assert.equal(headers['X-TC-Action'], undefined)
    assert.deepEqual(JSON.parse(String(calls[0]!.init.body)).Query, 'TITSA ten+ móvil')
    assert.equal(result.items[0]!.link, 'https://titsa.com/app')
  } finally { globalThis.fetch = original }
})

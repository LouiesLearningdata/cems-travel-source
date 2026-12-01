import test from 'node:test';
import assert from 'node:assert/strict';
import { researchTravel } from '../src/tools/travelResearch.js';
import type { TravelSearchResult } from '../shared/travelSearch.js';

const fixture = (link = 'https://hotels.ctrip.com/hotels/346405.html'): TravelSearchResult => ({
  provider: 'yuanbao', version: 'standard', query: '上海酒店 2026-11-15至17 2成人1间', fetchedAt: '2026-10-28T10:00:00Z', requestId: 'test',
  note: 'Search snippets only', items: [{ title: '上海外滩英迪格酒店', link, site: '携程', snippet: '网页展示起价，日期待核实', source: 'yuanbao', evidence: 'search_snippet', publishedAt: null }],
});
test('booking research uses Wendao as primary and keeps its missing prices without filling from snippets', async () => {
  const query = '上海外滩英迪格酒店 2026-11-15至17 2成人1间', calls: string[] = [];
  const result = await researchTravel({ query }, undefined, {
    search: async () => fixture(), configured: () => true,
    wendao: async (request, options) => { calls.push(request); assert.equal(options.timeoutMs, 45000); return '酒店地址得到支持；指定日期价格和库存无法核实。[携程](https://m.ctrip.com/hotels/detail?hotelid=346405&atime=20261115)'; },
  });
  assert.equal(calls.length, 1); assert.ok(calls[0].includes(query)); assert.ok(calls[0].includes('不可信数据'));
  assert.ok(calls[0].includes('https://hotels.ctrip.com/hotels/346405.html'));
  assert.equal(result.primarySource, 'ctrip-wendao'); assert.equal(result.bookingCheck?.status, 'completed');
  assert.match(result.bookingCheck?.text || '', /价格和库存无法核实/); assert.match(result.note, /最高优先级/);
  assert.deepEqual(result.bookingCheck?.sourceUrls, ['https://m.ctrip.com/hotels/detail?hotelid=346405&atime=20261115']);
  assert.deepEqual(result.bookingCheck?.candidateUrls, ['https://hotels.ctrip.com/hotels/346405.html']);
});
test('non-booking research does not query the booking supplier', async () => {
  let vendorCalls = 0;
  for (const [query, link] of [['苏黎世景点', 'https://hotels.ctrip.com/hotels/1.html']] as const) {
    const result = await researchTravel({ query }, undefined, { search: async () => fixture(link), configured: () => true, wendao: async () => { vendorCalls++; return 'unexpected'; } });
    assert.equal(result.primarySource, 'yuanbao'); assert.equal(result.bookingCheck, undefined);
  }
  assert.equal(vendorCalls, 0);
});
test('booking queries use Wendao directly without Ctrip candidates and never send lookalike links', async () => {
  for (const link of ['', 'https://ctrip.com.attacker.test/hotels/1', 'javascript:alert(1)', 'https://ctrip.com@attacker.test/hotel']) {
    const result = await researchTravel({ query: '上海酒店' }, undefined, {
      search: async () => ({ ...fixture(), items: link ? fixture(link).items : [] }), configured: () => true,
      wendao: async request => { assert.ok(!link || !request.includes(link)); return '携程直接查询结果'; },
    });
    assert.equal(result.primarySource, 'ctrip-wendao'); assert.equal(result.bookingCheck?.status, 'completed');
    assert.deepEqual(result.bookingCheck?.candidateUrls, []);
  }
});
test('a missing or failed supplier is explicit and cannot become a completed verification', async () => {
  const missing = await researchTravel({ query: '上海酒店' }, undefined, { search: async () => fixture(), configured: () => false, wendao: async () => { throw new Error('Must not call'); } });
  assert.equal(missing.bookingCheck?.status, 'not_configured'); assert.equal(missing.primarySource, 'yuanbao');
  const failed = await researchTravel({ query: '上海酒店' }, undefined, { search: async () => fixture(), configured: () => true, wendao: async () => { throw new Error('PRIVATE_PROVIDER_ERROR'); } });
  assert.equal(failed.bookingCheck?.status, 'unavailable'); assert.equal(failed.primarySource, 'yuanbao');
  assert.ok(!JSON.stringify(failed).includes('PRIVATE_PROVIDER_ERROR'));
});
test('cancellation after discovery prevents a supplier call and cancellation during verification cannot publish a late answer', async () => {
  const before = new AbortController(); let calls = 0;
  await assert.rejects(researchTravel({ query: '上海酒店' }, before.signal, { search: async () => { before.abort(); return fixture(); }, configured: () => true, wendao: async () => { calls++; return 'never'; } }), { name: 'AbortError' });
  assert.equal(calls, 0);
  const during = new AbortController();
  await assert.rejects(researchTravel({ query: '上海酒店' }, during.signal, { search: async () => fixture(), configured: () => true, wendao: async () => { during.abort(); return 'late answer'; } }), { name: 'AbortError' });
});
test('long supplier answers retain primary-source priority within the assistant observation budget', async () => {
  const result = await researchTravel({ query: '上海酒店' }, undefined, { search: async () => fixture(), configured: () => true, wendao: async () => '携程主结果。'.repeat(6000) });
  assert.equal(result.primarySource, 'ctrip-wendao'); assert.equal(result.bookingCheck?.status, 'completed');
  assert.equal(result.bookingCheck?.truncated, true); assert.ok(JSON.stringify(result).length < 16000);
  assert.match(result.bookingCheck?.text || '', /^携程主结果/);
});

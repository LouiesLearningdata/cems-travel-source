import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePartnerSearch } from '../shared/partnerSearch.js';
import { searchPartner } from './partnerSearch.js';

test('partner searches negotiate MCP, enforce read-only tools and preserve the supplier result', async t => {
  const settings = { BOOKING_AFFILIATE_ID: '001', BOOKING_DEMAND_API_KEY: 'fixture', TRAINLINE_MCP_URL: 'https://rail.example/mcp', TRAINLINE_MCP_TOKEN: '' };
  const previous = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  Object.assign(process.env, settings);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const booking = parsePartnerSearch({ kind: 'booking', destination: 'Barcelona, Spain',
    checkIn: '2027-03-15', checkOut: '2027-03-16', adults: 2, rooms: 1, bookerCountry: 'CH', locale: 'en-GB', currency: 'CHF' });
  const rail = parsePartnerSearch({ kind: 'trainline', origin: 'London', destination: 'Paris',
    outboundDateTime: '2027-03-15T09:00:00+00:00', mode: 'journeys' });
  assert.throws(() => parsePartnerSearch({ ...rail, tool: 'create_order' }));
  assert.throws(() => parsePartnerSearch({ ...rail, outboundDateTime: '2027-03-15T09:00:00' }));
  let calls = 0;
  let noInventory = false;
  let onlyOrderTool = false;
  let railTool = 'TrainlineSearch___TrainJourneySearch';
  const outbound = t.mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(String(input));
    const isBooking = url.hostname === 'demandapi-mcp.booking.com';
    assert.equal(url.origin, isBooking ? 'https://demandapi-mcp.booking.com' : 'https://rail.example');
    assert.equal(init?.redirect, 'error');
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('x-booking-authorization'), isBooking ? 'fixture' : null);
    assert.equal(headers.get('x-booking-affiliate-id'), isBooking ? '001' : null);
    const message = JSON.parse(String(init?.body));
    const method = message.method;
    if (method === 'notifications/initialized') return new Response(null, { status: 202 });
    let result;
    if (method === 'initialize') {
      result = { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } };
    } else if (method === 'tools/list') {
      const more = message.params?.cursor === 'next';
      const name = onlyOrderTool || !more ? 'create_order' : isBooking ? 'accommodations_search' : railTool;
      result = { tools: [{ name, inputSchema: { type: 'object', required: [isBooking ? 'checkin_date' : 'outbound_datetime'] } }],
        ...(more ? {} : { nextCursor: 'next' }) };
    } else {
      assert.equal(method, 'tools/call');
      calls++;
      assert.equal(message.params.name, isBooking ? 'accommodations_search' : railTool);
      if (isBooking) {
        assert.equal(message.params.arguments.user_country_code, 'ch');
        const payload = noInventory ? { type: 'not_found' } : { accommodations: [
          { name: 'Test hotel', price: { book: 123, currency: 'CHF' }, url: 'https://www.booking.com/hotel/example' }] };
        result = { content: [{ type: 'text', text: JSON.stringify(payload) }], isError: noInventory };
      } else {
        assert.equal(message.params.arguments.outbound_datetime, '2027-03-15T09:00:00+00:00');
        const schedule = { origin: 'London', destination: 'Paris',
          departingDatetime: '2027-03-15T09:31:00Z', arrivingDatetime: '2027-03-15T12:59:00+01:00' };
        const hasFares = railTool.endsWith('JourneySearch');
        const journeys = hasFares ? { outboundJourneys: [{ ...schedule, retailId: 'private-id',
          carriers: [{ name: 'Example operator' }], priceOptions: [{ fareClass: 'Standard', price: { amount: 100, currencyCode: 'CHF' } }] }] }
          : { journeys: [{ ...schedule, carriers: ['Example operator'] }] };
        result = { content: [], structuredContent: { results: journeys } };
      }
    }
    return Response.json({ jsonrpc: '2.0', id: message.id, result });
  });
  const search = (query: typeof booking) => searchPartner(query, AbortSignal.timeout(3000));
  const hotel = await search(booking);
  assert.ok('offers' in hotel);
  const stay = hotel.offers[0];
  assert.ok(stay && 'displayPriceForStay' in stay);
  assert.deepEqual(stay.displayPriceForStay, { book: 123, currency: 'CHF' });
  const journeys = await search(rail);
  assert.ok('offers' in journeys);
  const train = journeys.offers[0];
  assert.ok(train && 'fares' in train);
  assert.deepEqual(train.fares, [{ fareClass: 'Standard', amount: 100, currency: 'CHF' }]);
  assert.equal(train.arrival, '2027-03-15T12:59:00+01:00');
  assert.ok(!('retailId' in train));
  railTool = 'TrainlineSearch___TrainTimetablesSearch';
  const timetable = await search(parsePartnerSearch({ ...rail, mode: 'timetables' }));
  assert.ok('offers' in timetable);
  const service = timetable.offers[0];
  assert.ok(service && 'carriers' in service);
  assert.deepEqual(service.carriers, ['Example operator']);
  assert.equal(service.fares, undefined);
  noInventory = true;
  const empty = await search(booking);
  assert.ok('resultCount' in empty);
  assert.equal(empty.resultCount, 0);
  onlyOrderTool = true;
  await assert.rejects(search(rail), { status: 503 });
  assert.equal(calls, 4);
  delete process.env.BOOKING_DEMAND_API_KEY;
  delete process.env.TRAINLINE_MCP_URL;
  const requests = outbound.mock.callCount();
  await assert.rejects(search(booking), { status: 503 });
  await assert.rejects(search(rail), { status: 503 });
  assert.equal(outbound.mock.callCount(), requests);
});

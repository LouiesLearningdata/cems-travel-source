import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { Request, Response, NextFunction } from 'express';
import { coordinationPlan, coordinationReport, tripForDecision, zonedInstant } from '../shared/coordinationPlanning.js';
import { type CoordinationContext, type Participant } from '../shared/coordination.js';
import { newTrip, dateVersion, validateTrip, type Place, type WeatherReview } from '../shared/travel.js';
import { weatherReview } from '../src/travel/providers.js';
import { coordinationRouter } from '../src/travel/coordinationRoutes.js';
import { TravelError } from '../src/travel/gateway.js';

const now = '2026-10-23T10:00:00Z';
const person = (uid: string): Participant => ({ uid, displayName: uid, avatarUrl: '', role: uid === 'captain' ? 'captain' : 'viewer', participation: 'confirmed', questionnaire: { pace: 'relaxed', budgetPerPerson: 200, currency: 'CHF', earliestStart: '09:00', latestEnd: '18:00', diet: [], interests: ['nature'], hardConstraints: [], note: '' }, history: [], availability: { from: '2026-11-06T00:00:00Z', to: '2026-11-08T23:00:00Z', timeZone: 'Europe/Zurich', confirmed: true } });
function context(): CoordinationContext {
  return { tripId: '12345678-1234-4234-8234-123456789abc', version: 4, captainUid: 'captain', groupId: null, viewerUid: 'captain', participants: [person('captain'), person('friend')], wishes: [], options: [{ id: 'option-1', title: 'A shared weekend', cityName: 'Lucerne', countryCode: 'CH', startAt: '2026-11-06T08:00:00Z', endAt: '2026-11-08T17:00:00Z', timeZone: 'Europe/Zurich', placeNames: ['Museum', 'Lake', 'Mountain'], budgetPerPerson: 150, currency: 'CHF', pace: 'relaxed', dailyStart: '09:00', dailyEnd: '18:00', satisfiedConstraints: [], source: 'catalog', note: '' }], ballots: [{ uid: 'captain', optionId: 'option-1' }, { uid: 'friend', optionId: 'option-1' }], decision: { status: 'decided', deadline: now, optionId: 'option-1', tiedOptionIds: [], tally: [{ optionId: 'option-1', votes: 2 }], reason: '' }, departure: 'planning', confirmedCount: 2, minimumParticipants: 2, canDepart: true, formalReady: false, reportStale: false, joinRequests: [], report: '', reportUpdatedAt: null };
}
function place(name: string, indoor: boolean): Place {
  return { id: name.toLowerCase(), destination: 'swiss', name, localName: name, region: 'Lucerne', base: 'Lucerne', description: 'Synthetic place for behavior testing', tags: indoor ? ['culture'] : ['nature'], category: indoor ? 'culture' : 'nature', indoor, latitude: 47.05, longitude: 8.3, coordinateStatus: 'verified', durationMinutes: 60, durationBasis: 'Test fixture', seasons: [11], weatherSensitive: !indoor, source: { name: 'Synthetic source', url: 'https://example.test/place', checkedAt: now, kind: 'editorial' }, photo: null, price: 'Unverified', opening: 'Unverified', transport: 'Unverified', photoSpots: [], status: 'researched_candidate', missing: [] };
}
function weather(): WeatherReview {
  return { id: 'weather', node: 'coordination', checkedAt: now, dateVersion: 'swiss:2026-11-06:2026-11-08', days: ['2026-11-06', '2026-11-07', '2026-11-08'].map((date, i) => ({ date, kind: 'forecast', min: 5, max: 10, rain: i === 0 ? 20 : 0, wind: null, code: null, source: { name: 'Synthetic weather', url: 'https://example.test/weather', checkedAt: now, kind: 'provider' }, period: '', note: '' })), warnings: [], status: 'ready' };
}
test('the report distinguishes current input, confirmed visits and missing history, in either language', () => {
  const current = context();
  current.participants[0]!.history = [{ id: 'old', cityName: 'Lucerne', placeName: 'Old idea', visitedOn: '', confirmedVisited: false, liked: true, note: '' }];
  const report = coordinationReport(current, [place('Lake', false)], 'en-US', null, now);
  assert.match(report, /Current preferences take priority/); assert.match(report, /no evidence available; no visits inferred/);
  assert.match(report, /AI narrative is currently unavailable/); assert.doesNotMatch(report, /Self-confirmed visits: Old idea/);
  assert.match(coordinationReport(current, [], 'zh-CN', null, now), /团队行前初步报告/);
});
test('voted per-person budgets become a total budget without changing an existing formal itinerary', () => {
  const trip = newTrip('swiss', '2026-11-06', '2026-11-08'), before = structuredClone(trip);
  const planned = tripForDecision(trip, context());
  assert.equal(planned.budget, 300); assert.equal(planned.travelerCount, 2); assert.equal(planned.currency, 'CHF');
  assert.deepEqual(trip, before); assert.deepEqual(planned.itinerary, before.itinerary);
});
test('candidate generation uses dry days for outdoor stops and observed route durations, then requires confirmation', async () => {
  const trip = newTrip('swiss', '2026-11-06', '2026-11-08'), before = structuredClone(trip), calls: string[] = [];
  const result = await coordinationPlan(trip, context(), [place('Museum', true), place('Lake', false), place('Mountain', false)], weather(), 'en-US', { now, route: async (_from, _to, departure) => { calls.push(departure); return { minutes: 12, mode: 'Walking', sourceUrl: 'https://example.test/route', checkedAt: now, note: 'Synthetic observed duration' }; } });
  assert.deepEqual(trip, before); assert.deepEqual(result.data.itinerary, []); assert.ok(result.data.candidate?.length);
  assert.ok(result.data.candidate!.filter(p => p.name !== 'Museum').every(p => p.date !== '2026-11-06'));
  assert.ok(calls.length); assert.ok(result.data.candidate!.some(p => p.transport.minutes === 12));
});
test('unavailable route and climate reference remain explicit; manual places are not assigned fake coordinates', async () => {
  const current = context(); current.options[0]!.placeNames = ['A manually added cafe'];
  const reference = weather(); reference.days.forEach(day => { day.kind = 'climate'; });
  const result = await coordinationPlan(newTrip('swiss', '2026-11-06', '2026-11-08'), current, [], reference, 'en-US', { now, route: async () => { throw new Error('No coordinates, so this must not be called'); } });
  assert.equal(result.data.candidate![0]!.latitude, null); assert.equal(result.data.candidate![0]!.transport.minutes, null);
  assert.ok(result.warnings.some(w => /climate reference/.test(w))); assert.ok(result.warnings.some(w => /Coordinates missing/.test(w)));
});
test('unresolved decisions and hard constraints prevent generating a candidate', async () => {
  const current = context(); current.decision.status = 'tied';
  assert.throws(() => tripForDecision(newTrip('swiss', '2026-11-06', '2026-11-08'), current), /Finalize/);
  current.decision.status = 'decided'; current.participants[1]!.questionnaire!.budgetPerPerson = 50;
  assert.throws(() => tripForDecision(newTrip('swiss', '2026-11-06', '2026-11-08'), current), /hard constraints/);
});
test('the first and last travel instants constrain activities, and locked conflicts require review', async () => {
  const current = context(), trip = newTrip('swiss', '2026-11-06', '2026-11-08');
  Object.assign(current.options[0]!, { startAt: '2026-11-06T16:00:00Z', endAt: '2026-11-06T17:00:00Z', placeNames: ['Lake'] });
  const dependencies = { now, route: async () => ({ minutes: null, mode: 'Unverified', sourceUrl: '', checkedAt: now, note: 'Unknown' }) };
  const result = await coordinationPlan(trip, current, [place('Lake', false)], weather(), 'en-US', dependencies);
  assert.equal(result.data.candidate!.length, 1); assert.equal(result.data.candidate![0]!.start, '17:00');
  const locked = { ...result.data.candidate![0]!, id: 'locked', locked: true, start: '09:00' };
  trip.itinerary = [locked];
  await assert.rejects(coordinationPlan(trip, current, [place('Lake', false)], weather(), 'en-US', dependencies), /locked activity conflicts/);
  assert.equal(trip.itinerary[0]!.start, '09:00');
});
test('cancelling while a route is being queried stops further provider calls and leaves the saved plan intact', async () => {
  const trip = newTrip('swiss', '2026-11-06', '2026-11-08'), controller = new AbortController(); let calls = 0;
  await assert.rejects(coordinationPlan(trip, context(), [place('Museum', true), place('Lake', false), place('Mountain', false)], weather(), 'en-US', { now, signal: controller.signal, route: async (_from, _to, _departure, signal) => { assert.equal(signal, controller.signal); calls++; controller.abort(); return { minutes: 10, mode: 'Walking', sourceUrl: '', checkedAt: now, note: 'Cancelled query' }; } }), { name: 'AbortError' });
  assert.equal(calls, 1); assert.deepEqual(trip.itinerary, []); assert.equal(trip.candidate, null);
});
test('European custom cities retain their identity and a city change invalidates the weather fingerprint', () => {
  const current = context(); Object.assign(current.options[0]!, { cityName: 'Prague', countryCode: 'CZ', currency: 'EUR' });
  current.participants.forEach(p => { p.questionnaire!.currency = 'EUR'; });
  const trip = tripForDecision(newTrip('swiss', '2026-11-06', '2026-11-08'), current);
  assert.equal(trip.destination, 'custom'); assert.equal(trip.customDestination!.city, 'Prague'); validateTrip(trip);
  const version = dateVersion(trip); trip.customDestination!.city = 'Brno'; assert.notEqual(dateVersion(trip), version);
});
test('custom cities without coordinates do not query a weather service using another city', async () => {
  const trip = newTrip('custom', '2026-11-06', '2026-11-08'); trip.customDestination = { city: 'Prague', country: 'CZ', timeZone: trip.timeZone, latitude: null, longitude: null };
  const original = globalThis.fetch; globalThis.fetch = async () => { throw new Error('Must not request weather without coordinates'); };
  try { const result = await weatherReview(trip, 'test', new Date(now)); assert.equal(result.status, 'failed'); assert.ok(result.days.every(day => day.kind === 'missing')); }
  finally { globalThis.fetch = original; }
});
test('climate caches keep custom cities with different coordinates separate', async () => {
  const original = globalThis.fetch, queried: string[] = [];
  globalThis.fetch = async input => {
    const url = String(input); queried.push(url);
    const min = url.includes('latitude=50') ? 10 : 2;
    return new Response(JSON.stringify({ daily: { time: ['2025-11-01'], temperature_2m_min: [min], temperature_2m_max: [min + 5], precipitation_sum: [0] } }));
  };
  try {
    const first = newTrip('custom', '2027-11-06', '2027-11-08');
    first.customDestination = { city: 'Prague', country: 'CZ', timeZone: first.timeZone, latitude: 50, longitude: 14 };
    const second = structuredClone(first); second.customDestination = { ...first.customDestination, city: 'Oslo', country: 'NO', latitude: 59, longitude: 10 };
    const a = await weatherReview(first, 'test', new Date(now)), b = await weatherReview(second, 'test', new Date(now));
    assert.equal(queried.length, 2); assert.equal(a.days[0]!.min, 10); assert.equal(b.days[0]!.min, 2);
  } finally { globalThis.fetch = original; }
});
test('destination times convert to UTC across DST and a nonexistent local time is rejected', () => {
  assert.equal(zonedInstant('2026-10-24', '09:00', 'Europe/Rome'), '2026-10-24T07:00:00.000Z');
  assert.equal(zonedInstant('2026-10-26', '09:00', 'Europe/Rome'), '2026-10-26T08:00:00.000Z');
  assert.throws(() => zonedInstant('2026-03-29', '02:30', 'Europe/Rome'), /does not exist/);
});
test('both expensive team endpoints reject an unauthenticated request before any provider call', async () => {
  const original = globalThis.fetch; let fetched = 0; globalThis.fetch = async () => { fetched++; throw new Error('Unexpected network'); };
  try {
    for (const path of ['/trips/:id/coordination/report', '/trips/:id/coordination/plan']) {
      type Layer = { route?: { path: string; stack: { handle(req: Request, res: Response, next: NextFunction): void }[] } };
      const layer = (coordinationRouter.stack as Layer[]).find(l => l.route?.path === path)!;
      const error = await new Promise<unknown>(resolve => layer.route!.stack[0]!.handle({ headers: {}, params: { id: context().tripId }, body: { version: 4 } } as unknown as Request, new EventEmitter() as Response, resolve));
      assert.ok(error instanceof TravelError); assert.equal(error.status, 401);
    }
    assert.equal(fetched, 0);
  } finally { globalThis.fetch = original; }
});

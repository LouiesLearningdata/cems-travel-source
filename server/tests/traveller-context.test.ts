import assert from 'node:assert/strict';
import test from 'node:test';
import { blankOnboarding, type OnboardingRecord } from '../shared/onboarding.js';
import { parseTravellerContext, travellerFromOnboarding } from '../shared/travellerContext.js';
import { parseCompanionPayload, parseCompanionToolCall } from '../shared/travelCompanion.js';
import { setupTurnInput } from '../src/travel/tripSetupAssistant.js';

const record = (patch: Partial<ReturnType<typeof blankOnboarding>>, confirmedSteps = [0, 2, 3]): OnboardingRecord => ({
  version: 3, profile: { ...blankOnboarding(), ...patch }, step: 4, confirmedSteps, completedAt: null, semesterId: null, communityGroupId: null,
});

test('every agent gets the same traveller facts from onboarding', () => {
  const value = travellerFromOnboarding(record({
    hostSchool: 'University of St.Gallen (HSG)', hostCity: 'St. Gallen', hostCountryCode: 'CH', timeZone: 'Europe/Zurich',
    homeSchool: 'Università Bocconi', phase: 'arrived', transport: 'public', pace: 'balanced', budgetScope: 'trip', budgetBand: 'economy',
    budgetAmountMinor: 25000, currency: 'CHF', interests: ['nature'], busyNote: 'Tuesday 14:00 class',
  }))!;
  assert.equal(value.exchange.city, 'St. Gallen');
  assert.equal(value.style.budget.amount, 250);
  assert.equal(value.timetable, 'unknown');
  assert.ok(!JSON.stringify(value).includes('Tuesday'), 'class notes stay out of agent requests');
  assert.deepEqual(parseTravellerContext(value), value);
  assert.equal(travellerFromOnboarding(record({}, [])), null, 'nothing confirmed yet');
});

test('a malformed traveller is dropped instead of failing the turn', () => {
  assert.equal(parseTravellerContext({ exchange: 'St. Gallen' }), undefined);
  const turn = setupTurnInput.parse({ message: 'Barcelona', currentDate: '2026-12-05', fields: {}, next: 'destination', history: [], traveller: { bad: true } });
  assert.equal(turn.traveller, undefined);
  const companion = parseCompanionPayload({ message: 'hi', history: [], observations: [], traveller: { bad: true } });
  assert.equal(companion.traveller, undefined);
});

test('the trip companion accepts the same supplier searches as the planning assistant', () => {
  assert.equal(parseCompanionToolCall({ id: 'd1', tool: 'search_dida', args: { kind: 'flight', from: 'ZRH', to: 'BCN', departureDate: '2030-01-01', adults: 1 } }).tool, 'search_dida');
  assert.equal(parseCompanionToolCall({ id: 't1', tool: 'search_partner', args: { kind: 'trainline', origin: 'London St Pancras', destination: 'Paris Nord', outboundDateTime: '2030-01-01T08:00:00+00:00', mode: 'journeys' } }).tool, 'search_partner');
});

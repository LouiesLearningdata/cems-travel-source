import test from 'node:test';
import assert from 'node:assert/strict';
import { canDepart, cityKey, constraintConflicts, overlap, recommendationEvidence, tallyDecision, type CoordinationOption, type Participant, type Questionnaire } from '../shared/coordination.js';

const questionnaire: Questionnaire = { pace: 'balanced', budgetPerPerson: 200, currency: 'EUR', earliestStart: '08:00', latestEnd: '22:00', diet: ['vegetarian'], interests: ['culture'], hardConstraints: ['step-free'], note: '' };
const person = (uid: string, confirmed = true): Participant => ({ uid, displayName: uid, avatarUrl: '', role: uid === 'captain' ? 'captain' : 'viewer', participation: confirmed ? 'confirmed' : 'interested', questionnaire, history: [], availability: null });
const option = (id: string): CoordinationOption => ({ id, title: 'Prague weekend', cityName: 'Prague', countryCode: 'CZ', startAt: '2026-11-06T10:00:00+01:00', endAt: '2026-11-08T18:00:00+01:00', timeZone: 'Europe/Prague', placeNames: ['Old Town'], budgetPerPerson: 150, currency: 'EUR', pace: 'balanced', dailyStart: '09:00', dailyEnd: '20:00', satisfiedConstraints: ['vegetarian', 'step-free'], source: 'manual', note: '' });

test('votes count confirmed people once, ignore unrelated choices, and retain zero-vote uncertainty', () => {
  const people = [person('captain'), person('alice'), person('bob', false)];
  const options = [option('a'), option('b')];
  assert.deepEqual(tallyDecision(options, people, []).status, 'collecting');
  const tie = tallyDecision(options, people, [{ uid: 'captain', optionId: 'a' }, { uid: 'alice', optionId: 'b' }, { uid: 'bob', optionId: 'b' }, { uid: 'stranger', optionId: 'b' }, { uid: 'captain', optionId: 'b' }]);
  assert.equal(tie.status, 'tied');
  assert.equal(tie.optionId, null);
  assert.deepEqual(tie.tally.map(t => t.votes), [1, 1]);
  assert.equal(tallyDecision(options, people, [{ uid: 'captain', optionId: 'does-not-exist' }]).status, 'collecting');
});
test('a two-person subgroup can depart only with the captain, a decision and every hard constraint satisfied', () => {
  const context = { captainUid: 'captain', formalReady: true, departure: 'planning' as const, participants: [person('captain'), person('alice'), person('bob', false)], options: [option('a')], decision: { status: 'decided' as const, optionId: 'a', deadline: null, tiedOptionIds: [], tally: [], reason: '' } };
  assert.equal(canDepart(context), true);
  assert.equal(canDepart({ ...context, formalReady: false }), false);
  assert.equal(canDepart({ ...context, participants: [person('alice'), person('bob')] }), false);
  assert.equal(canDepart({ ...context, participants: [person('captain')] }), false);
  assert.equal(canDepart({ ...context, decision: { ...context.decision, status: 'tied', optionId: null } }), false);
  assert.equal(canDepart({ ...context, options: [{ ...option('a'), budgetPerPerson: 250 }] }), false);
  assert.equal(canDepart({ ...context, options: [{ ...option('a'), satisfiedConstraints: ['vegetarian'] }] }), false);
  assert.equal(canDepart({ ...context, options: [{ ...option('a'), currency: 'CHF' }] }), false);
  assert.equal(constraintConflicts(option('a'), [{ ...person('captain'), availability: { from: '2026-11-07T00:00:00Z', to: '2026-11-09T00:00:00Z', timeZone: 'Europe/Prague', confirmed: true } }])[0]?.reason, 'availability_window');
  assert.deepEqual(constraintConflicts(option('a'), [{ ...person('captain'), availability: { from: '', to: '', timeZone: 'Europe/Prague', confirmed: false } }]), []);
  assert.equal(constraintConflicts(option('a'), [{ ...person('captain'), questionnaire: null }])[0]?.reason, 'questionnaire_missing');
});
test('matching uses actual UTC overlap across timezones and excludes merely adjacent windows', () => {
  assert.deepEqual(overlap({ startAt: '2026-11-01T10:00:00+01:00', endAt: '2026-11-01T12:00:00+01:00' }, { startAt: '2026-11-01T09:30:00Z', endAt: '2026-11-01T10:00:00Z' }), { startAt: '2026-11-01T09:30:00.000Z', endAt: '2026-11-01T10:00:00.000Z' });
  assert.equal(overlap({ startAt: '2026-11-01T09:00:00Z', endAt: '2026-11-01T10:00:00Z' }, { startAt: '2026-11-01T10:00:00Z', endAt: '2026-11-01T11:00:00Z' }), null);
  assert.equal(overlap({ startAt: '2026-11-01T09:00:00', endAt: '2026-11-01T10:00:00' }, { startAt: '2026-11-01T09:00:00Z', endAt: '2026-11-01T10:00:00Z' }), null);
  assert.equal(cityKey('  Prague  ', 'cz'), cityKey('prague', 'CZ'));
});
test('only explicitly confirmed visits become historical evidence and this-trip answers remain authoritative', () => {
  const current = person('alice');
  current.history = [{ id: 'planned', cityName: 'Vienna', placeName: 'Opera', visitedOn: '2026-09-10', confirmedVisited: false, liked: true, note: 'Only planned' }, { id: 'visited', cityName: 'Vienna', placeName: 'Park', visitedOn: '2026-09-11', confirmedVisited: true, liked: true, note: '' }];
  const evidence = recommendationEvidence(current);
  assert.equal(evidence.questionnaire, questionnaire);
  assert.deepEqual(evidence.visited.map(v => v.id), ['visited']);
  assert.deepEqual(evidence.likedPlaces, ['Park']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { coordinationReport, coordinationReportFacts } from '../shared/coordinationPlanning.js';
import type { CoordinationContext, Participant } from '../shared/coordination.js';
import { coordinationNarrativeRequest } from '../src/travel/coordinationRoutes.js';

const generatedAt = '2026-10-23T10:00:00.000Z';
function context(from: string, to: string, confirmed = true): CoordinationContext {
  const participant: Participant = {
    uid: 'traveler', displayName: 'Traveler', avatarUrl: '', role: 'captain', participation: 'confirmed',
    questionnaire: { pace: 'balanced', budgetPerPerson: 200, currency: 'CHF', earliestStart: '09:00', latestEnd: '20:00', diet: [], interests: ['culture'], hardConstraints: [], note: '' },
    history: [], availability: { from, to, timeZone: 'Europe/Zurich', confirmed },
  };
  return { tripId: 'report-time-fixture', version: 3, captainUid: participant.uid, groupId: null, viewerUid: participant.uid, participants: [participant], wishes: [], options: [], ballots: [], decision: { status: 'collecting', deadline: null, optionId: null, tiedOptionIds: [], tally: [], reason: '' }, departure: 'planning', confirmedCount: 1, minimumParticipants: 2, canDepart: false, formalReady: false, reportStale: false, report: '', reportUpdatedAt: null, joinRequests: [] };
}

test('equivalent offset and UTC inputs show the same actual destination-local availability without changing stored input', () => {
  const variants = [
    ['2026-10-31T15:00:00+08:00', '2026-11-02T04:00:00+08:00'],
    ['2026-10-31T08:00:00+01:00', '2026-11-01T21:00:00+01:00'],
    ['2026-10-31T07:00:00Z', '2026-11-01T20:00:00Z'],
  ];
  const reports = variants.map(([from, to]) => {
    const current = context(from!, to!), before = structuredClone(current);
    const report = coordinationReport(current, [], 'en-US', null, generatedAt, 'Europe/Zurich');
    assert.match(report, /2026-10-31 08:00 UTC\+01:00 → 2026-11-01 21:00 UTC\+01:00/);
    assert.match(report, /Europe\/Zurich/);
    assert.deepEqual(current, before);
    return report;
  });
  assert.equal(reports[0], reports[1]); assert.equal(reports[1], reports[2]);
});

test('the report distinguishes the repeated autumn clock and skipped spring clock using each instant’s actual UTC offset', () => {
  const autumn = coordinationReport(context('2026-10-25T00:30:00Z', '2026-10-25T01:30:00Z'), [], 'en-US', null, generatedAt, 'Europe/Zurich');
  assert.match(autumn, /2026-10-25 02:30 UTC\+02:00 → 2026-10-25 02:30 UTC\+01:00/);
  const spring = coordinationReport(context('2026-03-29T00:30:00Z', '2026-03-29T01:30:00Z'), [], 'zh-CN', null, generatedAt, 'Europe/Zurich');
  assert.match(spring, /2026-03-29 01:30 UTC\+01:00 → 2026-03-29 03:30 UTC\+02:00/);
});

test('unknown and unconfirmed windows remain distinct from a personal confirmation and a checked timetable', () => {
  const current = context('2026-10-31T07:00:00Z', '2026-11-01T20:00:00Z', false);
  let report = coordinationReport(current, [], 'en-US', null, generatedAt, 'Europe/Zurich');
  assert.match(report, /Awaiting confirmation/); assert.match(report, /Unknown or unconfirmed input is not treated as free/);
  current.participants[0]!.availability = null;
  report = coordinationReport(current, [], 'zh-CN', null, generatedAt, 'Europe/Zurich');
  assert.match(report, /未知：尚未声明/); assert.match(report, /本人声明空闲不等于已核对完整课表/);
});

test('the actual Pi request uses normalized destination-local facts and separates this questionnaire from the personal travel window', () => {
  const current = context('2026-10-31T15:00:00+08:00', '2026-11-02T04:00:00+08:00'), before = structuredClone(current);
  const request = coordinationNarrativeRequest(current, [], 'en-US', 'Europe/Zurich');
  const input = JSON.parse(request.messages[0]!.content) as ReturnType<typeof coordinationReportFacts>;
  const person = input.participants[0]!;
  assert.equal(input.timeZone, 'Europe/Zurich');
  assert.deepEqual(person.personalAvailability.from, { instantUtc: '2026-10-31T07:00:00.000Z', localDate: '2026-10-31', localTime: '08:00', utcOffset: 'UTC+01:00' });
  assert.deepEqual(person.personalAvailability.to, { instantUtc: '2026-11-01T20:00:00.000Z', localDate: '2026-11-01', localTime: '21:00', utcOffset: 'UTC+01:00' });
  assert.equal(person.currentQuestionnaire!.pace, 'balanced');
  assert.deepEqual(person.currentQuestionnaire!.dailyHours, { earliestStart: '09:00', latestEnd: '20:00', timeZone: 'Europe/Zurich' });
  assert.doesNotMatch(request.messages[0]!.content, /2026-10-31T15:00|2026-11-02T04:00|\+08:00|"availability":|"questionnaire":/);
  assert.match(request.systemPrompt, /Do not repeat exact calendar dates, clock times or UTC offsets/);
  assert.match(request.systemPrompt, /unconfirmed or unknown is not evidence of free time/);
  assert.deepEqual(current, before);
});

test('the narrative contract treats daily hours as permitted activities and reserves feasibility decisions for the engine', () => {
  const current = context('2026-10-31T07:00:00Z', '2026-11-01T20:00:00Z');
  for (const locale of ['en-US', 'zh-CN'] as const) {
    const { systemPrompt } = coordinationNarrativeRequest(current, [], locale, 'Europe/Zurich');
    assert.match(systemPrompt, /dailyHours[^.]*allowed activity hours/i);
    assert.match(systemPrompt, /not busy time or class blocks/i);
    assert.match(systemPrompt, /never subtract dailyHours/i);
    assert.match(systemPrompt, /do not calculate intersections or feasible envelopes/i);
    assert.match(systemPrompt, /[Dd]o not[^.]*claim that a plan is feasible[^.]*hard constraints are satisfied/);
    assert.match(systemPrompt, /[Oo]nly the deterministic coordination engine checks[^.]*hard.constraint satisfaction/);
    assert.doesNotMatch(systemPrompt, /[Dd]iscuss overlap/);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import type { CoordinationContext, CoordinationOption, DiscoveryContext, DiscoveryWindow, MyTravelContext, Questionnaire } from '../shared/coordination.js';
import { dateVersion, newTrip, type TripData } from '../shared/travel.js';

interface Database { exec(sql: string): Promise<unknown>; query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>; close(): Promise<void> }
const runtimePath = process.env.CEMS_PGLITE_PATH || '/private/tmp/cems-coordination-sql-test/node_modules/@electric-sql/pglite/dist/index.js';
const bootstrap = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'') $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('test.role',true) $$;
GRANT USAGE ON SCHEMA auth TO authenticated,anon,service_role;
GRANT EXECUTE ON FUNCTION auth.uid(),auth.role() TO authenticated,anon,service_role;
CREATE TABLE profiles(uid text PRIMARY KEY,nickname text,timezone text);
CREATE TABLE group_info(id bigint PRIMARY KEY,owner_id text);
CREATE TABLE group_member(group_id bigint,user_id text);
CREATE TABLE cems_trip(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner_id text,group_id bigint,version int DEFAULT 1,data jsonb DEFAULT '{}',created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
CREATE TABLE cems_trip_member(trip_id uuid,uid text,role text,PRIMARY KEY(trip_id,uid));
CREATE TABLE cems_trip_invite(trip_id uuid PRIMARY KEY,code uuid,expires_at timestamptz);
CREATE TABLE schedule_busy(user_id text,schedule_date date,start_min int,end_min int);
CREATE TABLE cems_weather_job(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),trip_id uuid,date_version text,node text,due_at timestamptz,status text DEFAULT 'pending',UNIQUE(trip_id,date_version,node));
CREATE TABLE cems_test_access(uid text PRIMARY KEY,expires_at timestamptz NOT NULL);
CREATE FUNCTION is_group_member(gid bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM group_member WHERE group_id=gid AND user_id=auth.uid()) $$;
CREATE FUNCTION cems_app_user() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM cems_test_access WHERE uid=auth.uid() AND expires_at>now()) $$;
CREATE FUNCTION cems_trip_access(p_id uuid,p_edit boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM cems_trip t WHERE t.id=p_id AND (t.owner_id=auth.uid() OR EXISTS(SELECT 1 FROM cems_trip_member m WHERE m.trip_id=t.id AND m.uid=auth.uid() AND (NOT p_edit OR role='editor')) OR (NOT p_edit AND is_group_member(t.group_id)))) $$;
GRANT SELECT ON cems_trip TO authenticated;
INSERT INTO group_info VALUES(7,'captain');
INSERT INTO group_member VALUES(7,'captain'),(7,'alice'),(7,'bob');
INSERT INTO profiles VALUES('captain','Captain','Europe/Rome'),('alice','Alice','Europe/London'),('bob','Bob','Europe/Rome'),('late','Late','Europe/Rome');
INSERT INTO cems_test_access SELECT uid,now()+interval '2 hours' FROM profiles;
INSERT INTO cems_trip(id,owner_id,group_id) VALUES('11111111-1111-4111-8111-111111111111','captain',7),('22222222-2222-4222-8222-222222222222','captain',NULL);
INSERT INTO cems_trip_invite VALUES('11111111-1111-4111-8111-111111111111','33333333-3333-4333-8333-333333333333',now()+interval '7 days'),('22222222-2222-4222-8222-222222222222','44444444-4444-4444-8444-444444444444',now()+interval '7 days');
`;
const tripId = '11111111-1111-4111-8111-111111111111';
const questionnaire: Questionnaire = { pace: 'balanced', budgetPerPerson: 200, currency: 'EUR', earliestStart: '08:00', latestEnd: '22:00', diet: ['vegetarian'], interests: ['culture'], hardConstraints: ['step-free'], note: '' };
const instant = (days: number) => new Date(Date.now() + days * 86400000).toISOString();
const candidate = (id: string): CoordinationOption => ({ id, title: 'Prague', cityName: 'Prague', countryCode: 'CZ', startAt: instant(5).slice(0, 10) + 'T08:00:00Z', endAt: instant(7).slice(0, 10) + 'T19:00:00Z', timeZone: 'Europe/Prague', placeNames: ['Old Town'], budgetPerPerson: 150, currency: 'EUR', pace: 'balanced', dailyStart: '09:00', dailyEnd: '20:00', satisfiedConstraints: ['vegetarian', 'step-free'], source: 'manual', note: '' });

test('PostgreSQL RPCs enforce votes, late joins, opt-in revocation and direct-access denial', async t => {
  let available = true;
  try { await access(runtimePath); } catch { available = false; }
  if (!available) { t.skip('Install @electric-sql/pglite in a temporary directory and set CEMS_PGLITE_PATH to its dist/index.js'); return; }
  const runtime = await import(pathToFileURL(runtimePath).href) as { PGlite: new () => Database };
  const db = new runtime.PGlite();
  const migration = await readFile(new URL('../../cloudbase/migrations/20261023120000_team_coordination.sql', import.meta.url), 'utf8');
  const authGateMigration = await readFile(new URL('../../cloudbase/migrations/20261023130000_coordination_auth_gate.sql', import.meta.url), 'utf8');
  const as = async (uid: string) => { await db.exec('RESET ROLE'); await db.query('SELECT set_config(\'test.uid\',$1,false),set_config(\'test.role\',\'authenticated\',false)', [uid]); await db.exec('SET ROLE authenticated'); };
  const value = async <T>(sql: string, params: unknown[] = []): Promise<T> => (await db.query<{ result: T }>(sql, params)).rows[0]!.result;
  const context = () => value<CoordinationContext>('SELECT cems_coordination_context($1) result', [tripId]);
  const command = async (name: string, payload: unknown = {}) => { const c = await context(); return value<CoordinationContext>('SELECT cems_coordination_command($1,$2,$3,$4::jsonb) result', [tripId, c?.version || 0, name, JSON.stringify(payload)]); };
  const discovery = () => value<DiscoveryContext>('SELECT cems_discovery_context() result');
  const discoverCommand = (name: string, payload: unknown) => value<DiscoveryContext>('SELECT cems_discovery_command($1,$2::jsonb) result', [name, JSON.stringify(payload)]);
  try {
    await db.exec(bootstrap); await db.exec(migration); await db.exec(authGateMigration);
    await db.query('UPDATE cems_trip SET data=$1::jsonb WHERE id=$2', [JSON.stringify(newTrip('vienna', instant(5).slice(0, 10), instant(7).slice(0, 10))), tripId]);
    await t.test('coordination is additive; every person must explicitly confirm themselves', async () => {
      await as('captain'); const c = await command('enable');
      assert.equal(c.confirmedCount, 0); assert.equal(c.participants.length, 3);
      assert.equal(c.participants.find(p => p.uid === 'alice')?.displayName, 'Alice');
      await assert.rejects(db.query('SELECT * FROM cems_coordination'), /permission denied/);
      await assert.rejects(db.query('SELECT cems_coordination_conflicts($1,$2)', [tripId, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']), /permission denied/);
      await as('alice'); await assert.rejects(command('save_option', { option: candidate('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') }), /CAPTAIN_REQUIRED/);
      for (const uid of ['captain', 'alice']) { await as(uid); await command('save_questionnaire', { questionnaire }); await command('confirm_participation', { confirmed: true, uid: 'bob' }); }
      const after = await context(); assert.equal(after.confirmedCount, 2); assert.equal(after.participants.find(p => p.uid === 'bob')?.participation, 'interested');
      await as('captain'); await assert.rejects(command('depart'), /DEPARTURE_NOT_READY/);
    });
    await t.test('personal rank, history and timetable coverage cannot be supplied for someone else', async () => {
      await as('alice');
      const c = await command('save_wish', { wish: { id: 'aaaaaaaa-1111-4111-8111-111111111111', uid: 'captain', cityName: 'Prague', countryCode: 'CZ', placeName: 'Old Town', rank: 1, must: true, source: 'manual', note: '' } });
      assert.equal(c.wishes[0]?.uid, 'alice');
      await command('save_history', { history: [{ id: 'visited', cityName: 'Vienna', placeName: 'Park', visitedOn: '2026-09-01', confirmedVisited: true, liked: true, note: '' }] });
      await as('captain');
      await assert.rejects(command('save_wish', { wish: { id: c.wishes[0]!.id, cityName: 'Prague', countryCode: 'CZ', placeName: 'Steal', rank: 1, must: false, source: 'manual', note: '' } }), /WISH_ACCESS_DENIED/);
      const a = candidate('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
      await command('save_option', { option: a }); await command('save_option', { option: candidate('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') });
      const unknown = await value<{ uid: string; status: string }[]>('SELECT cems_coordination_availability($1,$2) result', [tripId, a.id]);
      assert.equal(unknown.find(r => r.uid === 'alice')?.status, 'unknown');
      await as('alice'); await command('save_availability', { availability: { from: instant(4), to: instant(8), timeZone: 'Europe/London', confirmed: true } });
      const free = await value<{ uid: string; status: string }[]>('SELECT cems_coordination_availability($1,$2) result', [tripId, a.id]);
      assert.equal(free.find(r => r.uid === 'alice')?.status, 'free');
      await db.exec('RESET ROLE'); await db.query('INSERT INTO schedule_busy VALUES($1,$2,0,1440)', ['alice', a.startAt.slice(0, 10)]);
      await as('captain'); const busy = await value<{ uid: string; status: string; busy: { startAt: string; endAt: string }[] }[]>('SELECT cems_coordination_availability($1,$2) result', [tripId, a.id]);
      assert.equal(busy.find(r => r.uid === 'alice')?.status, 'busy');
      assert.ok(!JSON.stringify(busy).includes('activity_name'));
      await assert.rejects(command('open_vote', { deadline: new Date(Date.now() + 60000).toISOString() }), /HARD_CONSTRAINT_CONFLICT/);
      await db.exec('RESET ROLE'); await db.query('DELETE FROM schedule_busy WHERE user_id=$1', ['alice']); await as('captain');
      await as('alice'); await command('save_availability', { availability: { from: instant(6), to: instant(8), timeZone: 'Europe/London', confirmed: true } });
      await as('captain'); await assert.rejects(command('open_vote', { deadline: new Date(Date.now() + 60000).toISOString() }), /HARD_CONSTRAINT_CONFLICT/);
      await as('alice'); await command('save_availability', { availability: { from: instant(4), to: instant(8), timeZone: 'Europe/London', confirmed: true } });
    });
    await t.test('one valid vote per confirmed person, deadline enforcement, tie resolution and zero-vote behavior', async () => {
      await as('captain'); const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', b = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      await command('open_vote', { deadline: new Date(Date.now() + 60000).toISOString() });
      await command('cast_vote', { optionId: b }); await command('cast_vote', { optionId: a });
      await assert.rejects(command('close_vote'), /DEADLINE_NOT_REACHED/);
      await as('bob'); await assert.rejects(command('cast_vote', { optionId: b }), /CONFIRMED_PARTICIPANT_REQUIRED/);
      await as('alice'); await command('cast_vote', { optionId: b });
      await db.exec('RESET ROLE'); await db.query('UPDATE cems_coordination SET decision=jsonb_set(decision,\'{deadline}\',to_jsonb(now()-interval \'1 second\')) WHERE trip_id=$1', [tripId]);
      await as('captain'); await assert.rejects(command('cast_vote', { optionId: b }), /VOTING_CLOSED/);
      const tied = await command('close_vote'); assert.equal(tied.decision.status, 'tied'); assert.equal(tied.decision.tally.reduce((sum, row) => sum + row.votes, 0), 2);
      await as('alice'); await assert.rejects(command('resolve_tie', { optionId: a, reason: 'Choose' }), /CAPTAIN_REQUIRED/);
      await as('captain'); await assert.rejects(command('resolve_tie', { optionId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', reason: 'Invalid' }), /INVALID_TIE_RESOLUTION/);
      const decided = await command('resolve_tie', { optionId: a, reason: 'Shorter transfer' }); assert.equal(decided.canDepart, false); assert.equal(decided.formalReady, false);
      await assert.rejects(command('depart'), /FORMAL_ITINERARY_CONFIRMATION_REQUIRED/);
      await assert.rejects(value('SELECT cems_coordination_command($1,$2,\'depart\',\'{}\') result', [tripId, decided.version - 1]), /VERSION_CONFLICT/);
      await as('alice'); await assert.rejects(command('save_report', { report: 'Viewer report' }), /TRIP_EDIT_REQUIRED/);
      await as('captain'); await value('SELECT cems_member_role($1,$2,$3) result', [tripId, 'alice', 'editor']);
      await as('alice'); const editorReport = await command('save_report', { report: 'Editor report' }); assert.equal(editorReport.report, 'Editor report'); await as('captain');
      await command('save_report', { report: 'Initial report with explicitly shared preferences' }); assert.equal((await context()).reportStale, false);
      const existing = await value<{ version: number; data: TripData }>('SELECT jsonb_build_object(\'version\',version,\'data\',data) result FROM cems_trip WHERE id=$1', [tripId]);
      const selected = (await context()).options.find(o => o.id === a)!;
      const data: TripData = { ...existing.data, destination: 'custom', customDestination: { city: selected.cityName, country: selected.countryCode, timeZone: selected.timeZone, latitude: null, longitude: null }, startDate: selected.startAt.slice(0, 10), endDate: selected.endAt.slice(0, 10), timeZone: selected.timeZone, travelerCount: 2, memberCountConfirmed: true, budget: 300, currency: 'EUR', pace: selected.pace, selected: {}, candidate: [{ id: 'manual-old-town', name: 'Old Town', placeId: null, date: selected.startAt.slice(0, 10), start: '10:00', durationMinutes: 90, latitude: null, longitude: null, locked: false, note: '', reason: 'Chosen', source: { name: 'User', url: '', checkedAt: new Date().toISOString(), kind: 'traveler' }, transport: { mode: 'unknown', minutes: null, basis: 'Not verified', checkedAt: '' } }], candidateReason: 'Awaiting explicit application' };
      await assert.rejects(command('save_candidate', { tripVersion: existing.version, data: { ...data, itinerary: [{ name: 'Overwrite' }] } }), /CANDIDATE_MUST_PRESERVE_FORMAL_PLAN/);
      await assert.rejects(command('save_candidate', { tripVersion: existing.version, data: { ...data, travelerCount: 99 } }), /CANDIDATE_CONDITIONS_MUST_MATCH_DECISION/);
      await assert.rejects(command('save_candidate', { tripVersion: existing.version - 1, data }), /VERSION_CONFLICT/);
      await db.exec('RESET ROLE'); await db.query('UPDATE cems_coordination_option SET data=jsonb_set(data,\'{startAt}\',to_jsonb($2::text)) WHERE id=$1', [a, selected.startAt.slice(0, 10) + 'T17:00:00+01:00']);
      await as('captain'); await assert.rejects(command('save_candidate', { tripVersion: existing.version, data }), /CANDIDATE_OUTSIDE_CONFIRMED_TIME/);
      await db.exec('RESET ROLE'); await db.query('UPDATE cems_coordination_option SET data=jsonb_set(jsonb_set(data,\'{startAt}\',to_jsonb($2::text)),\'{endAt}\',to_jsonb($3::text)) WHERE id=$1', [a, selected.startAt, selected.endAt.slice(0, 10) + 'T12:00:00+01:00']);
      await as('captain'); await assert.rejects(command('save_candidate', { tripVersion: existing.version, data: { ...data, candidate: data.candidate!.map(item => ({ ...item, date: data.endDate, start: '14:00' })) } }), /CANDIDATE_OUTSIDE_CONFIRMED_TIME/);
      await db.exec('RESET ROLE'); await db.query('UPDATE cems_coordination_option SET data=jsonb_set(data,\'{endAt}\',to_jsonb($2::text)) WHERE id=$1', [a, selected.endAt]); await as('captain');
      await assert.rejects(command('save_candidate', { tripVersion: existing.version, data: { ...data, candidate: data.candidate!.map(item => ({ ...item, date: new Date(Date.parse(data.startDate + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10), start: '07:00' })) } }), /CANDIDATE_OUTSIDE_CONFIRMED_TIME/);
      await command('save_candidate', { tripVersion: existing.version, data });
      const saved = await value<{ version: number; data: TripData }>('SELECT jsonb_build_object(\'version\',version,\'data\',data) result FROM cems_trip WHERE id=$1', [tripId]);
      assert.deepEqual(saved.data.itinerary, existing.data.itinerary); assert.equal(saved.data.candidate?.length, 1); await assert.rejects(command('depart'), /FORMAL_ITINERARY_CONFIRMATION_REQUIRED/);
      await as('alice'); await command('save_questionnaire', { questionnaire }); await as('captain');
      const invalidated = await value<{ version: number; data: TripData }>('SELECT jsonb_build_object(\'version\',version,\'data\',data) result FROM cems_trip WHERE id=$1', [tripId]);
      assert.equal(invalidated.data.candidate, null); assert.equal(invalidated.version, saved.version + 1); assert.deepEqual(invalidated.data.itinerary, saved.data.itinerary);
      await assert.rejects(value('SELECT cems_save_trip($1,$2,$3::jsonb,NULL) result', [tripId, saved.version, JSON.stringify({ ...saved.data, itinerary: saved.data.candidate, candidate: null })]), /VERSION_CONFLICT/);
      await command('save_report', { report: 'Discussion result' });
      await as('alice'); await assert.rejects(command('reopen_collection'), /CAPTAIN_REQUIRED/);
      await as('captain'); const reopened = await command('reopen_collection');
      assert.equal(reopened.decision.status, 'collecting'); assert.equal(reopened.options.length, 2); assert.deepEqual(reopened.ballots, []); assert.equal(reopened.report, '');
      assert.deepEqual((await value<{ itinerary: unknown[] }>('SELECT jsonb_build_object(\'itinerary\',data->\'itinerary\') result FROM cems_trip WHERE id=$1', [tripId])).itinerary, existing.data.itinerary);
      await command('open_vote', { deadline: new Date(Date.now() + 60000).toISOString() });
      await db.exec('RESET ROLE'); await db.query('UPDATE cems_coordination SET decision=jsonb_set(decision,\'{deadline}\',to_jsonb(now()-interval \'1 second\')) WHERE trip_id=$1', [tripId]);
      await as('captain'); const zero = await command('close_vote'); assert.equal(zero.decision.status, 'collecting'); assert.equal(zero.decision.optionId, null);
      await command('open_vote', { deadline: new Date(Date.now() + 60000).toISOString() }); await command('cast_vote', { optionId: a });
      await db.exec('RESET ROLE'); await db.query('UPDATE cems_coordination SET decision=jsonb_set(decision,\'{deadline}\',to_jsonb(now()-interval \'1 second\')) WHERE trip_id=$1', [tripId]);
      await as('captain'); await command('close_vote');
      await as('alice'); await command('save_questionnaire', { questionnaire: { ...questionnaire, hardConstraints: ['step-free', 'no-stairs'] } }); assert.equal((await context()).report, '');
      await as('captain'); await assert.rejects(command('depart'), /HARD_CONSTRAINT_CONFLICT/);
      await as('alice'); await command('save_questionnaire', { questionnaire }); await as('captain');
      let beforeApply = await value<{ version: number; data: TripData }>('SELECT jsonb_build_object(\'version\',version,\'data\',data) result FROM cems_trip WHERE id=$1', [tripId]);
      await command('save_candidate', { tripVersion: beforeApply.version, data: { ...beforeApply.data, candidate: data.candidate, candidateReason: 'Current preferences' } });
      beforeApply = await value<{ version: number; data: TripData }>('SELECT jsonb_build_object(\'version\',version,\'data\',data) result FROM cems_trip WHERE id=$1', [tripId]);
      await value('SELECT cems_save_trip($1,$2,$3::jsonb,NULL) result', [tripId, beforeApply.version, JSON.stringify({ ...beforeApply.data, itinerary: beforeApply.data.candidate, candidate: null })]);
      assert.equal((await context()).canDepart, true); await command('depart');
    });
    await t.test('late membership cannot bypass the captain through group membership, invites, roles, or withdrawal/rejoin', async () => {
      await as('captain'); await assert.rejects(command('reopen_collection'), /TRIP_ALREADY_DEPARTED/);
      await as('bob'); await assert.rejects(command('confirm_participation', { confirmed: true }), /JOIN_APPROVAL_REQUIRED/);
      await as('late'); await value('SELECT cems_join_trip($1) result', ['33333333-3333-4333-8333-333333333333']);
      const pending = await context(); assert.deepEqual(pending.participants, []); assert.deepEqual(pending.options, []); assert.equal(pending.report, ''); assert.equal(pending.joinRequests[0]?.status, 'pending');
      await assert.rejects(command('save_questionnaire', { questionnaire }), /TRIP_ACCESS_DENIED/);
      await as('captain'); await assert.rejects(value('SELECT cems_member_role($1,$2,$3) result', [tripId, 'late', 'editor']), /JOIN_APPROVAL_REQUIRED/);
      await command('review_join', { targetUid: 'late', approved: true });
      await as('late'); const approved = await context(); assert.equal(approved.participants.find(p => p.uid === 'late')?.participation, 'interested');
      await command('save_questionnaire', { questionnaire }); await command('confirm_participation', { confirmed: true });
      await as('alice'); await command('confirm_participation', { confirmed: false }); await assert.rejects(command('confirm_participation', { confirmed: true }), /JOIN_APPROVAL_REQUIRED/);
      await as('late'); await value('SELECT cems_join_trip($1) result', ['44444444-4444-4444-8444-444444444444']);
      await db.exec('RESET ROLE'); const old = await db.query<{ uid: string }>('SELECT uid FROM cems_trip_member WHERE trip_id=$1 AND uid=$2', ['22222222-2222-4222-8222-222222222222', 'late']); assert.equal(old.rows.length, 1);
    });
    await t.test('mutual consent gates details and closing or changing either window removes the shared intersection', async () => {
      const window = (displayName: string, contact: string): Partial<DiscoveryWindow> => ({ displayName, avatarUrl: '', cityName: 'Prague', countryCode: 'CZ', startAt: instant(5), endAt: instant(6), timeZone: 'Europe/Prague', details: { itinerary: 'Private hotel', contact } });
      await as('captain'); let d = await discoverCommand('save_window', { window: window('Captain', 'captain-secret') }); const from = d.windows.find(w => w.uid === 'captain')!;
      await as('late'); d = await discoverCommand('save_window', { window: window('Late', 'late-secret') }); const to = d.windows.find(w => w.uid === 'late')!;
      assert.equal(d.windows.find(w => w.uid === 'captain')?.details, undefined);
      await as('captain'); d = await discoverCommand('request_encounter', { fromWindowId: from.id, toWindowId: to.id, activity: 'coffee', message: 'Coffee?' }); const encounter = d.encounters[0]!;
      assert.equal(encounter.details, undefined);
      await assert.rejects(discoverCommand('respond_encounter', { id: encounter.id, response: 'accept' }), /ENCOUNTER_CONSENT_REQUIRED/);
      await as('bob'); assert.equal((await discovery()).encounters.length, 0); await assert.rejects(discoverCommand('respond_encounter', { id: encounter.id, response: 'accept' }), /ENCOUNTER_ACCESS_DENIED/);
      await as('late'); d = await discoverCommand('respond_encounter', { id: encounter.id, response: 'accept' }); assert.equal(d.encounters[0]?.details?.from.contact, 'captain-secret');
      await as('captain'); await discoverCommand('close_window', { id: from.id, version: from.version });
      await as('late'); d = await discovery(); assert.equal(d.encounters[0]?.status, 'invalidated'); assert.equal(d.encounters[0]?.details, undefined);
      await assert.rejects(discoverCommand('close_window', { id: from.id, version: from.version + 1 }), /WINDOW_ACCESS_DENIED/);
      await assert.rejects(discoverCommand('save_window', { window: { ...window('Late', ''), countryCode: 'US' } }), /INVALID_EUROPE_CITY/);
      await assert.rejects(discoverCommand('save_window', { window: { ...window('Late', ''), startAt: '2026-12-01T10:00:00' } }), /TIME_OFFSET_REQUIRED/);
    });
    await t.test('custom destination writes retain legacy behavior and invalidate old weather by city and coordinates', async () => {
      await as('captain'); const oldId = '22222222-2222-4222-8222-222222222222';
      const data: TripData = { ...newTrip('custom', instant(10).slice(0, 10), instant(12).slice(0, 10)), timeZone: 'Europe/Prague', customDestination: { city: 'Prague', country: 'CZ', timeZone: 'Europe/Prague', latitude: null, longitude: null } };
      const first = await value<{ version: number }>('SELECT cems_save_trip($1,1,$2::jsonb,NULL) result', [oldId, JSON.stringify(data)]);
      await assert.rejects(value('SELECT cems_save_trip($1,$2,$3::jsonb,NULL) result', [oldId, first.version, JSON.stringify({ ...data, customDestination: { ...data.customDestination, country: 'US' } })]), /INVALID_EUROPE_CITY/);
      const changed: TripData = { ...data, customDestination: { city: 'Brno', country: 'CZ', timeZone: 'Europe/Prague', latitude: 49.1951, longitude: 16.6068 } };
      await value('SELECT cems_save_trip($1,$2,$3::jsonb,NULL) result', [oldId, first.version, JSON.stringify(changed)]);
      await db.exec('RESET ROLE'); const jobs = await db.query<{ date_version: string; status: string }>('SELECT date_version,status FROM cems_weather_job WHERE trip_id=$1', [oldId]);
      assert.equal(jobs.rows.find(j => j.date_version === dateVersion(data))?.status, 'cancelled');
      assert.equal(jobs.rows.find(j => j.date_version === dateVersion(changed))?.status, 'pending');
    });
    await t.test('history reuse is only the caller’s explicitly shared evidence and own past plans', async () => {
      await as('late'); await command('save_history', { history: [{ id: 'unknown-date', cityName: 'Vienna', placeName: 'Museum', visitedOn: '', confirmedVisited: true, liked: true, note: 'Date unknown' }] });
      const mine = await value<MyTravelContext>('SELECT cems_my_travel_context() result');
      assert.equal(mine.history[0]?.placeName, 'Museum'); assert.equal(mine.questionnaire?.pace, 'balanced');
      await assert.rejects(value('SELECT cems_my_travel_context($1) result', ['alice']), /does not exist/);
      await as('bob'); const theirs = await value<MyTravelContext>('SELECT cems_my_travel_context() result'); assert.deepEqual(theirs.history, []); assert.equal(theirs.questionnaire, null);
      await db.exec('RESET ROLE'); await db.query('INSERT INTO cems_trip(id,owner_id,data) VALUES($1,$2,$3::jsonb)', ['55555555-5555-4555-8555-555555555555', 'captain', JSON.stringify({ title: 'Past plan only', endDate: '2026-01-01', itinerary: [{ name: 'Opera' }], notes: 'PRIVATE NOTE', expenses: ['PRIVATE BILL'] })]);
      await as('captain'); const past = await value<MyTravelContext>('SELECT cems_my_travel_context() result'); assert.equal(past.planned.find(p => p.title === 'Past plan only')?.places[0], 'Opera'); assert.ok(!JSON.stringify(past).includes('PRIVATE'));
      await as('bob'); const groupOnly = await value<MyTravelContext>('SELECT cems_my_travel_context() result'); assert.equal(groupOnly.planned.length, 0);
    });
    await t.test('expired or removed test admission blocks coordination and discovery reads and writes even for a trip owner', async () => {
      await as('captain'); const admitted = await context();
      await assert.rejects(value('SELECT cems_coordination_logged_in() result'), /permission denied/);
      const denied = async () => {
        for (const call of [
          () => context(),
          () => value('SELECT cems_coordination_command($1,$2,\'save_history\',\'{"history":[]}\') result', [tripId, admitted.version]),
          () => value('SELECT cems_coordination_availability($1,$2) result', [tripId, admitted.options[0]!.id]),
          () => discovery(),
          () => discoverCommand('save_window', { window: {} }),
          () => value('SELECT cems_my_travel_context() result'),
          () => value('SELECT cems_join_trip($1) result', ['33333333-3333-4333-8333-333333333333']),
        ]) await assert.rejects(call(), (error: unknown) => error instanceof Error && 'code' in error && error.code === '42501');
      };
      for (const remove of [false, true]) {
        await db.exec('RESET ROLE');
        if (remove) await db.query('DELETE FROM cems_test_access WHERE uid=$1', ['captain']);
        else await db.query('UPDATE cems_test_access SET expires_at=now()-interval \'1 second\' WHERE uid=$1', ['captain']);
        await as('captain'); await denied();
      }
      await db.exec('RESET ROLE'); await db.query('INSERT INTO cems_test_access VALUES($1,now()+interval \'2 hours\')', ['captain']);
      await as('captain'); assert.equal((await context()).version, admitted.version);
    });
  } finally { await db.close(); }
});

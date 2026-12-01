import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { catalogFor } from '../shared/catalog.js';
import { coordinationPlan, coordinationReport } from '../shared/coordinationPlanning.js';
import { newTrip, type Place, type PlanItem, type TripData, type TripRecord, type WeatherReview } from '../shared/travel.js';
import type { CoordinationContext, CoordinationOption, DiscoveryContext, DiscoveryWindow, MyTravelContext, Questionnaire } from '../shared/coordination.js';

interface Database { exec(sql: string): Promise<unknown>; query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>; close(): Promise<void> }
interface TestAccount { uid: string; username: string; nickname: string }
const runtimePath = process.env.CEMS_PGLITE_PATH || '/private/tmp/cems-coordination-sql-test/node_modules/@electric-sql/pglite/dist/index.js';

/** Use the three provisioned UIDs when available; never copy passwords into fixtures or output. */
async function threeAccounts(): Promise<[TestAccount, TestAccount, TestAccount]> {
  let source: unknown;
  try { source = JSON.parse(await readFile(new URL('../data/team-test-accounts.json', import.meta.url), 'utf8')); }
  catch (error) { if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error; }
  if (source) {
    const rows = (source as { accounts?: unknown }).accounts;
    if (!Array.isArray(rows) || rows.length !== 3) throw new Error('The isolated account manifest must contain exactly three accounts');
    const accounts = rows.map((row: unknown): TestAccount => {
      const account = row as Partial<TestAccount>;
      if (!account.uid || !account.username || !account.nickname) throw new Error('Test account identity fields are missing');
      return { uid: account.uid, username: account.username, nickname: account.nickname };
    });
    if (new Set(accounts.map(account => account.uid)).size !== 3) throw new Error('Test account UIDs must be distinct');
    return [accounts[0]!, accounts[1]!, accounts[2]!];
  }
  return [
    { uid: 'isolated-cems-ava', username: 'cems_test_ava', nickname: 'Ava · test account' },
    { uid: 'isolated-cems-ben', username: 'cems_test_ben', nickname: 'Ben · test account' },
    { uid: 'isolated-cems-cora', username: 'cems_test_cora', nickname: 'Cora · test account' },
  ];
}

/** Extract the actual pre-existing RPC instead of maintaining a second implementation. */
function functionDefinition(sql: string, name: string): string {
  const start = sql.search(new RegExp(`CREATE(?: OR REPLACE)? FUNCTION public\\.${name}\\(`));
  if (start < 0) throw new Error('Missing baseline SQL function: ' + name);
  const remaining = sql.slice(start), marker = /AS\s+(\$[a-zA-Z_0-9]*\$)/i.exec(remaining);
  if (!marker?.[1]) throw new Error('Missing SQL function body delimiter');
  const end = remaining.indexOf(marker[1], marker.index + marker[0].length);
  return remaining.slice(0, remaining.indexOf(';', end + marker[1].length) + 1);
}

const baselineSchema = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users(sub text PRIMARY KEY,username text UNIQUE NOT NULL,created_from text NOT NULL,providers jsonb NOT NULL DEFAULT '[]');
CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT sub FROM auth.users WHERE sub=nullif(current_setting('integration.uid',true),'') $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT CASE WHEN auth.uid() IS NULL THEN 'anon' ELSE 'authenticated' END $$;
GRANT USAGE ON SCHEMA auth TO authenticated,anon,service_role;
GRANT EXECUTE ON FUNCTION auth.uid(),auth.role() TO authenticated,anon,service_role;
CREATE TABLE profiles(uid text PRIMARY KEY,nickname text NOT NULL,timezone text NOT NULL);
CREATE TABLE group_info(id bigint PRIMARY KEY,group_name text NOT NULL,owner_id text NOT NULL);
CREATE TABLE group_member(group_id bigint,user_id text,UNIQUE(group_id,user_id));
CREATE TABLE cems_trip(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner_id text NOT NULL,group_id bigint,version int DEFAULT 1,data jsonb NOT NULL,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
CREATE TABLE cems_trip_member(trip_id uuid,uid text,role text NOT NULL,PRIMARY KEY(trip_id,uid));
CREATE TABLE cems_trip_invite(trip_id uuid PRIMARY KEY,code uuid DEFAULT gen_random_uuid() UNIQUE,expires_at timestamptz DEFAULT now()+interval '7 days');
CREATE TABLE cems_test_access(uid text PRIMARY KEY,expires_at timestamptz NOT NULL);
CREATE TABLE schedule_busy(user_id text,schedule_date date,start_min int,end_min int);
CREATE TABLE cems_weather_job(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),trip_id uuid,date_version text,node text,due_at timestamptz,status text DEFAULT 'pending',UNIQUE(trip_id,date_version,node));
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE cems_trip ENABLE ROW LEVEL SECURITY;
ALTER TABLE cems_trip_member ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON profiles,cems_trip,cems_trip_member TO authenticated;
`;

function questionnaire(pace: Questionnaire['pace'], budget: number, diet: string[], hardConstraints: string[]): Questionnaire {
  return { pace, budgetPerPerson: budget, currency: 'EUR', earliestStart: '09:00', latestEnd: '20:00', diet, interests: ['culture'], hardConstraints, note: '' };
}

test('exactly three isolated accounts complete SC1, SC2, cross-group consent and late-join approval through real PostgreSQL RPCs', async t => {
  try { await access(runtimePath); } catch { t.skip('PGlite is required; set CEMS_PGLITE_PATH to the installed dist/index.js'); return; }
  const { PGlite } = await import(pathToFileURL(runtimePath).href) as { PGlite: new () => Database };
  const db = new PGlite(), accounts = await threeAccounts(), [captain, partner, visitor] = accounts;
  const [initialSchema, scheduleSchema, workspaceSchema, localTestSchema, coordinationSchema, authGateSchema] = await Promise.all([
    readFile(new URL('../../cloudbase/migrations/20260823160000_init_schema.sql', import.meta.url), 'utf8'),
    readFile(new URL('../../cloudbase/migrations/20260823170000_add_schedule_busy.sql', import.meta.url), 'utf8'),
    readFile(new URL('../../cloudbase/migrations/20261015090000_cems_travel_workspace.sql', import.meta.url), 'utf8'),
    readFile(new URL('../../cloudbase/migrations/20261021120000_local_test_access.sql', import.meta.url), 'utf8'),
    readFile(new URL('../../cloudbase/migrations/20261023120000_team_coordination.sql', import.meta.url), 'utf8'),
    readFile(new URL('../../cloudbase/migrations/20261023130000_coordination_auth_gate.sql', import.meta.url), 'utf8'),
  ]);
  const value = async <T>(sql: string, params: unknown[] = []): Promise<T> => (await db.query<{ result: T }>(sql, params)).rows[0]!.result;
  const as = async (account: TestAccount) => {
    await db.exec('RESET ROLE'); await db.query('SELECT set_config(\'integration.uid\',$1,false)', [account.uid]); await db.exec('SET ROLE authenticated');
    assert.equal(await value<string>('SELECT auth.uid() result'), account.uid);
  };
  const admin = async (action: () => Promise<unknown>) => { await db.exec('RESET ROLE'); await action(); };
  const context = (tripId: string) => value<CoordinationContext>('SELECT cems_coordination_context($1) result', [tripId]);
  const command = async (tripId: string, name: string, payload: unknown = {}) => {
    const current = await context(tripId);
    return value<CoordinationContext>('SELECT cems_coordination_command($1,$2,$3,$4::jsonb) result', [tripId, current?.version || 0, name, JSON.stringify(payload)]);
  };
  const saveTrip = (data: TripData, trip?: TripRecord, groupId: number | null = null) => value<TripRecord>('SELECT cems_save_trip($1,$2,$3::jsonb,$4) result', [trip?.id || null, trip?.version || 0, JSON.stringify(data), groupId]);
  const loadTrip = (id: string) => value<TripRecord | null>('SELECT (SELECT to_jsonb(t) FROM cems_trip t WHERE id=$1) result', [id]);
  const discover = () => value<DiscoveryContext>('SELECT cems_discovery_context() result');
  const discoveryCommand = (name: string, payload: unknown) => value<DiscoveryContext>('SELECT cems_discovery_command($1,$2::jsonb) result', [name, JSON.stringify(payload)]);
  const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const places = catalogFor('vienna').filter(place => place.seasons.includes(Number(day(10).slice(5, 7)))).slice(0, 2);
  assert.equal(places.length, 2, 'The real Vienna catalog must provide two seasonal candidate places');
  const dateStart = day(10), dateEnd = day(12), startAt = dateStart + 'T09:00:00+01:00', endAt = dateEnd + 'T19:00:00+01:00';
  let mainTrip: TripRecord, otherTrip: TripRecord, selectedOption: CoordinationOption, generated: TripData, pendingInvite = '';
  const currentQ = [questionnaire('active', 180, [], ['step-free']), questionnaire('relaxed', 120, ['vegetarian'], [])];
  const coveredWindow = { from: day(9) + 'T00:00:00Z', to: day(14) + 'T00:00:00Z', timeZone: 'Europe/Vienna', confirmed: true };
  try {
    await db.exec(baselineSchema);
    for (const account of accounts) {
      await db.query('INSERT INTO auth.users(sub,username,created_from) VALUES($1,$2,\'isolated-integration-test\')', [account.uid, account.username]);
      await db.query('INSERT INTO profiles VALUES($1,$2,\'Europe/Vienna\')', [account.uid, account.nickname]);
      await db.query('INSERT INTO cems_test_access VALUES($1,now()+interval \'2 hours\')', [account.uid]);
    }
    await db.query('INSERT INTO group_info VALUES(1001,\'Isolated group A\',$1),(1002,\'Isolated group B\',$2)', [captain.uid, visitor.uid]);
    await db.query('INSERT INTO group_member VALUES(1001,$1),(1001,$2),(1002,$2),(1002,$3)', accounts.map(account => account.uid));
    await db.exec(functionDefinition(initialSchema, 'is_group_member'));
    await db.exec(functionDefinition(scheduleSchema, 'is_groupmate'));
    await db.exec(functionDefinition(workspaceSchema, 'cems_google_user'));
    await db.exec(functionDefinition(localTestSchema, 'cems_app_user'));
    await db.exec(functionDefinition(localTestSchema, 'cems_trip_access'));
    await db.exec(functionDefinition(localTestSchema, 'cems_invite'));
    await db.exec(`CREATE POLICY trip_read ON cems_trip FOR SELECT TO authenticated USING(cems_trip_access(id));
      CREATE POLICY trip_member_read ON cems_trip_member FOR SELECT TO authenticated USING(cems_trip_access(trip_id));
      CREATE POLICY profile_read ON profiles FOR SELECT TO authenticated USING(uid=auth.uid() OR is_groupmate(uid));
      REVOKE ALL ON FUNCTION cems_invite(uuid) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION cems_invite(uuid) TO authenticated;`);
    await db.exec(coordinationSchema); await db.exec(authGateSchema);
    assert.equal(await value<number>('SELECT count(*)::int result FROM auth.users'), 3);

    await t.test('the three distinct identities create two groups’ Trips while nonmembers cannot read private context', async () => {
      await as(captain); mainTrip = await saveTrip({ ...newTrip('vienna', dateStart, dateEnd), title: 'Isolated SC1 / SC2 trip', travelerCount: 2 }, undefined, 1001);
      let c = await command(mainTrip.id, 'enable'); assert.equal(c.participants.length, 2); assert.equal(c.confirmedCount, 0);
      await as(visitor); otherTrip = await saveTrip({ ...newTrip('vienna', dateStart, dateEnd), title: 'Other group private plan', notes: 'OTHER_GROUP_PRIVATE_NOTE' }, undefined, 1002);
      await command(otherTrip.id, 'enable'); await command(otherTrip.id, 'save_questionnaire', { questionnaire: questionnaire('balanced', 100, [], []) });
      await assert.rejects(context(mainTrip.id), /TRIP_ACCESS_DENIED/);
      await as(captain); assert.equal(await loadTrip(otherTrip.id), null);
      const visibleProfiles = await db.query<{ uid: string }>('SELECT uid FROM profiles');
      assert.ok(!visibleProfiles.rows.some(row => row.uid === visitor.uid));
    });

    await t.test('SC1 combines each current questionnaire and self-confirmed history without calling a past plan a visit', async () => {
      await as(partner);
      const oldTripData: TripData = { ...newTrip('vienna', '2026-01-10', '2026-01-11'), title: 'Past plan, not evidence of visiting', itinerary: [item(places[0]!, '2026-01-10', 'planned-only')] };
      const oldTrip = await saveTrip(oldTripData); await command(oldTrip.id, 'enable');
      await command(oldTrip.id, 'save_questionnaire', { questionnaire: questionnaire('active', 500, [], []) });
      await command(oldTrip.id, 'save_history', { history: [{ id: 'self-confirmed-park', cityName: 'Vienna', placeName: 'Self-confirmed park visit', visitedOn: '', confirmedVisited: true, liked: true, note: 'Explicitly confirmed by this test traveler' }, { id: 'planned-only', cityName: 'Vienna', placeName: places[0]!.name, visitedOn: '2026-01-10', confirmedVisited: false, liked: null, note: 'A plan, not a visit' }] });
      const previous = await value<MyTravelContext>('SELECT cems_my_travel_context() result'); assert.equal(previous.questionnaire?.pace, 'active'); assert.equal(previous.planned.length, 1);
      for (const [index, account] of [captain, partner].entries()) { await as(account); await command(mainTrip.id, 'save_questionnaire', { questionnaire: currentQ[index], displayName: account.nickname }); await command(mainTrip.id, 'save_availability', { availability: coveredWindow }); }
      await as(partner); await command(mainTrip.id, 'save_history', { history: previous.history });
      const c = await context(mainTrip.id), person = c.participants.find(p => p.uid === partner.uid)!;
      assert.equal(person.questionnaire?.pace, 'relaxed'); assert.equal(person.history.filter(h => h.confirmedVisited).length, 1);
      await assert.rejects(value('SELECT cems_my_travel_context($1) result', [visitor.uid]), /does not exist/);
      await as(captain); const report = coordinationReport(c, places, 'en-US', null, new Date().toISOString());
      assert.ok(report.includes(captain.nickname) && report.includes(partner.nickname));
      assert.ok(report.includes('active') && report.includes('relaxed')); assert.ok(report.includes('Self-confirmed park visit'));
      assert.ok(!report.includes('OTHER_GROUP_PRIVATE_NOTE')); assert.ok(report.includes('A planned trip does not establish a visit'));
      const saved = await command(mainTrip.id, 'save_report', { report }); assert.equal(saved.report, report);
    });

    await t.test('SC2 keeps separate personal priorities for the same catalog point, then counts only explicit confirmed ballots', async () => {
      for (const [index, account] of [captain, partner].entries()) {
        await as(account); await command(mainTrip.id, 'save_wish', { wish: { id: randomUUID(), catalogId: places[0]!.id, cityName: 'Vienna', countryCode: 'AT', placeName: places[0]!.name, rank: index + 1, must: false, source: 'catalog', note: '' } });
        await command(mainTrip.id, 'confirm_participation', { confirmed: true });
      }
      await as(captain); const c = await context(mainTrip.id); assert.equal(c.confirmedCount, 2);
      assert.equal(new Set(c.wishes.map(w => w.id)).size, 2); assert.equal(new Set(c.wishes.map(w => w.catalogId)).size, 1); assert.deepEqual(c.wishes.map(w => w.rank).sort(), [1, 2]);
      selectedOption = { id: randomUUID(), title: 'Shared culture route', cityName: 'Vienna', countryCode: 'AT', startAt, endAt, timeZone: 'Europe/Vienna', placeNames: places.map(place => place.name), budgetPerPerson: 100, currency: 'EUR', pace: 'balanced', dailyStart: '09:00', dailyEnd: '19:00', satisfiedConstraints: ['step-free', 'vegetarian'], source: 'catalog', note: '' };
      const alternative = { ...selectedOption, id: randomUUID(), title: 'Alternative ordering' };
      await command(mainTrip.id, 'save_option', { option: selectedOption }); await command(mainTrip.id, 'save_option', { option: alternative });
      const overlaps = coordinationReport(await context(mainTrip.id), places, 'en-US', null, new Date().toISOString()); assert.ok(overlaps.includes('2 members expressed interest'));
      await command(mainTrip.id, 'open_vote', { deadline: new Date(Date.now() + 60000).toISOString() }); await command(mainTrip.id, 'cast_vote', { optionId: selectedOption.id });
      await as(partner); await command(mainTrip.id, 'cast_vote', { optionId: selectedOption.id }); await command(mainTrip.id, 'cast_vote', { optionId: alternative.id });
      const inProgress = await context(mainTrip.id); assert.equal(inProgress.ballots.length, 2);
      await as(visitor); await assert.rejects(value('SELECT cems_coordination_command($1,$2,\'cast_vote\',$3::jsonb) result', [mainTrip.id, inProgress.version, JSON.stringify({ optionId: selectedOption.id })]), /TRIP_ACCESS_DENIED/);
      await admin(() => db.query('UPDATE cems_coordination SET decision=jsonb_set(decision,\'{deadline}\',to_jsonb(now()-interval \'1 second\')) WHERE trip_id=$1', [mainTrip.id]));
      await as(captain); const tied = await command(mainTrip.id, 'close_vote'); assert.equal(tied.decision.status, 'tied'); assert.deepEqual(tied.decision.tally.map(row => row.votes), [1, 1]);
      await as(partner); await assert.rejects(command(mainTrip.id, 'resolve_tie', { optionId: selectedOption.id, reason: 'Not the captain' }), /CAPTAIN_REQUIRED/);
      await as(captain); const decided = await command(mainTrip.id, 'resolve_tie', { optionId: selectedOption.id, reason: 'Both priorities fit the shared budget and time' }); assert.equal(decided.decision.optionId, selectedOption.id);
      await assert.rejects(command(mainTrip.id, 'depart'), /FORMAL_ITINERARY_CONFIRMATION_REQUIRED/);
    });

    await t.test('the real candidate planner persists only a preview, then explicit application permits the two-person subgroup to depart', async () => {
      await as(captain); const c = await context(mainTrip.id), trip = (await loadTrip(mainTrip.id))!;
      const weather: WeatherReview = { id: 'isolated-no-live-weather', node: 'coordination', checkedAt: new Date().toISOString(), dateVersion: '', days: [], warnings: ['No live weather provider used in this isolated test'], status: 'ready' };
      const planned = await coordinationPlan(trip.data, c, places, weather, 'en-US', { now: new Date().toISOString(), route: async () => ({ minutes: null, mode: 'Unverified', sourceUrl: '', checkedAt: new Date().toISOString(), note: 'No live route observation in this isolated integration test' }) });
      generated = planned.data; assert.ok(generated.candidate?.length); assert.deepEqual(generated.itinerary, []);
      await command(mainTrip.id, 'save_candidate', { tripVersion: trip.version, data: generated });
      let saved = (await loadTrip(mainTrip.id))!; assert.ok(saved.data.candidate?.length); assert.equal(saved.data.itinerary.length, 0);
      await assert.rejects(command(mainTrip.id, 'depart'), /FORMAL_ITINERARY_CONFIRMATION_REQUIRED/);
      saved = await saveTrip({ ...saved.data, itinerary: saved.data.candidate!, candidate: null }, saved);
      assert.equal((await context(mainTrip.id)).canDepart, true);
      const departed = await command(mainTrip.id, 'depart'); assert.equal(departed.departure, 'departed'); assert.equal(departed.confirmedCount, 2);
    });

    await t.test('cross-group discovery reveals only opt-in identity/city/time until both parties agree; a third account stays outside the consent', async () => {
      await as(captain); assert.deepEqual((await discover()).windows, []);
      const window = (account: TestAccount, cityName = 'Vienna'): Partial<DiscoveryWindow> => ({ displayName: account.nickname, avatarUrl: '', cityName, countryCode: cityName === 'Vienna' ? 'AT' : 'CZ', startAt, endAt, timeZone: 'Europe/Vienna', details: { itinerary: 'PRIVATE_ITINERARY_' + account.username, contact: account.username + '@example.test' } });
      let d = await discoveryCommand('save_window', { window: window(captain) }); const first = d.windows.find(w => w.uid === captain.uid)!;
      await as(visitor); d = await discoveryCommand('save_window', { window: window(visitor) }); const second = d.windows.find(w => w.uid === visitor.uid)!;
      assert.equal(d.windows.find(w => w.uid === captain.uid)?.details, undefined);
      await as(partner); d = await discoveryCommand('save_window', { window: window(partner, 'Prague') }); const unrelated = d.windows.find(w => w.uid === partner.uid)!;
      assert.equal(d.windows.length, 3); assert.equal(d.windows.find(w => w.uid === visitor.uid)?.details, undefined);
      await as(captain); await assert.rejects(discoveryCommand('request_encounter', { fromWindowId: first.id, toWindowId: unrelated.id, activity: 'coffee', message: '' }), /NO_ACTIVE_OVERLAP/);
      d = await discoveryCommand('request_encounter', { fromWindowId: first.id, toWindowId: second.id, activity: 'coffee', message: 'Coffee while we are both in Vienna?' }); const invitation = d.encounters[0]!; assert.equal(invitation.details, undefined);
      await assert.rejects(discoveryCommand('respond_encounter', { id: invitation.id, response: 'accept' }), /ENCOUNTER_CONSENT_REQUIRED/);
      await as(partner); assert.equal((await discover()).encounters.length, 0); await assert.rejects(discoveryCommand('respond_encounter', { id: invitation.id, response: 'accept' }), /ENCOUNTER_ACCESS_DENIED/);
      await assert.rejects(db.query('SELECT * FROM cems_discovery_window'), /permission denied/);
      await as(visitor); d = await discoveryCommand('respond_encounter', { id: invitation.id, response: 'accept' }); assert.equal(d.encounters[0]?.details?.from.contact, captain.username + '@example.test');
      await as(captain); assert.equal((await discover()).encounters[0]?.details?.to.contact, visitor.username + '@example.test');
      await as(partner); const unrelatedView = JSON.stringify(await discover());
      assert.ok(!unrelatedView.includes('PRIVATE_ITINERARY_' + captain.username));
      assert.ok(!unrelatedView.includes('PRIVATE_ITINERARY_' + visitor.username));
      await as(visitor); await discoveryCommand('close_window', { id: second.id, version: second.version });
      await as(captain); d = await discover(); assert.equal(d.encounters[0]?.status, 'invalidated'); assert.equal(d.encounters[0]?.details, undefined);
    });

    await t.test('the third account’s existing cross-group invitation becomes a late-join request, never automatic membership', async () => {
      await as(captain); const invite = await value<{ code: string }>('SELECT cems_invite($1) result', [mainTrip.id]); pendingInvite = invite.code;
      await as(visitor); await value('SELECT cems_join_trip($1) result', [pendingInvite]);
      let c = await context(mainTrip.id); assert.deepEqual(c.participants, []); assert.deepEqual(c.options, []); assert.equal(c.joinRequests[0]?.status, 'pending'); assert.equal(await loadTrip(mainTrip.id), null);
      await assert.rejects(command(mainTrip.id, 'confirm_participation', { confirmed: true }), /TRIP_ACCESS_DENIED/);
      await as(partner); await assert.rejects(command(mainTrip.id, 'review_join', { targetUid: visitor.uid, approved: true }), /CAPTAIN_REQUIRED/);
      await as(captain); await command(mainTrip.id, 'review_join', { targetUid: visitor.uid, approved: false });
      await as(visitor); assert.equal((await context(mainTrip.id)).joinRequests[0]?.status, 'rejected'); await value('SELECT cems_join_trip($1) result', [pendingInvite]);
      await as(captain); await command(mainTrip.id, 'review_join', { targetUid: visitor.uid, approved: true });
      await as(visitor); c = await context(mainTrip.id); assert.equal(c.participants.find(p => p.uid === visitor.uid)?.participation, 'interested');
      await command(mainTrip.id, 'save_questionnaire', { questionnaire: questionnaire('balanced', 150, [], []) }); await command(mainTrip.id, 'save_availability', { availability: coveredWindow });
      c = await command(mainTrip.id, 'confirm_participation', { confirmed: true }); assert.equal(c.confirmedCount, 3); assert.equal(c.departure, 'departed');
      assert.ok(await loadTrip(mainTrip.id));
      await assert.rejects(db.query('SELECT * FROM cems_coordination_person'), /permission denied/);
    });

    await t.test('withdrawal revokes the traveler’s vote without rewriting the departed group as planning, and no fourth identity exists', async () => {
      await as(visitor); let c = await command(mainTrip.id, 'confirm_participation', { confirmed: false }); assert.equal(c.confirmedCount, 2); assert.equal(c.departure, 'departed');
      await assert.rejects(command(mainTrip.id, 'confirm_participation', { confirmed: true }), /JOIN_APPROVAL_REQUIRED/);
      await as(partner); c = await command(mainTrip.id, 'confirm_participation', { confirmed: false }); assert.equal(c.confirmedCount, 1); assert.equal(c.departure, 'departed'); assert.equal(c.canDepart, false);
      await admin(async () => { assert.equal(await value<number>('SELECT count(*)::int result FROM auth.users'), 3); assert.equal(await value<number>('SELECT count(DISTINCT uid)::int result FROM profiles'), 3); });
    });
    await t.test('test admission expiry and removal deny every new public entry point while established Google admission still works', async () => {
      await as(captain); const admitted = await context(mainTrip.id);
      await assert.rejects(value('SELECT cems_coordination_logged_in() result'), /permission denied/);
      const denied = async () => {
        assert.equal(await value<boolean>('SELECT cems_app_user() result'), false);
        for (const call of [
          () => context(mainTrip.id),
          () => value('SELECT cems_coordination_command($1,$2,\'save_history\',\'{"history":[]}\') result', [mainTrip.id, admitted.version]),
          () => value('SELECT cems_coordination_availability($1,$2) result', [mainTrip.id, selectedOption.id]),
          () => discover(),
          () => discoveryCommand('save_window', { window: {} }),
          () => value('SELECT cems_my_travel_context() result'),
          () => value('SELECT cems_join_trip($1) result', [pendingInvite]),
        ]) await assert.rejects(call(), (error: unknown) => error instanceof Error && 'code' in error && error.code === '42501');
        assert.equal(await loadTrip(mainTrip.id), null);
      };
      await admin(() => db.query('UPDATE cems_test_access SET expires_at=now()-interval \'1 second\' WHERE uid=$1', [captain.uid]));
      await as(captain); await denied();
      await admin(() => db.query('DELETE FROM cems_test_access WHERE uid=$1', [captain.uid]));
      await as(captain); await denied();
      // Reuse one of the same three local fixture identities to exercise the real Google-provider branch.
      await admin(() => db.query('UPDATE auth.users SET created_from=\'google\' WHERE sub=$1', [captain.uid]));
      await as(captain); assert.equal(await value<boolean>('SELECT cems_app_user() result'), true);
      assert.equal((await context(mainTrip.id)).version, admitted.version);
      await discover(); await value('SELECT cems_my_travel_context() result');
      await admin(async () => {
        await db.query('UPDATE auth.users SET created_from=\'isolated-integration-test\' WHERE sub=$1', [captain.uid]);
        await db.query('INSERT INTO cems_test_access VALUES($1,now()+interval \'2 hours\')', [captain.uid]);
        assert.equal(await value<number>('SELECT count(*)::int result FROM auth.users'), 3);
      });
      await as(captain); assert.equal((await context(mainTrip.id)).version, admitted.version);
    });
  } finally { await db.close(); }
});

function item(place: Place, date: string, id: string): PlanItem {
  return { id, name: place.name, placeId: place.id, date, start: '10:00', durationMinutes: 60, latitude: place.latitude, longitude: place.longitude, locked: false, note: '', reason: 'A saved past plan, not evidence of a visit', source: place.source, transport: { mode: 'Unverified', minutes: null, basis: 'No provider observation', checkedAt: '' } };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { newSemester, parseSemester, amountToMinor, minorToAmount } from '../shared/semester.js';

interface Database { exec(sql: string): Promise<unknown>; query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>; close(): Promise<void> }
async function database(): Promise<Database> {
  const file = process.env.CEMS_PGLITE_PATH || '/private/tmp/cems-coordination-sql-test/node_modules/@electric-sql/pglite/dist/index.js';
  const module = await import(pathToFileURL(file).href) as { PGlite: new () => Database };
  const db = new module.PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('semester.uid',true),'') $$;
    GRANT USAGE ON SCHEMA auth TO authenticated,anon,service_role; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,anon,service_role;
    CREATE FUNCTION public.cems_google_user() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() IS NOT NULL AND coalesce(current_setting('semester.google',true),'true')<>'false' $$;
    CREATE FUNCTION public.cems_app_user() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT public.cems_google_user() $$;
    CREATE TABLE group_info(id bigint PRIMARY KEY,group_name text,owner_id text); CREATE TABLE group_member(group_id bigint,user_id text);
    CREATE FUNCTION is_group_member(gid bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM group_member WHERE group_id=gid AND user_id=auth.uid()) $$;
    CREATE FUNCTION is_group_owner(gid bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM group_info WHERE id=gid AND owner_id=auth.uid()) $$;
    CREATE TABLE user_schedule(id bigint GENERATED ALWAYS AS IDENTITY,user_id text,schedule_date date); CREATE TABLE schedule_busy(id bigint GENERATED ALWAYS AS IDENTITY,user_id text,schedule_date date);
    INSERT INTO group_info VALUES(1,'Study friends','a'),(2,'Other group','c'); INSERT INTO group_member VALUES(1,'a'),(1,'b'),(2,'c');`);
  await db.exec(await readFile(new URL('../../cloudbase/migrations/20261111230527_semester_profiles.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../../cloudbase/migrations/20261111232344_semester_membership_guard.sql', import.meta.url), 'utf8'));
  const upgrade=await readFile(new URL('../../cloudbase/migrations/20261118081030_semester_map_ranking_story_rating.sql',import.meta.url),'utf8');await db.exec(upgrade.split('-- ROUTE FIELDS')[0]+'COMMIT;');
  return db;
}
async function asUser(db: Database, uid: string, google = true) {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('semester.uid',$1,false),set_config('semester.google',$2,false)", [uid, String(google)]);
  await db.exec('SET ROLE authenticated');
}
function brief() {
  return { ...newSemester('Europe/Zurich'), schoolName: 'School', city: 'St. Gallen', countryCode: 'CH', title: 'My semester', startDate: '2026-09-01', endDate: '2026-12-20', budgetMinor: 200000, reserveMinor: 20000, notes: 'PRIVATE NOTES', availabilityNote: 'PRIVATE TIMETABLE SOURCE', protectedPeriods: [{ id: randomUUID(), label: 'PRIVATE EXAM TITLE', kind: 'exam' as const, startDate: '2026-12-01', endDate: '2026-12-05' }], wishes: [{ id: randomUUID(), destination: 'Iceland', experience: 'Landscapes', priority: 'must' as const, topRank: 1, estimateMinor: 50000 }] };
}
async function save(db: Database, id: string, version: number, data: unknown, submit = false) {
  const result = await db.query<{ result: { id: string; ownerId: string; version: number; status: string; data: ReturnType<typeof brief>; calendarVersion: number } }>('SELECT cems_save_semester($1,$2,$3::jsonb,$4) AS result', [id, version, JSON.stringify(data), submit]);
  return result.rows[0]!.result;
}

test('semester parsing preserves incomplete drafts, exact money and unknown availability', () => {
  assert.equal(parseSemester(newSemester()).calendarCoverage, 'unknown');
  assert.throws(() => parseSemester(newSemester(), true), /SEMESTER_INCOMPLETE/);
  assert.equal(amountToMinor('123.01'), 12301); assert.equal(minorToAmount(12301), '123.01');
  for (const value of ['-1', '1.001', 'Infinity', '1e3']) assert.throws(() => amountToMinor(value), /INVALID_BUDGET/);
  for (const patch of [{ owner_id: 'other' }, { startDate: '2026-99-99' }, { reserveMinor: 300000 }, { calendarCoverage: null }]) assert.throws(() => parseSemester({ ...brief(), ...patch }));
  const value = brief(); value.wishes.push({ ...value.wishes[0]!, id: randomUUID() }); assert.throws(() => parseSemester(value), /INVALID_WISH/);
});

test('real PostgreSQL enforces semester ownership, explicit sharing, redaction, versions and revocation', async () => {
  const db = await database(), id = randomUUID(), data = brief();
  try {
    await asUser(db, 'a');
    const draft = await save(db, id, 0, newSemester()); assert.equal(draft.status, 'draft'); assert.equal(draft.ownerId, 'a');
    const ready = await save(db, id, 1, data, true); assert.equal(ready.status, 'ready'); assert.equal(ready.data.notes, 'PRIVATE NOTES');
    await assert.rejects(save(db, id, 1, data), /VERSION_CONFLICT/);
    await assert.rejects(db.query('UPDATE cems_semester SET owner_id=$1 WHERE id=$2', ['b', id]), /permission denied/);
    await db.query('SELECT cems_set_semester_share($1,2,1,$2::text[])', [id, ['wishes','availability_summary']]);
    await asUser(db, 'b');
    assert.equal((await db.query('SELECT * FROM cems_semester')).rows.length, 0);
    await assert.rejects(db.query('SELECT cems_semester_context($1)', [id]), /SEMESTER_NOT_FOUND/);
    await assert.rejects(save(db, id, 3, data), /SEMESTER_NOT_FOUND/);
    const shared = (await db.query<{ data: Record<string, unknown>[] }>('SELECT cems_shared_semesters(1) AS data')).rows[0]!.data;
    assert.equal(shared.length, 1); const text = JSON.stringify(shared);
    assert.match(text, /Iceland/); for (const secret of ['PRIVATE', 'budgetMinor', 'reserveMinor', '50000', 'schoolName']) assert.ok(!text.includes(secret), secret);
    assert.equal(shared[0]!.budgetCeiling, undefined);
    await assert.rejects(db.query('SELECT * FROM cems_semester_share'), /permission denied/);
    await asUser(db, 'c'); await assert.rejects(db.query('SELECT cems_shared_semesters(1)'), /GROUP_ACCESS_DENIED/);
    await asUser(db, 'a'); await db.query('SELECT cems_set_semester_share($1,3,1,$2::text[])', [id, []]);
    await asUser(db, 'b'); assert.equal((await db.query<{ data: unknown[] }>('SELECT cems_shared_semesters(1) AS data')).rows[0]!.data.length, 0);
    await asUser(db, 'a', false); await assert.rejects(db.query('SELECT cems_semester_context($1)', [id]), /LOGIN_REQUIRED/);
    await db.exec('RESET ROLE; SET ROLE anon'); await assert.rejects(db.query('SELECT cems_semester_context($1)', [id]), /permission denied/);
  } finally { await db.close(); }
});

test('SQL validates direct RPC input and atomically rejects foreign wishes and duplicate ranks', async () => {
  const db = await database(), aid = randomUUID(), bid = randomUUID(), a = brief(), b = brief();
  try {
    await asUser(db, 'a'); await save(db, aid, 0, a);
    for (const patch of [{ owner_id: 'b' }, { pace: null }, { schemaVersion: '1' }, { budgetMinor: -1 }, { wishes: [{ ...a.wishes[0], priority: null }] }, { wishes: [{ ...a.wishes[0], topRank: '1' }] }, { wishes: [a.wishes[0], { ...a.wishes[0], id: randomUUID() }] }]) await assert.rejects(save(db, randomUUID(), 0, { ...a, ...patch }));
    await asUser(db, 'b'); b.wishes[0]!.id = a.wishes[0]!.id;
    await assert.rejects(save(db, bid, 0, b), /WISH_ACCESS_DENIED/);
    assert.equal((await db.query('SELECT * FROM cems_semester WHERE id=$1', [bid])).rows.length, 0);
    b.wishes[0]!.id = randomUUID(); await save(db, bid, 0, b);
    await db.query('SELECT cems_set_semester_share($1,1,1,$2::text[])', [bid, ['budget_ceiling']]);
    await db.exec('RESET ROLE'); await db.exec("DELETE FROM group_member WHERE user_id='b'");
    await asUser(db, 'a'); assert.equal((await db.query<{ data: unknown[] }>('SELECT cems_shared_semesters(1) AS data')).rows[0]!.data.length, 0);
    await db.exec('RESET ROLE'); await db.exec("INSERT INTO group_member VALUES(1,'b')");
    await asUser(db, 'a'); assert.equal((await db.query<{ data: unknown[] }>('SELECT cems_shared_semesters(1) AS data')).rows[0]!.data.length, 0, 'Rejoining does not silently reinstate sharing consent');
  } finally { await db.close(); }
});

test('every existing calendar write advances the owner revision, including deletes and owner changes', async () => {
  const db = await database();
  try {
    await db.exec("INSERT INTO user_schedule(user_id,schedule_date) VALUES('a','2026-11-12'); INSERT INTO schedule_busy(user_id,schedule_date) VALUES('a','2026-11-12')");
    const before = (await db.query<{ version: number }>("SELECT version FROM cems_calendar_revision WHERE owner_id='a'")).rows[0]!.version;
    await db.exec("UPDATE user_schedule SET user_id='b'; DELETE FROM schedule_busy");
    const after = (await db.query<{ version: number }>("SELECT version FROM cems_calendar_revision WHERE owner_id='a'")).rows[0]!.version;
    assert.ok(after > before); assert.equal((await db.query("SELECT * FROM cems_calendar_revision WHERE owner_id='b'")).rows.length, 1);
  } finally { await db.close(); }
});

test('calendar updates invalidate a reviewed brief and stale calendar confirmations are rejected', async () => {
  const db = await database(), id = randomUUID(), data = brief();
  try {
    await asUser(db, 'a'); const first = await save(db, id, 0, data);
    data.calendarCoverage = 'reviewed';
    await assert.rejects(save(db, id, 1, data), /CALENDAR_CHANGED/);
    await db.query('SELECT cems_save_semester($1,1,$2::jsonb,false,$3)', [id, JSON.stringify(data), first.calendarVersion]);
    await db.exec('RESET ROLE'); await db.exec("INSERT INTO user_schedule(user_id,schedule_date) VALUES('a','2026-11-12')");
    await asUser(db, 'a'); const context = (await db.query<{ data: { data: { calendarCoverage: string } } }>('SELECT cems_semester_context($1) AS data', [id])).rows[0]!.data;
    assert.equal(context.data.calendarCoverage, 'unknown');
  } finally { await db.close(); }
});

test('transferring a group away from a former owner ends their sharing when they are no longer a member', async () => {
  const db = await database(), id = randomUUID();
  try {
    await asUser(db, 'a'); await save(db, id, 0, brief());
    await db.query('SELECT cems_set_semester_share($1,1,1,$2::text[])', [id, ['wishes']]);
    await db.exec('RESET ROLE'); await db.exec("DELETE FROM group_member WHERE group_id=1 AND user_id='a'");
    await asUser(db, 'b'); assert.equal((await db.query<{ data: unknown[] }>('SELECT cems_shared_semesters(1) AS data')).rows[0]!.data.length, 1, 'The owner still belongs to the group');
    await db.exec('RESET ROLE'); await db.exec("UPDATE group_info SET owner_id='c' WHERE id=1");
    await asUser(db, 'b'); assert.equal((await db.query<{ data: unknown[] }>('SELECT cems_shared_semesters(1) AS data')).rows[0]!.data.length, 0);
  } finally { await db.close(); }
});


test('semester map locations and full ranking persist without exposing school locations to groups',async()=>{
 const db=await database(),id=randomUUID(),data=brief();
 const place={source:'google_places',placeId:'google-test-id',name:'University',query:'University St. Gallen',latitude:47.43,longitude:9.38,resolvedAt:'2026-11-18T08:10:30Z'};
 const enhanced={...data,locations:{school:place},wishes:[{...data.wishes[0]!,rank:2,location:place},{...data.wishes[0]!,id:randomUUID(),destination:'Cologne',rank:1,topRank:2}]};
 try {parseSemester(enhanced);await asUser(db,'a');const saved=await save(db,id,0,enhanced);assert.equal(saved.data.wishes[0]!.destination,'Cologne');
  const result=await db.query<{v:{data:{locations:unknown}}}>('SELECT cems_semester_context($1) AS v',[id]);assert.deepEqual(result.rows[0]!.v.data.locations,{school:place});
  await assert.rejects(save(db,id,1,{...enhanced,locations:{school:{...place,latitude:200}}}),/INVALID_SEMESTER_PLACE/);
  await assert.rejects(save(db,id,1,{...enhanced,wishes:enhanced.wishes.map(w=>({...w,rank:1}))}),/INVALID_WISH/);
  await db.query('SELECT cems_set_semester_share($1,1,1,$2::text[])',[id,['wishes']]);await asUser(db,'b');const shared=await db.query('SELECT cems_shared_semesters(1) AS v');assert.ok(!JSON.stringify(shared.rows).includes('google-test-id'));
 }finally{await db.close()}
});

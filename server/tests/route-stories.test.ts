import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {parseStoryDraft,newStoryDraft,totalBands,type StoryDraft} from '../shared/routeStories.js';
import {newTrip} from '../shared/travel.js';
import {currentPeerEvidence} from '../src/travel/peerEvidence.js';
import {parsePeerRouteArgs, peerRouteEvidence} from '../shared/routeStories.js';
import {formatPeerRouteBasis, checkPeerLink} from '../src/agent/peerRouteAdvice.js';
interface DB{exec(sql:string):Promise<unknown>;query<T=Record<string,unknown>>(sql:string,params?:unknown[]):Promise<{rows:T[]}>;close():Promise<void>}
async function database():Promise<DB>{
 const {PGlite}=await import(pathToFileURL(process.env.CEMS_PGLITE_PATH||'/private/tmp/cems-coordination-sql-test/node_modules/@electric-sql/pglite/dist/index.js').href) as {PGlite:new()=>DB};const db=new PGlite();
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;CREATE SCHEMA storage;
 CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('story.uid',true),'')$$;
 GRANT USAGE ON SCHEMA auth,storage TO authenticated,anon,service_role;GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,anon,service_role;
 CREATE TABLE auth.users(sub text PRIMARY KEY,name text);INSERT INTO auth.users VALUES('a','Author'),('b','Member'),('c','Other'),('reviewer','Reviewer');CREATE TABLE profiles(uid text PRIMARY KEY,nickname text);
 CREATE FUNCTION cems_google_user() RETURNS boolean LANGUAGE sql STABLE AS $$SELECT auth.uid() IS NOT NULL AND coalesce(current_setting('story.google',true),'true')<>'false'$$;
 CREATE FUNCTION cems_is_reviewer() RETURNS boolean LANGUAGE sql STABLE AS $$SELECT cems_google_user() AND auth.uid()='reviewer'$$;
 CREATE TABLE group_info(id bigint PRIMARY KEY,group_name text,owner_id text);CREATE TABLE group_member(group_id bigint,user_id text);
 INSERT INTO group_info VALUES(1,'Friends','a'),(2,'Others','c');INSERT INTO group_member VALUES(1,'a'),(1,'b'),(2,'c');
 CREATE FUNCTION is_group_member(gid bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM group_member WHERE group_id=gid AND user_id=auth.uid())$$;
 CREATE FUNCTION is_group_owner(gid bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM group_info WHERE id=gid AND owner_id=auth.uid())$$;
 CREATE TABLE cems_trip(id uuid PRIMARY KEY,owner_id text,group_id bigint,version int,data jsonb);
 CREATE TABLE cems_trip_member(trip_id uuid,uid text,role text);CREATE TABLE cems_coordination_person(trip_id uuid,uid text,participation text);
 CREATE TABLE cems_expense(id uuid PRIMARY KEY,trip_id uuid,author_id text,data jsonb);
 CREATE TABLE cems_journal(id uuid PRIMARY KEY,trip_id uuid,author_id text,date date,place text,photos jsonb);
 CREATE TABLE storage.objects(bucket_id text,name text,owner_id text,PRIMARY KEY(bucket_id,name));ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;GRANT SELECT ON storage.objects TO authenticated;
 `);
 await db.exec(await readFile(new URL('../../cloudbase/migrations/20261113090000_route_stories.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../../cloudbase/migrations/20261113120500_route_story_author.sql',import.meta.url),'utf8'));
 await db.exec("CREATE FUNCTION cems_verified_account() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT cems_google_user() $$");
 const upgrade=await readFile(new URL('../../cloudbase/migrations/20261118081030_semester_map_ranking_story_rating.sql',import.meta.url),'utf8');await db.exec('BEGIN;'+upgrade.split('-- ROUTE FIELDS')[1]);
 await db.exec(await readFile(new URL('../../cloudbase/migrations/20261127173000_peer_route_lookup.sql',import.meta.url),'utf8'));
 return db;
}
async function asUser(db:DB,uid:string,google=true){await db.exec('RESET ROLE');await db.query("SELECT set_config('story.uid',$1,false),set_config('story.google',$2,false)",[uid,String(google)]);await db.exec('SET ROLE authenticated')}
async function source(db:DB,owner='a',end='2026-01-03'){const id=randomUUID();await db.exec('RESET ROLE');await db.query('INSERT INTO cems_trip VALUES($1,$2,1,1,$3::jsonb)',[id,owner,JSON.stringify({...newTrip('swiss','2026-01-01',end),notes:'PRIVATE TRIP',stays:[{address:'PRIVATE HOTEL'}]})]);await db.query("INSERT INTO cems_trip_member VALUES($1,'b','viewer')",[id]);return id}
function draft():StoryDraft{return{title:'Winter route',reflection:'This is my actual experience of a completed trip, with useful details.',tips:'Check transport again.',points:[{id:'p1',name:'Lake',day:1,start:'09:00',durationMinutes:90,latitude:47,longitude:8,countryCode:'CH',note:'Calm walk',transport:'Train',photos:[]}],audience:'group',groupId:1,allowAgent:true,completed:true,costMode:'my_records',ticketIds:[]}}
async function save(db:DB,id:string,trip:string,version:number,data:StoryDraft,submit=true){return(await db.query<{data:{version:number;status:string}}>('SELECT cems_save_route_story($1,$2,$3,1,$4::jsonb,$5) AS data',[id,trip,version,JSON.stringify(data),submit])).rows[0]!.data}
async function expense(db:DB,trip:string,title:string,amount:number,category='餐饮',owner='a'){const id=randomUUID();await db.exec('RESET ROLE');await db.query('INSERT INTO cems_expense VALUES($1,$2,$3,$4::jsonb)',[id,trip,owner,JSON.stringify({title,amount,currency:'CHF',date:'2026-01-01',category,payer:'PRIVATE PAYER',note:'PRIVATE PURCHASE',receiptPath:'PRIVATE RECEIPT',splits:[{name:'PRIVATE NAME',amount}]})]);return id}

test('story contract accepts three photos per stop and rejects a fourth and unapproved fields',()=>{
 const d=draft();d.points[0]!.photos=Array.from({length:3},(_,i)=>({path:`a/trip/route-story/s/${i}.jpg`,caption:''}));assert.equal(parseStoryDraft(d,true).points[0]!.photos.length,3);
 d.points[0]!.photos.push({path:'a/trip/route-story/s/4.jpg',caption:''});assert.throws(()=>parseStoryDraft(d,true),/PHOTO/);
 assert.throws(()=>parseStoryDraft({...draft(),costs:{exact:123}}),/INVALID/);assert.throws(()=>parseStoryDraft({...draft(),completed:false},true),/INCOMPLETE/);
 const trip={id:randomUUID(),owner_id:'a',group_id:null,version:1,data:newTrip('swiss','2026-01-01','2026-01-02'),created_at:'',updated_at:''};assert.equal(newStoryDraft(trip).completed,false);
 assert.deepEqual(totalBands({basis:'my_records',daily:[{day:1,category:'food',currency:'CHF',low:10,high:20},{day:2,category:'transport',currency:'EUR',low:20,high:30}],tickets:[],recordedAt:''}),[{currency:'CHF',low:10,high:20},{currency:'EUR',low:20,high:30}]);
});
test('actual SQL publishes only bounded daily costs and chosen ticket names, never ledger detail',async()=>{
 const db=await database();try{const trip=await source(db),id=randomUUID();await expense(db,trip,'PRIVATE LUNCH PURCHASE',12.34);await expense(db,trip,'PRIVATE DINNER PURCHASE',18.50);const ticket=await expense(db,trip,'Museum ticket',25,'门票');await expense(db,trip,'OTHER MEMBER SHOP',90,'其他','b');await asUser(db,'a');const d=draft();d.ticketIds=[ticket];await save(db,id,trip,0,d);
 await asUser(db,'b');const releases=(await db.query<{data:Record<string,unknown>}>('SELECT data FROM cems_route_release')).rows;assert.equal(releases.length,1);const text=JSON.stringify(releases.map(row=>{const costs=row.data.costs as Record<string,unknown>;const {recordedAt,...publicCosts}=costs;return {...row.data,costs:publicCosts}}));for(const secret of ['PRIVATE','12.34','18.5','OTHER MEMBER','25,','payer','receiptPath','splits','ticketIds'])assert.ok(!text.includes(secret),secret);assert.ok(text.includes('Museum ticket'));assert.ok(text.includes('"low":30'));assert.ok(text.includes('"high":40'));assert.ok(!text.includes('"low":90'));
 await assert.rejects(db.query('UPDATE cems_route_release SET data=$1',[{}]),/permission denied/);await assert.rejects(db.query('SELECT cems_route_costs($1,\'trip_records\')',[trip]),/COST_DENIED/);
 await asUser(db,'c');assert.equal((await db.query('SELECT * FROM cems_route_release')).rows.length,0);assert.equal((await db.query<{v:unknown[]}>('SELECT cems_route_knowledge() v')).rows[0]!.v.length,0);
 await asUser(db,'a');await db.query('SELECT cems_withdraw_route_story($1,1)',[id]);await asUser(db,'b');assert.equal((await db.query('SELECT * FROM cems_route_release')).rows.length,0);
 }finally{await db.close()}
});
test('community review approves the submitted snapshot, stale approvals and private RPCs are denied',async()=>{
 const db=await database();try{const trip=await source(db),id=randomUUID();await expense(db,trip,'PRIVATE FOOD',12.34);await asUser(db,'a');const d={...draft(),audience:'community' as const,groupId:null};assert.equal((await save(db,id,trip,0,d)).status,'pending');assert.equal((await db.query('SELECT * FROM cems_route_release')).rows.length,0);
 await asUser(db,'b');assert.equal((await db.query('SELECT * FROM cems_route_story')).rows.length,0);await assert.rejects(db.query('SELECT cems_review_route_story($1,1,true)',[id]),/REVIEW_DENIED/);
 await expense(db,trip,'NEW PRIVATE FOOD',85);await asUser(db,'reviewer');await db.query('SELECT cems_review_route_story($1,1,true)',[id]);const text=JSON.stringify((await db.query('SELECT data FROM cems_route_release')).rows);assert.ok(text.includes('"low":10'));assert.ok(!text.includes('"low":90'));
 await assert.rejects(db.query('SELECT cems_review_route_story($1,1,true)',[id]),/VERSION_CONFLICT/);await assert.rejects(db.query('SELECT cems_route_snapshot($1)',[id]),/permission denied/);
 await asUser(db,'a');await save(db,id,trip,1,{...d,allowAgent:false});await asUser(db,'reviewer');await db.query('SELECT cems_review_route_story($1,2,true)',[id]);await asUser(db,'c');assert.equal((await db.query<{v:unknown[]}>('SELECT cems_route_knowledge() v')).rows[0]!.v.length,0);
 }finally{await db.close()}
});
test('SQL validates completion, ownership, original trip versions and three-photo cap',async()=>{
 const db=await database();try{const trip=await source(db),id=randomUUID(),d=draft();await asUser(db,'a');await assert.rejects(db.query('SELECT cems_save_route_story($1,$2,NULL,1,$3::jsonb,true)',[id,trip,JSON.stringify(d)]),/VERSION_CONFLICT/);await assert.rejects(db.query('SELECT cems_save_route_story($1,$2,0,2,$3::jsonb,true)',[id,trip,JSON.stringify(d)]),/SOURCE_CHANGED/);await assert.rejects(save(db,id,trip,0,{...d,completed:false}),/INCOMPLETE/);
 await db.exec('RESET ROLE');const paths=Array.from({length:4},(_,i)=>`a/${trip}/route-story/${id}/${i}.jpg`);for(const path of paths)await db.query("INSERT INTO storage.objects VALUES('cems-private',$1,'a')",[path]);await asUser(db,'a');d.points[0]!.photos=paths.map(path=>({path,caption:''}));await assert.rejects(save(db,id,trip,0,d),/INVALID_PHOTO/);d.points[0]!.photos=d.points[0]!.photos.slice(0,3);await save(db,id,trip,0,d);
 await asUser(db,'b');assert.equal((await db.query('SELECT name FROM storage.objects')).rows.length,3);await asUser(db,'c');assert.equal((await db.query('SELECT name FROM storage.objects')).rows.length,0);await assert.rejects(save(db,randomUUID(),trip,0,d),/ACCESS_DENIED/);
 await asUser(db,'a');const stolen={...draft()};stolen.points[0]!.photos=[{path:'a/private-receipt.jpg',caption:''}];await assert.rejects(save(db,randomUUID(),trip,0,stolen),/PHOTO_DENIED/);
 await assert.rejects(db.query('SELECT cems_withdraw_route_story($1,NULL)',[id]),/VERSION_CONFLICT/);await db.query('SELECT cems_withdraw_route_story($1,1)',[id]);await asUser(db,'b');assert.equal((await db.query('SELECT name FROM storage.objects')).rows.length,0);
 const future=await source(db,'a','2099-01-01');await asUser(db,'a');await assert.rejects(save(db,randomUUID(),future,0,draft()),/NOT_FINISHED/);await asUser(db,'a',false);await assert.rejects(save(db,randomUUID(),trip,0,draft()),/ACCESS_DENIED/);await db.exec('RESET ROLE;SET ROLE anon');await assert.rejects(db.query('SELECT cems_route_knowledge()'),/permission denied/);
 }finally{await db.close()}
});
test('leaving a group revokes route publication permanently until a new explicit publication',async()=>{
 const db=await database();try{const trip=await source(db,'b'),id=randomUUID();await asUser(db,'b');await save(db,id,trip,0,draft());await asUser(db,'a');assert.equal((await db.query('SELECT * FROM cems_route_release')).rows.length,1);await db.exec("RESET ROLE;DELETE FROM group_member WHERE group_id=1 AND user_id='b';INSERT INTO group_member VALUES(1,'b')");await asUser(db,'a');assert.equal((await db.query('SELECT * FROM cems_route_release')).rows.length,0);await asUser(db,'b');assert.equal((await db.query<{status:string}>('SELECT status FROM cems_route_story')).rows[0]!.status,'withdrawn');}finally{await db.close()}
});
test('Agent peer evidence uses only fresh caller-authorized RPC output, including after revocation',async()=>{
 const real=globalThis.fetch;let denied=false,calls=0;globalThis.fetch=async(input,init)=>{calls++;assert.ok(String(input).endsWith('/rpc/cems_route_knowledge'));assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer caller-token');assert.deepEqual(JSON.parse(String(init?.body)),{p_query:'',p_country:'CH'});return denied?new Response('{}',{status:403}):new Response(JSON.stringify([{id:'current',title:'Current route',points:[],reflection:'Current experience',costs:{basis:'none',daily:[],tickets:[]}}]))};
 try{assert.throws(()=>parsePeerRouteArgs({query:'',uid:'other'}));const observations=[{id:'read',tool:'search_peer_routes',args:{query:'',country:'CH'},ok:true,data:{private:'STALE PRIVATE TEXT'}}];const fresh=await currentPeerEvidence(observations,'caller-token');assert.ok(!JSON.stringify(fresh).includes('STALE'));assert.ok(JSON.stringify(fresh).includes('Current experience'));denied=true;const revoked=await currentPeerEvidence(observations,'caller-token');assert.equal(revoked[0]!.ok,false);assert.equal(revoked[0]!.data,undefined);assert.equal(calls,2);}finally{globalThis.fetch=real}
});


test('the five author ratings are validated and only the author can change their published rating',async()=>{
 const db=await database(),trip=await source(db),id=randomUUID(),d=draft();d.rating='夯';
 try {await asUser(db,'a');parseStoryDraft(d);await save(db,id,trip,0,d);const published=await db.query<{data:{rating:string}}>('SELECT data FROM cems_route_release WHERE id=$1',[id]);assert.equal(published.rows[0]!.data.rating,'夯');
  await asUser(db,'b');await assert.rejects(save(db,id,trip,1,{...d,rating:'NPC'}));await asUser(db,'a');const knowledge=await db.query<{v:{rating:string}[]}>('SELECT cems_route_knowledge($1,$2) AS v',['','CH']);assert.equal(knowledge.rows[0]!.v[0]!.rating,'夯');
  for(const rating of ['夯','人上人','一半','NPC','拉完了'] as const)assert.equal(parseStoryDraft({...d,rating}).rating,rating)
  assert.throws(()=>parseStoryDraft({...d,rating:'一般'}),/INVALID/);await assert.rejects(save(db,randomUUID(),trip,0,{...d,rating:'unknown'} as unknown as StoryDraft),/INVALID/)
 }finally{await db.close()}
});

test('a shared route link resolves the chosen publication and its adaptation cites only freshly readable evidence', async () => {
 const db = await database();
 try {
  const trip = await source(db), id = randomUUID(), otherId = randomUUID();
  await asUser(db, 'a');
  await save(db, id, trip, 0, {...draft(), tips:'Keep the lake walk. On a shorter trip I would stay in one hotel.'});
  await save(db, otherId, trip, 0, {...draft(), title:'Another CH route'});
  await asUser(db, 'b');
  const lookup = async (query: string) => peerRouteEvidence(
    (await db.query<{v:unknown[]}>('SELECT cems_route_knowledge($1,$2) AS v', [query,'CH'])).rows[0]!.v
  );
  const message = '抄这篇学长路线做成两日行程 /#/route-map/' + id;
  assert.deepEqual(checkPeerLink(message, [], false), {query:id});
  const result = await lookup(id);
  assert.deepEqual(result.routes.map(r => r.id), [id]);
  assert.equal(result.routes[0]!.tips, 'Keep the lake walk. On a shorter trip I would stay in one hotel.');
  assert.equal((await lookup('one hotel')).routes[0]!.id, id);
  const [route] = result.routes;
  const basis = [{id, kept:'沿湖步行', adapted:'周日返校，改为两晚连住'}];
  const fresh = {tool:'search_peer_routes',args:{query:id},ok:true,data:result};
  assert.equal(checkPeerLink(message,[fresh], false), undefined);
  const rendered = formatPeerRouteBasis(basis, [fresh], false);
  for (const text of [id, String(route!.author), '2026-01', '沿湖步行', '周日返校']) assert.ok(rendered.includes(text));
  assert.throws(() => formatPeerRouteBasis([{...basis[0],id:otherId}], [fresh], false));
  assert.deepEqual((await lookup(randomUUID())).routes, []);
  await asUser(db,'a');
  await db.query('SELECT cems_withdraw_route_story($1,1)',[id]);
  await asUser(db,'b');
  const revoked = await lookup(id);
  assert.deepEqual(revoked.routes, []);
  const unavailable = checkPeerLink(message,[{...fresh, data:revoked}],false);
  assert.ok(unavailable && 'reply' in unavailable);
  assert.throws(() => formatPeerRouteBasis(basis,[{...fresh,data:revoked}],true));
  assert.equal(formatPeerRouteBasis(undefined,[],true),'');
 } finally { await db.close(); }
});

test('a long historical ledger keeps its route and lessons within the model input limit', () => {
 const [route] = peerRouteEvidence([{id:'long',tips:'Allow more time for the last train.',points:[],
   costs:{daily:Array(700).fill({day:2,category:'food',currency:'CHF',low:10,high:20})}}]).routes;
 assert.equal(route?.tips,'Allow more time for the last train.');
 assert.equal(route.truncated,true);
 assert.equal(route.costs,undefined);
 assert.ok(JSON.stringify(route).length < 16000);
});

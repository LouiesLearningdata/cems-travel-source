import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {parseStoryDraft,newStoryDraft,totalBands,type StoryDraft} from '../shared/routeStories.js';
import {newTrip} from '../shared/travel.js';
import {currentPeerEvidence} from '../src/travel/peerEvidence.js';
import {parsePeerRouteArgs} from '../shared/routeStories.js';
interface DB{exec(sql:string):Promise<unknown>;query<T=Record<string,unknown>>(sql:string,params?:unknown[]):Promise<{rows:T[]}>;close():Promise<void>}
import {permitsTravelIdentity} from '../shared/localTest.js';
async function database():Promise<DB>{
 const {PGlite}=await import(pathToFileURL(process.env.CEMS_PGLITE_PATH||'/private/tmp/cems-coordination-sql-test/node_modules/@electric-sql/pglite/dist/index.js').href) as {PGlite:new()=>DB};const db=new PGlite();
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;CREATE SCHEMA storage;
 CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('story.uid',true),'')$$;
 GRANT USAGE ON SCHEMA auth,storage TO authenticated,anon,service_role;GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,anon,service_role;
 CREATE TABLE auth.users(sub text PRIMARY KEY,name text,email text,email_verified boolean,status smallint,created_from text,providers jsonb);INSERT INTO auth.users(sub,name) VALUES('a','Author'),('b','Member'),('c','Other'),('reviewer','Reviewer');CREATE TABLE profiles(uid text PRIMARY KEY,nickname text);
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
 await db.exec(`ALTER TABLE auth.users ALTER COLUMN status SET DEFAULT 1;UPDATE auth.users SET status=1,email_verified=true,email=sub||'@personal.example',created_from='email';UPDATE auth.users SET created_from='google' WHERE sub='reviewer';
 CREATE TABLE cems_test_access(uid text PRIMARY KEY,expires_at timestamptz);INSERT INTO cems_test_access VALUES('local-test',now()+interval '1 hour');
 INSERT INTO auth.users VALUES('unverified','Pending','pending@personal.example',false,1,'email','[]'),('disabled','Disabled','disabled@personal.example',true,2,'email','[]'),('anonymous','Anonymous','',false,1,'anonymous','[]'),('local-test','Test','test@personal.example',true,1,'email','[]');
 CREATE OR REPLACE FUNCTION cems_google_user() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM auth.users WHERE sub=auth.uid() AND created_from='google')$$;
 GRANT EXECUTE ON FUNCTION cems_google_user() TO authenticated;
 `);
 await db.exec(await readFile(new URL('../../cloudbase/migrations/20261113124000_verified_email_accounts.sql',import.meta.url),'utf8'));
 return db;
}
async function asUser(db:DB,uid:string,google=true){await db.exec('RESET ROLE');await db.query("SELECT set_config('story.uid',$1,false),set_config('story.google',$2,false)",[uid,String(google)]);await db.exec('SET ROLE authenticated')}
async function source(db:DB,owner='a',end='2026-01-03'){const id=randomUUID();await db.exec('RESET ROLE');await db.query('INSERT INTO cems_trip VALUES($1,$2,1,1,$3::jsonb)',[id,owner,JSON.stringify({...newTrip('swiss','2026-01-01',end),notes:'PRIVATE TRIP',stays:[{address:'PRIVATE HOTEL'}]})]);await db.query("INSERT INTO cems_trip_member VALUES($1,'b','viewer')",[id]);return id}
function draft():StoryDraft{return{title:'Winter route',reflection:'This is my actual experience of a completed trip, with useful details.',tips:'Check transport again.',points:[{id:'p1',name:'Lake',day:1,start:'09:00',durationMinutes:90,latitude:47,longitude:8,countryCode:'CH',note:'Calm walk',transport:'Train',photos:[]}],audience:'group',groupId:1,allowAgent:true,completed:true,costMode:'my_records',ticketIds:[]}}
async function save(db:DB,id:string,trip:string,version:number,data:StoryDraft,submit=true){return(await db.query<{data:{version:number;status:string}}>('SELECT cems_save_route_story($1,$2,$3,1,$4::jsonb,$5) AS data',[id,trip,version,JSON.stringify(data),submit])).rows[0]!.data}
async function expense(db:DB,trip:string,title:string,amount:number,category='餐饮',owner='a'){const id=randomUUID();await db.exec('RESET ROLE');await db.query('INSERT INTO cems_expense VALUES($1,$2,$3,$4::jsonb)',[id,trip,owner,JSON.stringify({title,amount,currency:'CHF',date:'2026-01-01',category,payer:'PRIVATE PAYER',note:'PRIVATE PURCHASE',receiptPath:'PRIVATE RECEIPT',splits:[{name:'PRIVATE NAME',amount}]})]);return id}

test('verified personal email uses real route RPCs and photo RLS without Google or reviewer privileges',async()=>{
 const db=await database();try{const trip=await source(db),id=randomUUID(),d=draft(),path=`a/${trip}/route-story/${id}/memory.jpg`;await db.query("INSERT INTO storage.objects VALUES('cems-private',$1,'a')",[path]);d.points[0]!.photos=[{path,caption:'My memory'}];await asUser(db,'a');
 const identity=(await db.query<{v:Record<string,unknown>}>('SELECT cems_identity() v')).rows[0]!.v;assert.equal(identity.google,false);assert.equal(identity.verified,true);assert.equal(identity.emailVerified,true);assert.equal(identity.reviewer,false);
 assert.equal((await db.query<{v:boolean}>('SELECT cems_semester_logged_in() v')).rows[0]!.v,true);await save(db,id,trip,0,d);
 await asUser(db,'b');assert.equal((await db.query('SELECT * FROM cems_route_release')).rows.length,1);assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length,1);assert.equal((await db.query<{v:unknown[]}>('SELECT cems_route_knowledge() v')).rows[0]!.v.length,1);
 await asUser(db,'c');assert.equal((await db.query('SELECT * FROM cems_route_release')).rows.length,0);assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length,0);await assert.rejects(save(db,randomUUID(),trip,0,d),/ACCESS_DENIED/);
 for(const uid of ['unverified','disabled','anonymous','local-test','']){await asUser(db,uid);assert.equal((await db.query<{v:boolean}>('SELECT cems_verified_account() v')).rows[0]!.v,false,uid);await assert.rejects(db.query('SELECT cems_route_knowledge()'),/ACCESS_DENIED/);assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length,0)}
 await asUser(db,'reviewer');const google=(await db.query<{v:Record<string,unknown>}>('SELECT cems_identity() v')).rows[0]!.v;assert.equal(google.google,true);assert.equal(google.verified,true);assert.equal(google.reviewer,true);
 await asUser(db,'a');await db.query('SELECT cems_withdraw_route_story($1,1)',[id]);await asUser(db,'b');assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length,0);
 await db.exec('RESET ROLE;SET ROLE anon');await assert.rejects(db.query('SELECT cems_verified_account()'),/permission denied/);
 }finally{await db.close()}
});
test('gateway permits verified email and rejects explicit disabled identities and production test accounts',()=>{
 const local={enabled:false,uid:'local-test',expiresAt:'2999-01-01'};
 assert.equal(permitsTravelIdentity({uid:'a',google:false,verified:true,emailVerified:true},local),true);
 for(const identity of [{uid:'a',google:false},{uid:'a',google:true,verified:false},{uid:'a',google:false,verified:false,emailVerified:true},{uid:'a',google:false,verified:true},{uid:'local-test',google:false,verified:true,emailVerified:true,test:true,testExpiresAt:'2999-01-01'}])assert.equal(permitsTravelIdentity(identity,local),false);
 assert.equal(permitsTravelIdentity({uid:'google',google:true,verified:true},local),true);
});

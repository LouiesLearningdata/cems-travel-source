import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {accessAirports,pricePassLegs,totalPassFare,withResidence,type FareLeg,type OwnedPass} from '../shared/transportPasses.js'
const pass:OwnedPass={id:'a',product:'swiss-flex',starts:'2026-11-01T00:00',ends:'2026-11-30T23:59',days_left:1,version:1,activate_by:null}
const leg:FareLeg={date:'2026-11-20',from:'St. Gallen',to:'Zürich HB',time:'10:00',endTime:'11:00',vehicle:'RAIL',line:'IC 1',agency:'SBB',fare:{amount:20,currency:'CHF'}}
test('one flex day covers multiple boarding legs on the highest-value date; no day consumed by reading',()=>{
 const rows=pricePassLegs([leg,{...leg,date:'2026-11-21',fare:{amount:18,currency:'CHF'}},{...leg,date:'2026-11-21',fare:{amount:10,currency:'CHF'}}],[pass])
 assert.deepEqual(rows.map(r=>r.payable?.amount),[20,0,0]);assert.equal(pass.days_left,1)
 assert.equal(totalPassFare(rows,null)?.amount,20)
})
test('round trip with one flex day left: the day goes to the dearer direction, the other stays a paid ticket',()=>{
 const out={...leg,date:'2026-11-20',from:'St. Gallen',to:'Zürich HB',fare:{amount:20,currency:'CHF'}}
 const back1={...leg,date:'2026-11-23',from:'Zürich HB',to:'Bern',line:'IC 8',fare:{amount:25,currency:'CHF'}}
 const back2={...leg,date:'2026-11-23',from:'Bern',to:'Luzern',line:'IR 35',fare:{amount:12,currency:'CHF'}}
 const rows=pricePassLegs([out,back1,back2],[pass])
 assert.deepEqual(rows.map(r=>r.status),['standard','covered','covered'])
 assert.deepEqual(rows.map(r=>r.travelDay??false),[false,true,true])
 assert.equal(totalPassFare(rows,null)?.amount,20)
 // Equal value: the earlier date keeps the day, and the later return is paid.
 const tie=pricePassLegs([out,{...back1,fare:{amount:20,currency:'CHF'}}],[pass])
 assert.deepEqual(tie.map(r=>r.status),['covered','standard'])
 // No days left: nothing is covered, quoting never consumes a day.
 assert.deepEqual(pricePassLegs([out,back1],[{...pass,days_left:0}]).map(r=>r.status),['standard','standard'])
 assert.equal(pass.days_left,1)
})
test('Interrail home-country rule comes from the exchange profile, not a typed field',()=>{
 const global:OwnedPass={...pass,product:'global',days_left:null}
 const [inCH]=withResidence([global],'ch'),[inFR]=withResidence([global],'FR'),[unknown]=withResidence([global],undefined)
 assert.equal(inCH.residence,'CH');assert.equal(withResidence([{...pass}],'CH')[0].residence,null)
 assert.equal(pricePassLegs([leg],[inCH])[0].status,'check')
 assert.equal(pricePassLegs([leg],[unknown])[0].status,'check')
 assert.equal(pricePassLegs([leg],[inFR])[0].status,'covered')
})
test('valid dates, actual operating line, residence, partial prices, and airport last mile matter',()=>{
 const full={...pass,product:'swiss' as const,days_left:null}
 assert.equal(pricePassLegs([leg],[full])[0]?.payable?.amount,0)
 assert.equal(pricePassLegs([leg],[{...full,starts:'2026-11-20T15:00'}])[0]?.status,'standard')
 assert.equal(pricePassLegs([{...leg,agency:'Unverified'}],[full])[0]?.status,'check')
 assert.equal(pricePassLegs([leg],[{...full,product:'global',residence:'CH'}])[0].status,'check')
 const quote=pricePassLegs([leg,{...leg,to:'EuroAirport',line:'50',vehicle:'BUS',agency:'BVB',fare:null}],[full])
 assert.equal(totalPassFare(quote,{amount:50,currency:'CHF'}),null)
 assert.equal(pricePassLegs([leg],[{...full,product:'half'}])[0]?.payable?.amount,10)
 assert.deepEqual(accessAirports('St. Gallen',leg.date,[full]).map(a=>a.code),['ZRH','BSL'])
 assert.deepEqual(accessAirports('St. Gallen','2027-01-10',[full]),[])
})
test('wallet ownership, stale writes, daily campaign delivery, dismissal and withdrawal',async()=>{
 const db=new PGlite()
 try{
  await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$SELECT current_setting('test.uid',true)$$;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE FUNCTION cems_app_user() RETURNS boolean LANGUAGE sql AS $$SELECT auth.uid()<>''$$;
    CREATE TABLE cems_semester(owner_id text,data jsonb);CREATE TABLE cems_trip(id uuid DEFAULT gen_random_uuid(),owner_id text,data jsonb);
    CREATE TABLE cems_trip_member(trip_id uuid,uid text);CREATE TABLE group_member(group_id bigint,user_id text);
    CREATE TABLE travel_proposal(id bigint,group_id bigint,proposer_id text,destination text,start_date date,end_date date,status text);`)
  await db.exec(await readFile(new URL('../../cloudbase/migrations/20261124120000_transport_passes.sql',import.meta.url),'utf8'))
  await db.exec(`INSERT INTO cems_semester SELECT u,jsonb_build_object('city','Zürich','countryCode','CH','startDate',current_date+5,'endDate',current_date+75) FROM unnest(ARRAY['alice','bob']) u;
    INSERT INTO travel_proposal VALUES(34,5,'zoe','卢塞恩',current_date+10,current_date+12,'confirmed'),(35,6,'erin','卢塞恩',current_date+10,current_date+12,'cancelled');
    INSERT INTO group_member VALUES(5,'carol'),(6,'erin');
    INSERT INTO cems_semester VALUES('dave',jsonb_build_object('city','圣加仑','countryCode','CH','startDate','','endDate',current_date+30));
    SET ROLE authenticated;SET test.uid='alice';`)
  const id='de5252a3-cf41-4692-b940-1c347550bff0'
  const add=()=>db.query("SELECT cems_edit_pass($1,0,'global',null,null,current_date+100,null,false)",[id])
  await add()
  await db.exec("SET test.uid='bob'")
  assert.equal((await db.query('SELECT * FROM cems_pass_wallet')).rows.length,0)
  await assert.rejects(db.query("SELECT cems_edit_pass($1,1,'global',null,null,null,null,true)",[id]))
  await assert.rejects(db.query("SELECT * FROM cems_pass_source"))
  await db.exec('RESET ROLE')
  const check=(hour:number)=>db.query("SELECT cems_record_pass_check('global',now()-interval '1 day'+interval '1 hour'*$1,'https://www.interrail.com',null,'Global','EUR','25% off',current_date-1,current_date+7,11)",[hour])
  await check(4);await check(5)
  const list=async()=>((await db.query<{items:unknown[]}>('SELECT cems_my_pass_reminders() AS items')).rows[0].items)
  // Group plan member and an exchange already under way (no start date) are reached too.
  const reach=async(uid:string)=>{await db.exec("SET ROLE authenticated;SET test.uid='"+uid+"'");const n=(await list()).length;await db.exec('RESET ROLE');return n}
  assert.equal(await reach('carol'),1);assert.equal(await reach('dave'),1);assert.equal(await reach('erin'),0)
  await db.exec("SET ROLE authenticated;SET test.uid='alice'");assert.equal((await list()).length,0)
  await db.exec("SET test.uid='bob'");assert.equal((await list()).length,1)
  await db.exec("SELECT cems_dismiss_pass_offer(cems_my_pass_reminders()->0->>'id')");assert.equal((await list()).length,0)
  await db.exec('RESET ROLE');await check(6);await db.exec("SET ROLE authenticated;SET test.uid='bob'");assert.equal((await list()).length,0)
  await db.exec("SET test.uid='alice'");await assert.rejects(db.query("SELECT cems_edit_pass($1,2,'global',null,null,null,null,true)",[id]))
 }finally{await db.close()}
})

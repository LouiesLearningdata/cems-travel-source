import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {openDatabase} from './database.js'
import {onboardingStore} from '../src/onboarding/store.js'
import {blankOnboarding,parseOnboarding} from '../shared/onboarding.js'
import type {SemesterRecord} from '../shared/semester.js'
import {blankGroupCase,commonCaseDays,safeCaseBrief,caseReady} from '../shared/onboardingCase.js'
const asUser=(database:{rpc(name:string,args?:Record<string,unknown>):Promise<unknown>})=><T,>(name:string,args:Record<string,unknown>={})=>database.rpc(name,args) as Promise<T>
test('personal center updates the linked semester and onboarding together without restarting setup',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'cems-profile-'))
 const db=await openDatabase(folder,new Date(Date.now()+3600000).toISOString())
 try {
  const store=onboardingStore(asUser(db))
  const initial=await store.save({
   ...blankOnboarding(),homeSchool:'Home university',hostSchool:'Exchange university',hostCity:'St. Gallen',
   hostCountryCode:'CH',timeZone:'Europe/Zurich',startMonth:'2027-09',endMonth:'2027-12',phase:'future',
  },0,0)
  const timetable=await store.save({...initial.profile,calendarStatus:'no_courses',calendarReviewed:true},1,initial.version)
  const completed=await store.finish(timetable.version)
  const current=await db.rpc('cems_semester_context',{p_id:completed.semesterId}) as SemesterRecord
  const wish={id:randomUUID(),destination:'Lucerne',experience:'Lakeside',priority:'want' as const,estimateMinor:null,topRank:1,rank:1}
  const request={
   id:current.id,version:current.version,calendarVersion:current.calendarVersion,submit:false,
   onboardingVersion:completed.version,homeSchool:'Updated home university',months:{start:'2027-10',end:'2027-12'},
   data:{...current.data,city:'Zurich',calendarCoverage:'unknown' as const,wishes:[wish]},
  }
  const result=await store.saveProfileSemester(request)
  assert.deepEqual(result.onboarding.completedAt,completed.completedAt)
  assert.equal(result.onboarding.step,completed.step)
  assert.deepEqual(result.onboarding.confirmedSteps,completed.confirmedSteps)
  assert.equal(result.onboarding.profile.homeSchool,request.homeSchool)
  assert.equal(result.onboarding.profile.hostCity,'Zurich')
  assert.equal(result.onboarding.profile.calendarStatus,'unknown')
  assert.equal(result.onboarding.profile.startMonth,'2027-10')
  assert.equal(result.semester.data.startDate,'')
  const reloaded=await db.rpc('cems_semester_context',{p_id:current.id}) as SemesterRecord
  assert.deepEqual(reloaded.data.wishes,[wish])
  await assert.rejects(store.saveProfileSemester(request),/VERSION_CONFLICT/)
  await assert.rejects(store.saveProfileSemester({...request,onboardingVersion:result.onboarding.version,homeSchool:'Stale draft'}),/VERSION_CONFLICT/)
  assert.equal((await store.load()).profile.homeSchool,request.homeSchool)
 } finally {
  await db.close()
  await rm(folder,{recursive:true,force:true})
 }
})
test('blank onboarding confirms versioned steps, persists across restart and creates one linked semester without inventing exact dates',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'cems-onboard-'));let db=await openDatabase(folder,new Date(Date.now()+3600000).toISOString())
 try{let store=onboardingStore(asUser(db));const initial=await store.load();assert.equal(initial.version,0);assert.equal(initial.profile.homeSchool,'');assert.equal((await db.query('cems_semester',[{method:'select',args:['id']}]) as unknown[]).length,0)
 const p={...blankOnboarding(),homeSchool:'HKUST',hostSchool:'University of St. Gallen',hostCity:'St. Gallen',hostCountryCode:'CH',timeZone:'Europe/Zurich',phase:'future' as const,startMonth:'2027-09',endMonth:'2027-12',calendarStatus:'waiting' as const,budgetScope:'trip' as const,budgetAmountMinor:20000,currency:'EUR' as const};let saved=await store.save(p,0,0);assert.deepEqual(saved.confirmedSteps,[0]);assert.equal((await db.withUser(tx=>tx.query<{timezone:string}>('SELECT timezone FROM profiles WHERE uid=auth.uid()'))).rows[0]!.timezone,'Europe/Zurich');await assert.rejects(store.save(p,1,0),/VERSION_CONFLICT/);assert.equal((await store.load()).profile.budgetAmountMinor,20000)
 const group=await store.decideCommunity('create',saved.version);assert.ok(group.communityGroupId);const found=await store.community();assert.equal(found?.members,1);assert.equal(found?.joined,true)
 saved=await store.save(p,1,group.version);const complete=await store.finish(saved.version);assert.ok(complete.completedAt);assert.ok(complete.semesterId);const semester=await db.rpc('cems_semester_context',{p_id:complete.semesterId}) as {data:{schoolName:string;startDate:string;budgetMinor:number|null}};assert.equal(semester.data.schoolName,p.hostSchool);assert.equal(semester.data.startDate,'');assert.equal(semester.data.budgetMinor,null,'Per-trip budget must not become a semester total');const repeated=await store.finish(complete.version);assert.equal(repeated.semesterId,complete.semesterId)
 await db.close();db=await openDatabase(folder,new Date(Date.now()+3600000).toISOString());store=onboardingStore(asUser(db));assert.equal((await store.load()).profile.homeSchool,'HKUST');assert.equal((await store.load()).semesterId,complete.semesterId)
 }finally{await db.close();await rm(folder,{recursive:true,force:true})}
})
test('profile rejects unsupported fields, invalid dates and reserve inflation; unknown remains unknown',()=>{const p=blankOnboarding();assert.equal(p.calendarStatus,'unknown');for(const change of [{role:'admin'},{hostCountryCode:'Switzerland'},{startMonth:'2027-13'},{reserveMinor:10000},{startMonth:'2027-12',endMonth:'2027-09'}])assert.throws(()=>parseOnboarding({...p,...change}))})
test('teaching case uses anonymous people, blocks unknown calendars, and exports shared windows without course content',()=>{const state=blankGroupCase();assert.deepEqual(commonCaseDays(state),[]);state.calendarConfirmed.c=true;assert.equal(commonCaseDays(state).length,5);assert.equal(caseReady(state),false);const brief=JSON.stringify(safeCaseBrief(state));for(const name of ['zeming','xing','haowen','Zeming','Xing','Haowen','Management seminar','access_token'])assert.ok(!brief.includes(name));assert.ok(brief.includes('anonymous_teaching_case'));assert.ok(!brief.includes('busy'))})

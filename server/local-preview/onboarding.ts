import {randomUUID} from 'node:crypto'
import {blankOnboarding,parseOnboarding,checkOnboardingStep,schoolKey,type OnboardingProfile,type OnboardingRecord} from '../shared/onboarding.js'
import {newSemester,parseSemester,type SemesterProfile,type SemesterRecord} from '../shared/semester.js'
import type {openDatabase} from './database.js'
import {previewUid} from './database.js'
type DB=Awaited<ReturnType<typeof openDatabase>>
interface Row{version:number;profile:OnboardingProfile;step:number;confirmed_steps:number[];completed_at:string|null;semester_id:string|null;community_group_id:number|null}
const project=(r:Row|undefined):OnboardingRecord=>r?{version:r.version,profile:parseOnboarding(r.profile),step:r.step,confirmedSteps:r.confirmed_steps,completedAt:r.completed_at,semesterId:r.semester_id,communityGroupId:r.community_group_id}:({version:0,profile:blankOnboarding(),step:0,confirmedSteps:[],completedAt:null,semesterId:null,communityGroupId:null})
export async function onboardingStore(database:DB){
 await database.db.exec(`CREATE TABLE IF NOT EXISTS public.local_preview_onboarding(uid text PRIMARY KEY,version integer NOT NULL,profile jsonb NOT NULL,step integer NOT NULL DEFAULT 0,confirmed_steps jsonb NOT NULL DEFAULT '[]',completed_at timestamptz,semester_id uuid,community_group_id bigint);ALTER TABLE public.local_preview_onboarding ENABLE ROW LEVEL SECURITY;DROP POLICY IF EXISTS onboarding_owner ON public.local_preview_onboarding;CREATE POLICY onboarding_owner ON public.local_preview_onboarding TO authenticated USING(uid=auth.uid()) WITH CHECK(uid=auth.uid());GRANT SELECT,INSERT,UPDATE ON public.local_preview_onboarding TO authenticated;CREATE TABLE IF NOT EXISTS public.local_preview_school_group(school_key text PRIMARY KEY,group_id bigint NOT NULL REFERENCES group_info(id) ON DELETE CASCADE);GRANT SELECT,INSERT ON public.local_preview_school_group TO authenticated;`)
 const load=async()=>database.withUser(async tx=>project((await tx.query<Row>('SELECT * FROM local_preview_onboarding WHERE uid=auth.uid()')).rows[0]))
 async function saveProfileSemester(input: {
  id:string; version:number; calendarVersion:number; submit:boolean; data:unknown;
  onboardingVersion:number; homeSchool?:string; months?:{start:string;end:string};
 }) {
  const data=parseSemester(input.data,input.submit)
  return database.withUser(async tx=>{
   const before=(await tx.query<Row>('SELECT * FROM local_preview_onboarding WHERE uid=auth.uid() FOR UPDATE')).rows[0]
   const state=project(before)
   if (state.version!==input.onboardingVersion) throw Error('VERSION_CONFLICT')
   const p=state.profile
   const updateBase=input.homeSchool!==undefined && (!state.semesterId || state.semesterId===input.id)
   const startMonth=data.startDate.slice(0,7) || (input.months?.start ?? (p.startDate?'':p.startMonth))
   const endMonth=data.endDate.slice(0,7) || (input.months?.end ?? (p.endDate?'':p.endMonth))
   const previousBase=[p.hostSchool,p.hostCity,p.hostCountryCode,p.timeZone,p.startDate,p.endDate,p.startMonth,p.endMonth]
   const base=[data.schoolName,data.city,data.countryCode,data.timeZone,data.startDate,data.endDate,startMonth,endMonth]
   const baseChanged=updateBase && previousBase.some((field,index)=>field!==base[index])
   if (updateBase && startMonth && endMonth && startMonth>endMonth) throw Error('INVALID_DATES')
   const homeSchool=input.homeSchool ?? p.homeSchool
   const linked=!state.semesterId || state.semesterId===input.id
   const next=parseOnboarding({
    ...p,
    homeSchool,
    homePlace:p.homeSchool===homeSchool?p.homePlace:null,
    ...(linked?{selectedPlaces:p.selectedPlaces.filter(place=>data.wishes.some(wish=>wish.location?.placeId===place.place.placeId || wish.destination===place.name))}:{}),
    ...(updateBase?{
     hostSchool:data.schoolName, hostCity:data.city, hostCountryCode:data.countryCode, timeZone:data.timeZone,
     startDate:data.startDate, endDate:data.endDate,
     startMonth,endMonth,
     cityPlace:p.hostCity===data.city && p.hostCountryCode===data.countryCode ? p.cityPlace : null,
     hostPlace:p.hostSchool===data.schoolName && p.hostCity===data.city && p.hostCountryCode===data.countryCode ? p.hostPlace : null,
     ...(baseChanged?{
      calendarReviewed:data.calendarCoverage==='reviewed',
      calendarStatus:data.calendarCoverage==='reviewed'?'available':'unknown',
     }:{}),
    }:{}),
   })
   const semester=(await tx.query<{result:SemesterRecord}>(
    'SELECT cems_save_semester($1,$2,$3::jsonb,$4,$5) AS result',
    [input.id,input.version,JSON.stringify(data),input.submit,input.calendarVersion]
   )).rows[0]!.result
   const groupId=schoolKey(p)===schoolKey(next)?state.communityGroupId:null
   const {rows}=await tx.query<Row>(`INSERT INTO local_preview_onboarding(uid,version,profile,semester_id,community_group_id)
    VALUES(auth.uid(),$1,$2::jsonb,$3,$4) ON CONFLICT(uid) DO UPDATE SET version=excluded.version,
    profile=excluded.profile,semester_id=excluded.semester_id,community_group_id=excluded.community_group_id
    WHERE local_preview_onboarding.version=$5 RETURNING *`,
    [state.version+1,JSON.stringify(next),state.semesterId ?? semester.id,groupId,state.version])
   if (!rows[0]) throw Error('VERSION_CONFLICT')
   return {semester,onboarding:project(rows[0])}
  })
 }
 async function save(raw:unknown,step:number,version:number,confirm=true){const profile=parseOnboarding(raw);if(!Number.isInteger(step)||step<0||step>4)throw Error('INVALID_STEP');if(confirm)checkOnboardingStep(profile,step)
  return database.withUser(async tx=>{const before=(await tx.query<Row>('SELECT * FROM local_preview_onboarding WHERE uid=auth.uid() FOR UPDATE')).rows[0];if((before?.version||0)!==version)throw Error('VERSION_CONFLICT');if(confirm&&step===0&&profile.timeZone)await tx.query('UPDATE profiles SET timezone=$1 WHERE uid=auth.uid() AND NOT EXISTS(SELECT 1 FROM user_schedule WHERE user_id=auth.uid())',[profile.timeZone]);const confirmed=before?.confirmed_steps.filter(s=>s<step)||[];if(confirm)confirmed.push(step);const groupId=before&&schoolKey(before.profile)===schoolKey(profile)?before.community_group_id:null;const result=await tx.query<Row>(`INSERT INTO local_preview_onboarding(uid,version,profile,step,confirmed_steps,semester_id,community_group_id) VALUES($1,$2,$3::jsonb,$4,$5::jsonb,$6,$7) ON CONFLICT(uid) DO UPDATE SET version=excluded.version,profile=excluded.profile,step=excluded.step,confirmed_steps=excluded.confirmed_steps,community_group_id=excluded.community_group_id,completed_at=NULL RETURNING *`,[previewUid,version+1,JSON.stringify(profile),Math.min(4,step+1),JSON.stringify(confirmed),before?.semester_id||null,groupId]);return project(result.rows[0])})
 }
 async function community(){const state=await load();const key=schoolKey(state.profile);if(!key)return null;return database.withUser(async tx=>{const result=await tx.query<{id:number;name:string;members:number;joined:boolean}>(`SELECT g.id,g.group_name AS name,(SELECT count(*)::int FROM group_member m WHERE m.group_id=g.id) AS members,EXISTS(SELECT 1 FROM group_member m WHERE m.group_id=g.id AND m.user_id=auth.uid()) AS joined FROM local_preview_school_group s JOIN group_info g ON g.id=s.group_id WHERE s.school_key=$1`,[key]);return result.rows[0]||null})}
 async function decideCommunity(action:'join'|'create',version:number){return database.withUser(async tx=>{const row=(await tx.query<Row>('SELECT * FROM local_preview_onboarding WHERE uid=auth.uid() FOR UPDATE')).rows[0];if(!row||row.version!==version)throw Error('VERSION_CONFLICT');if(!row.confirmed_steps.includes(0)||!row.profile.homeSchool.trim())throw Error('请先确认母校');const key=schoolKey(row.profile);let group=(await tx.query<{group_id:number}>('SELECT group_id FROM local_preview_school_group WHERE school_key=$1',[key])).rows[0];if(!group){if(action!=='create')throw Error('暂未找到这个母校旅行圈');const created=(await tx.query<{id:number}>('SELECT public.create_group($1,$2,$3,$4) AS id',[row.profile.homeSchool+'旅行圈','',previewUid,'本地测试'])).rows[0]!;group={group_id:created.id};await tx.query('INSERT INTO local_preview_school_group(school_key,group_id) VALUES($1,$2)',[key,group.group_id])}else{const info=(await tx.query<{invite_code:string}>('SELECT invite_code FROM group_info WHERE id=$1',[group.group_id])).rows[0]!;await tx.query('SELECT public.join_group($1,$2,$3)',[info.invite_code,previewUid,'本地测试'])}return project((await tx.query<Row>('UPDATE local_preview_onboarding SET community_group_id=$1,version=version+1 WHERE uid=auth.uid() RETURNING *',[group.group_id])).rows[0])})}
 async function finish(version:number){return database.withUser(async tx=>{const row=(await tx.query<Row>('SELECT * FROM local_preview_onboarding WHERE uid=auth.uid() FOR UPDATE')).rows[0];if(!row||row.version!==version)throw Error('VERSION_CONFLICT');if(row.completed_at&&row.semester_id)return project(row);const p=parseOnboarding(row.profile),id=row.semester_id||randomUUID();let old:{version:number;data:SemesterProfile}|undefined;if(row.semester_id){const result=await tx.query<{data:SemesterRecord}>('SELECT cems_semester_context($1) AS data',[id]);if(result.rows[0])old={version:result.rows[0].data.version,data:result.rows[0].data.data}}
  const data={...(old?.data||newSemester(p.timeZone||'UTC')),title:old?.data.title||[p.hostCity||p.hostSchool,'交换学期'].filter(Boolean).join(' · '),schoolName:p.hostSchool,city:p.hostCity,countryCode:p.hostCountryCode,timeZone:p.timeZone||'UTC',startDate:p.startDate,endDate:p.endDate,interests:p.interests,budgetMinor:p.budgetScope==='semester'?p.budgetAmountMinor:old?.data.budgetMinor??null,reserveMinor:p.budgetScope==='semester'&&p.budgetAmountMinor!==null?p.reserveMinor:old?.data.reserveMinor||0,calendarCoverage:p.calendarReviewed?'reviewed' as const:'unknown' as const,availabilityNote:p.busyNote,transport:p.transport==='unknown'?'public' as const:p.transport,pace:p.pace}
  if(p.budgetScope==='semester')data.currency=p.currency
  const sameCity=old?.data.city===p.hostCity&&old?.data.countryCode===p.hostCountryCode
  const school=p.hostPlace||(sameCity&&old?.data.schoolName===p.hostSchool?old.data.locations?.school:undefined)
  const city=p.cityPlace||(sameCity?old?.data.locations?.city:undefined)
  data.locations={...(school?{school:{...school,query:[p.hostSchool,p.hostCity,p.hostCountryCode].filter(Boolean).join(', ')}}:{}),
    ...(city?{city:{...city,query:[p.hostCity,p.hostCountryCode].filter(Boolean).join(', ')}}:{})}
  data.wishes=[...(old?.data.wishes||[])];for(const place of p.selectedPlaces)if(!data.wishes.some(w=>w.location?.placeId===place.place.placeId||w.destination===place.name)){const rank=data.wishes.length+1;data.wishes.push({id:randomUUID(),destination:place.name,experience:place.description,priority:'want',rank,topRank:rank<=3?rank:null,estimateMinor:null,location:{...place.place,query:place.name}})}
  const calendar=(await tx.query<{v:number}>('SELECT cems_semester_calendar_version() AS v')).rows[0]!.v;await tx.query('SELECT cems_save_semester($1,$2,$3::jsonb,false,$4)',[id,old?.version||0,JSON.stringify(data),calendar]);return project((await tx.query<Row>("UPDATE local_preview_onboarding SET semester_id=$1,completed_at=now(),step=4,version=version+1 WHERE uid=auth.uid() RETURNING *",[id])).rows[0])})}
 return{load,save,saveProfileSemester,community,decideCommunity,finish}
}

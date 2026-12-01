// Imports a read-only cloud export (exportCloud.mjs) into the LOCAL preview database for the
// local test account. Never touches CloudBase. Run only while the local preview is stopped:
//   node --import ./node_modules/tsx/dist/loader.mjs local-preview/demo-sync/importDemo.ts
// Re-running replaces only rows this script created (marked with legacySource / demo-sync ids).
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {openDatabase,previewUid} from '../database.js'
import {newTrip,validateTrip,validateItinerary,type TripData,type PlanItem,type DestinationId} from '../../shared/travel.js'

const root=fileURLToPath(new URL('../../../',import.meta.url))
const exportFile=root+'.build/local-preview/demo-sync/cloud-export.json'
const folder=root+'.build/local-preview/user-data'
type Row=Record<string,any>
const data=JSON.parse(await readFile(exportFile,'utf8')) as {profile:Row;groups:Row[];proposals:Row[];itinerary:Row[];memberInfo:Row[]|null;schedule:Row[];busy:Row[]}
const DEMO_NICKNAME='Zeming'

// Which legacy proposals become trips in the new workspace, and where they are.
const places:Record<string,{title:string;destination:DestinationId;city?:string;country?:string;timeZone?:string;lat?:number;lon?:number;travelers:number;currency:'EUR'|'CHF';start?:string;end?:string}>={
 '2':{title:'西班牙 · 巴塞罗那',destination:'barcelona',travelers:5,currency:'EUR'},
 '3':{title:'意大利 · 多洛米蒂',destination:'custom',city:'Cortina d’Ampezzo',country:'IT',timeZone:'Europe/Rome',lat:46.5405,lon:12.1357,travelers:3,currency:'EUR'},
 '7':{title:'瑞士深度旅行',destination:'swiss',travelers:3,currency:'CHF'},
 '22':{title:'挪威 · 挪威缩影（Xing & Haowen）',destination:'custom',city:'Bergen',country:'NO',timeZone:'Europe/Oslo',lat:60.3913,lon:5.3221,travelers:2,currency:'EUR'},
 // Actual dates supplied on 19 Nov 2026: Zeming in Iceland 5–12 Nov (cloud proposal ends 9 Nov).
 '20':{title:'冰岛（11.10–11.12 独自旅行）',destination:'custom',city:'Reykjavík',country:'IS',timeZone:'Atlantic/Reykjavik',lat:64.1466,lon:-21.9426,travelers:3,currency:'EUR',end:'2026-11-12'},
 '25':{title:'特内里费',destination:'custom',city:'Santa Cruz de Tenerife',country:'ES',timeZone:'Atlantic/Canary',lat:28.4636,lon:-16.2518,travelers:2,currency:'EUR'},
}

const minutesOf=(text:unknown)=>{const m=String(text||'').match(/(\d+(?:\.\d+)?)/);const h=m?Number(m[1]):1.5;return Math.max(30,Math.min(300,Math.round(h*60/15)*15))}
const hhmm=(m:number)=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')

function buildTrip(p:Row):TripData{
 const cfg=places[String(p.id)]!
 const trip=newTrip(cfg.destination,cfg.start??p.start_date,cfg.end??p.end_date)
 trip.title=cfg.title;trip.travelerCount=cfg.travelers;trip.memberCountConfirmed=true;trip.currency=cfg.currency
 trip.budget=Number(p.estimated_cost)>0?Number(p.estimated_cost):null
 trip.notes=[p.note,p.share_link?'相册：'+p.share_link:''].filter(Boolean).join('\n')
 if(cfg.destination==='custom'){trip.timeZone=cfg.timeZone!;trip.customDestination={city:cfg.city!,country:cfg.country!,timeZone:cfg.timeZone!,latitude:cfg.lat!,longitude:cfg.lon!}}
 trip.legacySource={type:'proposal',id:String(p.id),importedAt:new Date().toISOString()}
 const items:PlanItem[]=[],cursor:Record<string,number>={}
 for(const row of data.itinerary.filter(r=>String(r.proposal_id)===String(p.id))){
  const d=row.detail||{},duration=minutesOf(d.visit_duration),start=cursor[row.date]??9*60
  if(start+duration>22*60)continue
  cursor[row.date]=start+duration+30
  items.push({id:randomUUID(),placeId:null,name:String(row.content).slice(0,200),date:row.date,start:hhmm(start),durationMinutes:duration,
   latitude:typeof d.lat==='number'?d.lat:null,longitude:typeof d.lon==='number'?d.lon:null,locked:false,
   note:String(d.tips||'').slice(0,500),reason:String(d.description||'').slice(0,800),
   source:{name:row.source==='agent'?'CEMS Travel Agent（云端账号原行程）':'本人手动添加（云端账号原行程）',url:'',checkedAt:String(p.create_time||'').slice(0,10),kind:'cems'},
   transport:{mode:'',minutes:null,basis:d.transport_to_next?.summary||d.day_transport?.summary||'',checkedAt:''}})
 }
 validateTrip(trip);validateItinerary(trip,items,[]);trip.itinerary=items
 return trip
}

const db=await openDatabase(folder,new Date(Date.now()+8*3600000).toISOString())
const sql=db.db
await sql.transaction(async tx=>{
 // 1 Profile: keep the local login, show the presenter's name and time zone.
 await tx.query('UPDATE profiles SET nickname=$2,timezone=$3 WHERE uid=$1',[previewUid,DEMO_NICKNAME,data.profile?.timezone||'Europe/Zurich'])
 await tx.query("UPDATE auth.users SET name=$2 WHERE sub=$1",[previewUid,DEMO_NICKNAME])

 // 2 Trips: replace earlier imports only.
 await tx.query("DELETE FROM cems_trip WHERE owner_id=$1 AND data->'legacySource'->>'type'='proposal'",[previewUid])
 const created:string[]=[]
 for(const p of data.proposals.filter(p=>places[String(p.id)])){
  const trip=buildTrip(p)
  const r=await tx.query<{id:string}>('INSERT INTO cems_trip(owner_id,group_id,data) VALUES($1,NULL,$2::jsonb) RETURNING id',[previewUid,JSON.stringify(trip)])
  created.push(trip.title+' '+trip.startDate+'→'+trip.endDate+' ('+trip.itinerary.length+' 项)')
 }

 // 3 Timetable: replace the local account's rows with the cloud account's rows.
 await tx.query('DELETE FROM schedule_busy WHERE user_id=$1',[previewUid])
 await tx.query('DELETE FROM user_schedule WHERE user_id=$1',[previewUid])
 const ids=new Map<number,number>()
 for(const s of data.schedule){
  const isTrip=s.source_type==='trip'
  const r=await tx.query<{id:number}>(`INSERT INTO user_schedule(user_id,activity_name,remark,week_list,weekday,section_list,schedule_date,source_type,source_id,start_min,end_min,external_id)
   VALUES($1,$2,$3,$4::jsonb,$5,$6::jsonb,$7,$8,$9,$10,$11,$12) RETURNING id`,
   [previewUid,s.activity_name,s.remark||'',JSON.stringify(s.week_list??[]),s.weekday,JSON.stringify(s.section_list??[]),s.schedule_date,isTrip?'manual':s.source_type,isTrip?null:s.source_id,s.start_min,s.end_min,s.external_id])
  ids.set(s.id,r.rows[0]!.id)
 }
 let busy=0
 for(const b of data.busy){const id=ids.get(b.schedule_id);if(!id)continue;busy++
  await tx.query(`INSERT INTO schedule_busy(user_id,weekday,section,schedule_id,schedule_date,source_type,source_id,start_min,end_min,tz_offset_minutes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
   [previewUid,b.weekday,b.section,id,b.schedule_date,b.source_type==='trip'?'manual':b.source_type,b.source_type==='trip'?null:b.source_id,b.start_min,b.end_min,b.tz_offset_minutes])}

 // 4 Groups: names and member nicknames only.
 await tx.query("DELETE FROM group_member WHERE group_id IN (SELECT id FROM group_info WHERE invite_code LIKE 'DEMO%')")
 await tx.query("DELETE FROM group_info WHERE invite_code LIKE 'DEMO%'")
 for(const [i,g] of data.groups.entries()){
  const r=await tx.query<{id:number}>('INSERT INTO group_info(group_name,invite_code,owner_id) VALUES($1,$2,$3) RETURNING id',[g.name,'DEMO'+(i+1).toString().padStart(2,'0'),g.owner?previewUid:'demo-member-'+i])
  for(const m of g.members||[]){
   const uid=m.uid===data.profile.uid?previewUid:'demo-'+m.uid
   if(uid!==previewUid)await tx.query('INSERT INTO profiles(uid,nickname) VALUES($1,$2) ON CONFLICT(uid) DO UPDATE SET nickname=excluded.nickname',[uid,m.nickname||'Classmate'])
   await tx.query('INSERT INTO group_member(group_id,user_id) VALUES($1,$2)',[r.rows[0]!.id,uid])
  }
 }
 console.log(JSON.stringify({trips:created,schedule:ids.size,busy,groups:data.groups.length},null,1))
})
await db.close()

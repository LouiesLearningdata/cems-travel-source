import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { newTrip } from '../shared/travel.js'
import { openDatabase, previewUid } from './database.js'

test('local imports return date-only events, are atomic and repair missing busy intervals',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'cems-calendar-'))
  const db=await openDatabase(folder,new Date(Date.now()+3600000).toISOString())
  try{
    const first={calendar_date:'2027-02-04',activity_name:'Archive course',remark:'',start_min:555,end_min:615}
    const second={...first,calendar_date:'2027-02-05',activity_name:'Calendar course'}
    const save=(events:typeof first[])=>db.rpc('cems_import_calendar',{p_owner_id:previewUid,p_events:events,p_timezone:'Europe/Zurich'})
    await assert.rejects(save([first,{...second,end_min:500}]),/Invalid calendar event/)
    assert.equal((await db.db.query('SELECT id FROM user_schedule')).rows.length,0)
    assert.equal(await save([first,second]),2)
    assert.equal(await save([first,second]),0)
    const {rows}=await db.db.query<{id:number;schedule_date:string}>('SELECT id,schedule_date FROM user_schedule ORDER BY schedule_date')
    assert.deepEqual(rows.map(row=>row.schedule_date),[first.calendar_date,second.calendar_date])
    await db.db.query('DELETE FROM schedule_busy WHERE schedule_id=$1',[rows[0].id])
    assert.equal(await save([first]),0)
    const busy=await db.db.query<{schedule_date:string;tz_offset_minutes:number}>('SELECT schedule_date,tz_offset_minutes FROM schedule_busy ORDER BY schedule_date')
    assert.deepEqual(busy.rows,[first,second].map(event=>({schedule_date:event.calendar_date,tz_offset_minutes:60})))
  }finally{await db.close();await rm(folder,{recursive:true,force:true})}
})

test('companion history is durable, append-only and private even from a trip member',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'cems-companion-'))
  const expiresAt=new Date(Date.now()+3600000).toISOString()
  const db=await openDatabase(folder,expiresAt)
  const other='test-other-member'
  try{
    const trip=newTrip('vienna','2027-02-04','2027-02-06')
    const {rows:[{id}]}=await db.db.query<{id:string}>('INSERT INTO cems_trip(owner_id,data) VALUES($1,$2::jsonb) RETURNING id',[previewUid,JSON.stringify(trip)])
    const entries=[{id:randomUUID(),role:'user',content:'Example transport request'},{id:randomUUID(),role:'assistant',content:'Example reply',tickets:[{date:'2027-02-04'}]}]
    const args={p_trip_id:id,p_owner_id:previewUid,p_messages:entries}
    assert.equal(await db.rpc('cems_append_companion_message',args),2)
    assert.equal(await db.rpc('cems_append_companion_message',args),0)
    const visible=await db.withUser(tx=>tx.query<{content:string}>('SELECT content FROM cems_companion_message WHERE trip_id=$1 ORDER BY position',[id]))
    assert.deepEqual(visible.rows.map(row=>row.content),entries.map(entry=>entry.content))
    await db.db.query("INSERT INTO auth.users(sub,id,name,created_from,status) VALUES($1,$1,'Member','local-preview',1)",[other])
    await db.db.query('INSERT INTO cems_test_access(uid,expires_at) VALUES($1,$2)',[other,expiresAt])
    await db.db.query("INSERT INTO cems_trip_member(trip_id,uid,role) VALUES($1,$2,'viewer')",[id,other])
    await db.db.transaction(async tx=>{
      await tx.query("SELECT set_config('preview.uid',$1,true)",[other])
      await tx.exec('SET LOCAL ROLE authenticated')
      const {rows:[{allowed}]}=await tx.query<{allowed:boolean}>('SELECT cems_trip_access($1,false) AS allowed',[id])
      assert.equal(allowed,true)
      assert.equal((await tx.query('SELECT * FROM cems_companion_message WHERE trip_id=$1',[id])).rows.length,0)
    })
    await assert.rejects(db.rpc('cems_append_companion_message',{...args,p_owner_id:other}),/Conversation access denied/)
  }finally{await db.close();await rm(folder,{recursive:true,force:true})}
})

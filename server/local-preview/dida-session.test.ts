import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openDatabase} from './database.js'
import {didaDatabaseStore,openDidaSession,sealDidaSession} from '../src/dida/oauth.js'

test('the Dida session is sealed with the backend secret and opens only with it',()=>{
 const session={tokens:{access_token:'a',refresh_token:'r',token_type:'Bearer'}}
 const sealed=sealDidaSession(session,'secret-one')
 assert.ok(!sealed.includes('refresh_token')&&sealed.startsWith('v1.'))
 assert.deepEqual(openDidaSession(sealed,'secret-one'),session)
 assert.throws(()=>openDidaSession(sealed,'secret-two'))
})

test('the database refuses to read or write the Dida session without the backend secret',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'cems-dida-'))
 const db=await openDatabase(folder,new Date(Date.now()+3600000).toISOString())
 try{
  const store=didaDatabaseStore((name,args)=>db.rpc(name,args) as never,'not-the-secret')
  await assert.rejects(store.load('flight'),/DIDA_ACCESS_DENIED/)
  await assert.rejects(store.save('hotel',{}),/DIDA_ACCESS_DENIED/)
  await assert.rejects(db.query('cems_dida_session',[{method:'select',args:['kind']}]),/permission denied|denied/i)
 }finally{await db.close();await rm(folder,{recursive:true,force:true})}
})

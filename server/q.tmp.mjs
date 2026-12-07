import {PGlite} from '@electric-sql/pglite'
const db=new PGlite(process.argv[2]+'/postgres')
for (const s of process.argv.slice(3)){try{const r=await db.query(s);console.log('##',s.slice(0,120));console.log(JSON.stringify(r.rows,null,0).slice(0,4000))}catch(e){console.log('ERR',s.slice(0,80),e.message)}}
await db.close()

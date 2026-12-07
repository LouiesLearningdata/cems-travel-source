import {PGlite} from '@electric-sql/pglite'
import {readFile,readdir} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
export const previewUid='local-preview-user'
export interface Step {method:string;args:unknown[]}
const identifier=(value:unknown)=>{if(typeof value!=='string'||!/^\w+$/.test(value)||!value)throw Error('Unsupported local query identifier');return '"'+value+'"'}
const object=(value:unknown):Record<string,unknown>=>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid local query');return value as Record<string,unknown>}
function column(value:unknown):string{if(typeof value!=='string')throw Error('Invalid local column');const [base,...json]=value.split(/->>?/);return identifier(base)+json.map(key=>{identifier(key);return "->>'"+key+"'"}).join('')}
export async function openDatabase(folder:string,expiresAt:string){
 // Match the PG gateway: a SQL DATE has no time or zone, and a TIMESTAMP (pass validity in local time)
 // comes back as written, e.g. 2026-12-01T00:00:00, never shifted through this computer's time zone.
 const db=new PGlite(join(folder,'postgres'),{parsers:{1082:value=>value,1114:value=>value.replace(' ','T')}})
 await db.exec('CREATE TABLE IF NOT EXISTS public.local_preview_migrations(version text PRIMARY KEY,checksum text NOT NULL)')
 const existing=await db.query<{exists:boolean}>("SELECT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='auth') AS exists")
 if(!existing.rows[0]!.exists)await db.exec(await readFile(new URL('./bootstrap.sql',import.meta.url),'utf8'))
 const migrations=fileURLToPath(new URL('../../cloudbase/migrations/',import.meta.url))
 for(const file of (await readdir(migrations)).filter(f=>f.endsWith('.sql')).sort()){
  const sql=await readFile(join(migrations,file),'utf8'),checksum=createHash('sha256').update(sql).digest('hex'),before=await db.query<{checksum:string}>('SELECT checksum FROM local_preview_migrations WHERE version=$1',[file])
  if(before.rows.length){if(before.rows[0]!.checksum!==checksum)throw Error('Local preview migration changed: '+file);continue}
  await db.exec(sql);await db.query('INSERT INTO local_preview_migrations VALUES($1,$2)',[file,checksum])
 }
 // This exception exists only in the local database; cloud auth and policies are untouched.
 await db.exec(`CREATE OR REPLACE FUNCTION public.cems_verified_account() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$SELECT EXISTS(SELECT 1 FROM auth.users u JOIN public.cems_test_access t ON t.uid=u.sub WHERE u.sub=auth.uid() AND u.created_from='local-preview' AND u.status=1 AND t.expires_at>now())$$;`)
 // CloudBase reports the caller's JWT role even inside SECURITY DEFINER functions. Locally,
 // current_user becomes the function owner there, which made discovery RPCs reject the
 // signed-in test account with LOGIN_REQUIRED. Read the caller role set by asUser instead.
 await db.exec(`CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$SELECT coalesce(nullif(current_setting('preview.role',true),''),current_user::text)$$;`)
 await db.query("INSERT INTO auth.users(sub,id,name,created_from,status) VALUES($1,$1,'本地测试','local-preview',1) ON CONFLICT(sub) DO NOTHING",[previewUid])
 await db.query('INSERT INTO public.cems_test_access(uid,enabled_at,expires_at) VALUES($1,now(),$2) ON CONFLICT(uid) DO UPDATE SET enabled_at=now(),expires_at=excluded.expires_at',[previewUid,expiresAt])
 await db.query("INSERT INTO profiles(uid,nickname) VALUES($1,'Test Student') ON CONFLICT(uid) DO NOTHING",[previewUid])
 async function asUser<T>(run:(tx:import('@electric-sql/pglite').Transaction)=>Promise<T>){return db.transaction(async tx=>{await tx.query("SELECT set_config('preview.uid',$1,true),set_config('preview.role','authenticated',true)",[previewUid]);await tx.exec('SET LOCAL ROLE authenticated');return run(tx)})}
 async function rpc(name:string,args:Record<string,unknown>={}){
  identifier(name);const keys=Object.keys(args);keys.forEach(identifier)
  const values=keys.map(key=>args[key]!==null&&typeof args[key]==='object'&&!Array.isArray(args[key])?JSON.stringify(args[key]):args[key])
  return asUser(async tx=>(await tx.query<{result:unknown}>('SELECT public.'+identifier(name)+'('+keys.map((key,i)=>identifier(key)+' => $'+(i+1)).join(',')+') AS result',values)).rows[0]?.result??null)
 }
 async function query(table:string,steps:Step[]){
  if(table.startsWith('local_preview_'))throw Error('Unsupported table')
  const target='public.'+identifier(table),params:unknown[]=[],bind=(v:unknown)=>{params.push(v!==null&&typeof v==='object'&&!Array.isArray(v)?JSON.stringify(v):v);return '$'+params.length}
  let operation='select',payload:unknown,select='*',single=false,limit=500,offset=0,conflict='';const filters:string[]=[],orders:string[]=[]
  for(const step of steps){const [a,b]=step.args;
   if(step.method==='select'){if(a&&typeof a==='string')select=a.split(',').map(v=>v.trim()==='*'?'*':column(v.trim())).join(',')}
   else if(['insert','upsert','update','delete'].includes(step.method)){operation=step.method;payload=a;if(step.method==='upsert'&&b&&typeof b==='object')conflict=String(object(b).onConflict||'')}
   else if(['eq','neq','gt','gte','lt','lte'].includes(step.method))filters.push(column(a)+' '+({eq:'=',neq:'<>',gt:'>',gte:'>=',lt:'<',lte:'<='}[step.method]||'=')+' '+bind(b))
   else if(step.method==='is'){if(b!==null&&typeof b!=='boolean')throw Error('Invalid local is filter');filters.push(column(a)+' IS '+(b===null?'NULL':b?'TRUE':'FALSE'))}
   else if(step.method==='in'){if(!Array.isArray(b)||b.length>1000)throw Error('Invalid local in filter');filters.push(b.length?column(a)+' IN ('+b.map(bind).join(',')+')':'false')}
   else if(step.method==='order')orders.push(column(a)+(b&&typeof b==='object'&&object(b).ascending===false?' DESC':' ASC'))
   else if(step.method==='limit')limit=Math.min(1000,Math.max(0,Number(a)))
   else if(step.method==='range'){offset=Math.max(0,Number(a));limit=Math.min(1000,Math.max(0,Number(b)-offset+1))}
   else if(step.method==='single'||step.method==='maybeSingle')single=true
   else throw Error('Unsupported local query operation: '+step.method)
  }
  const where=filters.length?' WHERE '+filters.join(' AND '):'';let sql=''
  if(operation==='select')sql='SELECT '+select+' FROM '+target+where+(orders.length?' ORDER BY '+orders.join(','):'')+' LIMIT '+Math.floor(limit)+' OFFSET '+Math.floor(offset)
  else if(operation==='delete')sql='DELETE FROM '+target+where+' RETURNING '+select
  else if(operation==='update'){const row=object(payload);sql='UPDATE '+target+' SET '+Object.keys(row).map(k=>identifier(k)+'='+bind(row[k])).join(',')+where+' RETURNING '+select}
  else{
   const rows=(Array.isArray(payload)?payload:[payload]).map(object),keys=[...new Set(rows.flatMap(r=>Object.keys(r)))];keys.forEach(identifier)
   if(!rows.length||!keys.length)throw Error('Empty local write')
   const tuples=rows.map(row=>'('+keys.map(k=>bind(row[k]??null)).join(',')+')').join(',')
   sql='INSERT INTO '+target+' ('+keys.map(identifier).join(',')+') VALUES '+tuples
   if(operation==='upsert'){
    const pk=conflict?conflict.split(','):(await db.query<{column_name:string}>(`SELECT a.attname AS column_name FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey) WHERE i.indrelid=$1::regclass AND i.indisprimary`,['public.'+table])).rows.map(r=>r.column_name)
    if(!pk.length)throw Error('Local upsert requires a unique key')
    sql+=' ON CONFLICT ('+pk.map(identifier).join(',')+') DO UPDATE SET '+keys.map(k=>identifier(k)+'=excluded.'+identifier(k)).join(',')
   }
   sql+=' RETURNING '+select
  }
  return asUser(async tx=>{const result=await tx.query(sql,params);if(single&&result.rows.length!==1)throw Error('Expected one accessible record');return single?result.rows[0]:result.rows})
 }
 await db.exec('GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO authenticated')
 // CloudBase supplies table ACLs outside migrations for legacy tables. Recreate those locally.
 const legacy=(await db.query<{table_name:string}>("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name NOT LIKE 'cems_%' AND table_name<>'local_preview_migrations'")).rows
 for(const row of legacy)await db.exec('GRANT SELECT,INSERT,UPDATE,DELETE ON public.'+identifier(row.table_name)+' TO authenticated')
 await db.exec('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated')
 async function saveFile(path:string,mime:string,size:number){await asUser(tx=>tx.query('INSERT INTO storage.objects(bucket_id,name,owner_id,metadata) VALUES($1,$2,$3,$4::jsonb)',['cems-private',path,previewUid,JSON.stringify({mimetype:mime,size})]))}
 async function removeFile(path:string){return asUser(tx=>tx.query('DELETE FROM storage.objects WHERE bucket_id=$1 AND name=$2 RETURNING name',['cems-private',path]))}
 return{db,rpc,query,withUser:asUser,saveFile,removeFile,close:()=>db.close()}
}

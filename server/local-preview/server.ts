import express from 'express'
import cors from 'cors'
import {randomBytes,scryptSync,timingSafeEqual} from 'node:crypto'
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {isLoopbackHost} from '../shared/localTest.js'
import {planTeachingCase} from './onboardingCaseAgent.js'
import {onboardingStore} from './onboarding.js'
import {interpretOnboarding,recommendOnboarding,publicPlaces} from './onboardingAgent.js'
import {z} from 'zod'
import {mcpAuthRouter} from '@modelcontextprotocol/sdk/server/auth/router.js'
import {requireBearerAuth} from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js'
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import {localMcpAuth,mcpScopes} from './mcpAuth.js'
import {createTravelMcp} from './mcpTools.js'
import {parseOnboarding} from '../shared/onboarding.js'
import {openDatabase,previewUid,type Step} from './database.js'
import {getExchangeIdeas,ideasRequest,semesterIdeaRecord} from './exchange-ideas/index.js'
import {lookupExchangeLocation} from './exchange-ideas/places.js'
import type {SemesterRecord} from '../shared/semester.js'
export async function startPreviewData(folder:string,expiresAt:string,port=8788){
 await mkdir(folder,{recursive:true,mode:0o700})
 const credentialsFile=join(folder,'credentials.json');let credentials:{username:string;salt:string;hash:string}
 try{credentials=JSON.parse(await readFile(credentialsFile,'utf8')) as typeof credentials}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;const salt=randomBytes(16).toString('hex');credentials={username:'local-test',salt,hash:scryptSync('password',salt,64).toString('hex')};await writeFile(credentialsFile,JSON.stringify(credentials),{mode:0o600})}
 const database=await openDatabase(folder,expiresAt),onboarding=await onboardingStore(database),sessions=new Map<string,number>(),app=express()
 app.use((req,res,next)=>{let safe=false;try{safe=isLoopbackHost(new URL('http://'+req.headers.host).hostname)&&(!req.headers.origin||isLoopbackHost(new URL(req.headers.origin).hostname))}catch{}if(!safe||Date.now()>=Date.parse(expiresAt)){res.status(403).json({message:'本地预览已到期或请求不是来自本机'});return}res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');next()})
 app.use(cors({origin:(origin,cb)=>cb(null,!origin||/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin))}))
 app.use(express.json({limit:'10mb'}))
 app.use(express.urlencoded({extended:false,limit:'20kb'}))
 let activePort=port
 const webOrigin='http://127.0.0.1:5173'
 let mcp:ReturnType<typeof localMcpAuth>,authRouter:express.RequestHandler
 // Initialize after listen so ephemeral test ports have the correct OAuth audience.
 app.use((req,res,next)=>{if(!authRouter)return next();return authRouter(req,res,next)})
 app.all('/mcp',(req,res,next)=>requireBearerAuth({verifier:mcp.provider,expectedResource:new URL('http://127.0.0.1:'+activePort+'/mcp'),resourceMetadataUrl:'http://127.0.0.1:'+activePort+'/.well-known/oauth-protected-resource/mcp'})(req,res,next),async(req,res,next)=>{const server=createTravelMcp(database,onboarding,req.auth!.scopes,String(req.auth!.extra!.uid),webOrigin),transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});res.once('close',()=>{void transport.close();void server.close()});try{await server.connect(transport);await transport.handleRequest(req,res,req.body)}catch(error){next(error)}})
 const user={id:previewUid,uid:previewUid,is_anonymous:false,email:'',username:credentials.username,user_metadata:{name:'本地测试'}}
 const tokenFor=(req:express.Request)=>{const token=String(req.headers.authorization||'').replace(/^Bearer /,'');return sessions.has(token)&&sessions.get(token)!>Date.now()?token:''}
 app.get('/health',(_req,res)=>res.json({local:true,database:'local-postgresql',expiresAt}))
 const attempts:number[]=[]
 app.post('/auth/login',(req,res)=>{const now=Date.now();while(attempts[0]&&attempts[0]<now-60000)attempts.shift();if(attempts.length>=20){res.status(429).json({message:'请稍后再试'});return}attempts.push(now);const password=typeof req.body?.password==='string'?req.body.password:'';const candidate=scryptSync(password.slice(0,256),credentials.salt,64);if(req.body?.username!==credentials.username||!timingSafeEqual(candidate,Buffer.from(credentials.hash,'hex'))){res.status(401).json({message:'测试账号或密码不正确'});return}const access_token=randomBytes(32).toString('hex');sessions.set(access_token,Date.parse(expiresAt));res.json({access_token,expires_at:Math.floor(Date.parse(expiresAt)/1000),user})})
 app.post('/auth/logout',(req,res)=>{sessions.delete(tokenFor(req));res.json({ok:true})})
 app.use((req,res,next)=>{if(tokenFor(req)||req.path.startsWith('/storage/file/'))next();else res.status(401).json({message:'请先使用本地测试密码登录'})})
 app.get('/connect/request/:id',(req,res)=>{try{res.json(mcp.details(String(req.params.id)))}catch(error){res.status(400).json({message:error instanceof Error?error.message:'授权失败'})}})
 app.post('/connect/approve',(req,res)=>{try{const b=z.object({requestId:z.string(),scopes:z.array(z.string()),allow:z.boolean()}).strict().parse(req.body);res.json({redirect:mcp.approve(b.requestId,previewUid,b.scopes,b.allow)})}catch(error){res.status(400).json({message:error instanceof Error?error.message:'授权失败'})}})
 app.get('/connect/apps',(_req,res)=>res.json({items:mcp.list(previewUid)}))
 app.post('/connect/revoke',(req,res)=>res.json(mcp.revoke(String(req.body.id||''),previewUid)))
 app.get('/auth/session',(_req,res)=>res.json({user}))
 const asyncRoute=(fn:(req:express.Request,res:express.Response)=>Promise<void>)=>(req:express.Request,res:express.Response,next:express.NextFunction)=>{void fn(req,res).catch(next)}
 app.get('/onboarding',asyncRoute(async(_req,res)=>{res.json(await onboarding.load())}))
 app.post('/onboarding/profile-semester',asyncRoute(async(req,res)=>{
  const month=z.string().regex(/^(?:\d{4}-(?:0[1-9]|1[0-2]))?$/)
  const body=z.object({
   id:z.string().uuid(),version:z.number().int().nonnegative(),calendarVersion:z.number().int().nonnegative(),
   submit:z.boolean(),data:z.unknown(),onboardingVersion:z.number().int().nonnegative(),homeSchool:z.string().trim().max(160).optional(),
   months:z.object({start:month,end:month}).strict().optional(),
  }).strict().parse(req.body)
  res.json(await onboarding.saveProfileSemester({...body,data:body.data}))
 }))
 app.post('/onboarding/save',asyncRoute(async(req,res)=>{const body=z.object({profile:z.unknown(),step:z.number().int().min(0).max(4),version:z.number().int().min(0),confirm:z.boolean()}).strict().parse(req.body);res.json(await onboarding.save(body.profile,body.step,body.version,body.confirm))}))
 app.get('/onboarding/community',asyncRoute(async(_req,res)=>{res.json(await onboarding.community())}))
 app.post('/onboarding/community',asyncRoute(async(req,res)=>{const b=z.object({action:z.enum(['join','create']),version:z.number().int().min(0)}).strict().parse(req.body);res.json(await onboarding.decideCommunity(b.action,b.version))}))
 app.post('/onboarding/finish',asyncRoute(async(req,res)=>{const b=z.object({version:z.number().int().min(1)}).strict().parse(req.body);res.json(await onboarding.finish(b.version))}))
 app.post('/onboarding/interpret',asyncRoute(async(req,res)=>{const b=z.object({text:z.string().trim().min(1).max(4000),step:z.number().int().min(0).max(4),profile:z.unknown(),choices:z.array(z.object({id:z.string().max(80),label:z.string().max(160)}).strict()).max(12)}).strict().parse(req.body);const controller=new AbortController(),close=()=>controller.abort();res.once('close',close);try{const result=await interpretOnboarding(b.text,b.step,parseOnboarding(b.profile),b.choices,controller.signal);if(!res.destroyed)res.json(result)}finally{res.off('close',close)}}))
 app.post('/onboarding/recommend',asyncRoute(async(req,res)=>{const profile=parseOnboarding(req.body.profile);const controller=new AbortController(),close=()=>controller.abort();res.once('close',close);try{const results=await recommendOnboarding(profile,controller.signal,req.body.locale==='en-US'?'en-US':'zh-CN');if(!res.destroyed)res.json({items:results})}finally{res.off('close',close)}}))
 app.post('/onboarding/exchange-ideas',asyncRoute(async(req,res)=>{
  const request=ideasRequest.parse(req.body),controller=new AbortController(),close=()=>controller.abort()
  res.once('close',close)
  try{
   const record=await onboarding.load()
   const semester=request.semesterId ? await database.rpc('cems_semester_context',{p_id:request.semesterId}) as SemesterRecord|null : null
   if(request.semesterId&&semester?.ownerId!==previewUid){res.status(404).json({message:'没有找到这份学期资料'});return}
   const ideas=await getExchangeIdeas(database,semester?semesterIdeaRecord(semester,record):record,request,controller.signal,new Date(),semester)
   if(!res.destroyed)res.json(ideas)
  }finally{res.off('close',close)}
 }))
 app.post('/onboarding/exchange-location',asyncRoute(async(req,res)=>{
  const {city,country}=z.object({city:z.string().trim().min(1).max(120),country:z.string().regex(/^[A-Z]{2}$/)}).strict().parse(req.body)
  res.json(await lookupExchangeLocation(city,country,AbortSignal.timeout(12000)))
 }))
 app.post('/onboarding/case-plan',asyncRoute(async(req,res)=>{const controller=new AbortController(),close=()=>controller.abort();res.once('close',close);try{const result=await planTeachingCase(req.body,controller.signal);if(!res.destroyed)res.json(result)}finally{res.off('close',close)}}))
 app.post('/onboarding/place',asyncRoute(async(req,res)=>{const b=z.object({query:z.string().trim().min(1).max(200)}).strict().parse(req.body);res.json({items:await publicPlaces(b.query)})}))
 app.post('/query',asyncRoute(async(req,res)=>{if(!Array.isArray(req.body.steps)||req.body.steps.length>30)throw Error('Invalid query');res.json({data:await database.query(String(req.body.table),req.body.steps as Step[]),error:null})}))
 app.post('/rpc/:name',asyncRoute(async(req,res)=>{res.json({data:await database.rpc(req.params.name!,req.body||{}),error:null})}))
 app.use('/rest',asyncRoute(async(req,res)=>{
  if(req.path.startsWith('/rpc/')){res.json(await database.rpc(req.path.slice(5),req.body||{}));return}
  const table=req.path.slice(1),steps:Step[]=[]
  for(const [key,value] of Object.entries(req.query)){
   if(typeof value!=='string')continue
   if(key==='select'){steps.push({method:'select',args:[value]});continue}
   if(key==='order'){for(const item of value.split(',')){const [field,direction]=item.split('.');steps.push({method:'order',args:[field,{ascending:direction!=='desc'}]})}continue}
   if(key==='limit'){steps.push({method:'limit',args:[Number(value)]});continue}
   if(['on_conflict'].includes(key))continue
   const dot=value.indexOf('.'),op=value.slice(0,dot),raw=value.slice(dot+1)
   if(op==='in'){steps.push({method:'in',args:[key,raw.slice(1,-1).split(',').filter(Boolean).map(v=>v.replace(/^"|"$/g,''))]})}
   else if(op==='is')steps.push({method:'is',args:[key,raw==='null'?null:raw==='true']})
   else steps.push({method:op,args:[key,raw]})
  }
  if(req.method==='POST')steps.unshift({method:req.query.on_conflict?'upsert':'insert',args:[req.body,req.query.on_conflict?{onConflict:req.query.on_conflict}:{}]})
  else if(req.method==='PATCH')steps.unshift({method:'update',args:[req.body]})
  else if(req.method==='DELETE')steps.unshift({method:'delete',args:[]})
  res.json(await database.query(table,steps))
 }))
 let listeningPort=port
 const files=join(folder,'files'),safeFile=(path:string)=>{if(!/\.(?:jpe?g|png|webp)$/i.test(path)||!path.startsWith(previewUid+'/')||path.includes('..')||path.includes('\\'))throw Error('Invalid photo path');const result=resolve(files,path);if(!result.startsWith(resolve(files)+'/'))throw Error('Invalid photo path');return result}
 app.post('/storage/upload',express.raw({type:['image/jpeg','image/png','image/webp'],limit:'10mb'}),asyncRoute(async(req,res)=>{const path=String(req.query.path||''),target=safeFile(path);await mkdir(resolve(target,'..'),{recursive:true});await database.saveFile(path,String(req.headers['content-type']),Buffer.byteLength(req.body));await writeFile(target,req.body);res.json({path})}))
 app.post('/storage/sign',asyncRoute(async(req,res)=>{const path=String(req.body.path||'');safeFile(path);res.json({fullSignedURL:'http://127.0.0.1:'+listeningPort+'/storage/file/'+encodeURIComponent(path)+'?token='+tokenFor(req)})}))
 app.get('/storage/file/:path',asyncRoute(async(req,res)=>{const token=String(req.query.token||'');if(!sessions.has(token)||sessions.get(token)!<=Date.now()){res.status(401).end();return}res.sendFile(safeFile(req.params.path!))}))
 app.post('/storage/remove',asyncRoute(async(req,res)=>{if(!Array.isArray(req.body.paths)||req.body.paths.length>50)throw Error('Invalid photo list');for(const path of req.body.paths){const file=safeFile(String(path));await database.removeFile(String(path));await rm(file,{force:true})}res.json({ok:true})}))
 app.use((error:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>res.status(400).json({message:error instanceof Error?error.message:'本地操作失败'}))
 const server=await new Promise<ReturnType<typeof app.listen>>((resolve,reject)=>{const server=app.listen(port,'127.0.0.1',()=>resolve(server));server.on('error',reject)})
 const address=server.address();if(address&&typeof address==='object')listeningPort=address.port
 activePort=listeningPort;mcp=localMcpAuth(new URL('http://127.0.0.1:'+activePort+'/mcp'),webOrigin,expiresAt);authRouter=mcpAuthRouter({provider:mcp.provider,issuerUrl:new URL('http://127.0.0.1:'+activePort),resourceServerUrl:new URL('http://127.0.0.1:'+activePort+'/mcp'),scopesSupported:[...mcpScopes],resourceName:'CEMS Travel · 本地测试'})
 return{port:listeningPort,username:credentials.username,uid:previewUid,close:async()=>{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));await database.close()}}
}

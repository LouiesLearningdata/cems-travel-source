import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {mkdir} from 'node:fs/promises'
import dotenv from 'dotenv'
// Resolve the existing server configuration independently of the launch directory.
dotenv.config({path:fileURLToPath(new URL('../.env',import.meta.url))})
const {startPreviewData}=await import('./server.js')
if(process.env.NODE_ENV==='production')throw Error('Local preview cannot run in production')
const root=fileURLToPath(new URL('../../',import.meta.url)),expiresAt=new Date(Date.now()+8*3600000).toISOString(),profile=(process.env.LOCAL_PREVIEW_PROFILE||'').replace(/[^\w-]/g,''),folder=root+(profile?'.build/local-preview/profiles/'+profile:'.build/local-preview/user-data')
await mkdir(folder,{recursive:true,mode:0o700})
const data=await startPreviewData(folder,expiresAt)
const common={...process.env,NODE_ENV:'development',LOCAL_TEST_MODE:'true',LOCAL_TEST_UID:data.uid,LOCAL_TEST_UIDS:JSON.stringify([data.uid]),LOCAL_TEST_EXPIRES_AT:expiresAt}
const backend=spawn(process.execPath,['--import','./node_modules/tsx/dist/loader.mjs','src/index.ts'],{cwd:root+'server',stdio:'inherit',env:{...common,PORT:'8787',CEMS_SERVICE_KEY:'',LOCAL_PREVIEW_DATA_PORT:'8788'}})
const frontend=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5173','--strictPort'],{cwd:root+'client',stdio:'inherit',env:{...common,VITE_API_URL:'http://127.0.0.1:8787',VITE_LOCAL_PREVIEW_DATA_URL:'http://127.0.0.1:8788',VITE_LOCAL_PREVIEW:'true',VITE_LOCAL_TEST_MODE:'true',VITE_LOCAL_TEST_UID:data.uid,VITE_LOCAL_TEST_USERNAME:data.username,VITE_LOCAL_TEST_ACCOUNTS:JSON.stringify([{uid:data.uid,username:data.username,nickname:'Test Student'}]),VITE_LOCAL_TEST_EXPIRES_AT:expiresAt}})
let stopping=false
const timer=setTimeout(()=>{void stop()},8*3600000)
async function stop(){if(stopping)return;stopping=true;clearTimeout(timer);backend.kill('SIGTERM');frontend.kill('SIGTERM');await data.close();console.log('本地预览已停止，测试资料仍保留在本机。')}
for(const child of [backend,frontend]){child.once('exit',()=>{void stop()});child.once('error',()=>{void stop()})}
process.once('SIGINT',()=>{void stop()});process.once('SIGTERM',()=>{void stop()})
console.log('Local preview: http://127.0.0.1:5173/#/auth?redirect=/onboarding')
console.log('Local database only. Account: '+data.username+'; valid until '+expiresAt)

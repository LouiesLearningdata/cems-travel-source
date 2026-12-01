import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../server/node_modules/esbuild/lib/main.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root=fileURLToPath(new URL('..',import.meta.url)),folder=await mkdtemp(join(tmpdir(),'cems-local-login-')),output=join(folder,'auth.mjs')
const accounts=[{uid:'alice',username:'test-alice',nickname:'Alice'},{uid:'bob',username:'test-bob',nickname:'Bob'},{uid:'chloe',username:'test-chloe',nickname:'Chloe'}]
const env={DEV:true,VITE_LOCAL_TEST_MODE:'true',VITE_LOCAL_TEST_UID:'alice',VITE_LOCAL_TEST_USERNAME:'test-alice',VITE_LOCAL_TEST_ACCOUNTS:JSON.stringify(accounts),VITE_LOCAL_TEST_EXPIRES_AT:'2999-01-01T00:00:00Z'}
const mocks={
 'test:state':`export const state={calls:[],uid:'',returnedUid:null,signouts:0};`,
 'pinia':`export const defineStore=(name,options)=>()=>({...options.state(),...options.actions})`,
 '@/utils/cloudbase':`import {state} from 'test:state';export const auth={async signInWithPassword(input){state.calls.push(input);state.uid=state.returnedUid??({'test-alice':'alice','test-bob':'bob','test-chloe':'chloe'}[input.username]);return {error:null}},async getSession(){return {data:{session:{user:{id:state.uid}}}}},async getUser(){return {data:{user:{username:state.uid,user_metadata:{}}}}},async signOut(){state.signouts++;state.uid='';return {error:null}}};export const db={from(){return {select(){return {async eq(){return {data:[]}}}}}}};`,
 '@/utils/cache':`export const clearCache=()=>{}`,
 '@/utils/googleOAuth':`export const beginGoogleLogin=()=>({}),clearGoogleLogin=()=>{},clearOAuthQuery=()=>{},googleOAuthCallback=null,readGoogleLogin=()=>null`,
 '@/utils/googleLoginOrigin':`export const canonicalLocalLogin=()=>null`,
}
await build({stdin:{contents:`export * from ${JSON.stringify(join(root,'src/stores/auth.ts'))};export {localTest,acceptsTravelIdentity} from '@/utils/localTest';export {state} from 'test:state'`,resolveDir:root},bundle:true,platform:'node',format:'esm',outfile:output,define:{'import.meta.env':JSON.stringify(env)},plugins:[{name:'local-test-auth',setup(b){b.onResolve({filter:/.*/},args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:'mock'}:args.path.startsWith('@/')?{path:resolve(root,'src',args.path.slice(2)+'.ts')}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:mocks[args.path],loader:'js'}))}}]})
const previousWindow=globalThis.window
globalThis.window={location:{hostname:'localhost'}}
const {useAuthStore,localTest,acceptsTravelIdentity,state}=await import(pathToFileURL(output).href)
function reset(){Object.assign(state,{calls:[],uid:'',returnedUid:null,signouts:0});localTest.enabled=true;localTest.expiresAt='2999-01-01T00:00:00Z'}

test('selected team account uses only its configured username and verifies the authenticated UID',async()=>{
 reset();const store=useAuthStore();await store.signInForLocalTest('typed-only','bob')
 assert.deepEqual(state.calls,[{username:'test-bob',password:'typed-only'}]);assert.equal(store.uid,'bob')
 assert.deepEqual(localTest.accounts,accounts);assert.ok(!JSON.stringify(localTest).includes('typed-only'))
 assert.equal(acceptsTravelIdentity({uid:'bob',google:false,test:true,testExpiresAt:'2999-01-01T00:00:00Z'}),true)
})
test('unknown accounts and expired or disabled test mode never start password authentication',async()=>{
 reset();const store=useAuthStore()
 await assert.rejects(store.signInForLocalTest('typed-only','outsider'),/允许名单/)
 localTest.enabled=false;await assert.rejects(store.signInForLocalTest('typed-only','alice'),/尚未启动或已到期/)
 localTest.enabled=true;localTest.expiresAt='2000-01-01T00:00:00Z';await assert.rejects(store.signInForLocalTest('typed-only','alice'),/尚未启动或已到期/)
 assert.equal(state.calls.length,0)
})
test('a password response for another identity is immediately signed out',async()=>{
 reset();state.returnedUid='chloe';const store=useAuthStore()
 await assert.rejects(store.signInForLocalTest('typed-only','alice'),/身份不匹配/)
 assert.equal(state.signouts,1);assert.equal(store.uid,'')
})
test.after(async()=>{globalThis.window=previousWindow;await rm(folder,{recursive:true,force:true})})

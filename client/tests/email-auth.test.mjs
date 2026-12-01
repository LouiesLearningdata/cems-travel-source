import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from '../../server/node_modules/esbuild/lib/main.js'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
const root=fileURLToPath(new URL('..',import.meta.url)),folder=await mkdtemp(join(tmpdir(),'cems-email-auth-')),output=join(folder,'auth.mjs')
const mocks={
 'test:state':`export const state={calls:[],session:null,fail:false};`,
 pinia:`export const defineStore=(name,options)=>()=>({...options.state(),...options.actions})`,
 '@/utils/cloudbase':`import {state} from 'test:state';const verify=email=>async args=>{state.calls.push(['verify',args]);if(state.fail)return {error:Error('bad-code')};state.session={user:{id:'email-user',email}};return {error:null}};export const auth={async signUp(args){state.calls.push(['signup',args]);return {data:{verifyOtp:verify(args.email)}}},async signInWithOtp(args){state.calls.push(['otp',args]);return {data:{verifyOtp:verify(args.email)}}},async resetPasswordForEmail(email){state.calls.push(['reset',email]);return {data:{updateUser:async args=>{state.calls.push(['resetConfirm',args]);return {}}}}},async signInWithPassword(args){state.calls.push(['password',args]);return {}},async getSession(){return {data:{session:state.session}}},async getUser(){return {data:{user:{email:state.session?.user.email}}}},async signOut(){state.session=null}};export const db={from(){return {select(){return {async eq(){return {data:[]}}}},async upsert(){}}}}`,
 '@/utils/cache':`export const clearCache=()=>{}`,
 '@/utils/googleOAuth':`export const beginGoogleLogin=()=>({}),clearGoogleLogin=()=>{},clearOAuthQuery=()=>{},googleOAuthCallback=null,readGoogleLogin=()=>null`,
 '@/utils/googleLoginOrigin':`export const canonicalLocalLogin=()=>null`,
 '@/utils/localTest':`export const localTest={enabled:false,accounts:[]}`,
}
await build({stdin:{contents:`export * from ${JSON.stringify(join(root,'src/stores/auth.ts'))};export * from '@/utils/emailVerification';export {state} from 'test:state'`,resolveDir:root},bundle:true,platform:'node',format:'esm',outfile:output,define:{'import.meta.env':'{}'},plugins:[{name:'email-auth',setup(b){b.onResolve({filter:/.*/},args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:'mock'}:args.path.startsWith('@/')?{path:resolve(root,'src',args.path.slice(2)+'.ts')}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:mocks[args.path],loader:'js'}))}}]})
const {useAuthStore,EmailVerificationFlow,emailPasswordValid,state}=await import(pathToFileURL(output).href)
function reset(){Object.assign(state,{calls:[],session:null,fail:false});const store=useAuthStore();store.cancelEmailVerification();return store}
test('signup verifies the requested personal email before accepting its authenticated session',async()=>{
 const store=reset();await store.sendSignUpCode('  A@PERSONAL.example ','My name','Password12');assert.deepEqual(state.calls[0],['signup',{email:'a@personal.example',nickname:'My name',password:'Password12'}]);assert.equal(store.uid,'');await assert.rejects(store.confirmEmailLogin('123456'),/CODE_REQUIRED/);state.fail=true;await assert.rejects(store.confirmSignUp('123456'),/bad-code/);assert.equal(store.uid,'');state.fail=false;await store.confirmSignUp('123456');assert.equal(store.uid,'email-user');assert.equal(store.nickname,'My name');await assert.rejects(store.confirmSignUp('123456'),/CODE_REQUIRED/)
})
test('email code login never creates an account, reset uses the recovery callback, cancellation clears pending code',async()=>{
 const store=reset();await store.sendEmailLoginCode('Personal@example.com');assert.deepEqual(state.calls[0],['otp',{email:'personal@example.com',options:{shouldCreateUser:false}}]);store.cancelEmailVerification();await assert.rejects(store.confirmEmailLogin('123456'),/CODE_REQUIRED/);await store.sendEmailLoginCode('Personal@example.com');await store.confirmEmailLogin('123456');assert.equal(store.uid,'email-user');await store.sendResetCode('Personal@example.com');await store.confirmResetPassword(' 654321 ','NewPassword23');assert.deepEqual(state.calls.at(-1),['resetConfirm',{nonce:'654321',password:'NewPassword23'}]);await assert.rejects(store.confirmResetPassword('654321','NewPassword23'),/CODE_REQUIRED/)
})
test('password login cannot infer success from missing, anonymous, or another account session',async()=>{
 for(const session of [null,{user:{id:'x',email:'other@example.com'}},{user:{id:'x',email:'a@example.com',is_anonymous:true}}]){const store=reset();state.session=session;await assert.rejects(store.signIn('a@example.com','secret'),/SESSION_REQUIRED/);assert.equal(store.uid,'')}
 const store=reset();state.session={user:{id:'x',email:'a@example.com'}};await store.signIn(' A@EXAMPLE.COM ','secret');assert.equal(store.uid,'x');assert.deepEqual(state.calls[0],['password',{email:'a@example.com',password:'secret'}])
})
test('late code requests and confirmations cannot replace a newer flow',async()=>{
 let release;const flow=new EmailVerificationFlow({signUp:async()=>({}),resetPasswordForEmail:async()=>({}),signInWithOtp:()=>new Promise(r=>release=r)});const pending=flow.send('a@example.com','login');flow.cancel();release({data:{verifyOtp:async()=>({})}});await assert.rejects(pending,{name:'AbortError'});await assert.rejects(flow.confirm('123456','login'),/CODE_REQUIRED/)
 let confirm;const second=new EmailVerificationFlow({signUp:async()=>({}),resetPasswordForEmail:async()=>({}),signInWithOtp:async()=>({data:{verifyOtp:()=>new Promise(r=>confirm=r)}})});await second.send('a@example.com','login');const result=second.confirm('123456','login');second.cancel();confirm({});await assert.rejects(result,{name:'AbortError'})
})
test('new password validation matches supported length, prefix, and character classes',()=>{
 for(const value of ['Password12','Password!','pass123!'])assert.equal(emailPasswordValid(value),true,value)
 for(const value of ['short1A','password123','/Password12','A'.repeat(31)])assert.equal(emailPasswordValid(value),false,value)
})
test.after(async()=>{await rm(folder,{recursive:true,force:true})})

/** Local preview adapter. Loaded by Vite serve only; all records remain on this machine. */
import {isLoopbackHost} from '../../../server/shared/localTest'
if(!import.meta.env.DEV||!isLoopbackHost(location.hostname)||import.meta.env.VITE_LOCAL_PREVIEW!=='true')throw new Error('Local preview is unavailable here')
const base=String(import.meta.env.VITE_LOCAL_PREVIEW_DATA_URL||'')
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw new Error('Invalid local preview address')
interface User{id:string;uid:string;is_anonymous:boolean;email:string;username:string;user_metadata:{name:string}}
interface Session{access_token:string;expires_at:number;user:User}
interface Step{method:string;args:unknown[]}
const storageKey='cems:local-preview:session'
function session():Session|null{try{const data=JSON.parse(localStorage.getItem(storageKey)||'null') as Session|null;return data&&data.expires_at*1000>Date.now()?data:null}catch{return null}}
async function request(path:string,body?:unknown,raw?:File){const token=session()?.access_token;const response=await fetch(base+path,{method:body!==undefined||raw?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(!raw?{'Content-Type':'application/json'}:{'Content-Type':raw.type})},...(raw?{body:raw}:body!==undefined?{body:JSON.stringify(body)}:{})});const value=await response.json() as Record<string,unknown>;if(!response.ok)throw Error(typeof value.message==='string'?value.message:'本地操作未完成');return value}
export const auth={
 async signInWithPassword(args:{username?:string;email?:string;password:string}){try{const data=await request('/auth/login',{username:args.username||args.email,password:args.password});localStorage.setItem(storageKey,JSON.stringify(data));return{data:{session:data},error:null}}catch(error){return{data:null,error}}},
 async getSession(){const saved=session();if(!saved)return{data:{session:null},error:null};try{await request('/auth/session');return{data:{session:saved},error:null}}catch(error){if(session()?.access_token===saved.access_token)localStorage.removeItem(storageKey);return{data:{session:null},error}}},
 async getUser(){return{data:{user:session()?.user||null},error:null}},
 async getAccessToken(){return{accessToken:session()?.access_token||''}},
 async signOut(){try{if(session())await request('/auth/logout',{})}finally{localStorage.removeItem(storageKey)}return{error:null}},
 async updateUser(){return{error:null}},
 async signInWithOAuth(){return{data:null,error:Error('请使用下方本地测试账号和密码')}},
 async verifyOAuth(){return{data:null,error:Error('本地预览使用测试密码登录')}},
 async signUp(){throw Error('本地预览已提供测试账号，无需注册')},
 async signInWithOtp(){throw Error('本地预览使用测试密码登录')},
 async resetPasswordForEmail(){throw Error('本地测试密码为 password')},
}
function chain(table:string,steps:Step[]=[]):object{return new Proxy({},{get(_target,key){if(key==='then')return(onSuccess:(value:unknown)=>unknown,onError:(error:unknown)=>unknown)=>request('/query',{table,steps}).catch(error=>({data:null,error})).then(onSuccess,onError);if(typeof key==='symbol')return undefined;return(...args:unknown[])=>chain(table,[...steps,{method:key,args}])}})}
export const db:typeof import('./cloudbase').db={from:(table:string)=>chain(table),async rpc(name:string,args:Record<string,unknown>={}){try{return await request('/rpc/'+encodeURIComponent(name),args)}catch(error){return{data:null,error}}}}
export const storage={from(bucket:string){if(bucket!=='cems-private')throw Error('本地预览只支持旅行照片');return{async upload(path:string,file:File){try{return{data:await request('/storage/upload?path='+encodeURIComponent(path),undefined,file),error:null}}catch(error){return{data:null,error}}},async createSignedUrl(path:string,_duration:number){try{return{data:await request('/storage/sign',{path}),error:null}}catch(error){return{data:null,error}}},async remove(paths:string[]){try{return{data:await request('/storage/remove',{paths}),error:null}}catch(error){return{data:null,error}}}}}}
export const app={auth,storage,rdb:()=>db}
export const warmupDb=()=>{}

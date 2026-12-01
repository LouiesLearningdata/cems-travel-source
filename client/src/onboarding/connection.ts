import {sessionHeaders} from '@/utils/sessionHeaders'
import {onboardingEnabled} from './service'
export const localMcpUrl='http://127.0.0.1:8788/mcp'
export const accessPackageUrl='https://github.com/LouiesLearningdata/cems-travel-mcp'
export interface ConnectedApp{id:string;clientName:string;scopes:string[];createdAt:string;expiresAt:string}
export async function connectionRequest<T>(path:string,body?:unknown):Promise<T>{if(!onboardingEnabled)throw Error('连接入口当前仅在本地测试开放');const headers=await sessionHeaders();const response=await fetch('http://127.0.0.1:8788/connect'+path,{method:body===undefined?'GET':'POST',headers:{...headers,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const data=await response.json();if(!response.ok)throw Error(data.message||'未能处理连接请求');return data}
export const connectedApps=()=>connectionRequest<{items:ConnectedApp[]}>('/apps')
export const revokeApp=(id:string)=>connectionRequest('/revoke',{id})

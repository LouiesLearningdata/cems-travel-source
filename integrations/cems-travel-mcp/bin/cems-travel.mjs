#!/usr/bin/env node
import {createServer} from 'node:http'
import {randomBytes,createHash} from 'node:crypto'
import {mkdir,readFile,writeFile,rename,rm,chmod} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {Server} from '@modelcontextprotocol/sdk/server/index.js'
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
import {ListToolsRequestSchema,CallToolRequestSchema} from '@modelcontextprotocol/sdk/types.js'
export function endpoint(value){const u=new URL(value||'http://127.0.0.1:8788/mcp');if(u.username||u.password||u.search||u.hash||!(u.protocol==='https:'||u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname)))throw Error('MCP URL must use HTTPS, or HTTP on localhost for local testing');return u}
export function sameOrigin(value,base){const u=new URL(value);if(u.origin!==base.origin||u.username||u.password||u.hash)throw Error('OAuth endpoint must belong to this MCP origin');return u.href}
const scopes='profile:read trips:read availability:read budget:read trips:write'
const signal=()=>AbortSignal.timeout(20000)
async function json(url,options={}){const r=await fetch(url,{...options,redirect:'error',signal:signal()});let v;try{v=await r.json()}catch{throw Error('The server did not return JSON')}if(!r.ok)throw Error(v.error_description||v.message||v.error||'Connection failed');return v}
async function tokenRequest(url,fields){return json(url,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)})}
async function storePath(url){const directory=process.env.CEMS_MCP_CONFIG_DIR||join(homedir(),'.config','cems-travel');await mkdir(directory,{recursive:true,mode:0o700});return join(directory,createHash('sha256').update(url.href).digest('hex')+'.json')}
async function save(path,value){const temp=path+'.'+randomBytes(8).toString('hex');await writeFile(temp,JSON.stringify(value),{mode:0o600,flag:'wx'});await rename(temp,path);await chmod(path,0o600)}
async function load(path){try{return JSON.parse(await readFile(path,'utf8'))}catch(e){if(e.code==='ENOENT')throw Error('Run cems-travel-mcp login first');throw e}}
function openBrowser(url){const cmd=process.platform==='darwin'?'open':process.platform==='win32'?'rundll32':'xdg-open',args=process.platform==='win32'?['url.dll,FileProtocolHandler',url]:[url];const child=spawn(cmd,args,{stdio:'ignore'});child.on('error',()=>console.error('Open the authorization URL above in your browser.'));child.unref()}
export async function login(url,path){
 const metadata=await json(new URL('/.well-known/oauth-authorization-server',url)),register=sameOrigin(metadata.registration_endpoint,url),authorize=sameOrigin(metadata.authorization_endpoint,url),token=sameOrigin(metadata.token_endpoint,url),revoke=metadata.revocation_endpoint?sameOrigin(metadata.revocation_endpoint,url):null
 if(!metadata.code_challenge_methods_supported?.includes('S256'))throw Error('The server must support PKCE S256')
 const verifier=randomBytes(48).toString('base64url'),challenge=createHash('sha256').update(verifier).digest('base64url'),state=randomBytes(24).toString('base64url')
 let finish,rejectResult;const received=new Promise((resolve,reject)=>{finish=resolve;rejectResult=reject})
 const callback=createServer((req,res)=>{const u=new URL(req.url,'http://127.0.0.1');if(u.pathname!=='/callback'){res.writeHead(404).end();return}if(u.searchParams.get('state')!==state){res.writeHead(400).end('Invalid state');return}if(u.searchParams.has('error')){res.writeHead(400).end('Authorization declined. You may close this window.');rejectResult(Error('Authorization declined'));return}const code=u.searchParams.get('code');if(!code){res.writeHead(400).end('Missing code');return}res.writeHead(200,{'Content-Type':'text/plain;charset=utf-8','Cache-Control':'no-store'}).end('CEMS Travel 已授权，可以返回 AI 工具。');finish(code)})
 await new Promise(resolve=>callback.listen(0,'127.0.0.1',resolve));const redirect='http://127.0.0.1:'+callback.address().port+'/callback',timer=setTimeout(()=>rejectResult(Error('Authorization timed out')),300000)
 try{const client=await json(register,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client_name:'CEMS Travel · Desktop AI',redirect_uris:[redirect],grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'})});const u=new URL(authorize);u.search=new URLSearchParams({response_type:'code',client_id:client.client_id,redirect_uri:redirect,code_challenge:challenge,code_challenge_method:'S256',state,scope:scopes,resource:url.href}).toString();console.error('请在网页中登录并选择权限：\n'+u.href);if(process.env.CEMS_MCP_NO_OPEN!=='1')openBrowser(u.href);const code=await received,tokens=await tokenRequest(token,{grant_type:'authorization_code',client_id:client.client_id,code,code_verifier:verifier,redirect_uri:redirect,resource:url.href});await save(path,{resource:url.href,clientId:client.client_id,tokenEndpoint:token,revokeEndpoint:revoke,tokens,expiresAt:Date.now()+tokens.expires_in*1000});console.error('已连接。授权凭据仅保存在本机，可在网页使用指南撤销。')}finally{clearTimeout(timer);callback.closeAllConnections();await new Promise(resolve=>callback.close(resolve))}
}
async function credentials(url,path){const data=await load(path);if(data.resource!==url.href)throw Error('Account resource mismatch');sameOrigin(data.tokenEndpoint,url);if(data.expiresAt<Date.now()+60000){if(!data.tokens.refresh_token)throw Error('Session expired. Log in again.');data.tokens=await tokenRequest(data.tokenEndpoint,{grant_type:'refresh_token',client_id:data.clientId,refresh_token:data.tokens.refresh_token,resource:url.href});data.expiresAt=Date.now()+data.tokens.expires_in*1000;await save(path,data)}return data}
async function connect(url,path){const data=await credentials(url,path),client=new Client({name:'cems-travel-desktop',version:'0.1.0'});await client.connect(new StreamableHTTPClientTransport(url,{requestInit:{headers:{Authorization:'Bearer '+data.tokens.access_token}}}));return client}
export async function main(argv=process.argv.slice(2)){
 const command=argv[0]||'help';if(command==='help'){console.log('cems-travel-mcp login | status | logout | tools | stdio\nSet CEMS_MCP_URL to your CEMS MCP endpoint. Default: http://127.0.0.1:8788/mcp');return}
 const url=endpoint(process.env.CEMS_MCP_URL),path=await storePath(url)
 if(command==='login')return login(url,path)
 if(command==='logout'){const data=await load(path);if(data.revokeEndpoint)await tokenRequest(sameOrigin(data.revokeEndpoint,url),{client_id:data.clientId,token:data.tokens.refresh_token||data.tokens.access_token});await rm(path,{force:true});console.error('已退出并撤销连接。');return}
 if(command==='status'||command==='tools'){const client=await connect(url,path);try{const result=await client.listTools();console.log(JSON.stringify(command==='tools'?result:{connected:true,resource:url.href,tools:result.tools.map(t=>t.name)},null,2))}finally{await client.close()}return}
 if(command!=='stdio')throw Error('Unknown command. Run help.')
 const server=new Server({name:'cems-travel-connector',version:'0.1.0'},{capabilities:{tools:{}}})
 // A fresh HTTP client for each operation permits token refresh during long AI sessions.
 async function invoke(fn){const client=await connect(url,path);try{return await fn(client)}finally{await client.close()}}
 server.setRequestHandler(ListToolsRequestSchema,()=>invoke(client=>client.listTools()))
 server.setRequestHandler(CallToolRequestSchema,request=>invoke(client=>client.callTool(request.params)))
 await server.connect(new StdioServerTransport())
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(error=>{console.error('CEMS Travel: '+error.message);process.exitCode=1})

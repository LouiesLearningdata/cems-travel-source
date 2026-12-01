import { lookup } from 'node:dns/promises'
import type { LookupAddress } from 'node:dns'
import { isIP, type LookupFunction } from 'node:net'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'

export class CalendarReadError extends Error {
 constructor(public status:number,message:string){super(message)}
}
export function publicCalendarIPv4(address:string):boolean {
 if(isIP(address)!==4)return false
 const [a,b,c]=address.split('.').map(Number)
 return !(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===168||b===0||b===2)||a===100&&b>=64&&b<=127||a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113)
}
export function calendarTarget(raw:string):URL {
 let url:URL
 try{url=new URL(raw)}catch{throw new CalendarReadError(400,'Enter a valid published ICS calendar URL.')}
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.port&&!['80','443'].includes(url.port)||url.hostname.includes(':')||raw.length>2000||isIP(url.hostname)&&!publicCalendarIPv4(url.hostname))throw new CalendarReadError(400,'Use a public HTTP or HTTPS calendar URL without login credentials or a custom port.')
 return url
}
export async function calendarAddress(url:URL,resolve:(host:string)=>Promise<LookupAddress[]>=host=>lookup(host,{all:true,family:4})):Promise<string>{
 if(isIP(url.hostname)){if(!publicCalendarIPv4(url.hostname))throw new CalendarReadError(400,'This calendar host is not publicly accessible.');return url.hostname}
 let addresses:LookupAddress[]
 let timer:ReturnType<typeof setTimeout>|undefined
 try{addresses=await Promise.race([resolve(url.hostname),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('DNS timeout')),6000)})])}catch{throw new CalendarReadError(502,'The calendar host could not be resolved. Check the published subscription URL.')}finally{if(timer)clearTimeout(timer)}
 if(!addresses.length||addresses.some(row=>!publicCalendarIPv4(row.address)))throw new CalendarReadError(400,'This calendar host is not publicly accessible.')
 return addresses[0].address
}
const MAX_BYTES=2*1024*1024
async function fetchHop(url:URL,address:string,remaining:number):Promise<{status:number;location:string;body:string}>{
 // Keep the original hostname for Host/SNI/certificate checks, but pin the validated
 // address for the connection. A later DNS change cannot redirect this request inward.
 const pinned:LookupFunction=(_host,options,callback)=>{if(options.all)callback(null,[{address,family:4}]);else callback(null,address,4)}
 return new Promise((resolve,reject)=>{
  const send=url.protocol==='https:'?httpsRequest:httpRequest
  const req=send(url,{lookup:pinned,signal:AbortSignal.timeout(Math.max(1,Math.min(8000,remaining))),headers:{Accept:'text/calendar,text/plain;q=0.9','User-Agent':'CEMS-Travel-Calendar/1.0'},maxHeaderSize:16384},response=>{
   const status=response.statusCode||502,location=response.headers.location||''
   if(status>=300&&status<400){response.resume();resolve({status,location,body:''});return}
   if(status<200||status>=300){response.resume();reject(new CalendarReadError(502,'The calendar provider returned an error. Check that the subscription link is public.'));return}
   let size=0;const chunks:Buffer[]=[]
   response.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>MAX_BYTES){response.destroy();reject(new CalendarReadError(413,'This calendar is too large. Publish a smaller semester calendar.'))}else chunks.push(chunk)})
   response.on('end',()=>resolve({status,location,body:Buffer.concat(chunks).toString('utf8')}));response.on('error',reject)
  })
  req.on('error',reject);req.end()
 })
}
export async function readPublishedCalendar(raw:string){
 let target=calendarTarget(raw);const deadline=Date.now()+22000
 for(let hop=0;hop<4;hop++){
  if(Date.now()>=deadline)throw new CalendarReadError(504,'The calendar provider took too long. Try again shortly.')
  const address=await calendarAddress(target),result=await fetchHop(target,address,deadline-Date.now())
  if(result.status>=300&&result.status<400){if(!result.location)throw new CalendarReadError(502,'The calendar provider returned an invalid redirect.');target=calendarTarget(new URL(result.location,target).toString());continue}
  if(!/BEGIN:VCALENDAR/i.test(result.body)||!/END:VCALENDAR/i.test(result.body))throw new CalendarReadError(422,'This link is not an ICS calendar. Use the published calendar subscription or export link.')
  const eventCount=(result.body.match(/^BEGIN:VEVENT/gim)||[]).length
  if(!eventCount)throw new CalendarReadError(422,'The published calendar contains no events.')
  const calendarName=(/^(?:X-WR-CALNAME|NAME)[^:]*:(.+)$/im.exec(result.body)?.[1]?.trim()||target.hostname).slice(0,100)
  return{url:target.toString(),calendarName,eventCount,ics:result.body,subscription:null}
 }
 throw new CalendarReadError(502,'The calendar link redirects too many times. Use its final published ICS URL.')
}

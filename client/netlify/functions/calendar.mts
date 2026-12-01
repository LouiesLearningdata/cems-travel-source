import { CalendarReadError,readPublishedCalendar } from '../lib/calendar-fetch.mts'

/** Read-only presentation calendar fetch. No account, subscription or profile writes. */
export default async function calendar(request:Request):Promise<Response>{
 const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}
 const send=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers})
 if(request.method!=='POST')return send({error:{code:'method_not_allowed',message:'Use POST to read a calendar link.'}},405)
 try{
  const text=await request.text();if(text.length>8192)throw new CalendarReadError(413,'The calendar request is too large.')
  let body:unknown;try{body=JSON.parse(text)}catch{throw new CalendarReadError(400,'Send a calendar URL as JSON.')}
  const url=typeof body==='object'&&body!==null&&'url'in body&&typeof body.url==='string'?body.url.trim():''
  if(!url)throw new CalendarReadError(400,'Enter a published ICS calendar URL.')
  return send(await readPublishedCalendar(url))
 }catch(error){const known=error instanceof CalendarReadError;return send({error:{code:'calendar_read_failed',message:known?error.message:'The calendar provider could not be reached. Check the published subscription URL and retry.'}},known?error.status:502)}
}

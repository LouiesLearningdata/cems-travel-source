import test from 'node:test'
import assert from 'node:assert/strict'
import handler from '../netlify/functions/calendar.mts'
import { calendarAddress,calendarTarget,publicCalendarIPv4 } from '../netlify/lib/calendar-fetch.mts'

test('calendar reads reject credentials, nonpublic addresses and alternative IP encodings before making a request',()=>{
 for(const url of ['file:///etc/passwd','ftp://calendar.example/test','http://localhost:8787/calendar','https://name:password@calendar.example/test','http://127.0.0.1/calendar','http://2130706433','http://0x7f000001','http://10.0.0.2','http://169.254.169.254/','http://[::1]/','http://[::ffff:127.0.0.1]/'])assert.throws(()=>calendarTarget(url),undefined,url)
 for(const ip of ['0.0.0.0','10.1.1.1','127.0.0.1','169.254.169.254','172.20.0.1','192.168.1.1','100.64.1.1','198.18.1.1','224.0.0.1','::1'])assert.equal(publicCalendarIPv4(ip),false,ip)
 assert.equal(publicCalendarIPv4('8.8.8.8'),true);assert.equal(calendarTarget('https://calendar.example/schedule.ics?key=published').hostname,'calendar.example')
})
test('every DNS answer and redirect destination must remain public; the validated address is available to pin the connection',async()=>{
 const url=calendarTarget('https://calendar.example/schedule.ics'),publicRecord={address:'8.8.8.8',family:4}
 assert.equal(await calendarAddress(url,async()=>[publicRecord]),publicRecord.address)
 await assert.rejects(calendarAddress(url,async()=>[publicRecord,{address:'127.0.0.1',family:4}]),/not publicly/)
 await assert.rejects(calendarAddress(url,async()=>[]),/not publicly/)
 await assert.rejects(calendarAddress(url,async()=>{throw Error('DNS')}),/resolved/)
 assert.throws(()=>calendarTarget(new URL('http://169.254.169.254/latest',url).toString()))
})
test('the read-only public handler validates methods and payloads and never reflects credentials or headers',async()=>{
 const make=(body,method='POST')=>new Request('https://cems-travel.netlify.app/.netlify/functions/calendar',{method,...(method==='POST'?{body}:{}),headers:{'x-private-key':'must-not-echo'}})
 assert.equal((await handler(make('', 'GET'))).status,405)
 for(const [body,status]of[['bad json',400],['{}',400],['x'.repeat(9000),413],[JSON.stringify({url:'http://127.0.0.1/'}),400]]){const response=await handler(make(body));assert.equal(response.status,status);assert.equal(response.headers.get('Cache-Control'),'no-store');assert.ok(!(await response.text()).includes('must-not-echo'))}
})

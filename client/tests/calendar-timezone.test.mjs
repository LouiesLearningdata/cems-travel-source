import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from '../node_modules/esbuild/lib/main.js'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
const root=fileURLToPath(new URL('..',import.meta.url)),folder=await mkdtemp(join(tmpdir(),'cems-calendar-zone-')),output=join(folder,'parse.mjs')
await build({entryPoints:[resolve(root,'src/utils/parseIcs.ts')],bundle:true,platform:'node',format:'esm',outfile:output,alias:{'@/constants':resolve(root,'src/constants.ts')}})
const {parseIcsText}=await import(pathToFileURL(output).href)
const wrap=body=>'BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nSUMMARY:Example course\n'+body+'\nEND:VEVENT\nEND:VCALENDAR'
test('UTC feeds use the chosen exchange timezone, including its summer offset and date boundary',()=>{const winter=parseIcsText(wrap('DTSTART:20261118T080000Z\nDTEND:20261118T100000Z'),'Europe/Zurich')[0];assert.equal(winter.start_time,'09:00');assert.equal(winter.end_time,'11:00');const summer=parseIcsText(wrap('DTSTART:20260718T080000Z\nDTEND:20260718T100000Z'),'Europe/Zurich')[0];assert.equal(summer.start_time,'10:00');const midnight=parseIcsText(wrap('DTSTART:20261118T233000Z\nDTEND:20261119T003000Z'),'Europe/Zurich')[0];assert.equal(midnight.schedule_date,'2026-11-19');assert.equal(midnight.start_time,'00:30')})
test('named source timezones and recurring local courses retain the correct exchange clock time',async()=>{try{const newYork=parseIcsText(wrap('DTSTART;TZID=America/New_York:20260316T090000\nDTEND;TZID=America/New_York:20260316T100000'),'Europe/Zurich')[0];assert.equal(newYork.start_time,'14:00');const recurring=parseIcsText(wrap('DTSTART;TZID=Europe/Zurich:20261020T090000\nDTEND;TZID=Europe/Zurich:20261020T110000\nRRULE:FREQ=WEEKLY;COUNT=3'),'Europe/Zurich');assert.deepEqual(recurring.map(r=>r.schedule_date),['2026-10-20','2026-10-27','2026-11-03']);assert.ok(recurring.every(r=>r.start_time==='09:00'&&r.end_time==='11:00'))}finally{await rm(folder,{recursive:true,force:true})}})

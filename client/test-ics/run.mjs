import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = dirname(fileURLToPath(import.meta.url))
execSync(
  `./node_modules/.bin/esbuild src/utils/parseIcs.ts --format=esm --outfile=${join(dir, 'parseIcs.mjs')}`,
  { cwd: join(dir, '..'), stdio: 'inherit' },
)

const { parseIcsText, sectionsFromTimeRange } = await import('./parseIcs.mjs')

const ics = readFileSync(join(dir, 'sample.ics'), 'utf8')
const acts = parseIcsText(ics)
console.log(JSON.stringify(acts.map(a => ({
  name: a.activity_name, date: a.schedule_date,
  start: a.start_time || '', end: a.end_time || '', allDay: a.all_day,
  loc: a.location || '', type: a.type || ''
})), null, 1))

console.log('09:30-11:00 =>', JSON.stringify(sectionsFromTimeRange('09:30', '11:00')))
console.log('21:00-22:00 =>', JSON.stringify(sectionsFromTimeRange('21:00', '22:00')))
console.log('06:00-07:00 =>', JSON.stringify(sectionsFromTimeRange('06:00', '07:00')))
console.log('10:30-10:45 =>', JSON.stringify(sectionsFromTimeRange('10:30', '10:45')))
console.log('23:00-01:00 =>', JSON.stringify(sectionsFromTimeRange('23:00', '01:00')))

/**
 * Local-only demo for the Iceland "Meet along the way" short. Fresh PGlite data, then seeds:
 *  - Zeming's Iceland trip 5–10 Nov 2026 (Reykjavík; Golden Circle tour on 8 Nov until 20:00; 9 Nov free),
 *  - K同学's discovery windows in Reykjavík (5 Nov evening, and from 8 Nov evening).
 * Windows end on 31 Dec so the local discovery query (end_at > real now) still lists them while replaying 5–9 Nov.
 * Run from the repo root: node --import ./server/node_modules/tsx/dist/loader.mjs video/scripts/serve-iceland.mts
 */
import { spawn } from 'node:child_process'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openDatabase } from '../../server/local-preview/database.js'
import { startPreviewData } from '../../server/local-preview/server.js'
import { blankOnboarding } from '../../server/shared/onboarding.js'
import { newTrip, type PlanItem } from '../../server/shared/travel.js'

const root = fileURLToPath(new URL('../../', import.meta.url))
const folder = join(root, 'video', '.demo-iceland')
const clientPort = '4310', agentPort = '8803'
const expires = new Date(Date.now() + 8 * 3600000).toISOString()
await rm(folder, { recursive: true, force: true })
await mkdir(folder, { recursive: true, mode: 0o700 })
{
  const database = await openDatabase(folder, expires)
  await database.db.query(`INSERT INTO public.cems_discovery_window(uid,display_name,city_name,country_code,city_key,start_at,end_at,time_zone)
    VALUES ('demo-classmate-k','K同学','Reykjavík','IS','IS:reykjavík','2026-11-05T21:00:00Z','2026-12-31T22:00:00Z','Atlantic/Reykjavik')`)
  await database.db.query("UPDATE public.profiles SET nickname='Zeming' WHERE uid=$1", ['local-preview-user'])
  // ICELAND_MATCHED=1: after the aurora night both sides agreed to match plans (an accepted encounter), so free-together times show.
  if (process.env.ICELAND_MATCHED === '1') {
    const k = await database.db.query<{ id: string }>("SELECT id FROM public.cems_discovery_window WHERE uid='demo-classmate-k'")
    await database.db.query("UPDATE public.cems_discovery_window SET details=$1 WHERE uid='demo-classmate-k'", [{ itinerary: 'In Reykjavík until 9 Nov · Snæfellsnes day trip on 9 Nov', contact: 'WeChat' }])
    const me = await database.db.query<{ id: string }>(`INSERT INTO public.cems_discovery_window(uid,display_name,city_name,country_code,city_key,start_at,end_at,time_zone,details)
      VALUES ('local-preview-user','Zeming','Reykjavík','IS','IS:reykjavík','2026-11-05T17:00:00Z','2026-12-31T22:00:00Z','Atlantic/Reykjavik',$1) RETURNING id`, [{ itinerary: 'Golden Circle tour on 8 Nov, back 20:00 · free from 21:00 · free all day 9 Nov', contact: 'WeChat' }])
    await database.db.query("INSERT INTO public.cems_encounter(from_window_id,to_window_id,requester_uid,status,activity,message) VALUES($1,$2,'local-preview-user','accepted','chat',$3)", [me.rows[0]!.id, k.rows[0]!.id, 'Thanks for the aurora! Shall we match our plans for the rest of the week?'])
  }
  await database.close()
}
const preview = await startPreviewData(folder, expires, 0)
const api = 'http://127.0.0.1:' + preview.port
const env = { ...process.env, NODE_ENV: 'development', LOCAL_TEST_MODE: 'true', LOCAL_TEST_UID: preview.uid, LOCAL_TEST_UIDS: JSON.stringify([preview.uid]), LOCAL_TEST_EXPIRES_AT: expires, CEMS_SERVICE_KEY: '' }
const agent = spawn(process.execPath, ['--import', './node_modules/tsx/dist/loader.mjs', 'src/index.ts'], { cwd: join(root, 'server'), env: { ...env, PORT: agentPort, LOCAL_PREVIEW_DATA_PORT: String(preview.port) }, stdio: 'inherit' })
const frontend = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', clientPort, '--strictPort'], {
  cwd: join(root, 'client'), stdio: 'inherit',
  env: { ...env, VITE_API_URL: 'http://127.0.0.1:' + agentPort, VITE_LOCAL_PREVIEW_DATA_URL: api, VITE_LOCAL_PREVIEW: 'true', VITE_LOCAL_TEST_MODE: 'true', VITE_LOCAL_TEST_UID: preview.uid,
    VITE_LOCAL_TEST_USERNAME: preview.username, VITE_LOCAL_TEST_ACCOUNTS: JSON.stringify([{ uid: preview.uid, username: preview.username, nickname: 'Zeming' }]), VITE_LOCAL_TEST_EXPIRES_AT: expires },
})
const stop = async () => { agent.kill(); frontend.kill(); await preview.close(); process.exit(0) }
process.on('SIGINT', stop); process.on('SIGTERM', stop)

let token = ''
async function request(path: string, body?: unknown) {
  const response = await fetch(api + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
  const content = await response.json()
  if (!response.ok) throw Error(path + ' returned ' + response.status + ' ' + JSON.stringify(content))
  return content
}
token = (await request('/auth/login', { username: preview.username, password: 'password' })).access_token
const profile = { ...blankOnboarding(), homeSchool: 'Tsinghua University', hostSchool: 'University of St. Gallen', hostCity: 'St. Gallen', hostCountryCode: 'CH', timeZone: 'Europe/Zurich', phase: 'arrived', startDate: '2026-09-01', endDate: '2027-01-20', calendarStatus: 'no_courses' }
let version = 0
for (let step = 0; step < 5; step++) version = (await request('/onboarding/save', { profile, step, version, confirm: true })).version
await request('/onboarding/finish', { version })

const stop0 = (date: string, start: string, durationMinutes: number, name: string, latitude: number | null = null, longitude: number | null = null): PlanItem => ({
  id: (date.slice(5) + '-' + name).toLowerCase().replace(/[^a-z0-9-]+/g, '-'), placeId: null, name, date, start, durationMinutes, latitude, longitude, locked: false, note: '', reason: '',
  source: { name: 'Traveller plan', url: '', checkedAt: '2026-11-01T18:00:00Z', kind: 'traveler' }, transport: { mode: 'public', minutes: null, basis: '', checkedAt: '' },
})
const trip = newTrip('custom', '2026-11-05', '2026-11-10')
Object.assign(trip, {
  title: 'Iceland', timeZone: 'Atlantic/Reykjavik', currency: 'EUR', travelerCount: 3, memberCountConfirmed: true, departure: 'Reykjavík', pace: 'active', interests: ['aurora', 'nature', 'photography'],
  customDestination: { city: 'Reykjavík', country: 'IS', timeZone: 'Atlantic/Reykjavik', latitude: 64.1466, longitude: -21.9426 },
  notes: 'Zeming in Reykjavík on 5 Nov; Haowen and Xing on the south coast until 6 Nov. Haowen and Xing fly back on 9 Nov.',
  itinerary: [
    stop0('2026-11-05', '10:00', 90, 'Reykjavík · Hallgrímskirkja', 64.1417, -21.9266),
    stop0('2026-11-05', '13:00', 120, 'Reykjavík · Harpa & Sun Voyager', 64.1503, -21.9327),
    stop0('2026-11-05', '16:00', 90, 'Reykjavík · Perlan', 64.1292, -21.9188),
    stop0('2026-11-06', '09:00', 600, 'South coast · Seljalandsfoss & Skógafoss', 63.6156, -19.9886),
    stop0('2026-11-07', '10:00', 360, 'Reykjanes · Blue Lagoon', 63.8804, -22.4495),
    stop0('2026-11-08', '08:00', 720, 'Golden Circle tour · back in Reykjavík 20:00', 64.2559, -21.1299),
    stop0('2026-11-08', '20:00', 60, 'Guesthouse · cook dinner together', 64.1436, -21.9116),
    stop0('2026-11-10', '10:00', 60, 'Keflavík airport', 63.985, -22.6056),
  ],
})
const saved = (await request('/rpc/cems_save_trip', { p_id: null, p_version: 0, p_data: trip, p_group_id: null })).data
const base = 'http://127.0.0.1:' + clientPort + '/#/travel/' + saved.id
const links = { trip: saved.id, nov5: base + '?tab=overview&now=2026-11-05T17:40', nov7: base + '?tab=overview&now=2026-11-07T21:10', encountersNow: '2026-11-05T17:40' }
await writeFile(join(folder, 'links.json'), JSON.stringify(links, null, 2))
console.log('\nDEMO READY\n' + JSON.stringify(links, null, 2))

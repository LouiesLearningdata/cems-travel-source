/**
 * Local-only demo for recording the Swiss video. Starts the local preview (PGlite + agent + Vite) on 127.0.0.1
 * with a fresh data folder, then seeds:
 *  - the Swiss trip 8–12 Oct 2026 as originally planned (Jungfrau region on 10 Oct, Zermatt on 11 Oct),
 *  - group gear (Haowen: drone, Xing: camera, Zeming: hiking poles, everyone: rain shell),
 *  - a discovery window published by K同学 and S同学 for Grindelwald covering 12 Oct.
 * Nothing here touches CloudBase or production data. Run from the repo root:
 *   node --import ./server/node_modules/tsx/dist/loader.mjs video/scripts/serve-demo.mts
 * Replay a moment with ?now=, e.g. http://127.0.0.1:4300/#/travel/<id>?now=2026-10-09T22:15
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
const folder = join(root, 'video', '.demo-data')
const clientPort = '4300', agentPort = '8793'
const expires = new Date(Date.now() + 8 * 3600000).toISOString()
await rm(folder, { recursive: true, force: true })
await mkdir(folder, { recursive: true, mode: 0o700 })

let groupId = 0
// Classmates' published discovery window. Their own accounts are not part of this demo; only what discovery shows publicly.
{
  const database = await openDatabase(folder, expires)
  await database.db.query(`INSERT INTO public.cems_discovery_window(uid,display_name,city_name,country_code,city_key,start_at,end_at,time_zone)
    VALUES ('demo-classmate-k','K同学','Grindelwald','CH','CH:grindelwald','2026-10-11T06:00:00Z','2026-12-31T22:00:00Z','Europe/Zurich'),
           ('demo-classmate-s','S同学','Grindelwald','CH','CH:grindelwald','2026-10-11T06:00:00Z','2026-12-31T22:00:00Z','Europe/Zurich')`)
  await database.db.query("UPDATE public.profiles SET nickname='Zeming' WHERE uid=$1", ['local-preview-user'])
  // Group calendar (simulated timetables). Everyone is free 8–12 Oct; 13–19 Oct has classes, so the Agent picks 8–12.
  const me = 'local-preview-user', haowen = 'demo-haowen', xing = 'demo-xing'
  for (const [uid, name] of [[haowen, 'Haowen'], [xing, 'Xing']]) await database.db.query('INSERT INTO public.profiles(uid,nickname) VALUES($1,$2) ON CONFLICT(uid) DO UPDATE SET nickname=excluded.nickname', [uid, name])
  const g = await database.db.query<{ id: number }>("INSERT INTO public.group_info(group_name,invite_code,owner_id) VALUES('CEMS 瑞士小队','SWS810',$1) RETURNING id", [haowen])
  const gid = g.rows[0]!.id
  for (const uid of [haowen, me, xing]) await database.db.query('INSERT INTO public.group_member(group_id,user_id) VALUES($1,$2)', [gid, uid])
  // weekday (0=Sun): [startMin,endMin] blocks per member
  const week: Record<string, Record<number, [number, number][]>> = {
    [me]: { 1: [[555, 780]], 2: [[555, 780], [1020, 1080]], 3: [[555, 780]], 4: [[780, 1020]] },
    [haowen]: { 1: [[540, 840]], 2: [[600, 720]], 3: [[540, 840]], 5: [[600, 780]] },
    [xing]: { 1: [[480, 720]], 2: [[480, 1020]], 4: [[480, 720]], 5: [[480, 720]] },
  }
  const fullDay: Record<string, string[]> = { [me]: ['2026-10-03', '2026-10-17', '2026-10-24'], [haowen]: ['2026-10-04', '2026-10-18', '2026-10-25'], [xing]: ['2026-10-03', '2026-10-04', '2026-10-31'] }
  let sid = 1
  for (let d = 1; d <= 31; d++) {
    const date = `2026-10-${String(d).padStart(2, '0')}`
    if (d >= 8 && d <= 12) continue
    const wd = new Date(date + 'T12:00:00Z').getUTCDay()
    for (const uid of [me, haowen, xing]) {
      const blocks: [number, number][] = fullDay[uid]!.includes(date) ? [[0, 1440]] : (week[uid]![wd] || [])
      // Exam week 13–16 Oct: longer days for everyone
      const extra: [number, number][] = d >= 13 && d <= 16 && wd >= 1 && wd <= 5 ? [[840, 1080]] : []
      for (const [a, b] of [...blocks, ...extra]) {
        await database.db.query('INSERT INTO public.schedule_busy(user_id,weekday,section,schedule_id,schedule_date,start_min,end_min,source_type) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [uid, wd, sid % 12, sid, date, a, b, 'manual']); sid++
      }
    }
  }
  const prop = await database.db.query<{ id: number }>("INSERT INTO public.travel_proposal(group_id,proposer_id,destination,start_date,end_date,note) VALUES($1,$2,'瑞士深度旅行','2026-10-08','2026-10-12',$3) RETURNING id", [gid, haowen, 'Suggested by the group agent: all three free, driest mid-October window (2021–25 avg 2.6 mm/day).'])
  await database.db.query("INSERT INTO public.travel_response(proposal_id,user_id,response) VALUES($1,$2,'accepted')", [prop.rows[0]!.id, xing])
  groupId = gid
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

const stop0 = (date: string, start: string, durationMinutes: number, name: string, latitude: number, longitude: number, note = ''): PlanItem => ({
  id: (date.slice(5) + '-' + name).toLowerCase().replace(/[^a-z0-9-]+/g, '-'), placeId: null, name, date, start, durationMinutes, latitude, longitude, locked: false, note, reason: '',
  source: { name: 'Traveller plan', url: '', checkedAt: '2026-10-01T18:00:00Z', kind: 'traveler' }, transport: { mode: 'public', minutes: null, basis: '', checkedAt: '' },
})
const trip = newTrip('swiss', '2026-10-08', '2026-10-12')
Object.assign(trip, {
  title: 'Switzerland with friends', travelerCount: 3, memberCountConfirmed: true, departure: 'Zürich', pace: 'active', interests: ['hiking', 'photography', 'lakes'],
  notes: 'Xing from Vienna by bus · Haowen from Barcelona by plane · Zeming from St. Gallen by train. Meet in Zürich.',
  itinerary: [
    stop0('2026-10-08', '09:00', 45, 'Zürich HB · meet up', 47.3779, 8.5403),
    stop0('2026-10-08', '11:00', 120, 'Mount Rigi', 47.0568, 8.4852),
    stop0('2026-10-08', '13:30', 90, 'Lake Lucerne cruise', 47.0502, 8.3093),
    stop0('2026-10-08', '16:30', 45, 'Lungern', 46.7858, 8.1596),
    stop0('2026-10-08', '18:00', 60, 'Interlaken', 46.6863, 7.8632),
    stop0('2026-10-09', '09:00', 60, 'Lauterbrunnen', 46.5935, 7.9091),
    stop0('2026-10-09', '11:00', 90, 'Mürren', 46.5590, 7.8925),
    stop0('2026-10-09', '13:30', 60, 'Gimmelwald', 46.5468, 7.8916),
    stop0('2026-10-09', '15:00', 45, 'Wengen', 46.6083, 7.9220),
    stop0('2026-10-09', '16:30', 45, 'Kleine Scheidegg', 46.5853, 7.9614),
    stop0('2026-10-09', '18:00', 60, 'Grindelwald village', 46.6242, 8.0414),
    stop0('2026-10-10', '10:00', 120, 'Interlaken · Harder Kulm', 46.6970, 7.8515),
    stop0('2026-10-10', '13:30', 120, 'Lake Brienz cruise', 46.7377, 7.9548),
    stop0('2026-10-10', '16:00', 60, 'Brienz', 46.7547, 8.0386),
    stop0('2026-10-11', '10:30', 60, 'Zermatt', 46.0207, 7.7491),
    stop0('2026-10-11', '13:00', 180, 'Sunnegga hike', 46.0167, 7.7700),
    stop0('2026-10-11', '18:00', 60, 'Matterhorn sunset viewpoint', 46.0190, 7.7450),
    stop0('2026-10-12', '07:00', 60, 'Matterhorn sunrise viewpoint', 46.0190, 7.7450),
    stop0('2026-10-12', '13:00', 150, 'Grindelwald First', 46.6597, 8.0547),
    stop0('2026-10-12', '19:00', 60, 'Zürich HB · goodbye', 47.3779, 8.5403),
  ],
  groupGear: [
    { id: 'drone', item: 'Drone', owner: 'Haowen', ownerUid: 'demo-haowen', packed: true },
    { id: 'camera', item: 'Camera', owner: 'Xing', ownerUid: 'demo-xing', packed: true },
    { id: 'poles', item: 'Hiking poles ×2', owner: 'Zeming', ownerUid: preview.uid, packed: false },
    { id: 'shell', item: 'Rain shell + fleece', owner: 'Everyone', packed: false },
  ],
})
const saved = (await request('/rpc/cems_save_trip', { p_id: null, p_version: 0, p_data: trip, p_group_id: null })).data
const base = 'http://127.0.0.1:' + clientPort + '/#/travel/' + saved.id
const links = { trip: saved.id, planning: base + '?tab=overview&now=2026-10-01T20:00', weatherAlert: base + '?tab=overview&now=2026-10-09T22:15', zermattHourly: base + '?tab=plan&day=2026-10-10&now=2026-10-10T12:30', classmates: base + '?tab=overview&now=2026-10-11T21:00', group: 'http://127.0.0.1:' + clientPort + '/#/group/' + groupId + '?now=2026-10-01T20:00', login: 'username local-test / password password' }
await writeFile(join(root, 'video', '.demo-data', 'links.json'), JSON.stringify(links, null, 2))
console.log('\nDEMO READY\n' + JSON.stringify(links, null, 2))

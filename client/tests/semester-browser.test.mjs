// Runs the actual production Vue view in Chromium with isolated service ports.
// No account, credential, cloud record or supplier request is created by this test.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile, mkdtemp, rm, mkdir } from 'node:fs/promises'
import { join, dirname, resolve, extname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { build } from '../node_modules/esbuild/lib/main.js'
import { parse, compileScript, compileStyle } from '../node_modules/@vue/compiler-sfc/dist/compiler-sfc.cjs.js'
const { chromium } = await import(process.env.CEMS_PLAYWRIGHT_PATH || 'playwright')
const root = fileURLToPath(new URL('..', import.meta.url)), folder = await mkdtemp(join(tmpdir(), 'cems-semester-browser-'))
const screenshots = resolve(root, '../.build/semester')
const mocks = {
  'test:semester': `import {reactive} from 'vue'; export const state={auth:reactive({uid:'local-a',nickname:'Local user'}),records:new Map(JSON.parse(localStorage.getItem('fixture-semesters')||'[]')),saves:[],failNext:false,hold:null}; window.__semesterTest=state;`,
  '@/stories/service':`export const routeReleases=async()=>[];export const storyError=e=>e.message;`,
  '@/utils/mapTile':`export const resolveTileConfig=async()=>({cfg:{url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1cAAAAASUVORK5CYII=',attribution:'Google Maps test fixture',maxZoom:19}});`,
  '@/utils/places':`export async function searchPlace({text},signal){signal?.throwIfAborted();const city=/Cologne|科隆/.test(text)?{name:'Cologne',lat:50.938,lon:6.96}:/Iceland/.test(text)?{name:'Iceland',lat:64.14,lon:-21.94}:{name:text.includes('school')?'Local test school':'St. Gallen',lat:47.43,lon:9.38};return{source:'google',items:[{...city,placeId:'fixture-'+city.name,kind:'essential',address:text}]}}`,
  '@/stores/auth': `import {state} from 'test:semester'; export const useAuthStore=()=>state.auth;`,
  '@/team/service': `export const teamError=cause=>cause instanceof Error?cause.message:String(cause);`,
  '@/onboarding/ExchangeIdeas.vue': `export default {render(){return null}};`,
  '@/semester/service': `import {state} from 'test:semester'; import {parseSemester} from '../../../server/shared/semester'; const copy=v=>JSON.parse(JSON.stringify(v));
    export const semesterError=cause=>cause instanceof Error?cause.message:String(cause);
    export async function listSemesters(){const uid=state.auth.uid,rows=[...state.records.values()].filter(r=>r.ownerId===uid).map(r=>({id:r.id,version:r.version,status:r.status,title:r.data.title,city:r.data.city,startDate:r.data.startDate,endDate:r.data.endDate,updatedAt:r.updatedAt})); if(state.hold){const wait=state.hold;state.hold=null;await wait;}return copy(rows)}
    export const semesterGroups=async()=>[{id:1,name:'Study group'}], calendarVersion=async()=>1;
    export async function getSemester(id){const value=state.records.get(id);if(!value||value.ownerId!==state.auth.uid)throw Error('SEMESTER_NOT_FOUND');return copy(value)}
    export async function saveSemester(id,version,data,submit){if(state.failNext){state.failNext=false;throw Error('VERSION_CONFLICT')}parseSemester(data,submit);const old=state.records.get(id);if(old&&old.version!==version)throw Error('VERSION_CONFLICT');const record={id,ownerId:state.auth.uid,version:version+1,status:submit?'ready':'draft',data:copy(data),calendarVersion:1,updatedAt:new Date().toISOString(),shares:old?.shares||[]};state.records.set(id,record);localStorage.setItem('fixture-semesters',JSON.stringify([...state.records]));state.saves.push(copy(record));return copy(record)}
    export async function shareSemester(record,groupId,scopes){const current=state.records.get(record.id);current.version++;current.shares=[{teamId:'local-team',groupId,groupName:'Study group',version:1,scopes:copy(scopes),active:scopes.length>0}];localStorage.setItem('fixture-semesters',JSON.stringify([...state.records]));return copy(current)}
    export async function sharedSemesters(groupId){return [...state.records.values()].filter(r=>r.shares.some(s=>s.groupId===groupId&&s.active)).map(r=>({semesterId:r.id,ownerId:r.ownerId,version:r.version,title:r.data.title,city:r.data.city,timeZone:r.data.timeZone,startDate:r.data.startDate,endDate:r.data.endDate,scopes:r.shares[0].scopes,...(r.shares[0].scopes.includes('wishes')?{wishes:r.data.wishes}:{}),...(r.shares[0].scopes.includes('budget_ceiling')?{budgetCeiling:{currency:r.data.currency,availableMinor:r.data.budgetMinor===null?null:r.data.budgetMinor-r.data.reserveMinor}}:{})}))}`,
}
await build({ stdin: { contents: `import {createApp,h} from 'vue';import {createRouter,createMemoryHistory,RouterView} from 'vue-router';import Page from '@/views/SemesterView.vue';import {setLocale} from '@/i18n';import {state} from 'test:semester';import '@/styles/main.css'; const router=createRouter({history:createMemoryHistory(),routes:[{path:'/semester',component:Page},{path:'/home',component:{render:()=>h('p','Home')}},{path:'/schedule',component:{render:()=>h('p','Calendar')}}]});setLocale('en-US');window.__locale=setLocale;await router.push('/semester');await router.isReady();createApp({render:()=>h(RouterView)}).use(router).mount('#app');`, resolveDir: root, sourcefile: 'semester-browser-entry.ts', loader: 'ts' }, bundle: true, format: 'esm', platform: 'browser', outfile: join(folder, 'fixture.js'), define: { __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' }, plugins: [{ name: 'semester-browser', setup(builder) {
  builder.onResolve({ filter: /.*/ }, args => {
    if (args.path === './service' && args.importer.endsWith('/team/useScopedTask.ts')) return { path: '@/team/service', namespace: 'fixture' }
    if (Object.hasOwn(mocks, args.path)) return { path: args.path, namespace: 'fixture' }
    if(args.path==='leaflet/dist/leaflet.css')return{path:join(root,'node_modules/leaflet/dist/leaflet.css')}
    if (args.path === 'vue') return { path: join(root, 'node_modules/vue/dist/vue.runtime.esm-bundler.js') }
    if (args.path.startsWith('@/')) return { path: resolve(root, 'src', args.path.slice(2) + (extname(args.path) ? '' : args.path === '@/i18n' ? '/index.ts' : '.ts')) }
    if (args.path.endsWith('.css')) return { path: resolve(args.resolveDir, args.path), namespace: 'styles' }
  })
  builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: mocks[args.path], loader: 'ts', resolveDir: join(root, 'src/semester') }))
  builder.onLoad({ filter: /\.css$/ }, async args => ({ contents: `const style=document.createElement('style');style.textContent=${JSON.stringify(await readFile(args.path, 'utf8'))};document.head.append(style);`, loader: 'js' }))
  builder.onLoad({filter:/\.vue$/},async args=>{const{descriptor}=parse(await readFile(args.path,'utf8'));const scope='data-v-semester-'+Buffer.from(args.path).toString('hex').slice(-24);const script=compileScript(descriptor,{id:scope,inlineTemplate:true}).content.replace('export default','const __semesterComponent =');return{contents:script+'\n__semesterComponent.__scopeId='+JSON.stringify(scope)+';export default __semesterComponent;'+descriptor.styles.map(style=>`\n{const style=document.createElement('style');style.textContent=${JSON.stringify(compileStyle({source:style.content,filename:args.path,id:scope,scoped:!!style.scoped}).code)};document.head.append(style)}`).join(''),loader:'ts',resolveDir:dirname(args.path)}})
} }] })

test('production semester form saves drafts, confirms input, preserves conflicts, controls sharing and isolates account changes in Chromium', async () => {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost')
      if (url.pathname === '/') { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="app"></div><script type="module" src="/fixture.js"></script></html>'); return }
      if (url.pathname === '/fixture.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(await readFile(join(folder, 'fixture.js'))); return }
      const asset = resolve(root, 'public', '.' + url.pathname)
      if (url.pathname.startsWith('/brand/') && asset.startsWith(resolve(root, 'public') + '/')) { res.end(await readFile(asset)); return }
      res.statusCode = 404; res.end()
    } catch { res.statusCode = 404; res.end() }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const browser = await chromium.launch({headless:true,...(process.env.CEMS_CHROMIUM_PATH?{executablePath:process.env.CEMS_CHROMIUM_PATH}:{})}).catch(error=>{server.close();throw error}), page = await browser.newPage({ viewport: { width: 1365, height: 1000 } }), errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('dialog', dialog => dialog.accept())
  try {
    await page.goto('http://127.0.0.1:' + server.address().port)
    await page.getByRole('button', { name: 'Save private draft', exact: true }).waitFor()
    await page.locator('.semester-detail>summary').filter({hasText:'Semester and dates'}).click()
    await page.getByLabel('Semester title', { exact: true }).fill('Autumn brief')
    await page.getByRole('button', { name: 'Save private draft', exact: true }).click()
    await page.getByRole('status').filter({ hasText: 'Saved.' }).waitFor()
    assert.equal(await page.evaluate(() => window.__semesterTest.saves.length), 1)
    await page.getByRole('button', { name: 'Confirm my semester brief', exact: true }).click()
    await page.getByRole('alert').filter({ hasText: 'SEMESTER_INCOMPLETE' }).waitFor()
    await page.getByLabel('Exchange school', { exact: true }).fill('Local test school')
    await page.getByLabel('Base city', { exact: true }).fill('St. Gallen')
    await page.getByLabel('Country', { exact: true }).selectOption('CH')
    await page.getByLabel('Semester starts', { exact: true }).fill('2026-09-01')
    await page.getByLabel('Semester ends', { exact: true }).fill('2026-12-20')
    await page.locator('.semester-detail>summary').filter({hasText:'Budget and travel preferences'}).click()
    await page.getByLabel('Semester travel budget', { exact: false }).fill('2400.50')
    await page.getByLabel('Protected reserve', { exact: true }).fill('200')
    await page.getByRole('button', { name: 'Add city', exact: true }).click()
    await page.getByLabel('City or destination', { exact: true }).fill('Iceland')
    await page.getByLabel('Experience', { exact: true }).fill('Landscapes')
    await page.getByLabel('Budget estimate', { exact: false }).fill('1.001')
    await page.getByRole('button', { name: 'Confirm my semester brief', exact: true }).click()
    await page.getByRole('alert').filter({ hasText: 'INVALID_BUDGET' }).waitFor()
    assert.equal(await page.evaluate(() => window.__semesterTest.saves.length), 1)
    await page.getByLabel('Budget estimate', { exact: false }).fill('700')
    await page.waitForFunction(()=>document.querySelectorAll('.semester-map-pin.school').length===1&&document.querySelectorAll('.semester-map-pin.city').length===1)
    await page.getByRole('button', { name: 'Confirm my semester brief', exact: true }).click()
    await page.getByRole('status').filter({ hasText: 'Semester brief confirmed.' }).waitFor()
    const saved = await page.evaluate(() => window.__semesterTest.saves.at(-1))
    assert.equal(saved.data.budgetMinor, 240050); assert.equal(saved.data.wishes[0].estimateMinor, 70000); assert.equal(saved.data.calendarCoverage, 'unknown')
    assert.equal(saved.data.locations.school.name,'Local test school');assert.equal(saved.data.locations.city.name,'St. Gallen')
    await page.getByRole('button',{name:'Add city',exact:true}).click();await page.getByLabel('City or destination',{exact:true}).fill('Cologne');await page.getByRole('button',{name:'Move up Cologne',exact:true}).click();await page.getByRole('button',{name:'Save private draft',exact:true}).click();await page.waitForFunction(()=>window.__semesterTest.saves.at(-1).data.wishes[0].destination==='Cologne')
    await page.getByLabel('Choose an existing group', { exact: false }).selectOption('1')
    await page.getByLabel('Wishes and priorities', { exact: true }).check()
    await page.getByRole('button', { name: 'Save sharing', exact: true }).click()
    await page.getByRole('status').filter({ hasText: 'Sharing is saved' }).waitFor()
    await page.getByRole('button', { name: 'Revoke sharing', exact: true }).click()
    await page.getByRole('status').filter({ hasText: 'has been revoked' }).waitFor()
    await page.getByLabel('Private notes', { exact: true }).fill('Keep my unsaved words')
    await page.evaluate(() => { window.__semesterTest.failNext = true })
    await page.getByRole('button', { name: 'Save private draft', exact: true }).click()
    await page.getByRole('alert').filter({ hasText: 'VERSION_CONFLICT' }).waitFor()
    assert.equal(await page.getByLabel('Private notes', { exact: true }).inputValue(), 'Keep my unsaved words')
    await page.getByRole('button',{name:'Save private draft',exact:true}).click();await page.getByRole('status').filter({hasText:'Saved.'}).waitFor();await page.reload();await page.getByRole('button',{name:'Explore this city',exact:true}).first().waitFor();assert.equal(await page.locator('.semester-wish-name strong').first().innerText(),'Cologne');await page.locator('.semester-detail>summary').filter({hasText:'Budget and travel preferences'}).click();assert.equal(await page.getByLabel('Private notes',{exact:true}).inputValue(),'Keep my unsaved words')
    await page.evaluate(() => window.__locale('zh-CN'))
    assert.equal(await page.getByLabel('私人补充说明', { exact: true }).inputValue(), 'Keep my unsaved words')
    await mkdir(screenshots, { recursive: true }); await page.screenshot({ path: join(screenshots, 'desktop.png'), fullPage: true })
    await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: join(screenshots, 'mobile.png'), fullPage: true });await page.getByRole('button',{name:'地图',exact:true}).click();await page.screenshot({path:join(screenshots,'mobile-map.png')});assert.equal(await page.locator('.semester-map-column').isVisible(),true)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Mobile page must not overflow horizontally')
    await page.evaluate(() => { window.__semesterTest.hold = new Promise(resolve => { window.__releaseOldRead = resolve }) })
    await page.getByRole('button', { name: '重新载入', exact: true }).click()
    await page.evaluate(() => { window.__semesterTest.auth.uid = 'local-b' })
    await page.getByLabel('交换学校', { exact: true }).waitFor()
    await page.evaluate(() => window.__releaseOldRead())
    await page.waitForFunction(() => document.querySelector('input')?.value === '')
    assert.equal(await page.getByLabel('交换学校', { exact: true }).inputValue(), '')
    assert.deepEqual(errors, [])
  } catch(error) {console.error('PAGE ERRORS',errors);throw error} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); await rm(folder, { recursive: true, force: true }) }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../server/node_modules/esbuild/lib/main.js'
import { parse, compileScript } from '../node_modules/@vue/compiler-sfc/dist/compiler-sfc.cjs.js'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { newTrip } from '../../server/shared/travel.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const folder = await mkdtemp(join(tmpdir(), 'cems-assistant-workspace-'))
const output = join(folder, 'workspace.mjs')
const firstId = '12345678-1234-4234-8234-123456789abc'
const secondId = '12345678-1234-4234-8234-123456789def'
const mocks = {
  'test:state': `import {reactive} from 'vue';export const state={auth:reactive({uid:'me'}),route:reactive({params:{id:''},query:{}}),reads:[],saves:[],get:null,save:null,companion:null};`,
  'vue-router': `import {state} from 'test:state';export const useRoute=()=>state.route,useRouter=()=>({replace:async({query})=>{state.route.query=query}});export function onBeforeRouteLeave(){};export function onBeforeRouteUpdate(){}`,
  '@/stores/auth': `import {state} from 'test:state';export const useAuthStore=()=>state.auth;`,
  '@/stores/agent': 'export const useAgentStore=()=>({assistantOpen:false});',
  '@/travel/service': `import {state} from 'test:state';export async function getTrip(id){state.reads.push(id);return state.get(id)};export async function saveTrip(data,row){state.saves.push({data:structuredClone(data),row:JSON.parse(JSON.stringify(row))});return state.save(data,row)};export const canEditTrip=async()=>true,members=async()=>[],rpc=async()=>({}),publishedPlaces=async()=>[],api=async()=>({days:[]});`,
  '@/utils/geoLocation': 'export async function locateOnce(){return {lat:47,lon:8}}',
}
await build({
  entryPoints: [join(root, 'src/views/TravelWorkspaceView.vue')], bundle: true, platform: 'node', format: 'esm', outfile: output,
  define: { 'import.meta.env.BASE_URL': '"/"' },
  plugins: [{ name: 'workspace-test', setup(builder) {
    builder.onResolve({ filter: /.*/ }, args => {
      if (Object.hasOwn(mocks, args.path)) return { path: args.path, namespace: 'mock' }
      if (args.path === 'vue') return { path: join(root, 'node_modules/vue/dist/vue.runtime.esm-bundler.js') }
      if (args.path.endsWith('.css')) return { path: args.path, namespace: 'empty' }
      if (args.path.endsWith('.vue') && !args.path.endsWith('TravelWorkspaceView.vue')) return { path: args.path, namespace: 'child' }
      if (args.path.startsWith('@/')) return { path: resolve(root, 'src', args.path.slice(2) + '.ts') }
    })
    builder.onLoad({ filter: /.*/, namespace: 'mock' }, args => ({ contents: mocks[args.path], loader: 'js' }))
    builder.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: '', loader: 'js' }))
    builder.onLoad({ filter: /.*/, namespace: 'child' }, args => ({
      contents: args.path.endsWith('TravelCompanion.vue')
        ? 'import {state} from "test:state";export default {props:["trip","editable","dirty","applyAdjustment"],setup(props){state.companion=props;return()=>null}}'
        : 'export default {render(){return null}}', loader: 'js',
    }))
    builder.onLoad({ filter: /TravelWorkspaceView\.vue$/ }, async args => {
      const { descriptor } = parse(await readFile(args.path, 'utf8'))
      const script = compileScript(descriptor, { id: 'assistant-workspace-test', inlineTemplate: true })
      return {
        contents: script.content + '\nexport {state} from "test:state";export {createRenderer,nextTick} from "vue";export {assistantWorkspace,publishAssistantTrip,assistantTripSaved} from "@/utils/assistantWorkspace";',
        loader: 'ts', resolveDir: dirname(args.path),
      }
    })
  } }],
})
const { default: Workspace, state, createRenderer, nextTick, assistantWorkspace, publishAssistantTrip, assistantTripSaved } = await import(pathToFileURL(output).href)
globalThis.Document = class Document {}
globalThis.ShadowRoot = class ShadowRoot {}
globalThis.document = { activeElement: null }
globalThis.window = { confirm: () => true }
function node(type, text = '') {
  return { type, text, props: {}, children: [], parent: null, style: {}, getRootNode() { return globalThis.document }, addEventListener() {}, removeEventListener() {}, setAttribute() {}, removeAttribute() {}, get tagName() { return type.toUpperCase() }, get options() { return this.children.filter(child => child.type === 'option') } }
}
const renderer = createRenderer({
  createElement: type => node(type), createText: text => node('#text', text), createComment: () => node('#comment'),
  setText: (item, text) => { item.text = text }, setElementText: (item, text) => { item.text = text; item.children = [] },
  parentNode: item => item.parent, nextSibling: item => item.parent?.children[item.parent.children.indexOf(item) + 1] || null,
  insert(item, parent, anchor) { if (item.parent) item.parent.children.splice(item.parent.children.indexOf(item), 1); item.parent = parent; const index = anchor ? parent.children.indexOf(anchor) : -1; if (index < 0) parent.children.push(item); else parent.children.splice(index, 0, item) },
  remove(item) { if (item.parent) item.parent.children.splice(item.parent.children.indexOf(item), 1) }, patchProp(item, key, old, value) { item.props[key] = value },
})
const text = item => item.text + item.children.map(text).join('')
const all = (item, predicate) => [...(predicate(item) ? [item] : []), ...item.children.flatMap(child => all(child, predicate))]
async function flush() { for (let index = 0; index < 12; index++) { await Promise.resolve(); await nextTick() } }
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
function fixture(id, title) {
  return { id, owner_id: 'me', version: 1, group_id: null, created_at: '', updated_at: '', data: { ...newTrip('swiss', '2026-10-23', '2026-10-25'), title } }
}
const first = fixture(firstId, '第一趟旅行'), second = fixture(secondId, '第二趟旅行')
function start(get = async id => structuredClone(id === firstId ? first : second)) {
  assistantTripSaved.value=undefined
  state.auth.uid = 'me'; state.route.params.id = firstId; state.route.query = {}
  Object.assign(state, { reads: [], saves: [], companion: null, get, save: async (data, row) => ({ ...row, version: row.version + 1, data }) })
  const host = node('root'), app = renderer.createApp(Workspace)
  app.component('RouterLink', { render() { return null } }); app.mount(host)
  return { app, host }
}
function editTitle(host, value) {
  const label = all(host, item => item.type === 'label' && text(item).includes('旅行名称'))[0]
  const input = all(label, item => item.type === 'input')[0]
  input.props['onUpdate:modelValue'](value)
}
function save(host) {
  const button = all(host, item => item.type === 'button' && text(item) === '保存修改')[0]
  assert.ok(button, 'the real workspace must expose the save action for changed inputs')
  return button.props.onClick()
}
function plannedTrip(row = first) {
  const trip = structuredClone(row)
  const item = (id, start, locked = false) => ({
    id, placeId: id, name: id === 'locked' ? '已锁定的上午安排' : '可调整的下午安排', date: trip.data.startDate, start, durationMinutes: 60,
    latitude: 47, longitude: 8, locked, note: '原有备注', reason: '已核对的安排',
    source: { name: '旅行者确认', url: '', checkedAt: '2026-10-20', kind: 'traveler' },
    transport: { mode: '待选择', minutes: null, basis: '到 Google 核对交通', checkedAt: '2026-10-20' },
  })
  trip.data.itinerary = [item('locked', '09:00', true), item('movable', '13:00')]
  trip.data.stays = [{ id: 'hotel', name: '已确认的酒店', address: 'Lucerne', base: 'Lucerne', latitude: 47, longitude: 8, checkIn: trip.data.startDate, checkOut: trip.data.endDate, confirmed: true }]
  trip.data.notes = '保留旅行备注'
  return trip
}
function adjustment(trip) {
  return { baseVersion: trip.version, reason: '下午天气变化，稍后再出发', warnings: ['请核对实际交通'], items: structuredClone(trip.data.itinerary).map(item => item.id === 'movable' ? { ...item, start: '14:00' } : item) }
}
function companion() {
  assert.ok(state.companion, 'the real workspace must mount TravelCompanion with its persistence callback')
  return state.companion
}

test('the actual workspace reloads a changed route id and binds its assistant snapshot to the loaded account', async () => {
  const { app, host } = start()
  try {
    await flush(); assert.equal(assistantWorkspace(firstId, 'me').saved.data.title, first.data.title)
    assert.equal(assistantWorkspace(firstId, 'other'), undefined)
    state.route.params.id = secondId
    assert.equal(assistantWorkspace(firstId, 'me'), undefined)
    await flush()
    assert.deepEqual(state.reads, [firstId, secondId]); assert.equal(assistantWorkspace(secondId, 'me').saved.id, secondId)
    assert.ok(text(host).includes(second.data.title))
    state.auth.uid = 'other'; await flush()
    assert.equal(assistantWorkspace(secondId, 'me'), undefined)
    assert.equal(assistantWorkspace(secondId, 'other').saved.id, secondId)
  } finally { app.unmount() }
  assert.equal(assistantWorkspace(secondId, 'me'), undefined)
})
test('a late response for the previous route cannot replace the currently loaded trip', async () => {
  const pendingFirst = deferred(), pendingSecond = deferred()
  const { app, host } = start(id => id === firstId ? pendingFirst.promise : pendingSecond.promise)
  try {
    state.route.params.id = secondId; await flush()
    pendingSecond.resolve(structuredClone(second)); await flush()
    assert.equal(assistantWorkspace(secondId, 'me').saved.id, secondId)
    pendingFirst.resolve(structuredClone(first)); await flush()
    assert.equal(assistantWorkspace(secondId, 'me').saved.id, secondId)
    assert.ok(text(host).includes(second.data.title)); assert.ok(!text(host).includes(first.data.title))
  } finally { app.unmount() }
})
test('a load that finishes after the account changes cannot register the former account data', async () => {
  const pending = deferred(), other = { ...structuredClone(first), owner_id: 'other', version: 7, data: { ...structuredClone(first.data), title: '新账号的旅行' } }
  const { app } = start(() => state.auth.uid === 'me' ? pending.promise : Promise.resolve(structuredClone(other)))
  try {
    state.auth.uid = 'other'; pending.resolve(structuredClone(first)); await flush()
    assert.equal(assistantWorkspace(firstId, 'me'), undefined)
    assert.equal(assistantWorkspace(firstId, 'other').saved.version, other.version)
    assert.equal(assistantWorkspace(firstId, 'other').saved.data.title, other.data.title)
  } finally { app.unmount() }
})
test('saving an earlier trip cannot overwrite the new route when its response arrives late', async () => {
  const pending = deferred(), { app, host } = start()
  try {
    await flush(); editTitle(host, '第一趟已编辑'); await flush()
    state.save = () => pending.promise
    const saving = save(host); await flush()
    assert.equal(state.saves[0].row.id, firstId)
    state.route.params.id = secondId; await flush()
    assert.equal(assistantWorkspace(secondId, 'me').saved.id, secondId)
    pending.resolve({ ...first, version: 2, data: { ...first.data, title: '旧旅行保存结果' } })
    await saving; await flush()
    assert.equal(assistantWorkspace(secondId, 'me')?.saved.id, secondId)
    assert.ok(text(host).includes(second.data.title)); assert.ok(!text(host).includes('旧旅行保存结果'))
  } finally { app.unmount() }
})
test('a save finishing after an account switch cannot publish its result under the next account', async () => {
  const pending = deferred(), other = { ...structuredClone(first), owner_id: 'other', version: 7, data: { ...structuredClone(first.data), title: '新账号的旅行' } }
  const { app, host } = start(async () => structuredClone(state.auth.uid === 'me' ? first : other))
  try {
    await flush(); editTitle(host, '前一个账号的修改'); await flush()
    state.save = () => pending.promise
    const saving = save(host); await flush()
    state.auth.uid = 'other'; await flush()
    pending.resolve({ ...first, version: 2, data: { ...first.data, title: '前一个账号的保存结果' } })
    await saving; await flush()
    assert.equal(assistantWorkspace(firstId, 'me'), undefined)
    assert.equal(assistantWorkspace(firstId, 'other').saved.version, other.version)
    assert.equal(assistantWorkspace(firstId, 'other').saved.data.title, other.data.title)
    assert.ok(!text(host).includes('前一个账号的保存结果'))
  } finally { app.unmount() }
})

test('the companion receives saved data without saving, then explicit confirmation saves the candidate with undo and the expected version', async () => {
  const trip = plannedTrip(), proposal = adjustment(trip), { app, host } = start(async () => structuredClone(trip))
  try {
    await flush()
    assert.equal(companion().trip.id, trip.id); assert.equal(companion().trip.version, trip.version)
    assert.equal(companion().editable, true); assert.equal(companion().dirty, false)
    assert.equal(state.saves.length, 0, 'rendering the companion and obtaining a proposal must never save')
    assert.deepEqual(JSON.parse(JSON.stringify(companion().trip.data.itinerary)), trip.data.itinerary)
    await companion().applyAdjustment(proposal); await flush()
    assert.equal(state.saves.length, 1); assert.equal(state.saves[0].row.id, trip.id); assert.equal(state.saves[0].row.version, trip.version)
    assert.deepEqual(state.saves[0].data.itinerary, proposal.items); assert.deepEqual(state.saves[0].data.undo, trip.data.itinerary)
    assert.deepEqual(state.saves[0].data.stays, trip.data.stays); assert.equal(state.saves[0].data.notes, trip.data.notes)
    assert.equal(state.saves[0].data.candidate, null); assert.equal(state.saves[0].data.candidateReason, '')
    const snapshot = assistantWorkspace(firstId, 'me')
    assert.equal(snapshot.saved.version, trip.version + 1); assert.equal(snapshot.dirty, false)
    assert.deepEqual(JSON.parse(JSON.stringify(snapshot.saved.data.undo)), trip.data.itinerary)
    assert.equal(companion().trip.version, trip.version + 1); assert.ok(text(host).includes('随行助手调整已保存'))
    await assert.rejects(companion().applyAdjustment(proposal), /旅行已更新/)
    assert.equal(state.saves.length, 1, 'an already applied preview must not be saved twice')
  } finally { app.unmount() }
})

test('companion confirmation refuses dirty drafts and leaves both saved and unsaved work intact', async () => {
  const trip = plannedTrip(), { app, host } = start(async () => structuredClone(trip))
  try {
    await flush(); editTitle(host, '尚未保存的旅行名称'); await flush()
    assert.equal(companion().dirty, true)
    await assert.rejects(companion().applyAdjustment(adjustment(trip)), /尚未保存的编辑/)
    assert.equal(state.saves.length, 0)
    const snapshot = assistantWorkspace(firstId, 'me')
    assert.equal(snapshot.saved.version, trip.version); assert.equal(snapshot.saved.data.title, trip.data.title)
    assert.equal(snapshot.draft.title, '尚未保存的旅行名称'); assert.equal(snapshot.dirty, true)
  } finally { app.unmount() }
})

test('companion confirmation rejects previews whose base version differs from the loaded record', async () => {
  const trip = plannedTrip(), { app } = start(async () => structuredClone(trip))
  try {
    await flush()
    for (const baseVersion of [trip.version - 1, trip.version + 1]) {
      await assert.rejects(companion().applyAdjustment({ ...adjustment(trip), baseVersion }), /旅行已更新/)
    }
    assert.equal(state.saves.length, 0); assert.equal(assistantWorkspace(firstId, 'me').saved.version, trip.version)
  } finally { app.unmount() }
})

test('companion confirmation cannot move, edit or remove locked itinerary items', async () => {
  const trip = plannedTrip(), { app } = start(async () => structuredClone(trip))
  try {
    await flush()
    const mutations = [
      items => items.filter(item => !item.locked),
      items => items.map(item => item.locked ? { ...item, start: '10:00' } : item),
      items => items.map(item => item.locked ? { ...item, note: '修改锁定备注' } : item),
    ]
    for (const mutate of mutations) {
      const proposal = adjustment(trip); proposal.items = mutate(proposal.items)
      await assert.rejects(companion().applyAdjustment(proposal), /不能移除或修改锁定项目/)
    }
    assert.equal(state.saves.length, 0)
    assert.deepEqual(JSON.parse(JSON.stringify(assistantWorkspace(firstId, 'me').saved.data.itinerary)), trip.data.itinerary)
  } finally { app.unmount() }
})

test('a companion save finishing after a trip switch cannot overwrite the new trip or publish a success there', async () => {
  const trip = plannedTrip(), pending = deferred(), { app, host } = start(async id => structuredClone(id === firstId ? trip : second))
  try {
    await flush(); state.save = () => pending.promise
    const saving = companion().applyAdjustment(adjustment(trip))
    const rejected = assert.rejects(saving, /旅行或账号已切换/)
    await flush(); assert.equal(state.saves[0].row.id, firstId)
    state.route.params.id = secondId; await flush()
    assert.equal(companion().trip.id, secondId)
    pending.resolve({ ...trip, version: trip.version + 1, data: { ...state.saves[0].data, title: '前一趟的调整结果' } })
    await rejected; await flush()
    assert.equal(assistantWorkspace(firstId, 'me'), undefined)
    const snapshot = assistantWorkspace(secondId, 'me')
    assert.equal(snapshot.saved.version, second.version); assert.equal(snapshot.saved.data.title, second.data.title)
    assert.equal(snapshot.draft.title, second.data.title); assert.equal(snapshot.dirty, false)
    assert.equal(companion().trip.id, secondId); assert.ok(!text(host).includes('前一趟的调整结果')); assert.ok(!text(host).includes('随行助手调整已保存'))
    assert.equal(all(host, item => item.props.role === 'alert').length, 0)
  } finally { app.unmount() }
})

test('a companion save finishing after an account switch cannot overwrite the next account record', async () => {
  const trip = plannedTrip(), pending = deferred(), other = { ...plannedTrip(), owner_id: 'other', version: 7 }
  other.data.title = '当前账号的旅行'
  const { app, host } = start(async () => structuredClone(state.auth.uid === 'me' ? trip : other))
  try {
    await flush(); state.save = () => pending.promise
    const rejected = assert.rejects(companion().applyAdjustment(adjustment(trip)), /旅行或账号已切换/)
    state.auth.uid = 'other'; await flush()
    pending.resolve({ ...trip, version: trip.version + 1, data: { ...state.saves[0].data, title: '旧账号保存结果' } })
    await rejected; await flush()
    assert.equal(assistantWorkspace(firstId, 'me'), undefined)
    const current = assistantWorkspace(firstId, 'other')
    assert.equal(current.saved.version, other.version); assert.equal(current.saved.data.title, other.data.title)
    assert.equal(current.draft.title, other.data.title); assert.ok(!text(host).includes('旧账号保存结果')); assert.ok(!text(host).includes('随行助手调整已保存'))
    assert.equal(companion().trip.owner_id, 'other'); assert.equal(companion().trip.version, other.version)
    assert.equal(state.saves.length, 1)
  } finally { app.unmount() }
})

test('edits made while companion confirmation is saving survive and retain the new saved version for reconciliation', async () => {
  const trip = plannedTrip(), pending = deferred(), { app, host } = start(async () => structuredClone(trip))
  try {
    await flush(); state.save = () => pending.promise
    const rejected = assert.rejects(companion().applyAdjustment(adjustment(trip)), /工作区还有其他编辑/)
    await assert.rejects(companion().applyAdjustment(adjustment(trip)), /正在保存/)
    editTitle(host, '保存途中继续编辑的名称'); await flush()
    pending.resolve({ ...trip, version: trip.version + 1, data: state.saves[0].data })
    await rejected; await flush()
    const snapshot = assistantWorkspace(firstId, 'me')
    assert.equal(snapshot.saved.version, trip.version + 1); assert.equal(snapshot.saved.data.itinerary[1].start, '14:00')
    assert.deepEqual(JSON.parse(JSON.stringify(snapshot.saved.data.undo)), trip.data.itinerary)
    assert.equal(snapshot.draft.title, '保存途中继续编辑的名称'); assert.equal(snapshot.draft.itinerary[1].start, '13:00'); assert.equal(snapshot.dirty, true)
    assert.ok(text(host).includes('调整已保存，工作区还有其他编辑')); assert.ok(!text(host).includes('随行助手调整已保存'))
    assert.equal(all(host, item => item.type === 'button' && text(item) === '保存修改')[0].props.disabled, true)
    await save(host)
    await assert.rejects(companion().applyAdjustment({ ...adjustment(trip), baseVersion: trip.version + 1 }), /重新加载/)
    assert.equal(state.saves.length, 1, 'a stale draft must not overwrite the committed itinerary after a save conflict')
    state.get = async () => ({ ...structuredClone(trip), version: trip.version + 1, data: structuredClone(state.saves[0].data) })
    await all(host, item => item.type === 'button' && text(item) === '重新加载')[0].props.onClick(); await flush()
    const reloaded = assistantWorkspace(firstId, 'me')
    assert.equal(reloaded.saved.version, trip.version + 1); assert.equal(reloaded.draft.itinerary[1].start, '14:00'); assert.equal(reloaded.dirty, false)
  } finally { app.unmount() }
})
test('chat planning publishes a saved version into the real workspace without another reload',async()=>{
 const {app}=start();try{await flush();const next=structuredClone(first);next.version=2;next.data.title='对话已更新';publishAssistantTrip('me',next);await flush();assert.equal(assistantWorkspace(firstId,'me').saved.version,2);assert.equal(assistantWorkspace(firstId,'me').draft.title,'对话已更新');assert.equal(state.saves.length,0)}finally{app.unmount()}
})
test('a chat save never overwrites edits made in the actual workbench while a request was running',async()=>{
 const {app,host}=start();try{await flush();editTitle(host,'用户还没保存的标题');await flush();const next=structuredClone(first);next.version=2;next.data.title='云端的新标题';publishAssistantTrip('me',next);await flush();assert.equal(assistantWorkspace(firstId,'me').draft.title,'用户还没保存的标题');assert.ok(text(host).includes('本页还有编辑'));assert.equal(state.saves.length,0)}finally{app.unmount()}
})
test.after(async () => { await rm(folder, { recursive: true, force: true }) })

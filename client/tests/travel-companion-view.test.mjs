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
const folder = await mkdtemp(join(tmpdir(), 'cems-companion-view-')), output = join(folder, 'companion.mjs')
const mocks = {
  '@/onboarding/service': 'export const onboardingEnabled=true;export const localPreview=true;export const travellerContext=async()=>undefined',
  './sessionHeaders': "export async function sessionHeaders(){return {Authorization:'Bearer test-web-session'}}",
  '@/stories/service':`export async function searchPeerRoutes(){throw new Error('Unexpected peer-route request in this isolated view scenario')}`, 
  'test:state': `import {reactive} from 'vue';export const state={auth:reactive({uid:'me'}),calls:[],voices:[],locationCalls:0,request:null,locate:null};`,
  '@/stores/auth': `import {state} from 'test:state';export const useAuthStore=()=>state.auth;`,
  '@/travel/service': `import {state} from 'test:state';export function api(path,body,options){state.calls.push({path,body:structuredClone(body),options});return state.request(path,body,options)};export async function listCompanionHistory(){return {entries:[]}};export async function appendCompanionHistory(){};`,
  '@/utils/geoLocation': `import {state} from 'test:state';export function locateOnce(){state.locationCalls++;return state.locate()};`,
  '@/utils/places': `export async function searchPlace(){throw new Error('Unexpected external place search')};`,
}
await build({
  entryPoints: [join(root, 'src/travel/TravelCompanion.vue')], bundle: true, platform: 'node', format: 'esm', outfile: output,
  define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.VITE_LOCAL_PREVIEW_DATA_URL': '"http://127.0.0.1:8788"' },
  plugins: [{ name: 'companion-view-test', setup(builder) {
    builder.onResolve({ filter: /.*/ }, args => {
      if (Object.hasOwn(mocks, args.path)) return { path: args.path, namespace: 'mock' }
      if (args.path === 'vue') return { path: join(root, 'node_modules/vue/dist/vue.runtime.esm-bundler.js') }
      if (args.path.endsWith('VoiceButton.vue')) return { path: args.path, namespace: 'voice' }
      if (args.path.endsWith('.vue') && !args.path.endsWith('TravelCompanion.vue')) return { path: args.path, namespace: 'child' }
      if (args.path.startsWith('@/')) return { path: resolve(root, 'src', args.path.slice(2) + '.ts') }
    })
    builder.onLoad({ filter: /.*/, namespace: 'mock' }, args => ({ contents: mocks[args.path], loader: 'js' }))
    builder.onLoad({ filter: /.*/, namespace: 'voice' }, () => ({ contents: 'import {h} from "vue";import {state} from "test:state";export default {emits:["start","result","error"],setup(props,{emit}){const voice={start:()=>emit("start"),result:(text,final)=>emit("result",text,final)};state.voices.push(voice);return()=>h("button",{type:"button",class:"test-voice",onClick:voice.start},"语音输入")}}', loader: 'js' }))
    builder.onLoad({ filter: /.*/, namespace: 'child' }, () => ({ contents: 'export default {render(){return null}}', loader: 'js' }))
    builder.onLoad({ filter: /TravelCompanion\.vue$/ }, async args => {
      const { descriptor } = parse(await readFile(args.path, 'utf8'))
      const script = compileScript(descriptor, { id: 'companion-view-test', inlineTemplate: true })
      return { contents: script.content + '\nexport {state} from "test:state";export {createRenderer,h,reactive,nextTick} from "vue";export {askSense} from "@/composables/askSense";', loader: 'ts', resolveDir: dirname(args.path) }
    })
  } }],
})
const { default: Companion, state, createRenderer, h, reactive, nextTick, askSense } = await import(pathToFileURL(output).href)
globalThis.Document = class Document {}
globalThis.ShadowRoot = class ShadowRoot {}
globalThis.document = { activeElement: null }
// The companion reads the viewport on mount and restores focus to the previous HTMLElement when it closes.
// Report the narrow layout so the sheet renders as role="dialog", which these scenarios exercise.
globalThis.HTMLElement = class HTMLElement {}
globalThis.window = { matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) }
let activeBody
function node(type, value = '') {
  const item = Object.create(globalThis.HTMLElement.prototype)
  Object.assign(item, { type, text: value, props: {}, children: [], parent: null, style: {},
    getRootNode() { return globalThis.document }, addEventListener() {}, removeEventListener() {}, setAttribute() {}, removeAttribute() {},
    focus() { globalThis.document.activeElement = this }, scrollTo() {}, getClientRects() { return [{}] },
  })
  Object.defineProperty(item, 'tagName', { get() { return type.toUpperCase() } })
  return item
}
function insert(item, parent, anchor) {
  if (item.parent) item.parent.children.splice(item.parent.children.indexOf(item), 1)
  item.parent = parent; const index = anchor ? parent.children.indexOf(anchor) : -1
  if (index < 0) parent.children.push(item); else parent.children.splice(index, 0, item)
}
const renderer = createRenderer({
  createElement: type => node(type), createText: value => node('#text', value), createComment: () => node('#comment'),
  setText: (item, value) => { item.text = value }, setElementText: (item, value) => { item.text = value; item.children = [] },
  parentNode: item => item.parent, nextSibling: item => item.parent?.children[item.parent.children.indexOf(item) + 1] || null,
  insert, remove(item) { if (item.parent) item.parent.children.splice(item.parent.children.indexOf(item), 1) },
  patchProp(item, key, old, value) { item.props[key] = value }, querySelector: selector => selector === 'body' ? activeBody : null,
  insertStaticContent(value, parent, anchor) { const item = node('#html', value); insert(item, parent, anchor); return [item, item] },
})
const all = (item, predicate) => [...(predicate(item) ? [item] : []), ...item.children.flatMap(child => all(child, predicate))]
const text = item => item.text + (item.props.innerHTML || '') + item.children.map(text).join('')
async function flush() { for (let index = 0; index < 18; index++) { await Promise.resolve(); await nextTick() } }
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
function fixture() {
  const data = newTrip('swiss', '2026-10-23', '2026-10-25')
  data.title = '我的瑞士旅行'
  data.itinerary = [{ id: 'bridge', placeId: 'bridge', name: '卡佩尔桥', date: data.startDate, start: '09:00', durationMinutes: 60, latitude: 47.0518, longitude: 8.3074, locked: false, note: '', reason: '旅行者安排', source: { name: '旅行者', url: '', checkedAt: '2026-10-20', kind: 'traveler' }, transport: { mode: '待核实', minutes: null, basis: 'Google 中确认', checkedAt: '2026-10-20' } }]
  return { id: '12345678-1234-4234-8234-123456789abc', owner_id: 'me', version: 1, group_id: null, created_at: '', updated_at: '', data }
}
function start() {
  state.auth.uid = 'me'; state.calls = []; state.voices = []; state.locationCalls = 0
  state.request = async () => ({ reply: '可以留出更多休息时间。', tool_calls: [], adjustment: null })
  state.locate = async () => { throw new Error('没有定位权限，请填写出发地') }
  const model = reactive({ trip: fixture(), editable: true, dirty: false }), applied = [], host = node('root'), body = node('body')
  activeBody = body
  const app = renderer.createApp({ render: () => h(Companion, { ...model, applyAdjustment: async value => { applied.push(JSON.parse(JSON.stringify(value))) } }) })
  app.mount(host)
  const find = (predicate, surface = body) => all(surface, predicate)
  const button = value => find(item => item.type === 'button' && text(item) === value)[0]
  const input = () => find(item => item.type === 'textarea')[0]
  const open = async () => { askSense(); await flush() }
  const send = async value => { input().props['onUpdate:modelValue'](value); const form = find(item => item.type === 'form')[0]; form.props.onSubmit({ preventDefault() {} }); await flush() }
  const dialogs = () => find(item => item.props.role === 'dialog')
  return { app, host, body, model, applied, find, button, input, open, send, dialogs }
}

test('a new version of the same trip preserves the actual open conversation and subsequent request history', async () => {
  const r = start()
  try {
    await r.open(); await r.send('今天想轻松一点')
    assert.equal(r.dialogs().length, 1); assert.ok(text(r.body).includes('今天想轻松一点'))
    r.model.trip = { ...structuredClone(fixture()), version: 2, data: { ...structuredClone(fixture().data), title: '更新后的旅行名称' } }
    await flush()
    assert.equal(r.dialogs().length, 1); assert.ok(text(r.body).includes('今天想轻松一点')); assert.ok(text(r.body).includes('更新后的旅行名称'))
    await r.send('接下来有什么建议')
    assert.deepEqual(state.calls[1].body.history, [{ role: 'user', content: '今天想轻松一点' }, { role: 'assistant', content: '可以留出更多休息时间。' }])
  } finally { r.app.unmount() }
})

test('Booking.com lodging searches use the read-only supplier route from the trip conversation', async t => {
  const r = start();
  const args = { kind:'booking', destination:'Zurich, Switzerland', checkIn:'2027-03-15', checkOut:'2027-03-16',
    adults:2, rooms:1, bookerCountry:'CH', locale:'zh-CN', currency:'CHF' };
  const cases = [
    { status:200, data:{provider:'Booking.com',resultCount:1,offers:[{name:'Test stay',displayPriceForStay:{book:123,currency:'CHF'}}]}, reply:'Test stay · 123 CHF' },
    { status:200, data:{provider:'Booking.com',resultCount:0,offers:[]}, reply:'Booking.com 未找到匹配住宿。' },
    { status:503, data:{message:'Booking.com 网站合作凭据尚未配置完整。'}, reply:'Booking.com 网站合作凭据尚未配置完整。' },
  ];
  let current;
  const fetchMock=t.mock.method(globalThis,'fetch',async (url,options) => {
    assert.equal(url,'http://127.0.0.1:8788/partners/search');
    assert.equal(options.headers.Authorization,'Bearer test-web-session');
    assert.deepEqual(JSON.parse(options.body),args);
    return Response.json(current.data,{status:current.status});
  });
  r.model.view='stays';
  let planned=0;
  r.model.planTurn=async()=>{planned++;return {text:'Unexpected planning turn'}};
  state.request=async (path,body)=>{
    assert.ok(path.endsWith('/companion'));
    if(!body.observations.length)return {reply:'',tool_calls:[{id:'stays',tool:'search_partner',args}],adjustment:null};
    const result=body.observations[0];
    assert.equal(result.ok,current.status===200);
    if(result.ok)assert.deepEqual(result.data,current.data);
    else assert.equal(result.error,current.data.message);
    return {reply:current.reply,tool_calls:[],adjustment:null};
  };
  try {
    await r.open();
    assert.ok(r.button('查 Booking.com 住宿'));
    for(current of cases) {
      await r.send('用 Booking.com 查苏黎世住宿，2 人 1 间'); await flush();
      assert.ok(text(r.body).includes(current.reply));
    }
    assert.equal(fetchMock.mock.callCount(),3);
    assert.equal(planned,0);
    assert.deepEqual(r.applied,[]);
  } finally { r.app.unmount() }
});

test('actual companion research calls the authenticated search adapter with public fields, returns evidence to the model and leaves the trip unchanged', async () => {
  const r = start(), before = JSON.stringify(r.model.trip)
  const evidence = { provider:'yuanbao', version:'standard', query:'Zurich airport train', fetchedAt:'2026-10-28T10:00:00Z', requestId:'synthetic', items:[{ title:'SBB airport', link:'https://www.sbb.ch/en/airport', snippet:'Airport transport overview', site:'SBB', source:'yuanbao', evidence:'search_snippet', publishedAt:null }], note:'Search snippets only' }
  state.request = async (path, body) => {
    if (path === '/search') { assert.deepEqual(body,{query:'Zurich airport train',site:'sbb.ch'}); return evidence }
    if (!body.observations.length) return { reply:'先核查官网', tool_calls:[{id:'transport-search',tool:'search_travel_info',args:{query:'Zurich airport train',site:'sbb.ch'}}], adjustment:null }
    assert.equal(body.observations[0].data.version,'standard')
    assert.equal(body.observations[0].data.items[0].link,evidence.items[0].link)
    return {reply:'官网资料：[SBB](https://www.sbb.ch/en/airport)。实时班次和票价待核实。',tool_calls:[],adjustment:null}
  }
  try {
    await r.open(); await r.send('机场怎么去市区？请核查班次和票价。'); await flush()
    assert.equal(state.calls.length,3); assert.equal(state.calls[1].path,'/search')
    assert.ok(text(r.body).includes('实时班次和票价待核实'))
    assert.ok(text(r.body).includes('https://www.sbb.ch/en/airport'))
    assert.deepEqual(r.applied,[]); assert.equal(JSON.stringify(r.model.trip),before); assert.equal(state.locationCalls,0)
  } finally { r.app.unmount() }
})

test('changing trip or account closes the actual dialog, aborts its request and removes old history', async () => {
  for (const change of ['trip', 'account']) {
    const r = start(), pending = deferred()
    try {
      await r.open(); state.request = () => pending.promise; await r.send('旧旅行中的问题')
      const signal = state.calls[0].options.signal
      if (change === 'trip') r.model.trip = { ...structuredClone(fixture()), id: '12345678-1234-4234-8234-123456789def' }
      else state.auth.uid = 'other'
      await flush(); assert.equal(signal.aborted, true); assert.equal(r.dialogs().length, 0)
      pending.resolve({ reply: '不能进入新会话的旧回复', tool_calls: [], adjustment: null }); await flush()
      await r.open()
      assert.ok(!text(r.body).includes('旧旅行中的问题')); assert.ok(!text(r.body).includes('不能进入新会话的旧回复')); assert.equal(r.input().value || '', '')
      state.request = async () => ({ reply: '新的回复', tool_calls: [], adjustment: null }); await r.send('新会话的问题')
      assert.deepEqual(state.calls.at(-1).body.history, [])
    } finally { r.app.unmount(); pending.resolve({ reply: 'cleanup', tool_calls: [], adjustment: null }); await flush() }
  }
})

test('the real navigation view accepts a manual origin and renders three official Google transport links', async () => {
  const r = start()
  try {
    await r.open(); await r.send('带我去卡佩尔桥')
    assert.equal(state.calls.length, 0, 'an exact saved destination uses the local fast route')
    const choice = r.find(item => item.type === 'button' && item.props.class === 'companion-choice' && all(item, child => child.type === 'strong' && text(child) === '卡佩尔桥').length)[0]
    if (choice) { choice.props.onClick(); await flush() }
    const card = r.find(item => item.props['aria-label'] === 'Google 路线选择')[0]
    assert.ok(card); assert.equal(all(card, item => item.type === 'a').length, 0)
    all(card, item => item.type === 'input')[0].props['onUpdate:modelValue']('Lucerne station'); await flush()
    const links = all(card, item => item.type === 'a')
    assert.equal(links.length, 3)
    assert.deepEqual(links.map(link => new URL(link.props.href).searchParams.get('travelmode')), ['transit', 'walking', 'driving'])
    for (const link of links) {
      const url = new URL(link.props.href)
      assert.equal(url.origin + url.pathname, 'https://www.google.com/maps/dir/')
      assert.equal(url.searchParams.get('origin'), 'Lucerne station'); assert.equal(url.searchParams.get('destination'), '47.0518,8.3074')
      assert.equal(link.props.target, '_blank'); assert.equal(link.props.rel, 'noopener noreferrer')
    }
    assert.equal(r.applied.length, 0)
  } finally { r.app.unmount() }
})

test('the actual adjustment preview displays duration-only changes and applies only after confirmation', async () => {
  const r = start(), trip = fixture()
  const proposal = { baseVersion: trip.version, reason: '延长参观时间', warnings: ['交通需要核对'], items: trip.data.itinerary.map(item => ({ ...item, durationMinutes: 90 })) }
  try {
    state.request = async () => ({ reply: '请先核对这份调整。', tool_calls: [], adjustment: proposal })
    await r.open(); await r.send('帮我调整今天参观的停留时间')
    const card = r.find(item => item.props['aria-label'] === '待确认行程调整')[0]
    assert.ok(card); assert.ok(text(card).includes('60 分钟 → 2026-10-23 09:00 · 90 分钟'))
    assert.equal(r.applied.length, 0, 'showing a proposal must not persist it')
    await r.button('确认并保存调整').props.onClick(); await flush()
    assert.deepEqual(r.applied, [proposal]); assert.equal(r.find(item => item.props['aria-label'] === '待确认行程调整').length, 0)
    assert.ok(text(r.body).includes('已将这份调整保存到正式行程'))
  } finally { r.app.unmount() }
})

test('voice results edit the actual draft without sending and late results are ignored during an active request', async () => {
  const r = start(), pending = deferred()
  try {
    await r.open(); r.input().props['onUpdate:modelValue']('我的想法'); await flush()
    const voice = state.voices.at(-1); voice.start(); voice.result('去看博物馆', false); await flush()
    assert.equal(r.input().value, '我的想法 去看博物馆')
    voice.result('去看博物馆', true); await flush()
    assert.equal(r.input().value, '我的想法 去看博物馆'); assert.equal(state.calls.length, 0)
    state.request = () => pending.promise; await r.send(r.input().value)
    assert.equal(state.calls.length, 1); assert.equal(r.input().props.disabled, true)
    voice.result('迟到的识别文字', true); await flush()
    assert.equal(r.input().value, ''); assert.equal(state.calls.length, 1)
    pending.resolve({ reply: '已收到你的想法。', tool_calls: [], adjustment: null }); await flush()
    assert.equal(r.input().value, ''); assert.ok(!text(r.body).includes('迟到的识别文字'))
  } finally { r.app.unmount(); pending.resolve({ reply: 'cleanup', tool_calls: [], adjustment: null }); await flush() }
})

test('the actual Enter handler preserves Chinese composition and sends only after composition completes', async () => {
  const r = start()
  let prevented = 0
  try {
    await r.open(); r.input().props['onUpdate:modelValue']('今天想休息一下'); await flush()
    for (const composing of [{ isComposing: true, keyCode: 13 }, { isComposing: false, keyCode: 229 }]) {
      r.input().props.onKeydown({ key: 'Enter', ...composing, preventDefault() { prevented++ } }); await flush()
      assert.equal(state.calls.length, 0); assert.equal(r.input().value, '今天想休息一下')
    }
    assert.equal(prevented, 0, 'IME confirmation must retain its native key behavior')
    r.input().props.onKeydown({ key: 'Enter', isComposing: false, keyCode: 13, preventDefault() { prevented++ } }); await flush()
    assert.equal(prevented, 1); assert.equal(state.calls.length, 1)
    assert.equal(state.calls[0].body.message, '今天想休息一下'); assert.equal(r.input().value, '')
    assert.ok(text(r.body).includes('今天想休息一下'))
  } finally { r.app.unmount() }
})
test.after(async () => { await rm(folder, { recursive: true, force: true }) })

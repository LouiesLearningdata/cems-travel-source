import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../server/node_modules/esbuild/lib/main.js'
import { parse, compileScript } from '../node_modules/@vue/compiler-sfc/dist/compiler-sfc.cjs.js'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const folder = await mkdtemp(join(tmpdir(), 'cems-voice-button-'))
const output = join(folder, 'voice-button.mjs')
await build({
  entryPoints: [join(root, 'src/components/common/VoiceButton.vue')], bundle: true, platform: 'node', format: 'esm', outfile: output,
  define: { 'import.meta.env.BASE_URL': '"/"' },
  plugins: [{ name: 'voice-button-test', setup(builder) {
    builder.onResolve({ filter: /.*/ }, args => {
      if (args.path === '@/travel/service') return { path: args.path, namespace: 'service' }
      if (args.path === 'vue') return { path: join(root, 'node_modules/vue/dist/vue.runtime.esm-bundler.js') }
      if (args.path.startsWith('@/')) return { path: resolve(root, 'src', args.path.slice(2) + '.ts') }
    })
    builder.onLoad({ filter: /.*/, namespace: 'service' }, () => ({ contents: 'export const service={calls:[],request:null};export function api(path,body,options){service.calls.push({path,body,options});return service.request(path,body,options)}', loader: 'js' }))
    builder.onLoad({ filter: /VoiceButton\.vue$/ }, async args => {
      const { descriptor } = parse(await readFile(args.path, 'utf8'))
      const script = compileScript(descriptor, { id: 'voice-button-test', inlineTemplate: true })
      return { contents: script.content + '\nexport {service} from "@/travel/service";export {createRenderer,nextTick,h,reactive} from "vue";', loader: 'ts', resolveDir: dirname(args.path) }
    })
  } }],
})
const { default: VoiceButton, service, createRenderer, nextTick, h, reactive } = await import(pathToFileURL(output).href)
const node = (type, text = '') => ({ type, text, props: {}, children: [], parent: null })
const renderer = createRenderer({
  createElement: type => node(type), createText: text => node('#text', text), createComment: () => node('#comment'),
  setText: (item, text) => { item.text = text }, setElementText: (item, text) => { item.text = text; item.children = [] },
  parentNode: item => item.parent, nextSibling: item => item.parent?.children[item.parent.children.indexOf(item) + 1] || null,
  insert(item, parent, anchor) { if (item.parent) item.parent.children.splice(item.parent.children.indexOf(item), 1); item.parent = parent; const index = anchor ? parent.children.indexOf(anchor) : -1; if (index < 0) parent.children.push(item); else parent.children.splice(index, 0, item) },
  remove(item) { if (item.parent) item.parent.children.splice(item.parent.children.indexOf(item), 1) }, patchProp(item, key, old, value) { item.props[key] = value },
})
const all = (item, predicate) => [...(predicate(item) ? [item] : []), ...item.children.flatMap(child => all(child, predicate))]
const text = item => item.text + item.children.map(text).join('')
async function flush() { for (let index = 0; index < 16; index++) { await Promise.resolve(); await nextTick() } }
function start({ supported = true, request, props = {} } = {}) {
  const resources = { contexts: [], tracks: [], sockets: [], nodes: [] }, events = [], active = [], state = reactive(props)
  class Context {
    constructor() { this.closed = 0; this.destination = {}; this.audioWorklet = { async addModule() {} }; resources.contexts.push(this) }
    async resume() {}
    async close() { this.closed++ }
    createMediaStreamSource() { return { connect() {}, disconnect() {} } }
  }
  class Worklet {
    constructor() { this.port = { onmessage: null, posted: [], postMessage: data => this.port.posted.push(data) }; resources.nodes.push(this) }
    connect() {}
    disconnect() {}
    message(data) { this.port.onmessage?.({ data }) }
  }
  class Socket {
    constructor() { this.readyState = 1; this.bufferedAmount = 0; this.sent = []; resources.sockets.push(this) }
    send(data) { this.sent.push(data) }
    close() { this.readyState = 3 }
    message(data) { this.onmessage?.({ data: JSON.stringify(data) }) }
  }
  globalThis.window = { location: { origin: 'https://travel.example' }, ...(supported ? { AudioContext: Context, AudioWorkletNode: Worklet } : {}) }
  globalThis.AudioContext = Context; globalThis.AudioWorkletNode = Worklet; globalThis.WebSocket = Socket
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { async getUserMedia() { const track = { stopped: 0, stop() { track.stopped++ } }; resources.tracks.push(track); return { getTracks: () => [track] } } } } })
  service.calls = []; service.request = request || (async () => ({ url: 'wss://asr.cloud.tencent.com/asr/v2/synthetic', maxSeconds: 60 }))
  const host = node('root'), app = renderer.createApp({setup(){return()=>h(VoiceButton,{...state,onActive:value=>active.push(value),'onUpdate:modelValue':value=>{state.modelValue=value},onStart:()=>events.push(['start']),onResult:(value,final)=>events.push(['result',value,final]),onEnd:()=>events.push(['end']),onError:value=>events.push(['error',value])})}})
  app.mount(host)
  const microphone = () => all(host, item => item.type === 'button' && item.props.class?.includes('vb'))[0]
  return { app, host, resources, events, active, state, microphone }
}

test('the actual button and composable start by click, preserve partial and final text, and never submit the form', async () => {
  const r = start()
  try {
    assert.equal(r.microphone().props.type, 'button')
    r.microphone().props.onClick(); await flush()
    assert.equal(service.calls[0].path, '/speech/session'); assert.equal(service.calls[0].options.timeoutMs, 15000)
    assert.equal(r.microphone().props.disabled, true)
    r.resources.sockets[0].message({ code: 0 }); await flush()
    assert.equal(r.microphone().props['aria-pressed'], true); assert.ok(text(r.host).includes('说完点击结束'))
    r.resources.sockets[0].message({ code: 0, sentences: { sentence_list: [{ sentence_id: 0, sentence_type: 1, sentence: '带我去车站', speaker_id: -1 }] } })
    r.microphone().props.onClick(); await flush()
    assert.deepEqual(r.resources.nodes[0].port.posted, ['flush'])
    r.resources.nodes[0].message({ flush: true }); r.resources.sockets[0].message({ code: 0, final: 1 }); await flush()
    assert.deepEqual(r.events, [['start'], ['result', '带我去车站', false], ['result', '带我去车站', true], ['end']])
    assert.equal(r.microphone().props['aria-pressed'], false); assert.equal(r.resources.tracks[0].stopped, 1)
    assert.equal(r.host.props.onSubmit, undefined)
  } finally { r.app.unmount() }
})

test('unmounting the actual voice control stops the microphone and rejects late socket results', async () => {
  const r = start(); r.microphone().props.onClick(); await flush()
  const socket = r.resources.sockets[0]; socket.message({ code: 0 }); await flush()
  const late = socket.onmessage; r.app.unmount()
  assert.equal(r.resources.tracks[0].stopped, 1); assert.equal(r.resources.contexts[0].closed, 1); assert.equal(socket.readyState, 3)
  late({ data: JSON.stringify({ code: 0, result: { index: 0, slice_type: 2, voice_text_str: '不能出现的文字' } }) })
  assert.deepEqual(r.events, [['start'], ['end']])
})

test('cancelling actual pending setup aborts the API request and unsupported browsers retain a text hint', async () => {
  let resolve
  const pending = new Promise(yes => { resolve = yes }), r = start({ request: () => pending })
  r.microphone().props.onClick(); await flush()
  all(r.host, item => item.type === 'button' && text(item) === '取消')[0].props.onClick(); await flush()
  assert.equal(service.calls[0].options.signal.aborted, true)
  resolve({ url: 'wss://asr.cloud.tencent.com/asr/v2/synthetic', maxSeconds: 60 }); await flush()
  assert.equal(r.resources.tracks.length, 0); assert.deepEqual(r.events, [['end']]); r.app.unmount()
  const fallback = start({ supported: false })
  assert.equal(all(fallback.host, item => item.type === 'button').length, 0); assert.ok(text(fallback.host).includes('请键入文字')); fallback.app.unmount()
})
test('bound drafts preserve typed text and replace interim recognition within their length limit', async () => {
  const r = start({ props: { modelValue: '先去', maxLength: 9 } })
  try {
    r.microphone().props.onClick(); await flush(); assert.equal(r.active.at(-1), true)
    const socket = r.resources.sockets[0]; socket.message({code:0}); await flush()
    socket.message({code:0,result:{index:0,slice_type:1,voice_text_str:'博物'}}); await flush()
    assert.equal(r.state.modelValue, '先去 博物')
    socket.message({code:0,result:{index:0,slice_type:2,voice_text_str:'博物馆然后去餐厅'}}); await flush()
    assert.equal(r.state.modelValue, '先去 博物馆然后去')
    assert.ok(all(r.host, item=>item.props.role==='alert').some(item=>text(item).includes('最多 9 字')))
  } finally {r.app.unmount()}
})
test('disabling a hidden or busy composer cancels pending microphone setup', async () => {
  let resolve; const pending = new Promise(yes=>{resolve=yes}), r=start({props:{disabled:false,modelValue:'已有文字'},request:()=>pending})
  try {
    r.microphone().props.onClick(); await flush(); r.state.disabled=true; await flush()
    assert.equal(service.calls[0].options.signal.aborted,true); assert.equal(r.active.at(-1),false)
    resolve({url:'wss://asr.cloud.tencent.com/asr/v2/synthetic',maxSeconds:60}); await flush()
    assert.equal(r.resources.tracks.length,0); assert.equal(r.state.modelValue,'已有文字')
  } finally {r.app.unmount()}
})
test('provider quota failure releases recording state and keeps the typed draft with a visible error', async () => {
  const r=start({props:{modelValue:'附近有什么'}})
  try {
    r.microphone().props.onClick(); await flush()
    r.resources.sockets[0].message({code:4004,message:'资源包耗尽'}); await flush()
    assert.equal(r.state.modelValue,'附近有什么'); assert.equal(r.active.at(-1),false)
    assert.equal(r.resources.tracks[0].stopped,1)
    assert.ok(all(r.host,item=>item.props.role==='alert').some(item=>text(item).includes('资源包')))
  } finally {r.app.unmount()}
})
test('starting another Agent voice control closes the first microphone and ignores its late results', async () => {
  const first=start({props:{modelValue:'第一个问题'}}); first.microphone().props.onClick(); await flush()
  const socket=first.resources.sockets[0]; socket.message({code:0}); await flush(); const late=socket.onmessage
  const second=start({props:{modelValue:'第二个问题'}})
  try {
    second.microphone().props.onClick(); await flush()
    assert.equal(first.resources.tracks[0].stopped,1); assert.equal(first.active.at(-1),false)
    late({data:JSON.stringify({code:0,result:{index:0,slice_type:2,voice_text_str:'迟到文字'}})}); await flush()
    assert.equal(first.state.modelValue,'第一个问题'); assert.equal(second.active.at(-1),true)
  } finally {first.app.unmount();second.app.unmount()}
})
test.after(async () => { await rm(folder, { recursive: true, force: true }) })

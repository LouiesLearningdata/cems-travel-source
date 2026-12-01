import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../server/node_modules/esbuild/lib/main.js'
import { parse, compileScript } from '../node_modules/@vue/compiler-sfc/dist/compiler-sfc.cjs.js'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const folder = await mkdtemp(join(tmpdir(), 'cems-ask-bar-voice-'))
const output = join(folder, 'ask-bar.mjs')
await build({
  entryPoints: [join(root, 'src/components/intrip/AskBar.vue')], bundle: true, platform: 'node', format: 'esm', outfile: output,
  plugins: [{ name: 'ask-bar-voice-test', setup(builder) {
    builder.onResolve({ filter: /.*/ }, args => {
      if (args.path === 'vue') return { path: join(root, 'node_modules/vue/dist/vue.runtime.esm-bundler.js') }
      if (args.path === '@/components/common/VoiceButton.vue') return { path: args.path, namespace: 'voice' }
      if (args.path === '@/utils/markdown') return { path: args.path, namespace: 'markdown' }
      if (args.path.startsWith('@/i18n')) return { path: resolve(root, 'src', args.path.slice(2) + '.ts') }
    })
    builder.onLoad({ filter: /.*/, namespace: 'voice' }, () => ({ contents: `import {h,onBeforeUnmount} from 'vue';export const voice={mounts:[],unmounts:0};export default {emits:['start','result','end','error'],setup(props,{emit}){voice.mounts.push({emit});onBeforeUnmount(()=>{voice.unmounts++});return()=>h('button',{type:'button'},'开始语音输入')}}`, loader: 'js' }))
    builder.onLoad({ filter: /.*/, namespace: 'markdown' }, () => ({ contents: 'export const renderAssistantMarkdown=text=>text', loader: 'js' }))
    builder.onLoad({ filter: /AskBar\.vue$/ }, async args => {
      const { descriptor } = parse(await readFile(args.path, 'utf8'))
      const script = compileScript(descriptor, { id: 'ask-bar-voice-test', inlineTemplate: true })
      return { contents: script.content + '\nexport {voice} from "@/components/common/VoiceButton.vue";export {locale} from "@/i18n";export {createRenderer,nextTick,h,reactive} from "vue";', loader: 'ts', resolveDir: dirname(args.path) }
    })
  } }],
})
const { default: AskBar, voice, locale, createRenderer, nextTick, h, reactive } = await import(pathToFileURL(output).href)
globalThis.Document = class Document {}
globalThis.ShadowRoot = class ShadowRoot {}
globalThis.document = { activeElement: null }
function node(type, text = '') {
  return { type, text, props: {}, children: [], parent: null, style: {}, getRootNode() { return globalThis.document }, addEventListener() {}, removeEventListener() {}, scrollTo() {}, setAttribute() {}, removeAttribute() {}, get tagName() { return type.toUpperCase() } }
}
const renderer = createRenderer({
  createElement: type => node(type), createText: text => node('#text', text), createComment: () => node('#comment'),
  setText: (item, text) => { item.text = text }, setElementText: (item, text) => { item.text = text; item.children = [] },
  parentNode: item => item.parent, nextSibling: item => item.parent?.children[item.parent.children.indexOf(item) + 1] || null,
  insert(item, parent, anchor) { if (item.parent) item.parent.children.splice(item.parent.children.indexOf(item), 1); item.parent = parent; const index = anchor ? parent.children.indexOf(anchor) : -1; if (index < 0) parent.children.push(item); else parent.children.splice(index, 0, item) },
  remove(item) { if (item.parent) item.parent.children.splice(item.parent.children.indexOf(item), 1) }, patchProp(item, key, old, value) { item.props[key] = value },
})
const all = (item, predicate) => [...(predicate(item) ? [item] : []), ...item.children.flatMap(child => all(child, predicate))]
const text = item => item.text + item.children.map(text).join('')
async function flush() { await nextTick(); await Promise.resolve(); await nextTick() }
function start() {
  voice.mounts = []; voice.unmounts = 0
  const state = reactive({ loading: false, asks: [], messages: [] }), host = node('root')
  const app = renderer.createApp({ setup() { return () => h(AskBar, { messages: state.messages, loading: state.loading, onAsk: value => state.asks.push(value) }) } })
  app.mount(host)
  return { app, host, state, textarea: () => all(host, item => item.type === 'textarea')[0], form: () => all(host, item => item.type === 'form')[0] }
}

test('recognition replaces interim text against the starting draft and waits for explicit send', async () => {
  const { app, state, textarea, form } = start()
  try {
    textarea().props['onUpdate:modelValue']('先去博物馆'); await flush()
    const microphone = voice.mounts[0]
    microphone.emit('start'); microphone.emit('result', '附近', false); await flush()
    assert.equal(textarea().value, '先去博物馆 附近')
    microphone.emit('result', '附近的餐厅', true); microphone.emit('end'); await flush()
    assert.equal(textarea().value, '先去博物馆 附近的餐厅')
    assert.deepEqual([...state.asks], [])
    textarea().props['onUpdate:modelValue']('先去博物馆，再去附近的餐厅'); await flush()
    form().props.onSubmit({ preventDefault() {} }); await flush()
    assert.deepEqual([...state.asks], ['先去博物馆，再去附近的餐厅'])
    assert.equal(textarea().value, '')
    microphone.emit('result', '迟到的识别结果', true); await flush()
    assert.equal(textarea().value, '')
  } finally { app.unmount() }
})
test('loading unmounts the microphone and preserves the draft from late recognition', async () => {
  const { app, state, textarea } = start()
  try {
    textarea().props['onUpdate:modelValue']('保留文字'); await flush()
    const microphone = voice.mounts[0]; microphone.emit('start')
    state.loading = true; await flush()
    assert.equal(voice.unmounts, 1)
    assert.equal(textarea().props.disabled, true)
    microphone.emit('result', '过期结果', true); microphone.emit('error', '过期错误'); await flush()
    assert.equal(textarea().value, '保留文字')
    state.loading = false; await flush()
    assert.equal(voice.mounts.length, 2)
    voice.mounts[1].emit('result', '没有开始的录音', true); await flush()
    assert.equal(textarea().value, '保留文字')
    assert.deepEqual([...state.asks], [])
  } finally { app.unmount() }
})
test('voice errors keep text editable and a retry clears the error', async () => {
  const { app, host, textarea } = start()
  try {
    textarea().props['onUpdate:modelValue']('原有问题'); await flush()
    const microphone = voice.mounts[0]
    microphone.emit('error', '麦克风权限被拒绝'); await flush()
    assert.ok(all(host, item => item.props.role === 'alert').some(item => text(item) === '麦克风权限被拒绝'))
    assert.equal(textarea().value, '原有问题')
    assert.equal(textarea().props.disabled, false)
    microphone.emit('start'); microphone.emit('result', '补充内容', true); await flush()
    assert.equal(all(host, item => item.props.role === 'alert').length, 0)
    assert.equal(textarea().value, '原有问题 补充内容')
  } finally { app.unmount() }
})
test('English preset questions and tool labels change while typed Chinese messages stay intact',async()=>{
  locale.value='en-US'
  const {app,host,state}=start()
  try {
    const prompts=all(host,item=>item.type==='button'&&text(item).includes('Where can I eat nearby?'))
    assert.equal(prompts.length,1);prompts[0].props.onClick();await flush()
    assert.deepEqual([...state.asks],['Where can I eat nearby?'])
    state.messages=[{role:'user',content:'我自己写的问题'},{role:'assistant',content:'Answer',tools:[{tool:'maps_directions',ok:true}]}];await flush()
    assert.ok(text(host).includes('我自己写的问题'))
    assert.ok(text(host).includes('Directions'))
    assert.ok(!text(host).includes('前往路线'))
  } finally {app.unmount();locale.value='zh-CN'}
})
test.after(async () => { await rm(folder, { recursive: true, force: true }) })

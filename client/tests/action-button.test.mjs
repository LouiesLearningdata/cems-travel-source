import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../server/node_modules/esbuild/lib/main.js'
import { parse, compileScript } from '../node_modules/@vue/compiler-sfc/dist/compiler-sfc.cjs.js'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root=fileURLToPath(new URL('..',import.meta.url)),folder=await mkdtemp(join(tmpdir(),'cems-action-button-')),output=join(folder,'button.mjs')
await build({entryPoints:[join(root,'src/components/common/ActionButton.vue')],bundle:true,platform:'node',format:'esm',outfile:output,plugins:[{name:'action-button-test',setup(b){
 b.onResolve({filter:/.*/},args=>args.path==='vue'?{path:join(root,'node_modules/vue/dist/vue.runtime.esm-bundler.js')}:args.path==='@/i18n'?{path:join(root,'src/i18n.ts')}:undefined)
 b.onLoad({filter:/ActionButton\.vue$/},async args=>{const {descriptor}=parse(await readFile(args.path,'utf8'));return {contents:compileScript(descriptor,{id:'action-button-test',inlineTemplate:true}).content+'\nexport {createRenderer,nextTick,h,reactive} from "vue";export {locale} from "@/i18n";',loader:'ts',resolveDir:dirname(args.path)}})
}}]})
const {default:ActionButton,createRenderer,nextTick,h,reactive,locale}=await import(pathToFileURL(output).href)
locale.value='en-US'
const node=(type,text='')=>({type,text,props:{},children:[],parent:null})
const renderer=createRenderer({createElement:type=>node(type),createText:text=>node('#text',text),createComment:()=>node('#comment'),setText:(item,text)=>{item.text=text},setElementText:(item,text)=>{item.text=text;item.children=[]},parentNode:item=>item.parent,nextSibling:item=>item.parent?.children[item.parent.children.indexOf(item)+1]||null,insert(item,parent,anchor){if(item.parent)item.parent.children.splice(item.parent.children.indexOf(item),1);item.parent=parent;const index=anchor?parent.children.indexOf(anchor):-1;if(index<0)parent.children.push(item);else parent.children.splice(index,0,item)},remove(item){if(item.parent)item.parent.children.splice(item.parent.children.indexOf(item),1)},patchProp(item,key,old,value){item.props[key]=value}})
const all=(item,predicate)=>[...(predicate(item)?[item]:[]),...item.children.flatMap(child=>all(child,predicate))]
const content=item=>item.text+item.children.map(content).join('')
const event=()=>({prevented:0,stopped:0,preventDefault(){this.prevented++},stopImmediatePropagation(){this.stopped++}})
async function flush(){await nextTick();await Promise.resolve();await nextTick()}
function mount(render){const host=node('root'),app=renderer.createApp({setup:()=>render});app.mount(host);return {app,host,buttons:()=>all(host,n=>n.type==='button')}}

test('native form submission after the render microtask loads only its own submit button and retains its label reservoir',async()=>{
 const state=reactive({busy:false,status:'idle'}),view=mount(()=>h('form',{onSubmit:e=>{e.preventDefault();state.busy=true}},[h(ActionButton,{type:'submit',loading:state.busy,settledStatus:state.status,busyLabel:'Saving choices…','data-testid':'save'},{default:()=> 'Save choices'}),h(ActionButton,{loading:state.busy,settledStatus:state.status},{default:()=> 'Another action'})]))
 try {
  const click=event();view.buttons()[0].props.onClick(click);await nextTick()
  assert.equal(click.prevented,0,'the component must preserve native form submission')
  all(view.host,n=>n.type==='form')[0].props.onSubmit(event());await flush()
  const [first,second]=view.buttons();assert.equal(first.props.type,'submit');assert.equal(first.props['data-testid'],'save')
  assert.equal(first.props['aria-busy'],'true');assert.equal(first.props['aria-label'],undefined);assert.equal(first.props['aria-description'],'Saving choices…');assert.equal(first.props.disabled,true)
  assert.equal(second.props['aria-busy'],'false');assert.equal(second.props['data-state'],'idle');assert.equal(second.props.disabled,true)
  assert.equal(content(first),'Save choices');assert.equal(all(first,n=>n.props.class==='action-button__progress')[0].props['data-busy-label'],'Saving choices…')
  state.status='success';state.busy=false;await flush();assert.equal(view.buttons()[0].props['data-state'],'success');assert.equal(view.buttons()[1].props['data-state'],'idle')
 } finally {view.app.unmount()}
})
test('a click alone never reports success, and request failure can be retried without stale success',async()=>{
 const state=reactive({busy:false,status:'idle'}),view=mount(()=>h(ActionButton,{loading:state.busy,settledStatus:state.status},{default:()=> 'Save choices'}))
 try {
  view.buttons()[0].props.onClick(event());await flush();assert.equal(view.buttons()[0].props['data-state'],'idle')
  state.busy=true;await flush();state.status='error';state.busy=false;await flush();assert.equal(view.buttons()[0].props['data-state'],'error');assert.equal(view.buttons()[0].props['aria-invalid'],'true')
  view.buttons()[0].props.onClick(event());state.busy=true;state.status='idle';await flush();assert.equal(view.buttons()[0].props['data-state'],'loading')
  state.busy=false;await flush();assert.equal(view.buttons()[0].props['data-state'],'idle','an unacknowledged completion must not invent success')
 } finally {view.app.unmount()}
})
test('an awaited action blocks duplicate clicks until its actual response and emits one success',async()=>{
 let resolveRequest,calls=0;const settled=[],response=new Promise(resolve=>{resolveRequest=resolve})
 const view=mount(()=>h(ActionButton,{action:async()=>{calls++;return response},onSettled:value=>settled.push(value)},{default:()=> 'Confirm'}))
 try {
  const first=event(),repeat=event();view.buttons()[0].props.onClick(first);view.buttons()[0].props.onClick(repeat);await flush()
  assert.equal(calls,1);assert.equal(repeat.prevented,1);assert.equal(view.buttons()[0].props['aria-busy'],'true');assert.deepEqual(settled,[])
  resolveRequest(true);await flush();assert.deepEqual(settled,['success']);assert.equal(view.buttons()[0].props['data-state'],'success');assert.equal(view.buttons()[0].props.disabled,false)
 } finally {view.app.unmount()}
})
test('disabled native controls do not emit a click or execute an action',async()=>{
 let calls=0;const view=mount(()=>h(ActionButton,{disabled:true,type:'reset',action:()=>{calls++},onClick:()=>{calls++}},{default:()=> 'Reset'}))
 try {const click=event();view.buttons()[0].props.onClick(click);await flush();assert.equal(view.buttons()[0].props.type,'reset');assert.equal(calls,0);assert.equal(click.prevented,1);assert.equal(view.buttons()[0].props['data-state'],'idle')}
 finally {view.app.unmount()}
})
test('generic progress keeps distinct original action names and exposes progress only as a description',async()=>{
 const state=reactive({busy:false}),view=mount(()=>h('div',[
  h(ActionButton,{loading:state.busy,'aria-label':'Save my questionnaire'},{default:()=>h('span','Save questionnaire')}),
  h(ActionButton,{loading:state.busy},{default:()=>h('span','Confirm availability')}),
 ]))
 try {
  view.buttons()[0].props.onClick(event());state.busy=true;await flush()
  const [first,second]=view.buttons()
  assert.equal(first.props['aria-label'],'Save my questionnaire')
  assert.equal(first.props['aria-description'],'Working…')
  assert.equal(content(first),'Save questionnaire');assert.equal(content(second),'Confirm availability')
  assert.equal(all(first,item=>item.props.class==='action-button__original')[0].props['aria-hidden'],undefined)
  assert.equal(all(first,item=>item.props.class==='action-button__progress')[0].props['aria-hidden'],'true')
  assert.equal(second.props['aria-description'],undefined)
 } finally {view.app.unmount()}
})
test.after(async()=>{await rm(folder,{recursive:true,force:true})})

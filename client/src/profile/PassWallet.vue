<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {useRoute} from 'vue-router'
import {t} from '@/i18n'
import {useAuthStore} from '@/stores/auth'
import ActionButton from '@/components/common/ActionButton.vue'
import {passCatalog,type OwnedPass,type PassProduct} from '../../../server/shared/transportPasses'
import {walletFor,editPass,passOffers,dismissOffer,type PassOffer} from './passService'
const props=defineProps<{remindersOnly?:boolean}>()
const auth=useAuthStore(),route=useRoute(),rows=ref<OwnedPass[]>([]),offers=ref<PassOffer[]>([])
const draft=ref<OwnedPass|null>(null),busy=ref(false),error=ref(''),loaded=ref(false),saved=ref<'idle'|'success'|'error'>('idle')
let revision=0
const flex=computed(()=>draft.value?.product==='global'||draft.value?.product==='swiss-flex')
const kind:Record<PassProduct,[string,string]>={
  global:['欧洲多国火车通票','Rail pass for most of Europe'],swiss:['瑞士全境连续通票','Unlimited Swiss travel on consecutive days'],
  'swiss-flex':['瑞士全境，按旅行日使用','Swiss travel on chosen days'],half:['瑞士火车半价（游客版）','Half-price Swiss trains for visitors'],
  halbtax:['瑞士火车半价（年卡）','Half-price Swiss trains, annual card'],zurich:['苏黎世市内及机场交通','Zürich city and airport transport'],
  paris:['巴黎全区周票','Paris all-zone weekly pass'],
}
const fmt=(s:string|null)=>s?s.slice(0,16).replace('T',' '):''
function open(product:PassProduct='global',row?:OwnedPass){
  error.value='';saved.value='idle'
  draft.value=row?{...row,starts:row.starts?.slice(0,16)??null,ends:row.ends?.slice(0,16)??null}:
    {id:crypto.randomUUID(),product,starts:null,ends:null,activate_by:null,days_left:product==='swiss-flex'?3:null,version:0}
}
async function load(){
  const key=++revision,uid=auth.uid;loaded.value=false;error.value=''
  if(!uid)return
  try{
    const [passes,notices]=await Promise.all([props.remindersOnly?Promise.resolve([]):walletFor(uid),passOffers()])
    if(key!==revision)return
    rows.value=passes;offers.value=notices;loaded.value=true
  }catch{if(key===revision)error.value=t('通票资料读取失败，请重试。','Could not load passes. Please retry.')}
}
watch(()=>auth.uid,()=>{rows.value=[];offers.value=[];draft.value=null;busy.value=false;void load()},{immediate:true})
watch(()=>route.query.pass,code=>{if(!props.remindersOnly&&typeof code==='string'&&Object.hasOwn(passCatalog,code))open(code as PassProduct)},{immediate:true})
async function save(remove=false){
  if(!draft.value||busy.value)return
  const {residence:_,...p}={...draft.value},uid=auth.uid
  if(!remove&&(!!p.starts!==!!p.ends||p.starts&&p.ends&&p.starts>p.ends)){error.value=t('请把生效和到期时间都填上，且到期晚于生效。','Enter both validity times, with the end after the start.');return}
  if(!flex.value)p.days_left=null
  busy.value=true;error.value='';saved.value='idle'
  try{await editPass(p,remove);if(auth.uid===uid){saved.value='success';draft.value=null;await load()}}
  catch{if(auth.uid===uid){saved.value='error';error.value=t('保存失败。请刷新后重试。','Save failed. Refresh and retry.')}}
  finally{if(auth.uid===uid)busy.value=false}
}
async function dismiss(id:string){
  try{await dismissOffer(id);offers.value=offers.value.filter(o=>o.id!==id)}catch{error.value=t('请重试。','Please retry.')}
}
function setDays(e:Event){const v=(e.target as HTMLInputElement).value;if(draft.value)draft.value.days_left=v===''?null:Number(v)}
</script>
<template>
<section v-if="auth.uid&&(!remindersOnly||offers.length)" id="transport-passes" class="pass-wallet" :class="{reminders:remindersOnly}">
  <header>
    <div><h2>{{ remindersOnly?t('适合你行程的通票优惠','Pass offers for your plans'):t('我的交通通票','My transport passes') }}</h2>
      <p v-if="!remindersOnly" class="lead">{{ t('登记后，行程报价、购票建议和机场选择都会按你的持卡价计算。','Once added, fares, ticket advice and airport choices use your pass prices.') }}</p></div>
    <ActionButton v-if="!remindersOnly&&!draft" variant="primary" @click="open()">{{ t('添加通票','Add a pass') }}</ActionButton>
  </header>
  <p v-if="error" class="alert" role="alert">{{ error }} <button type="button" class="link" @click="load">{{ t('刷新','Refresh') }}</button></p>
  <template v-if="!remindersOnly">
    <p v-if="!loaded&&!error" class="muted">{{ t('正在读取…','Loading…') }}</p>
    <p v-if="loaded&&!rows.length&&!draft" class="empty">{{ t('还没有登记通票。','No passes yet.') }}</p>
    <ul v-if="rows.length" class="pass-list">
      <li v-for="p in rows" :key="p.id" class="pass-row">
        <div><strong>{{ passCatalog[p.product].name }}</strong><span class="kind">{{ t(...kind[p.product]) }}</span>
          <span class="meta">
            <span class="chip" :class="p.starts?'on':'wait'">{{ p.starts?fmt(p.starts)+' → '+fmt(p.ends):t('待启用','Not activated yet') }}</span>
            <span v-if="!p.starts&&p.activate_by" class="chip">{{ t('最晚启用','Activate by') }} {{ p.activate_by }}</span>
            <span v-if="p.days_left!==null" class="chip" :class="{out:p.days_left===0}">{{ t('剩余旅行日','Travel days left') }} {{ p.days_left }}</span>
          </span></div>
        <ActionButton @click="open(p.product,p)">{{ t('编辑','Edit') }}</ActionButton>
      </li>
    </ul>
    <form v-if="draft" @submit.prevent="save()">
      <label class="wide">{{ t('票种','Pass type') }}
        <select v-model="draft.product" @change="draft.days_left=draft.product==='swiss-flex'?3:null"><option v-for="(p,k) in passCatalog" :key="k" :value="k">{{ p.name }} · {{ t(...kind[k]) }}</option></select></label>
      <fieldset class="wide"><legend>{{ t('有效期（当地时间）','Validity (local time)') }}</legend>
        <label>{{ t('生效','From') }}<input type="datetime-local" v-model="draft.starts"></label>
        <label>{{ t('到期','Until') }}<input type="datetime-local" v-model="draft.ends"></label>
        <small>{{ t('还没启用就先留空，启用后再回来填。','Leave blank until you activate the pass.') }}</small></fieldset>
      <label v-if="!draft.starts">{{ t('最晚启用日期','Activate by') }}<input type="date" v-model="draft.activate_by"><small>{{ t('订单上写的启用截止日，没有可不填。','From your order, if it has one.') }}</small></label>
      <label v-if="flex">{{ t('还剩几个旅行日','Travel days left') }}
        <input type="number" inputmode="numeric" min="0" max="90" step="1" :required="draft.product==='swiss-flex'" :value="draft.days_left" @input="setDays">
        <small>{{ draft.product==='global'?t('Flex 票填写；连续票留空。','For Flex passes. Leave blank for continuous passes.'):t('同一天坐几趟车都只算 1 个旅行日。','Any number of rides on one day uses one travel day.') }}</small></label>
      <p class="note wide">{{ t('报价按二等座计算。','Quotes assume second class.') }}<template v-if="draft.product==='global'"> {{ t('Interrail 在你交换所在国家内的路段，会按「待确认」处理（国家取自你的交换资料）。','Legs inside your exchange country are marked “to verify” (country taken from your exchange profile).') }}</template></p>
      <div class="pass-actions wide">
        <ActionButton type="submit" variant="primary" :loading="busy" :settled-status="saved" :busy-label="t('正在保存…','Saving…')">{{ t('保存','Save') }}</ActionButton>
        <ActionButton :disabled="busy" @click="draft=null;error=''">{{ t('取消','Cancel') }}</ActionButton>
        <ActionButton v-if="draft.version" variant="danger" :disabled="busy" @click="save(true)">{{ t('移除此通票','Remove pass') }}</ActionButton>
      </div>
    </form>
  </template>
  <article v-for="o in offers" :key="o.id" class="offer">
    <div class="offer-head"><span class="badge">{{ o.activation_months?t('限时优惠','Limited offer'):t('降价','Price drop') }}</span><strong>{{ passCatalog[o.product].name }}</strong></div>
    <p class="offer-detail">{{ o.detail }}</p>
    <small>{{ o.activation_months?t('优惠截止','Offer ends'):t('价格复核期限','Price review due') }} · {{ new Date(o.ends_at).toLocaleString() }} <template v-if="o.activation_months"> · {{ t('购票后可在','Activate within') }} {{ o.activation_months }} {{ t('个月内启用','months of purchase') }}</template></small>
    <small v-if="o.product==='swiss'||o.product==='swiss-flex'||o.product==='half'">{{ t('游客票限居住在瑞士及列支敦士登以外的旅客。','Tourist passes require residence outside Switzerland and Liechtenstein.') }}</small>
    <small>{{ t('请按预计乘车次数比较单买总价、通票和订座费。','Compare individual tickets for your planned rides with the pass price and reservations.') }}</small>
    <div class="pass-actions"><a class="link" :href="o.url" target="_blank" rel="noopener noreferrer">{{ t('官方价格及条件','Official price and conditions') }} ↗</a>
      <RouterLink v-if="remindersOnly" class="link" :to="{path:'/profile',query:{pass:o.product},hash:'#transport-passes'}">{{ t('我已经有了','I own this pass') }}</RouterLink>
      <button v-else type="button" class="link" @click="open(o.product)">{{ t('我已经有了','I own this pass') }}</button>
      <button type="button" class="link quiet" @click="dismiss(o.id)">{{ t('忽略本次优惠','Dismiss offer') }}</button></div>
  </article>
</section>
</template>
<style scoped>
.pass-wallet{background:var(--tt-surface,#fff);color:var(--tt-text,#203047);border:1px solid var(--tt-border,#ddd);padding:clamp(16px,3vw,28px);border-radius:16px;margin:16px 0;text-align:start}
.pass-wallet h2{font-size:1.12rem;margin:0}
.pass-wallet header{display:flex;gap:12px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap}
.lead,.muted,.empty{margin:.35rem 0 0;color:var(--tt-text-secondary);font-size:.88rem;line-height:1.5}
.empty{margin-top:14px;padding:14px;border:1px dashed var(--tt-border);border-radius:var(--tt-radius-md,10px);text-align:center}
.alert{color:var(--tt-danger,#b42318);font-size:.88rem}
.pass-list{list-style:none;margin:14px 0 0;padding:0;display:grid;gap:10px}
.pass-row{display:flex;gap:12px;align-items:center;justify-content:space-between;padding:12px 14px;border:1px solid var(--tt-border);border-radius:var(--tt-radius-lg,12px);background:var(--tt-primary-soft,#E9EDF2)}
.pass-row strong{display:block}.kind{display:block;font-size:.8rem;color:var(--tt-text-secondary);margin-top:2px}
.meta{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.chip{font-size:.75rem;padding:3px 8px;border-radius:999px;background:var(--tt-surface,#fff);border:1px solid var(--tt-border)}
.chip.on{border-color:var(--tt-primary-border,#BCC8D8)}.chip.wait{background:var(--tt-accent-light,#F5EAD4);border-color:transparent;color:var(--tt-accent-ink,#73521F)}.chip.out{color:var(--tt-danger,#b42318)}
.pass-wallet form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:14px;margin:16px 0 0;padding:16px;border:1px solid var(--tt-border);border-radius:var(--tt-radius-lg,12px)}
.wide{grid-column:1/-1}
.pass-wallet label{display:grid;gap:6px;font-size:.85rem;font-weight:600}
.pass-wallet small{display:block;color:var(--tt-text-secondary);font-weight:400;font-size:.78rem;margin:2px 0}
.pass-wallet fieldset{border:0;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:10px}
.pass-wallet legend{font-size:.85rem;font-weight:600;margin-bottom:6px;padding:0}
.pass-wallet fieldset small{grid-column:1/-1}
.pass-wallet input,.pass-wallet select{width:100%;box-sizing:border-box;min-height:40px;padding:0 10px;border:1px solid var(--tt-border);border-radius:var(--tt-radius-sm,8px);background:var(--tt-surface,#fff);color:inherit;font:inherit;font-weight:400}
.pass-wallet input:focus-visible,.pass-wallet select:focus-visible{outline:2px solid var(--tt-primary);outline-offset:1px}
.note{margin:0;font-size:.8rem;color:var(--tt-text-secondary);line-height:1.5}
.pass-actions{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.offer{margin-top:14px;padding:14px;border-radius:var(--tt-radius-lg,12px);background:var(--tt-accent-light,#F5EAD4);border:1px solid transparent}
.offer-head{display:flex;gap:8px;align-items:center}
.badge{font-size:.72rem;font-weight:700;padding:2px 8px;border-radius:999px;background:var(--tt-accent,#C79235);color:#fff}
.offer-detail{margin:.4em 0;font-size:1rem;font-weight:700;color:var(--tt-accent-ink,#73521F)}
.offer .pass-actions{margin-top:10px}
.link{background:none;border:0;padding:0;font:inherit;font-size:.85rem;color:var(--tt-primary);text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.link.quiet{color:var(--tt-text-secondary)}
</style>

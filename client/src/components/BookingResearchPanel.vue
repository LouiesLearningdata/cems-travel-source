<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { bookingFacts, priceGroup, filterReferences, flightRows, hotelRows, type ResultFilters } from '@/utils/bookingFacts'
import { searchBooking } from '@/utils/agentApi'
import { renderMarkdown } from '@/utils/markdown'
import type { GuestPlan } from '@/utils/guestPlan'
import { bookingQuery, bookingReferences, bookingReferenceWarnings, newBookingResearch, researchContext, type BookingResearch, type BookingReference, type ResearchKind } from '@/utils/bookingResearch'
const props = defineProps<{plan: GuestPlan; disabled: boolean}>()
const emit = defineEmits<{(e:'update', data: BookingResearch):void; (e:'discuss', text:string):void}>()
const data = ref<BookingResearch>(props.plan.bookingResearch || newBookingResearch(props.plan.startDate,props.plan.endDate))
const kind = ref<ResearchKind>('flight')
defineExpose({open: (value: ResearchKind) => {kind.value=value}})
const loading = ref(false)
const error = ref('')
const filter = ref('')
const resultFilters = reactive<ResultFilters>({keyword:'',group:'',maxPrice:null,direct:false,refundable:false,breakfast:false,time:'',keepUnknown:false,sort:'original'})
const compareOpen = ref(false)
const differencesOnly = ref(false)
function resetFilters() {filter.value='';Object.assign(resultFilters,{keyword:'',group:'',maxPrice:null,direct:false,refundable:false,breakfast:false,time:'',keepUnknown:false,sort:'original'})}
const activeId = ref('')
const comparing = ref<string[]>([])
let disposed = false
onBeforeUnmount(() => {disposed = true})
watch(data, d => emit('update', JSON.parse(JSON.stringify(d))), {deep:true})
const currentTrip = computed(() => researchContext(props.plan.destinations,props.plan.startDate,props.plan.endDate))
const queries = computed(() => data.value.history.filter(h => h.kind === kind.value))
const active = computed(() => queries.value.find(q => q.id === activeId.value) || queries.value[0])
const activeReferences = computed(() => active.value ? bookingReferences(active.value.markdown,active.value.kind,active.value.query,active.value.id,active.value.checkedAt,active.value.references[0]?.tripContext || '') : [])
const results = computed(() => filterReferences(activeReferences.value,{...resultFilters,keyword:filter.value}))
const priceGroups = computed(() => [...new Set(activeReferences.value.map(r=>priceGroup(bookingFacts(r))).filter(Boolean))])
const unpriced = computed(() => activeReferences.value.filter(r=>!priceGroup(bookingFacts(r))).length)
const facts = computed(() => new Map(activeReferences.value.map(r=>[r.id,bookingFacts(r)])))
function fact(r:BookingReference,key:string) {return String((facts.value.get(r.id) || bookingFacts(r))[key as keyof ReturnType<typeof bookingFacts>] || t('未提供 / 待核验'))}
const comparisonRows = computed(() => (kind.value==='flight' ? flightRows : hotelRows).filter(row=>!differencesOnly.value || new Set(compareItems.value.map(r=>fact(r,row.key))).size>1))
watch(()=>resultFilters.group,()=>{resultFilters.maxPrice=null;if(!resultFilters.group && resultFilters.sort==='price') resultFilters.sort='original'})
const compareItems = computed(() => activeReferences.value.filter(r => comparing.value.includes(r.id)))
const stale = computed(() => !!active.value && active.value.formKey !== JSON.stringify(data.value[kind.value]))
watch(kind, () => {activeId.value = ''; resetFilters(); comparing.value = []; compareOpen.value=false; error.value = ''})
watch(activeId, () => {comparing.value = [];compareOpen.value=false;resetFilters()})
function syncDates() {
  if (kind.value === 'flight') {data.value.flight.depart=props.plan.startDate; data.value.flight.returnDate=props.plan.endDate}
  else {data.value.hotel.checkIn=props.plan.startDate;data.value.hotel.checkOut=props.plan.endDate}
}
async function search() {
  if (loading.value || props.disabled) return
  error.value = ''
  let query: string
  try {query=bookingQuery(kind.value,data.value)} catch(e) {error.value=(e as Error).message;return}
  const requestedKind = kind.value
  const formKey = JSON.stringify(data.value[requestedKind])
  const tripContext = currentTrip.value
  loading.value=true
  try {
    const result=await searchBooking({kind:requestedKind,query,access:requestedKind==='flight'?{origin:data.value.flight.origin,depart:data.value.flight.depart,returnDate:data.value.flight.roundTrip?data.value.flight.returnDate:undefined}:undefined})
    if(disposed) return
    if(!result.available || !result.markdown?.trim()) {error.value=t('暂时没有取得可用的携程结果。请稍后重试或调整条件；已收藏的参考会保留。'); return}
    const id=crypto.randomUUID(), checkedAt=new Date().toISOString()
    data.value.history.unshift({id,kind:requestedKind,query,markdown:result.markdown,checkedAt,formKey,references:bookingReferences(result.markdown,requestedKind,query,id,checkedAt,tripContext)})
    activeId.value=id;filter.value='';comparing.value=[]
  } catch {if(!disposed) error.value=t('查询暂时失败，请检查服务连接后重试。已有方案不会被清除。')}
  finally {loading.value=false}
}
function same(a:BookingReference,b:BookingReference) {return a.id===b.id || (a.query===b.query && a.markdown===b.markdown)}
function selected(r:BookingReference) {return data.value.selected.some(s=>same(s,r))}
function toggle(r:BookingReference) {data.value.selected=selected(r) ? data.value.selected.filter(s=>!same(s,r)) : [...data.value.selected,r]}
function toggleCompare(id:string) {if(comparing.value.includes(id)) comparing.value=comparing.value.filter(x=>x!==id);else if(comparing.value.length<3) comparing.value.push(id)}
function time(value:string) {return formatDate(value,{dateStyle:'medium',timeStyle:'short',hour12:false})}
function discuss() {emit('discuss',t('请结合我收藏的机票和酒店参考，帮我比较交通便利程度、时间安排和预算取舍。先问我尚未确定的偏好，不要直接生成行程。'))}
</script>
<template>
<section class="research">
  <header><div><span class="eyebrow">{{ t("携程问道 · 机票与住宿") }}</span><h2>{{ t("先看看怎么去、住哪里") }}</h2><p>{{ t("补齐查询条件，再比较和收藏意向参考。多城市旅行可以分站、分航段查询。") }}</p></div><span class="selected-count">{{ t("已收藏") }} {{ data.selected.length }} {{ t("条") }}</span></header>
  <div class="research-tabs" role="tablist" :aria-label="t('查询类型')"><button role="tab" :aria-selected="kind==='flight'" :disabled="loading" @click="kind='flight'">{{ t("✈ 机票查询") }}</button><button role="tab" :aria-selected="kind==='hotel'" :disabled="loading" @click="kind='hotel'">{{ t("⌂ 酒店查询") }}</button></div>
  <el-form label-position="top" :disabled="loading || disabled" class="search-form">
    <template v-if="kind==='flight'">
      <el-form-item :label="t('行程类型')"><el-radio-group v-model="data.flight.roundTrip"><el-radio-button :label="true">{{ t("往返") }}</el-radio-button><el-radio-button :label="false">{{ t("单程") }}</el-radio-button></el-radio-group></el-form-item>
      <div class="form-grid"><el-form-item :label="t('出发城市 / 机场')"><el-input v-model="data.flight.origin" :placeholder="t('例如：北京 / PEK')" /></el-form-item><el-form-item :label="t('到达城市 / 机场')"><el-input v-model="data.flight.destination" :placeholder="t('例如：罗马 / FCO')" /></el-form-item><el-form-item :label="t('航班出发日期')"><el-date-picker v-model="data.flight.depart" value-format="YYYY-MM-DD" type="date" /></el-form-item><el-form-item v-if="data.flight.roundTrip" :label="t('航班返程日期')"><el-date-picker v-model="data.flight.returnDate" value-format="YYYY-MM-DD" type="date" /></el-form-item>
      <el-form-item :label="t('成人乘客')"><el-input-number v-model="data.flight.adults" :min="1" :max="9" /></el-form-item><el-form-item :label="t('儿童乘客')"><el-input-number v-model="data.flight.children" :min="0" :max="8" /></el-form-item><el-form-item :label="t('舱位')"><el-select v-model="data.flight.cabin"><el-option v-for="c in [t('经济舱'),t('超级经济舱'),t('商务舱'),t('头等舱')]" :key="c" :label="t(c)" :value="c" /></el-select></el-form-item><el-form-item :label="data.flight.roundTrip ? t('每人往返含税预算') : t('每人单程含税预算')"><el-input v-model="data.flight.budget" :placeholder="t('例如：5000–8000')" /></el-form-item><el-form-item :label="t('机票价格币种')"><el-select v-model="data.flight.currency"><el-option v-for="c in ['CNY','EUR','USD','GBP','JPY']" :key="c" :value="c" :label="t(c)" /></el-select></el-form-item></div>
      <el-checkbox v-model="data.flight.direct">{{ t("只看直飞") }}</el-checkbox><el-form-item :label="t('机票补充要求')"><el-input v-model="data.flight.notes" maxlength="1000" :placeholder="t('例如：带一位6岁儿童、含托运行李、避开凌晨到达；婴儿乘机请注明月龄')" /></el-form-item>
    </template>
    <template v-else><div class="form-grid"><el-form-item :label="t('住宿城市')"><el-input v-model="data.hotel.city" :placeholder="t('例如：巴黎（每次查询一站）')" /></el-form-item><el-form-item :label="t('区域 / 地标偏好')"><el-input v-model="data.hotel.area" :placeholder="t('例如：靠近火车站或博物馆')" /></el-form-item><el-form-item :label="t('酒店入住日期')"><el-date-picker v-model="data.hotel.checkIn" value-format="YYYY-MM-DD" type="date" /></el-form-item><el-form-item :label="t('酒店退房日期')"><el-date-picker v-model="data.hotel.checkOut" value-format="YYYY-MM-DD" type="date" /></el-form-item><el-form-item :label="t('房间数量')"><el-input-number v-model="data.hotel.rooms" :min="1" :max="9" /></el-form-item><el-form-item :label="t('入住成人总数')"><el-input-number v-model="data.hotel.adults" :min="1" :max="20" /></el-form-item><el-form-item :label="t('儿童年龄（无儿童可留空）')"><el-input v-model="data.hotel.childAges" :placeholder="t('例如：5, 9')" /></el-form-item><el-form-item :label="t('每间每晚含税预算')"><el-input v-model="data.hotel.budget" :placeholder="t('例如：800–1200')" /></el-form-item><el-form-item :label="t('酒店价格币种')"><el-select v-model="data.hotel.currency"><el-option v-for="c in ['CNY','EUR','USD','GBP','JPY']" :key="c" :value="c" :label="t(c)" /></el-select></el-form-item></div><div class="checks"><el-checkbox v-model="data.hotel.breakfast">{{ t("含早餐") }}</el-checkbox><el-checkbox v-model="data.hotel.refundable">{{ t("可免费取消") }}</el-checkbox></div><el-form-item :label="t('酒店补充要求')"><el-input v-model="data.hotel.notes" maxlength="1000" :placeholder="t('例如：双床房、有电梯、安静、靠近地铁')" /></el-form-item></template>
    <div class="query-actions"><el-button @click="syncDates">{{ t("使用旅行日期") }}</el-button><el-button type="primary" :loading="loading" @click="search">{{ loading ? t('正在查询携程…') : kind==='flight' ? t('查询机票方案') : t('查询酒店方案') }}</el-button></div>
  </el-form>
  <p v-if="loading" role="status" class="muted">{{ t("正在向携程问道查询，请稍候。结果将显示来源和查询时间。") }}</p><el-alert v-if="error" :title="error" type="warning" :closable="false" show-icon />
  <section v-if="active" class="results"><div class="result-head"><h3>{{ t("查询结果") }}</h3><el-select v-model="activeId" :placeholder="time(active.checkedAt)" :aria-label="t('查看历史查询')"><el-option v-for="q in queries" :key="q.id" :value="q.id" :label="time(q.checkedAt) + ' · ' + q.query.slice(5,45)" /></el-select></div><p class="muted">{{ t("来源：携程问道 ·") }} {{ time(active.checkedAt) }} {{ t("查询 · 价格与可售情况以预订页为准") }}</p><el-alert v-if="stale" :title="t('查询条件已更改，下方仍是上次结果。点击查询后获取新结果。')" type="info" :closable="false" />
    <details><summary>{{ t("查看本次查询条件与完整原文") }}</summary><p class="query-text">{{ active.query }}</p><div class="provider-markdown" v-html="renderMarkdown(active.markdown)" /></details>
    <div class="result-filters">
      <div class="filter-heading"><strong>{{ t("筛选已返回的结果") }}</strong><span>{{ results.length }} / {{ activeReferences.length }} {{ t("条") }}</span><el-button link @click="resetFilters">{{ t("重置筛选") }}</el-button></div>
      <el-input v-model="filter" :aria-label="t('结果关键词')" :placeholder="t('搜索酒店名、航司或地点')" clearable />
      <div class="filter-grid"><el-select v-model="resultFilters.group" :aria-label="t('可比较的价格口径')" :placeholder="t('选择币种与计价口径后筛价格')" clearable><el-option v-for="group in priceGroups" :key="group" :value="group" :label="t(group)" /></el-select><el-input-number v-model="resultFilters.maxPrice" :aria-label="t('结果价格上限')" :disabled="!resultFilters.group" :min="0" :controls="false" :placeholder="t('价格上限（所选口径）')" /><el-select v-model="resultFilters.sort" :aria-label="t('结果排序')"><el-option :label="t('来源默认顺序')" value="original" /><el-option :label="t('同口径价格从低到高')" value="price" :disabled="!resultFilters.group" /><el-option v-if="kind==='flight'" :label="t('时长从短到长')" value="duration" /></el-select><el-select v-if="kind==='flight'" v-model="resultFilters.time" :aria-label="t('起飞时间筛选')" :placeholder="t('起飞时段（当地时间）')" clearable><el-option :label="t('凌晨 00:00–06:00')" value="night" /><el-option :label="t('上午 06:00–12:00')" value="morning" /><el-option :label="t('下午 12:00–18:00')" value="afternoon" /><el-option :label="t('晚上 18:00–24:00')" value="evening" /></el-select></div>
      <div class="filter-checks"><el-checkbox v-if="kind==='flight'" v-model="resultFilters.direct">{{ t("来源明确直飞") }}</el-checkbox><el-checkbox v-if="kind==='hotel'" v-model="resultFilters.breakfast">{{ t("来源明确含早餐") }}</el-checkbox><el-checkbox v-model="resultFilters.refundable">{{ t("来源明确免费取消") }}</el-checkbox><el-checkbox v-model="resultFilters.keepUnknown">{{ t("保留这些条件未提供的结果") }}</el-checkbox></div>
      <p class="muted">{{ unpriced }} {{ t("条结果缺少可比较的价格口径，不能参与价格筛选排序。条件未提供不等于符合条件；这里仅整理来源信息，不代表已核实库存。") }}</p>
    </div>
    <div v-if="!results.length" class="empty-results"><h4>{{ t("没有符合这些筛选条件的结果") }}</h4><p>{{ t("可放宽条件，或保留未提供该信息的结果再逐一核验。") }}</p><el-button @click="resetFilters">{{ t("清除结果筛选") }}</el-button></div>
    <article v-for="r in results" :key="r.id" class="reference-card">
      <div class="reference-head"><h4>{{ r.title }}</h4><el-checkbox :model-value="comparing.includes(r.id)" :disabled="!comparing.includes(r.id) && comparing.length>=3" @change="toggleCompare(r.id)">{{ t("加入对比") }}</el-checkbox></div>
      <div class="price-summary"><strong>{{ fact(r,'priceText') }}</strong><span>{{ fact(r,'currency') }} · {{ fact(r,'basis') }}</span></div>
      <dl class="fact-grid"><template v-for="row in (kind==='flight' ? flightRows : hotelRows).filter(row=>!['priceText','currency','basis'].includes(row.key))" :key="row.key"><div><dt>{{ t(row.label) }}</dt><dd>{{ fact(r,row.key) }}</dd></div></template></dl>
      <p v-for="warning in bookingReferenceWarnings(r)" :key="warning" class="verification-note">{{ t("待核验：") }}{{ t(warning) }}</p>
      <details><summary>{{ t("查看来源原文与预订链接") }}</summary><div class="provider-markdown" v-html="renderMarkdown(r.markdown)" /></details>
      <el-button :disabled="disabled" :type="selected(r) ? 'success' : 'primary'" plain @click="toggle(r)">{{ selected(r) ? t('已收藏 · 点击移除') : t('收藏为意向参考') }}</el-button>
    </article>
    <aside v-if="compareItems.length" class="compare-tray" :aria-label="t('待比较方案')"><div><strong>{{ t("已选") }} {{ compareItems.length }} {{ t("/ 3 条") }}</strong><span v-for="r in compareItems" :key="r.id"><button :aria-label="t('移出对比：')+r.title" @click="toggleCompare(r.id)">{{ r.title }} ×</button></span></div><div><el-button @click="comparing=[]">{{ t("清空") }}</el-button><el-button type="primary" :disabled="compareItems.length<2" @click="compareOpen=true">{{ t("打开对比表") }}</el-button></div></aside>
    <el-dialog v-model="compareOpen" :title="t('酒店 / 航班方案对比')" width="min(1180px, 94vw)" append-to-body>
      <div class="comparison-toolbar"><p>{{ t("按字段横向核对；不同币种或计价口径不计算差价。隐藏在筛选外的已选方案仍保留。") }}</p><el-checkbox v-model="differencesOnly">{{ t("只看不同项") }}</el-checkbox></div>
      <div class="comparison-table-wrap"><table class="comparison-table"><thead><tr><th scope="col">{{ t("比较项目") }}</th><th v-for="r in compareItems" :key="r.id" scope="col"><strong>{{ r.title }}</strong><el-button link @click="toggleCompare(r.id)">{{ t("移出对比") }}</el-button></th></tr></thead><tbody><tr v-for="row in comparisonRows" :key="row.key"><th scope="row">{{ t(row.label) }}</th><td v-for="r in compareItems" :key="r.id">{{ fact(r,row.key) }}</td></tr><tr><th scope="row">{{ t("待核验信息") }}</th><td v-for="r in compareItems" :key="r.id"><p v-for="w in bookingReferenceWarnings(r)" :key="w">{{ t(w) }}</p><span v-if="!bookingReferenceWarnings(r).length">{{ t("价格与可售情况需在预订页确认") }}</span></td></tr><tr><th scope="row">{{ t("查询时间 / 来源") }}</th><td v-for="r in compareItems" :key="r.id">{{ time(r.checkedAt) }}<br>{{ t("携程问道") }}</td></tr><tr><th scope="row">{{ t("保留方案") }}</th><td v-for="r in compareItems" :key="r.id"><el-button :disabled="disabled" :type="selected(r)?'success':'primary'" plain @click="toggle(r)">{{ selected(r)?t('已收藏 · 移除'):t('收藏参考') }}</el-button></td></tr></tbody></table></div>
      <p v-if="compareItems.length<2" class="muted">{{ t("请回到结果列表，至少选择两条参考进行比较。") }}</p>
    </el-dialog>
  </section>
  <section class="shortlist"><div class="result-head"><h3>{{ t("旅行意向清单") }}</h3><el-button v-if="data.selected.length" :disabled="disabled" @click="discuss">{{ t("让助手帮我权衡") }}</el-button></div><p class="muted">{{ t("收藏的参考会进入需求确认。尚未预订，也未锁定库存或价格。") }}</p><p v-if="!data.selected.length" class="muted">{{ t("暂未收藏。可以先查询，也可以继续和助手聊预算与偏好。") }}</p><article v-for="r in data.selected" :key="r.id" class="saved-reference"><div><span>{{ r.kind==='flight' ? t('✈ 机票') : t('⌂ 酒店') }}</span><strong>{{ r.title }}</strong><small>{{ time(r.checkedAt) }} {{ t("查询") }}</small><p v-if="r.tripContext!==currentTrip" class="stale-note">{{ t("旅行目的地或日期已变化，请重新核对这条参考。") }}</p><details><summary>{{ t("查看已收藏条件与参考") }}</summary><p>{{ r.query }}</p><p v-for="warning in bookingReferenceWarnings(r)" :key="warning" class="verification-note">{{ t("待核验：") }}{{ t(warning) }}</p><div class="provider-markdown" v-html="renderMarkdown(r.markdown)" /></details></div><el-button :disabled="disabled" link @click="toggle(r)">{{ t("移除") }}</el-button></article></section>
</section>
</template>
<style scoped>
.result-filters{padding:18px;background:var(--tt-surface-soft,#f8f8f8);border-radius:12px;margin:20px 0}.filter-heading{display:flex;gap:14px;align-items:center;margin-bottom:14px;font-size:13px}.filter-heading>.el-button{margin-left:auto}.filter-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:12px}.filter-grid .el-input-number{width:100%}.filter-checks{display:flex;gap:8px 18px;flex-wrap:wrap;margin-top:12px}.filter-checks .el-checkbox{margin:0}.price-summary{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;margin:20px 0}.price-summary strong{font-size:23px;color:var(--tt-primary)}.price-summary span{font-size:12px;color:var(--tt-text-secondary)}.fact-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 20px}.fact-grid dt{font-size:12px;color:var(--tt-text-secondary);margin-bottom:6px}.fact-grid dd{font-size:13px;line-height:1.7;margin:0;overflow-wrap:anywhere}.compare-tray{position:sticky;bottom:16px;z-index:5;display:flex;justify-content:space-between;gap:16px;align-items:center;padding:16px;background:var(--tt-surface);border:1px solid var(--tt-primary);border-radius:14px;box-shadow:0 6px 24px #0001;margin-top:20px}.compare-tray>div:first-child{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.compare-tray strong{font-size:13px}.compare-tray button{font:inherit;font-size:12px;cursor:pointer}.compare-tray span button{border:0;border-radius:8px;padding:6px 9px;background:var(--tt-primary-soft);color:var(--tt-primary);max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.compare-tray>div:last-child{display:flex;flex-shrink:0}.comparison-toolbar{display:flex;justify-content:space-between;gap:20px;align-items:center;font-size:13px}.comparison-toolbar p{color:var(--tt-text-secondary);line-height:1.7}.comparison-table-wrap{overflow:auto;max-height:65vh}.comparison-table{border-collapse:separate;border-spacing:0;width:100%;table-layout:fixed;min-width:720px}.comparison-table th,.comparison-table td{padding:16px;border-bottom:1px solid var(--tt-border);border-right:1px solid var(--tt-border);text-align:left;vertical-align:top;font-size:13px;line-height:1.8;overflow-wrap:anywhere}.comparison-table th:first-child{width:140px;background:var(--tt-surface-soft,#fafafa)}.comparison-table thead th{position:sticky;top:0;background:var(--tt-surface);z-index:1}.comparison-table thead strong{display:block}.comparison-table tbody th{font-weight:500;color:var(--tt-text-secondary)}.empty-results{text-align:center;padding:32px;border:1px dashed var(--tt-border);border-radius:12px}.empty-results p{font-size:13px;color:var(--tt-text-secondary)}

.verification-note{background:var(--el-color-warning-light-9,#fff8e8);color:var(--el-color-warning-dark-2,#916000);padding:10px 12px;border-radius:8px;font-size:12px;line-height:1.8}

.research{background:var(--tt-surface);border:1px solid var(--tt-border);border-radius:18px;padding:26px}.research header,.result-head,.reference-head{display:flex;align-items:center;justify-content:space-between;gap:16px}.eyebrow{font-size:12px;color:var(--tt-primary)}h2{font-size:22px;margin:10px 0}h3{font-size:17px}h4{font-size:15px;margin:0}.research header p,.muted{font-size:13px;color:var(--tt-text-secondary);line-height:1.8}.selected-count{white-space:nowrap;font-size:12px;background:var(--tt-primary-soft);padding:8px 12px;border-radius:20px}.research-tabs{display:flex;gap:8px;border-bottom:1px solid var(--tt-border);margin:22px 0}.research-tabs button{border:0;background:none;color:var(--tt-text-secondary);font:inherit;padding:12px 20px;cursor:pointer}.research-tabs button[aria-selected=true]{color:var(--tt-primary);border-bottom:2px solid var(--tt-primary);font-weight:600}.form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 18px}.form-grid :deep(.el-date-editor),.form-grid :deep(.el-input-number),.form-grid .el-select{width:100%}.query-actions{display:flex;justify-content:flex-end;gap:8px}.checks{margin-bottom:12px}.results,.shortlist{margin-top:28px;border-top:1px solid var(--tt-border);padding-top:18px}.result-head>.el-select{width:260px}.result-tools{display:flex;align-items:center;gap:16px;margin:20px 0}.result-tools .el-input{flex:1}.result-tools>span{font-size:12px;color:var(--tt-text-secondary)}details{font-size:13px;line-height:1.8;margin:12px 0}summary{cursor:pointer;color:var(--tt-primary)}.query-text{color:var(--tt-text-secondary)}.reference-card{padding:20px;border:1px solid var(--tt-border);border-radius:14px;margin-top:14px}.provider-markdown{font-size:13px;line-height:1.85;overflow-wrap:anywhere;overflow-x:auto}.provider-markdown :deep(img){max-width:100%;max-height:240px;object-fit:contain}.provider-markdown :deep(table){border-collapse:collapse;min-width:100%}.provider-markdown :deep(td),.provider-markdown :deep(th){padding:8px;border:1px solid var(--tt-border);text-align:left}.provider-markdown :deep(a){color:var(--tt-primary)}.provider-markdown :deep(h3){font-size:16px}.compare-grid{display:grid;gap:14px;overflow-x:auto}.compare-grid>article{padding:18px;border:1px solid var(--tt-border);border-radius:12px}.saved-reference{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:16px 0;border-bottom:1px solid var(--tt-border)}.saved-reference>div{min-width:0}.saved-reference span,.saved-reference strong,.saved-reference small{display:block;margin-bottom:6px}.saved-reference span,.saved-reference small{font-size:12px;color:var(--tt-text-secondary)}.stale-note{color:var(--el-color-warning);font-size:12px}
</style>

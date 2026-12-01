<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import { nextTick, computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessageBox } from 'element-plus'
import { loadGuestPlan, normalizeDestinations, planDates, saveGuestPlan, planConfig } from '@/utils/guestPlan'
import { startOutlineJob, getOutlineJob, cancelOutlineJob, isAgentConfigured, type OutlineJob } from '@/utils/agentApi'
import { useAuthGuard } from '@/utils/authGuard'
import BookingResearchPanel from '@/components/BookingResearchPanel.vue'
import TravelConsultation from '@/components/TravelConsultation.vue'
import OutlineView from '@/components/itinerary/OutlineView.vue'
import TripMapView from '@/components/trip/TripMapView.vue'
import TravelIcon from '@/components/common/TravelIcon.vue'
import { findDestination } from '@/data/cems-destinations'
const route = useRoute()
const router = useRouter()
const { requireAuth } = useAuthGuard()
const plan = ref(loadGuestPlan(String(route.params.draftId)))
const referenceGuide = computed(() => findDestination(route.query.from))
const saveError = ref('')
const error = ref('')
const status = ref('')
const starting = ref(false)
const consulting = ref(false)
const activePane = ref<'conversation'|'research'|'itinerary'>('conversation')
const researchPanel = ref<InstanceType<typeof BookingResearchPanel> | null>(null)
async function openResearch(kind:'flight'|'hotel') {activePane.value='research';await nextTick();researchPanel.value?.open(kind)}
async function discussReference(text:string) {activePane.value='conversation';await nextTick();consultation.value?.discuss(text)}
async function openConversation() {activePane.value='conversation';await nextTick();consultation.value?.focus()}
const consultation = ref<InstanceType<typeof TravelConsultation> | null>(null)
const activeDate = ref('')
const outlineStale = computed(() => !!plan.value?.outline && !!plan.value.outlineConfig && plan.value.outlineConfig !== planConfig(plan.value))
const busy = computed(() => starting.value || !!plan.value?.jobId)
const dates = computed(() => plan.value ? planDates(plan.value.startDate, plan.value.endDate) : [])
const mapDays = computed(() => (plan.value?.outline?.days || []).map(d => ({date:d.date, theme:d.theme, items:d.places.flatMap((p, i) => typeof p.lat === 'number' && typeof p.lon === 'number' ? [{...p, lat:p.lat, lon:p.lon, transport_to_next:d.transport?.segments?.[i]}] : [])})))
let timer: ReturnType<typeof setTimeout> | undefined
let disposed = false
function persist() {
  if (!plan.value) return
  try { saveGuestPlan(plan.value); saveError.value = '' } catch { saveError.value = t('草稿保存失败：浏览器存储不可用或已满。请先保留本页内容，再重试保存。') }
}
watch(plan, persist, { deep: true })
function applyJob(job: OutlineJob) {
  if (!plan.value || plan.value.jobId !== job.id) return
  status.value = job.message || t('正在安排路线…')
  if (job.status === 'done') {
    if (job.outline) { plan.value.outline = job.outline; plan.value.outlineConfig = plan.value.jobConfig; activeDate.value = ''; status.value = t('行程已生成，你可以继续补充每日备注。') }
    else error.value = t('服务未返回行程，请重试。')
    plan.value.jobId = null
  } else if (job.status === 'error' || job.status === 'cancelled') {
    error.value = job.error || (job.status === 'cancelled' ? t('已停止生成，已保存的内容仍可继续编辑。') : t('生成失败，请重试。'))
    plan.value.jobId = null
  }
  persist()
}
async function poll() {
  const id = plan.value?.jobId
  if (!id || disposed) return
  try {
    const job = await getOutlineJob(id)
    if (disposed || plan.value?.jobId !== id) return
    if (!job) { plan.value.jobId = null; error.value = t('生成任务已失效，请重新生成。'); status.value = ''; return }
    error.value = ''; applyJob(job)
  } catch { if (!disposed) error.value = t('暂时无法连接生成服务，正在自动重连。草稿已保留。') }
  if (!disposed && plan.value?.jobId === id) timer = setTimeout(poll, 5000)
}
async function generate(brief: string) {
  const p = plan.value
  if (!p || busy.value || consulting.value || !brief.trim()) return
  error.value = ''
  p.destinations = normalizeDestinations(p.destinations)
  if (!p.destinations.length) { error.value = t('请选择至少一个国家或地区。'); return }
  if (!dates.value.length) { error.value = t('请选择有效的出发和返回日期，旅行长度为 1–60 天。'); return }
  if (!isAgentConfigured()) { error.value = t('AI 规划服务尚未配置，你仍可在右侧手动安排每天的行程。'); return }
  if (p.outline) {
    try { await ElMessageBox.confirm(t('重新生成会替换当前 AI 行程，每日备注会保留。'), t('重新生成行程'), {confirmButtonText:t('重新生成'), cancelButtonText:t('保留当前行程')}) } catch { return }
  }
  p.confirmedBrief = brief
  persist()
  if (saveError.value) return
  activePane.value = 'itinerary'; starting.value = true; status.value = t('正在提交旅行计划…')
  try {
    const job = await startOutlineJob({proposalId:null, destination:p.destinations.join(' → '), startDate:p.startDate, endDate:p.endDate, goals:`请覆盖以下所有目的地，按合理的地理顺序规划跨地区交通：${p.destinations.join('、')}。旅行节奏：${p.pace}。不要编造未提供的旅伴信息。补充偏好：${p.goals}。以下是用户最终确认的旅行意愿，请以此为核心约束；如有待定项请明确标注假设，不要当成用户已确认：\n${brief}`, guide:null, members:[]})
    p.jobConfig = planConfig(p); p.jobId = job.id; applyJob(job); persist()
    if (!disposed) void poll()
  } catch (e) { error.value = e instanceof Error ? e.message : t('提交失败，请重试。'); status.value = '' }
  finally { starting.value = false }
}
async function cancel() {
  const id = plan.value?.jobId
  if (!id) return
  try { const job = await cancelOutlineJob(id); if (job) applyJob(job); else { plan.value!.jobId = null; status.value = '' } }
  catch { error.value = t('停止失败，请稍后重试。') }
}
async function openMemberFeature(path: string, label: string) {
  persist()
  if (await requireAuth(label, route.fullPath)) router.push(path)
}
onMounted(() => { if (plan.value?.jobId) {status.value = t('正在恢复上次的生成进度…'); void poll()} })
onBeforeUnmount(() => {disposed = true; clearTimeout(timer); persist()})
</script>
<template>
  <main v-if="plan" class="guest-planner">
    <header class="planner-head"><div class="planner-heading-main"><RouterLink to="/world-map"><TravelIcon name="back" :size="14" />{{ t("欧洲地图 / 我的旅行草稿") }}</RouterLink><h1>{{ plan.destinations.join(' · ') || t('我的旅行计划') }}</h1><p><TravelIcon :name="saveError ? 'lock' : 'check'" :size="14" />{{ saveError ? t('草稿尚未保存，请重试') : t('已自动保存在当前浏览器') }}<span> {{ t("· 按你的方式，安排这次出发。") }}</span></p></div><div class="member-actions"><el-button @click="openMemberFeature('/group/create', t('群组旅行'))"><TravelIcon name="users" :size="16" />{{ t("群组旅行") }}</el-button></div></header>
    <section v-if="referenceGuide" class="planner-reference"><img :src="referenceGuide.image" :alt="referenceGuide.imageAlt" width="180" height="130" /><div><h2>{{ referenceGuide.days.length }} {{ t("天，从") }}{{ t(referenceGuide.name) }}{{ t("开始。") }}</h2><span>{{ t("已加入起步路线 · 平台编辑参考") }}</span><p>{{ referenceGuide.days.map(day => t(day.title)).join(' / ') }}</p><RouterLink :to="'/destinations/' + referenceGuide.id">{{ t("回看完整指南") }} <TravelIcon name="arrow" :size="14" /></RouterLink></div></section>
    <el-alert v-if="saveError" :title="t(saveError)" type="error" :closable="false" show-icon /><el-button v-if="saveError" @click="persist">{{ t("重试保存") }}</el-button>
    <div class="planner-layout">
      <aside class="preferences"><h2>{{ t("按你的方式出发") }}</h2><el-form label-position="top" :disabled="busy || consulting">
        <el-form-item :label="t('国家 / 地区（支持多选）')"><el-select v-model="plan.destinations" multiple filterable allow-create default-first-option :multiple-limit="12" :placeholder="t('输入国家或地区，按回车添加')"><el-option v-for="d in plan.destinations" :key="d" :label="t(d)" :value="d" /></el-select></el-form-item>
        <el-form-item :label="t('出发日期')"><el-date-picker v-model="plan.startDate" type="date" value-format="YYYY-MM-DD" :placeholder="t('选择出发日期')" /></el-form-item>
        <el-form-item :label="t('返回日期')"><el-date-picker v-model="plan.endDate" type="date" value-format="YYYY-MM-DD" :placeholder="t('选择返回日期')" /></el-form-item>
        <p v-if="dates.length" class="duration">{{ t("共") }} {{ dates.length }} {{ t("天 ·") }} {{ plan.destinations.length }} {{ t("个目的地") }}</p>
        <el-form-item :label="t('旅行节奏')"><el-radio-group v-model="plan.pace"><el-radio-button :value="t('轻松')">{{ t("轻松") }}</el-radio-button><el-radio-button :value="t('舒适')">{{ t("舒适") }}</el-radio-button><el-radio-button :value="t('充实')">{{ t("充实") }}</el-radio-button></el-radio-group></el-form-item>
        <el-form-item :label="t('兴趣、预算与特别想去的地方')"><el-input v-model="plan.goals" type="textarea" :rows="5" maxlength="3000" show-word-limit :placeholder="t('例如：喜欢博物馆和当地美食，尽量坐火车，每天不超过三个景点。')" /></el-form-item>
      </el-form><el-button class="generate" type="primary" size="large" :loading="busy" @click="openConversation">{{ busy ? t('正在规划旅行') : t('和旅行助手聊聊 →') }}</el-button>
      <p class="local-note">{{ t("无需登录。草稿仅保存在当前设备和浏览器，清除浏览器数据会删除草稿。") }}</p><p class="local-note">{{ t("群组旅行和账号同步需要登录。此草稿不会自动加入群组。") }}</p>
      </aside>
      <section class="plan-content"><div class="content-head"><div><h2>{{ plan.outline ? t('继续完善你的旅行') : t('把想去的地方，慢慢排好') }}</h2></div><span v-if="dates.length">{{ dates.length }} {{ t("天") }}</span></div>
        <nav class="planning-tabs" :aria-label="t('旅行规划步骤')"><button :aria-pressed="activePane==='conversation'" @click="activePane='conversation'">{{ t("沟通与确认") }}</button><button :aria-pressed="activePane==='research'" @click="activePane='research'">{{ t("机票与酒店") }} <span v-if="plan.bookingResearch?.selected.length">{{ plan.bookingResearch.selected.length }}</span></button><button :aria-pressed="activePane==='itinerary'" @click="activePane='itinerary'">{{ t("我的行程") }}</button></nav>
        <TravelConsultation v-show="activePane==='conversation'" ref="consultation" :plan="plan" :disabled="busy" :active="activePane==='conversation'" @update="plan.consultation = $event" @busy="consulting = $event" @confirm="generate" @research="openResearch" />
        <BookingResearchPanel v-show="activePane==='research'" ref="researchPanel" :plan="plan" :disabled="busy || consulting" @update="plan.bookingResearch = $event" @discuss="discussReference" />
        <div v-if="busy || status" class="progress" role="status"><strong>{{ t(status) }}</strong><p v-if="starting">{{ t("正在提交，请稍候。提交完成后可以离开页面。") }}</p><p v-else-if="busy">{{ t("生成可能需要几分钟，可以离开页面，回来后继续查看进度。") }}</p><el-button v-if="plan.jobId" size="small" @click="cancel">{{ t("停止生成") }}</el-button></div>
        <el-alert v-if="error" :title="t(error)" type="warning" :closable="false" show-icon />
        <div v-show="activePane==='itinerary'" class="itinerary-content">
        <el-empty v-if="!plan.outline && !busy" :description="t('先和助手确认旅行需求，再生成行程。你也可以在下方填写每日备注。')"><el-button type="primary" @click="openConversation">{{ t("返回需求沟通") }}</el-button></el-empty>
        <el-alert v-if="outlineStale" :title="t('旅行偏好已修改，下方仍是上次生成的路线。重新生成后才会更新。')" type="info" :closable="false" /><template v-if="plan.outline"><TripMapView :destination="plan.destinations.join(' · ')" v-if="mapDays.some(d => d.items.length)" :days="mapDays" :active-date="activeDate" height="360px" @select-date="activeDate = $event" /><OutlineView :hide-meeting="true" :outline="plan.outline" :active-date="activeDate" @select-date="activeDate = $event" /></template>

        <section v-if="dates.length" class="manual-days"><h3>{{ plan.outline ? t('我的每日备注') : t('手动规划 · 也可以直接从这里开始') }}</h3><article v-for="(date, i) in dates" :key="date"><div><span>D{{ i+1 }}</span><strong>{{ date }}</strong></div><el-input v-model="plan.notes[date]" type="textarea" :autosize="{minRows:2,maxRows:8}" maxlength="5000" :aria-label="date + t(' 的计划与备注')" :placeholder="t('今天想去哪里？填写景点、住宿、交通或待办事项…')" /></article></section>
        </div>
      </section>
    </div>
  </main>
  <section v-else class="draft-not-found"><TravelIcon name="compass" :size="42" /><h1>{{ t("当前浏览器中没有找到这份草稿") }}</h1><p>{{ t("草稿保存在创建它的设备和浏览器。你可以回到欧洲地图，开始新的计划。") }}</p><el-button type="primary" @click="router.push('/world-map')">{{ t("探索目的地，开始新计划") }}</el-button></section>
</template>
<style scoped>
.planning-tabs{display:flex;gap:6px;border-bottom:1px solid var(--tt-border);padding-bottom:12px}.planning-tabs button{border:0;border-radius:10px;padding:12px 16px;background:transparent;color:var(--tt-text-secondary);font:inherit;font-size:14px;cursor:pointer}.planning-tabs button[aria-pressed=true]{color:var(--tt-primary);background:var(--tt-primary-soft);font-weight:600}.planning-tabs span{margin-left:6px;font-size:12px}.itinerary-content{display:flex;flex-direction:column;gap:20px}

.guest-planner{max-width:1540px;margin:auto;color:var(--tt-text)}.planner-head{display:flex;justify-content:space-between;align-items:center;gap:24px;margin-bottom:28px}.planner-head a{color:var(--tt-text-secondary);font-size:13px;text-decoration:none}.planner-head h1{font-size:28px;margin:14px 0 8px;overflow-wrap:anywhere}.planner-head p{font-size:13px;color:var(--tt-text-secondary)}.member-actions{display:flex;flex-shrink:0}.planner-layout{display:grid;grid-template-columns:330px minmax(0,1fr);gap:28px;align-items:start}.preferences{position:sticky;top:24px;border:1px solid var(--tt-border);background:var(--tt-surface);border-radius:16px;padding:24px}.eyebrow{font-size:11px;font-weight:700;letter-spacing:2px;color:var(--tt-primary)}h2{font-size:20px;margin:12px 0 24px}.preferences :deep(.el-date-editor),.preferences .el-select{width:100%}.generate{width:100%}.local-note{font-size:12px;line-height:1.8;color:var(--tt-text-secondary);margin:16px 0 0}.duration{font-size:13px;color:var(--tt-primary)}.plan-content{display:flex;flex-direction:column;gap:20px;min-width:0}.content-head{display:flex;justify-content:space-between;align-items:center}.content-head h2{margin-bottom:0}.content-head>span{font-size:13px;color:var(--tt-text-secondary)}.empty-plan{background:var(--tt-surface);border:1px dashed var(--tt-border);border-radius:18px;padding:60px 24px;text-align:center}.empty-symbol{display:inline-grid;place-items:center;width:64px;height:64px;background:var(--tt-primary-soft);color:var(--tt-primary);border-radius:18px;font-size:36px}.empty-plan h3{margin-top:24px;font-size:22px}.empty-plan p{font-size:14px;line-height:1.9;color:var(--tt-text-secondary)}.steps{display:flex;justify-content:center;gap:18px;margin-top:36px;font-size:12px;color:var(--tt-text-secondary)}.manual-days>h3{font-size:15px}.manual-days article{padding:20px;border:1px solid var(--tt-border);border-radius:12px;background:var(--tt-surface);margin:12px 0}.manual-days article>div:first-child{display:flex;gap:12px;align-items:center;margin-bottom:14px;font-size:13px}.manual-days article span{background:var(--tt-primary-soft);color:var(--tt-primary);border-radius:6px;padding:6px 10px;font-weight:700}.progress{background:var(--tt-primary-soft);border-radius:12px;padding:20px;font-size:14px}.progress p{font-size:13px;color:var(--tt-text-secondary)}

/* Dispatch workspace: keep the live consultation, research and outline flows. */
.guest-planner{max-width:none}.planner-head{padding:2px 0 27px;border-bottom:1px solid var(--tt-border);margin-bottom:30px}.planner-head a{display:inline-flex;align-items:center;gap:6px;font-size:11px}.planner-head h1{font-size:32px;font-weight:750;margin:16px 0 12px;letter-spacing:-.03em}.planner-head p{font-size:11px;display:flex;align-items:center;gap:5px;flex-wrap:wrap}.planner-head p>svg{color:var(--tt-success)}.member-actions .el-button{font-size:12px}
.planner-reference{display:flex;gap:23px;align-items:center;border-bottom:1px solid var(--tt-border);padding:0 0 26px;margin-bottom:30px}.planner-reference>img{width:156px;height:116px;object-fit:cover;border-radius:3px;flex-shrink:0}.planner-reference>div>span{display:block;margin:6px 0 7px;font-size:10px;color:var(--tt-accent-ink);font-weight:600}.planner-reference h2{margin:8px 0;font-size:21px;font-weight:700}.planner-reference p{color:var(--tt-text-secondary);font-size:11px;line-height:1.8;margin:0 0 8px}.planner-reference a{display:inline-flex;align-items:center;gap:8px;font-size:11px}
.planner-layout{grid-template-columns:290px minmax(0,1fr);gap:32px}.preferences{padding:24px;border-radius:10px}.preferences h2{font-size:20px;font-weight:700;margin:0 0 26px}.preferences .el-form-item{margin-bottom:22px}.preferences .el-form-item :deep(.el-form-item__label){font-size:11px;font-weight:600}.preferences :deep(.el-radio-button__inner){font-size:12px;padding:9px 12px}.preferences :deep(.el-date-editor){max-width:100%}.duration{font-size:11px;margin:0 0 24px}.preferences .generate{font-size:12px}.local-note{font-size:10px;margin-top:14px;line-height:1.9}
.plan-content{gap:22px}.content-head h2{font-size:23px;margin:0}.content-head>span{font-size:11px}.planning-tabs{gap:22px;padding-bottom:0;margin-top:0}.planning-tabs button{border-radius:0;padding:13px 0;border-bottom:2px solid transparent;font-size:12px;min-height:44px}.planning-tabs button[aria-pressed=true]{background:none;border-bottom-color:var(--tt-accent);color:var(--tt-ink);font-weight:700}.planning-tabs button:hover{color:var(--tt-ink)}.manual-days article{border-radius:10px;padding:20px}.manual-days>h3{font-size:16px;font-weight:650}.manual-days article>div:first-child{font-size:12px}.progress{border-radius:8px;font-size:13px}.progress p{font-size:12px}
@media(max-width:1100px){.planner-layout{grid-template-columns:260px minmax(0,1fr);gap:24px}.preferences{padding:21px}.planning-tabs{gap:15px}}
@media(max-width:800px){.planner-layout{display:flex;flex-direction:column;gap:30px}.preferences{position:static;width:100%;padding:24px}.plan-content{width:100%}.planner-head{align-items:flex-start;gap:16px}.planner-head h1{font-size:28px}.planner-head p{font-size:10px}.planner-head p>span{display:none}.member-actions .el-button{font-size:11px;padding:10px}.planner-reference{gap:17px}.planner-reference>img{width:110px;height:125px}.planner-reference h2{font-size:19px;line-height:1.6}.planner-reference p{font-size:10px}.planner-reference>div>span{font-size:9px}.content-head h2{font-size:22px}.planning-tabs{gap:20px;flex-wrap:wrap}.planning-tabs button{font-size:12px}.preferences h2{margin-bottom:23px}.manual-days article{padding:17px}.planner-layout :deep(.el-date-editor){width:100%;min-width:0}.planner-layout :deep(.el-radio-group){flex-wrap:wrap}}
@media(max-width:360px){.planner-head{flex-direction:column}.planner-head h1{font-size:26px}.planner-reference{align-items:flex-start;gap:13px}.planner-reference>img{width:83px;height:115px}.planner-reference h2{font-size:17px}.planning-tabs{gap:14px}.planning-tabs button{font-size:11px}.content-head h2{font-size:20px}.preferences{padding:20px}}
.draft-not-found{text-align:center;padding:90px 20px}.draft-not-found>svg{color:var(--tt-accent)}.draft-not-found h1{font-size:27px;font-weight:700;line-height:1.6;margin:23px 0 14px;letter-spacing:-.025em}.draft-not-found p{color:var(--tt-text-secondary);font-size:13px;line-height:1.9;max-width:55ch;margin:0 auto 27px}@media(max-width:760px){.draft-not-found{padding:65px 8px}.draft-not-found h1{font-size:23px}.draft-not-found p{font-size:12px}}
</style>

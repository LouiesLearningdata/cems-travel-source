<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave,useRoute } from 'vue-router'
import {onboardingEnabled,loadOnboarding,lookupExchangeBase,onboardingContext} from '@/onboarding/service'
import {onboardingInterests,type OnboardingRecord,type OnboardingRecommendation} from '../../../server/shared/onboarding'
import {registerAssistantSemester} from '@/utils/assistantSemester'
import { useAuthStore } from '@/stores/auth'
import { t, locale } from '@/i18n'
import { useScopedTask } from '@/team/useScopedTask'
import { newSemester, amountToMinor, minorToAmount, shareScopes, type SemesterProfile, type SemesterRecord, type SemesterSummary, type SemesterGroup, type ShareScope, type SharedSemester } from '../../../server/shared/semester'
import { clone } from '../../../server/shared/travel'
import * as service from '@/semester/service'
import StepFeedbackPanel from '@/onboarding/StepFeedbackPanel.vue'
import {completedStepFeedback} from '@/onboarding/stepFeedback'
import SemesterExplorer from '@/semester/SemesterExplorer.vue'
import SemesterCityReferences from '@/semester/SemesterCityReferences.vue'
import type {SemesterWish} from '../../../server/shared/semester'
import {rankSemesterWishes,normalizeSemesterRanks} from '../../../server/shared/semesterPlaces'
import '@/travel/travel.css'

const onboarding=ref<OnboardingRecord|null>(null),onboardingRoute=useRoute()
const onboardingDone=computed(()=>onboardingEnabled&&onboardingRoute.query.from==='onboarding'&&onboarding.value?.completedAt&&onboarding.value.semesterId===record.value?.id?completedStepFeedback(4,onboarding.value.profile,false,locale.value==='en-US'):null)
const auth = useAuthStore(), task = useScopedTask(() => auth.uid, service.semesterError)
const records = ref<SemesterSummary[]>([]), groups = ref<SemesterGroup[]>([]), record = ref<SemesterRecord | null>(null)
const profile = ref<SemesterProfile>(newSemester()), draftId = ref(''), selected = ref(''), currentCalendarVersion = ref(0)
const budgetText = ref(''), reserveText = ref('0.00'), interestsText = ref(''), baseline = ref('')
const wishEstimates = ref<Record<string, string>>({})
const ExchangeIdeas=defineAsyncComponent(()=>import('@/onboarding/ExchangeIdeas.vue'))
const ideasOpen=ref(false), ideaNotice=ref(''), timetable=ref<HTMLDetailsElement>()
const ideaBaseSaved=computed(()=>Boolean(record.value?.data.city && profile.value.city===record.value.data.city &&
  profile.value.countryCode===record.value.data.countryCode && profile.value.timeZone===record.value.data.timeZone))
const ideaInterests=computed(()=>onboardingInterests.filter(item =>
  record.value?.data.interests.some(interest=>[item.id,item.zh,item.en.toLowerCase()].some(name=>name===interest.toLowerCase())))
  .map(item=>item.id))
const ideaSelections=computed(()=>profile.value.wishes.flatMap(wish=>wish.location?['google:'+wish.location.placeId]:[]))
function addIdea(place:OnboardingRecommendation){
  if(profile.value.wishes.some(wish=>wish.location?.placeId===place.place.placeId||wish.destination===place.name)){
    ideaNotice.value=t('这个城市已在心愿排行。','This city is already on your wish list.')
    return
  }
  if(profile.value.wishes.length>=50){
    ideaNotice.value=t('心愿排行已满。先移除一个城市，就能继续添加。','The wish list is full. Remove a city before adding another.')
    return
  }
  profile.value.wishes=normalizeSemesterRanks([...rankSemesterWishes(profile.value.wishes),{
    id:crypto.randomUUID(), destination:place.name, experience:place.description, priority:'want', topRank:null, estimateMinor:null, location:place.place,
  }])
  ideaNotice.value=t('已加入草稿。保存学期后，这个城市就会留在心愿排行。','Added to your draft. Save the semester to keep this city on your wish list.')
}
function reviewIdeasTimetable(){
  if(!timetable.value)return
  timetable.value.open=true
  timetable.value.querySelector<HTMLElement>('summary')?.focus({preventScroll:true})
  timetable.value.scrollIntoView({block:'start'})
}
watch(()=>record.value?.id,()=>{ ideasOpen.value=false; ideaNotice.value='' })
watch(()=>record.value?.version,()=>{ ideaNotice.value='' })
function readDraftAmount(value:string):number|null{try{return amountToMinor(value)}catch{return null}}
const researchWish=ref<SemesterWish|null>(null)
watch(()=>profile.value.wishes,()=>{if(researchWish.value)researchWish.value=profile.value.wishes.find(w=>w.id===researchWish.value!.id)||null},{deep:true})
const unregisterSemesterAssistant=registerAssistantSemester(()=>({uid:auth.uid,id:record.value?.id||draftId.value,saved:record.value,draft:{...profile.value,budgetMinor:readDraftAmount(budgetText.value),reserveMinor:readDraftAmount(reserveText.value)??0,wishes:profile.value.wishes.map(w=>({...w,estimateMinor:readDraftAmount(wishEstimates.value[w.id]||'')}))},dirty:dirty.value,loading:task.busy.value,wishId:researchWish.value?.id,onboarding:onboarding.value&&onboarding.value.semesterId===record.value?.id?onboardingContext(onboarding.value.profile):undefined}))
onBeforeUnmount(unregisterSemesterAssistant)
function researchCity(){ window.dispatchEvent(new CustomEvent('cems-semester-research',{detail:{semesterId:record.value?.id,wishId:researchWish.value?.id}})) }
const error = ref(''), notice = ref(''), selectedGroup = ref(''), scopes = ref<ShareScope[]>([]), shared = ref<SharedSemester[]>([])
const serialized = () => JSON.stringify({ data: profile.value, budget: budgetText.value, reserve: reserveText.value, interests: interestsText.value, estimates: wishEstimates.value })
const dirty = computed(() => Boolean(baseline.value) && serialized() !== baseline.value)
const busy = task.busy
const scopeNames: Record<ShareScope, [string, string]> = { availability_summary: ['可旅行时间摘要', 'Availability summary'], wishes: ['愿望与优先级', 'Wishes and priorities'], budget_ceiling: ['可用于旅行的预算上限', 'Travel budget ceiling'], travel_preferences: ['节奏与出行偏好', 'Travel preferences'] }
function resetForm() {
  record.value = null; selected.value = ''; draftId.value = crypto.randomUUID()
  profile.value = newSemester(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
  budgetText.value = ''; reserveText.value = '0.00'; interestsText.value = ''; wishEstimates.value = {}; baseline.value = serialized(); error.value = ''; notice.value = ''; scopes.value = []
}
function apply(value: SemesterRecord) {
  if (value.ownerId !== auth.uid) throw new Error('SEMESTER_NOT_FOUND')
  record.value = value; selected.value = value.id; profile.value = clone(value.data);profile.value.wishes=rankSemesterWishes(profile.value.wishes); currentCalendarVersion.value = value.calendarVersion
  budgetText.value = minorToAmount(value.data.budgetMinor); reserveText.value = minorToAmount(value.data.reserveMinor); interestsText.value = value.data.interests.join(', '); wishEstimates.value = Object.fromEntries(value.data.wishes.map(wish => [wish.id, minorToAmount(wish.estimateMinor)])); baseline.value = serialized()
  updateScopes()
}
function canDiscard() { return !dirty.value || window.confirm(t('有尚未保存的学期资料，是否放弃这些编辑？', 'Discard your unsaved semester edits?')) }
function newBrief() { if (!busy.value && canDiscard()) resetForm() }
async function load() {
  error.value = ''; notice.value = ''; const uid = auth.uid
  const ok = await task.run(async () => {
    const [items, teams, version] = await Promise.all([service.listSemesters(), service.semesterGroups(), service.calendarVersion()])
    const requested = onboardingRoute.query.brief
    const current = items.find(item => item.id === record.value?.id) || items.find(item => item.id === requested) || items[0]
    return { items, teams, version, brief: current ? await service.getSemester(current.id) : null }
  }, result => {
    if (uid !== auth.uid) return
    records.value = result.items; groups.value = result.teams; currentCalendarVersion.value = result.version
    if (result.brief) apply(result.brief); else resetForm()
  })
  if (!ok && task.error.value) error.value = task.error.value
}
async function reload() { if (canDiscard()) await load() }
async function choose(event: Event) {
  const id = (event.target as HTMLSelectElement).value
  if (!canDiscard()) { selected.value = record.value?.id || ''; return }
  if (!id) { resetForm(); return }
  error.value = ''; notice.value = ''
  const ok = await task.run(() => service.getSemester(id), value => apply(value))
  if (!ok) { selected.value = record.value?.id || ''; error.value = task.error.value }
}
async function save(submit: boolean) {
  if (busy.value) return
  error.value = ''; notice.value = ''; const version = record.value?.version || 0, id = record.value?.id || draftId.value
  let value: SemesterProfile
  try { value = { ...clone(profile.value), wishes: normalizeSemesterRanks(rankSemesterWishes(profile.value.wishes)).map(wish => ({ ...wish, estimateMinor: amountToMinor(wishEstimates.value[wish.id] || '') })), budgetMinor: amountToMinor(budgetText.value), reserveMinor: amountToMinor(reserveText.value) ?? 0, interests: [...new Set(interestsText.value.split(/[,，;；\n]/).map(v => v.trim()).filter(Boolean))] } }
  catch (cause) { error.value = service.semesterError(cause); return }
  const ok = await task.run(async () => {
    const existing=record.value?.data
    const baseChanged=!existing||value.city!==existing.city||value.countryCode!==existing.countryCode
    if(onboardingEnabled&&baseChanged&&value.city.trim()&&value.countryCode){
      const found=await lookupExchangeBase(value.city,value.countryCode).catch(()=>null)
      if(found){
        value.locations={...value.locations,city:found.place}
        const priorZone=existing?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
        if(found.timeZone&&value.timeZone===priorZone)value.timeZone=found.timeZone
      }
    }
    const saved = await service.saveSemester(id, version, value, submit, currentCalendarVersion.value)
    return { saved, items: await service.listSemesters() }
  }, result => { records.value = result.items; apply(result.saved); notice.value = submit ? t('学期资料已确认。','Semester brief confirmed.') : t('已保存。','Saved.') })
  if (!ok) error.value = task.error.value
}
function addWish() { const id = crypto.randomUUID(); profile.value.wishes.push({ id, destination: '', experience: '', priority: 'want', topRank: null, estimateMinor: null }); wishEstimates.value[id] = '' }
function addPeriod() { profile.value.protectedPeriods.push({ id: crypto.randomUUID(), label: '', kind: 'study', startDate: profile.value.startDate, endDate: profile.value.startDate }) }
function updateScopes() { scopes.value = [...(record.value?.shares.find(share => share.groupId === Number(selectedGroup.value) && share.active)?.scopes || [])] }
async function groupChanged() {
  updateScopes(); shared.value = []; error.value = ''
  if (!selectedGroup.value) return
  const ok = await task.run(() => service.sharedSemesters(Number(selectedGroup.value)), result => { shared.value = result })
  if (!ok) error.value = task.error.value
}
async function share(revoke = false) {
  if (!record.value || dirty.value || !selectedGroup.value || busy.value) return
  error.value = ''; notice.value = ''
  const current = record.value, groupId = Number(selectedGroup.value), requested = revoke ? [] : [...scopes.value]
  const ok = await task.run(async () => {
    const saved = await service.shareSemester(current, groupId, requested)
    return { saved, summaries: await service.sharedSemesters(groupId) }
  }, result => { apply(result.saved); shared.value = result.summaries; notice.value = requested.length ? t('共享范围已保存，小组只会看到你允许的摘要。', 'Sharing is saved. Your group only sees the summaries you allowed.') : t('已撤回这份学期资料的共享。', 'Sharing for this semester brief has been revoked.') })
  if (!ok) error.value = task.error.value
}
function unload(event: BeforeUnloadEvent) { if (dirty.value) { event.preventDefault(); event.returnValue = '' } }
onBeforeRouteLeave(() => canDiscard())
onMounted(() => window.addEventListener('beforeunload', unload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', unload))
watch(() => auth.uid, () => { task.invalidate(); records.value = []; groups.value = []; record.value = null; selectedGroup.value = ''; shared.value = []; currentCalendarVersion.value = 0; resetForm(); if (auth.uid) void load() }, { immediate: true })
watch(locale, () => { error.value = ''; notice.value = '' })
</script>

<template>
  <main class="travel-page semester-page">
    <header class="section-head"><div><span class="eyebrow">YOUR EXCHANGE SEMESTER</span><h1>{{ t('我的交换学期','My exchange semester') }}</h1></div><RouterLink class="btn" to="/home">{{ t('返回我的旅行','Back to my trips') }}</RouterLink></header>
    <StepFeedbackPanel v-if="onboardingDone" :value="onboardingDone"/>
    <p v-if="onboarding?.semesterId===record?.id&&onboarding?.profile.homeSchool" class="muted">{{ t('母校','Home university') }} · {{ onboarding.profile.homeSchool }} <span v-if="onboarding.profile.startMonth"> · {{ onboarding.profile.startMonth }} — {{ onboarding.profile.endMonth }}</span> <RouterLink to="/onboarding">{{ t('调整交换资料','Edit exchange setup') }}</RouterLink></p><div class="semester-toolbar"><label class="field">{{ t('我的学期资料', 'My semester briefs') }}<select v-model="selected" :disabled="busy" @change="choose"><option value="">{{ t('新学期草稿', 'New semester draft') }}</option><option v-for="item in records" :key="item.id" :value="item.id">{{ item.title || item.city || t('未命名学期', 'Untitled semester') }} · {{ item.status === 'ready' ? t('已确认资料', 'Brief confirmed') : t('草稿', 'Draft') }}</option></select></label><button class="btn" :disabled="busy" @click="newBrief">{{ t('新建学期资料', 'New semester brief') }}</button><button class="btn" :disabled="busy" @click="reload">{{ t('重新载入', 'Reload') }}</button><span v-if="dirty" class="muted">{{ t('有未保存编辑', 'Unsaved edits') }}</span></div>
    <p v-if="error || task.error.value" class="error" role="alert">{{ error || task.error.value }}</p><p v-if="notice" class="success" role="status">{{ notice }}</p>
    <p v-if="busy" class="notice" role="status">{{ t('正在读取或保存资料…', 'Loading or saving your brief…') }}</p>
    <SemesterExplorer :key="auth.uid+':'+(record?.id||draftId)" v-model="profile" v-model:estimates="wishEstimates" :disabled="busy" @research="researchWish=$event" />
    <section v-if="onboardingEnabled && (record || profile.city)" class="panel semester-ideas">
      <button class="btn" type="button" :disabled="busy || !ideaBaseSaved" :aria-expanded="ideasOpen && ideaBaseSaved"
        @click="ideasOpen=!ideasOpen">{{ ideasOpen && ideaBaseSaved ? t('收起旅行灵感','Close travel ideas') : t('看从交换地出发的旅行灵感','Explore trips from your exchange base') }}</button>
      <p v-if="!ideaBaseSaved" class="muted">{{ t('保存交换城市后，就可以查看从这里出发的路线。','Save your exchange city to explore trips from there.') }}</p>
      <p v-if="ideaNotice" class="success" role="status">{{ ideaNotice }}</p>
      <ExchangeIdeas v-if="ideasOpen && ideaBaseSaved && record" :key="record.id" :semester-id="record.id"
        :base-name="record.data.city" :revision="record.version" :selected-ids="ideaSelections" :interests="ideaInterests"
        edit-timetable @edit="reviewIdeasTimetable" @toggle="addIdea" />
    </section>
    <section v-if="researchWish" class="panel semester-research"><button type="button" class="btn small" @click="researchWish=null">{{ t('收起','Close') }}</button><SemesterCityReferences :wish="researchWish" :uid="auth.uid" @research="researchCity"/></section>
    <div class="semester-layout"><form class="semester-main" @submit.prevent="save(false)"><fieldset :disabled="busy">
      <details class="panel semester-detail"><summary>{{ t('学期与日期','Semester and dates') }}</summary><div class="fields">
        <label class="field full">{{ t('学期名称', 'Semester title') }}<input v-model="profile.title" maxlength="120" :placeholder="t('例如：秋季交换学期', 'For example: Autumn exchange')" /></label>
        <label class="field">{{ t('交换开始', 'Semester starts') }}<input v-model="profile.startDate" type="date" /></label><label class="field">{{ t('交换结束', 'Semester ends') }}<input v-model="profile.endDate" type="date" /></label>
        <label class="field full">{{ t('基地时区', 'Base time zone') }}<input v-model="profile.timeZone" placeholder="Europe/Zurich" maxlength="100" /></label>
      </div></details>
      <details ref="timetable" class="panel semester-detail"><summary>{{ t('课表与保护时间','Timetable and protected time') }}</summary><header class="section-head"><div><h2>{{ t('课表', 'Timetable') }}</h2></div><RouterLink class="btn small" to="/schedule">{{ t('查看或导入我的课表', 'View or import my timetable') }}</RouterLink></header>
        <label class="field">{{ t('我对现有课表的核对状态', 'My timetable review') }}<select v-model="profile.calendarCoverage"><option value="unknown">{{ t('待核对', 'Not reviewed') }}</option><option value="reviewed">{{ t('已核对', 'Reviewed') }}</option></select></label>
        <label class="field" style="margin-top:16px">{{ t('私人时间说明', 'Private availability notes') }}<textarea v-model="profile.availabilityNote" maxlength="1000" /></label>
        <div v-for="(period,index) in profile.protectedPeriods" :key="period.id" class="semester-entry"><div class="fields"><label class="field">{{ t('保护时间名称（不向团队共享）', 'Private period title') }}<input v-model="period.label" maxlength="160" /></label><label class="field">{{ t('类型', 'Type') }}<select v-model="period.kind"><option value="study">{{ t('学习保护', 'Study time') }}</option><option value="exam">{{ t('考试', 'Exam') }}</option><option value="unavailable">{{ t('其他不能出行的时间', 'Other unavailable time') }}</option></select></label><label class="field">{{ t('开始日期', 'Start date') }}<input v-model="period.startDate" type="date" /></label><label class="field">{{ t('结束日期', 'End date') }}<input v-model="period.endDate" type="date" /></label></div><button class="btn small" type="button" @click="profile.protectedPeriods.splice(index,1)">{{ t('移除这段保护时间', 'Remove this period') }}</button></div>
        <button class="btn small" type="button" :disabled="profile.protectedPeriods.length>=100" @click="addPeriod">{{ t('添加考试或学习保护时间', 'Add an exam or protected period') }}</button>
      </details>
      <details class="panel semester-detail"><summary>{{ t('预算与出行偏好', 'Budget and travel preferences') }}</summary><div class="fields">
        <label class="field">{{ t('整个学期的旅行预算', 'Semester travel budget') }}<input v-model="budgetText" inputmode="decimal" placeholder="2400.00" /></label>
        <label class="field">{{ t('币种', 'Currency') }}<select v-model="profile.currency"><option v-for="currency in ['EUR','CHF','GBP','CNY','USD']" :key="currency">{{ currency }}</option></select></label>
        <label class="field">{{ t('保护预留金', 'Protected reserve') }}<input v-model="reserveText" inputmode="decimal" /></label><label class="field">{{ t('旅行节奏', 'Travel pace') }}<select v-model="profile.pace"><option value="relaxed">{{ t('轻松', 'Relaxed') }}</option><option value="balanced">{{ t('均衡', 'Balanced') }}</option><option value="active">{{ t('充实', 'Active') }}</option></select></label>
        <label class="field full">{{ t('兴趣（用逗号分隔）', 'Interests, separated by commas') }}<input v-model="interestsText" maxlength="1600" :placeholder="t('徒步、文化、美食、摄影', 'Hiking, culture, food, photography')" /></label>
        <label class="field">{{ t('交通偏好', 'Transport') }}<select v-model="profile.transport"><option value="public">{{ t('公共交通', 'Public transport') }}</option><option value="car">{{ t('驾车', 'Driving') }}</option><option value="either">{{ t('都可以', 'Either') }}</option></select></label><label class="field">{{ t('夜车或夜间出行', 'Night travel') }}<select v-model="profile.nightTravel"><option value="ask">{{ t('每次先确认', 'Ask each time') }}</option><option value="avoid">{{ t('尽量避免', 'Avoid') }}</option><option value="allow">{{ t('可以接受', 'Acceptable') }}</option></select></label>
        <label class="field">{{ t('住宿偏好', 'Room preference') }}<select v-model="profile.room"><option value="either">{{ t('都可以', 'Either') }}</option><option value="private">{{ t('私人房间', 'Private room') }}</option><option value="shared">{{ t('可以共享房间', 'Shared room is acceptable') }}</option></select></label><label class="field full">{{ t('私人补充说明', 'Private notes') }}<textarea v-model="profile.notes" maxlength="2000" /></label>
      </div></details>
      <div class="semester-save"><button class="btn" type="submit">{{ t('保存私人草稿', 'Save private draft') }}</button><button class="btn primary" type="button" @click="save(true)">{{ t('确认这份学期资料', 'Confirm my semester brief') }}</button></div>
    </fieldset></form>
    <aside class="semester-aside"><section class="panel"><h2>{{ t('与团队共享哪些内容', 'Choose what to share') }}</h2><p v-if="!record" class="notice">{{ t('先保存这份学期资料，再选择共享范围。', 'Save your brief before sharing.') }}</p>
      <label class="field">{{ t('选择已有小组', 'Choose an existing group') }}<select v-model="selectedGroup" :disabled="busy" @change="groupChanged"><option value="">{{ t('请选择小组', 'Choose a group') }}</option><option v-for="group in groups" :key="group.id" :value="String(group.id)">{{ group.name }}</option></select></label>
      <div class="semester-scopes"><label v-for="scope in shareScopes" :key="scope" class="checkline"><input v-model="scopes" type="checkbox" :value="scope" :disabled="busy||!record" />{{ t(...scopeNames[scope]) }}</label></div>
      
      <p v-if="dirty" class="notice">{{ t('请先保存当前编辑，再改变共享范围。', 'Save your edits before changing sharing.') }}</p><div class="row"><button class="btn primary" :disabled="busy||!record||dirty||!selectedGroup" @click="share(false)">{{ t('保存共享范围', 'Save sharing') }}</button><button class="btn" :disabled="busy||!record||dirty||!selectedGroup" @click="share(true)">{{ t('撤回共享', 'Revoke sharing') }}</button></div>
    </section>
    <section v-if="selectedGroup" class="panel"><h2>{{ t('这个小组已共享的摘要', 'Shared with this group') }}</h2><p v-if="!shared.length" class="muted">{{ t('暂无共享资料。','No shared briefs yet.') }}</p><article v-for="(item,index) in shared" :key="item.semesterId" class="semester-shared"><h3>{{ item.title || t('成员的学期', 'A member’s semester') }}</h3><p>{{ item.ownerId===auth.uid?t('我', 'Me'):t('团队成员', 'Group member')+' '+(index+1) }} · {{ item.city }}</p><p class="muted">{{ item.startDate || '—' }} → {{ item.endDate || '—' }}</p><p v-if="item.availability" class="muted">{{ item.availability.coverage==='reviewed'?t('本人已核对现有课表；出行仍需核验。', 'Current timetable reviewed; travel still needs checking.'):t('可旅行时间尚未核对。', 'Availability has not been reviewed.') }}</p><p v-if="item.budgetCeiling">{{ t('预算上限', 'Budget ceiling') }}: {{ item.budgetCeiling.availableMinor===null?t('未知', 'Unknown'):minorToAmount(item.budgetCeiling.availableMinor)+' '+item.budgetCeiling.currency }}</p><p v-if="item.wishes?.length">{{ item.wishes.map(w=>w.destination).join(' · ') }}</p></article></section>
    </aside></div>
  </main>
</template>

<style scoped>
.semester-detail>summary{font-size:16px;font-weight:600;cursor:pointer;min-height:30px}.semester-detail[open]>summary{margin-bottom:22px}.semester-detail>.fields{margin-top:16px}.semester-research .section-head{margin-bottom:10px}

.semester-page h1{font-size:clamp(27px,3.2vw,43px);max-width:780px;line-height:1.18;margin:12px 0}.semester-toolbar{display:flex;gap:12px;align-items:end;flex-wrap:wrap;margin:24px 0}.semester-toolbar>.field{min-width:260px;flex:1}.semester-layout{display:grid;grid-template-columns:minmax(0,2fr) minmax(280px,1fr);gap:24px;align-items:start}.semester-main fieldset{border:0;padding:0;margin:0;min-width:0}.semester-main .panel{margin-bottom:22px}.semester-main h2,.semester-aside h2{margin-bottom:16px;font-size:23px}.semester-entry{border-top:1px solid var(--tt-border);padding:20px 0}.semester-entry>.btn{margin-top:12px}.semester-scopes{display:grid;gap:14px;margin:22px 0}.semester-aside .panel{margin-bottom:22px}.semester-save{display:flex;gap:12px;flex-wrap:wrap;align-items:center;padding:12px 0 32px}.semester-save small{flex-basis:100%}.semester-shared{padding:18px 0;border-top:1px solid var(--tt-border)}.semester-shared h3{font-size:17px;margin:0 0 8px}.semester-shared p{margin:8px 0;overflow-wrap:anywhere}.semester-main :disabled{cursor:wait}.semester-page fieldset:disabled .btn{opacity:.65}@media(max-width:900px){.semester-layout{grid-template-columns:1fr}.semester-aside{order:2}}@media(max-width:600px){.semester-toolbar>.field{min-width:100%}.semester-save>.btn{width:100%}.semester-page h1{font-size:29px}}
</style>

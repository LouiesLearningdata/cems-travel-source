<script setup lang="ts">
import {onboardingEnabled} from '@/onboarding/service'
import { t, locale } from '@/i18n'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElDialog, ElMessageBox } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import { useRouter } from 'vue-router'
import { getIdentity, deleteTrip, type Identity } from '@/travel/service'
import { loadTravelOverview, tripStage, type TravelOverview, type OverviewTrip } from '@/travel/overview'
import { readCardPreferences, saveCardPreference, prepareCardPhoto, type CardPreferences, type CardCover } from '@/travel/cardPreferences'
import { resolveTripCover } from '@/utils/tripCover'
import { useScopedTask } from '@/team/useScopedTask'
import TravelIcon from '@/components/common/TravelIcon.vue'
import PassWallet from '@/profile/PassWallet.vue'
import StartChecklist from '@/onboarding/StartChecklist.vue'
import { listGuestPlans } from '@/utils/guestPlan'
import '@/travel/travel.css'
const auth = useAuthStore(), overview = ref<TravelOverview>({groups:[],trips:[],errors:[]}), identity = ref<Identity|null>(null)
const {busy:loading,error,run} = useScopedTask(() => auth.uid)
const oldDrafts = listGuestPlans().length
const router = useRouter(), idea = ref('')
function startPlanning() { const q = idea.value.trim().slice(0, 2000); void router.push(q ? { path: '/travel/new', query: { q } } : '/travel/new') }
const filter = ref('upcoming'), groupFilter = ref<number|'all'>('all')
const preferences = ref<CardPreferences>({}), menuKey = ref(''), cardError = ref(''), lastRemoved = ref<OverviewTrip|null>(null)
const coverTrip = ref<OverviewTrip|null>(null), selectedCover = ref<CardCover|null>(null), gallery = ref<CardCover[]>([]), galleryBusy = ref(false), uploadBusy = ref(false), restoreVisible = ref(false)
const coverOpen = computed({get:()=>coverTrip.value!==null,set:(value:boolean)=>{if(!value)closeCover()}})
const autoCovers = ref<Record<string,{signature:string;media:CardCover|null}>>({}), failedImages = ref<Record<string,string>>({})
let galleryGeneration=0
const stageLabels = {upcoming:'准备出发',during:'正在旅途',past:'旅行回忆',cancelled:'已取消'}
function groupName(trip: OverviewTrip) { return trip.groupId == null ? t('个人旅行','Personal trip') : overview.value.groups.find(group=>group.id===trip.groupId)?.group_name || t('团队旅行','Team trip') }
function participation(trip: OverviewTrip) { return {organizer:t('我发起的','Organized by me'),accepted:t('已确认参加','Participation confirmed'),pending:t('待我回应','Awaiting my response'),declined:t('已婉拒','Declined'),member:t('同行成员','Trip member'),unknown:t('参与状态暂不可用','Participation status unavailable')}[trip.participation] }
function isUpcoming(trip:OverviewTrip) { return trip.participation!=='declined' && ['upcoming','during'].includes(tripStage(trip)) }
const activeTrips = computed(()=>overview.value.trips.filter(trip=>!preferences.value[trip.key]?.hidden))
const hiddenTrips = computed(()=>overview.value.trips.filter(trip=>preferences.value[trip.key]?.hidden))
const upcoming = computed(() => activeTrips.value.filter(isUpcoming))
const visibleTrips = computed(() => activeTrips.value.filter(trip => (groupFilter.value==='all'||(groupFilter.value===-1?trip.groupId==null:trip.groupId===groupFilter.value)) && (filter.value==='all'||(filter.value==='past'?['past','cancelled'].includes(tripStage(trip)):isUpcoming(trip)))).sort((a,b)=>{const pastA=['past','cancelled'].includes(tripStage(a)),pastB=['past','cancelled'].includes(tripStage(b));return Number(pastA)-Number(pastB)||(pastA?b.startDate.localeCompare(a.startDate):a.startDate.localeCompare(b.startDate))||a.key.localeCompare(b.key)}))
function candidates(trip:OverviewTrip) { return [...new Set([...(trip.coverCandidates||[]),trip.title].map(value=>value.trim()).filter(Boolean))] }
function chosenCover(trip:OverviewTrip):CardCover|null { return preferences.value[trip.key]?.cover || autoCovers.value[trip.key]?.media || null }
function imageUrl(trip:OverviewTrip) {
  const media=chosenCover(trip),url=media?.url || (trip.cover?.endsWith('.jpg')?trip.cover:'')
  return url && failedImages.value[trip.key]!==url?url:''
}
function imageFailed(trip:OverviewTrip) { failedImages.value={...failedImages.value,[trip.key]:imageUrl(trip)} }
async function loadAutomatic(trip:OverviewTrip) {
  if(preferences.value[trip.key]?.cover)return
  const places=candidates(trip),signature=JSON.stringify(places),uid=auth.uid
  if(autoCovers.value[trip.key]?.signature===signature)return
  autoCovers.value={...autoCovers.value,[trip.key]:{signature,media:null}}
  const media=await resolveTripCover([...new Set([...places.slice(0,2),places.at(-1)!])])
  if(auth.uid===uid && autoCovers.value[trip.key]?.signature===signature)autoCovers.value={...autoCovers.value,[trip.key]:{signature,media}}
}
watch(visibleTrips,trips=>{for(const trip of trips)void loadAutomatic(trip)})
function persist(trip:OverviewTrip,change:{hidden?:boolean;cover?:CardCover|null}):boolean {
  try { preferences.value=saveCardPreference(window.localStorage,auth.uid,preferences.value,trip.key,change);cardError.value='';return true }
  catch { cardError.value=t('这台设备暂时无法保存卡片设置，请释放一些浏览器存储空间后重试。','This device could not save the card settings. Free some browser storage and try again.');return false }
}
const deletingKey = ref(''), deletedNotice = ref('')
const canDelete = (trip:OverviewTrip) => trip.participation==='organizer'
async function deleteCard(trip:OverviewTrip) {
  menuKey.value=''; cardError.value=''; deletedNotice.value=''
  const shared = trip.groupId!=null || (trip.travelerCount??1)>1
  try {
    await ElMessageBox.confirm(
      t('删除后无法恢复：地点、每日行程、住宿、费用、日记和路线分享都会被永久删除。','This cannot be undone. Places, daily plans, stays, expenses, journals and route shares will be permanently deleted.') + (shared ? ' ' + t('同行成员也将无法再看到这次旅行。','Your companions will no longer see this trip either.') : ''),
      t('删除「','Delete “') + trip.title + t('」？','”?'),
      { confirmButtonText: t('永久删除','Delete permanently'), cancelButtonText: t('取消','Cancel'), type: 'warning', confirmButtonClass: 'el-button--danger', autofocus: false })
  } catch { return }
  const uid=auth.uid; deletingKey.value=trip.key
  try {
    await deleteTrip(trip)
    if(uid!==auth.uid)return
    overview.value={...overview.value,trips:overview.value.trips.filter(item=>item.key!==trip.key)}
    if(preferences.value[trip.key])persist(trip,{hidden:false,cover:null})
    if(lastRemoved.value?.key===trip.key)lastRemoved.value=null
    deletedNotice.value=t('已删除旅行：','Trip deleted: ')+trip.title
  } catch(cause) { cardError.value=t('删除没有完成：','The trip was not deleted: ')+(cause instanceof Error?t(cause.message):t('请稍后重试','Please try again')) }
  finally { if(deletingKey.value===trip.key)deletingKey.value='' }
}
function removeCard(trip:OverviewTrip) { menuKey.value='';if(persist(trip,{hidden:true}))lastRemoved.value=trip }
function restoreCard(trip:OverviewTrip) { if(persist(trip,{hidden:false})&&lastRemoved.value?.key===trip.key)lastRemoved.value=null }
function closeCover() { galleryGeneration++;coverTrip.value=null;gallery.value=[];galleryBusy.value=false;uploadBusy.value=false }
async function chooseCover(trip:OverviewTrip) {
  menuKey.value='';cardError.value='';coverTrip.value=trip;selectedCover.value=preferences.value[trip.key]?.cover||null;gallery.value=[];galleryBusy.value=true
  const generation=++galleryGeneration,uid=auth.uid
  const places=candidates(trip).slice(0,5)
  const results=await Promise.all(places.map(place=>resolveTripCover([place])))
  if(generation!==galleryGeneration||uid!==auth.uid)return
  const available=results.filter((value):value is NonNullable<typeof value>=>value!==null)
  gallery.value=[...new Map(available.map(media=>[media.url,{url:media.url,page:media.page,title:media.title}])).values()]
  galleryBusy.value=false
}
async function uploadCover(event:Event) {
  const input=event.target as HTMLInputElement,file=input.files?.[0]
  if(!file)return
  const generation=galleryGeneration,uid=auth.uid
  uploadBusy.value=true;cardError.value=''
  try { const cover=await prepareCardPhoto(file);if(generation===galleryGeneration&&uid===auth.uid)selectedCover.value=cover }
  catch(cause) { if(generation===galleryGeneration)cardError.value=t('请选择 10 MB 以内的 JPG、PNG 或 WebP 照片；如果图片过大，请换一张较小的。','Choose a JPG, PNG or WebP photo under 10 MB. If it is too large, use a smaller image.') }
  finally { input.value='';if(generation===galleryGeneration)uploadBusy.value=false }
}
function applyCover() { if(coverTrip.value&&persist(coverTrip.value,{cover:selectedCover.value})){failedImages.value={...failedImages.value,[coverTrip.value.key]:''};closeCover()} }
function outsideMenu(event:PointerEvent) { if(event.target instanceof Element&&!event.target.closest('.card-options'))menuKey.value='' }
onMounted(()=>document.addEventListener?.('pointerdown',outsideMenu))
onBeforeUnmount(()=>{galleryGeneration++;document.removeEventListener?.('pointerdown',outsideMenu)})
async function load() {
  const uid=auth.uid
  if(!uid)return
  await run(async()=>{const [data,account]=await Promise.all([loadTravelOverview(uid),getIdentity().catch(()=>null)]);return {data,account}},value=>{overview.value=value.data;identity.value=value.account})
}
watch(()=>auth.uid,()=>{
  overview.value={groups:[],trips:[],errors:[]};identity.value=null;filter.value='upcoming';groupFilter.value='all';menuKey.value='';lastRemoved.value=null;deletedNotice.value='';autoCovers.value={};failedImages.value={};closeCover();restoreVisible.value=false;cardError.value=''
  try { const saved=readCardPreferences(window.localStorage,auth.uid);preferences.value=saved.items;if(saved.error)cardError.value=t('暂时无法读取这台设备保存的卡片设置。','The card settings on this device could not be loaded.') }
  catch { preferences.value={};cardError.value=t('此浏览器暂时无法保存卡片设置。','This browser cannot currently save card settings.') }
  void load()
},{immediate:true})
</script>
<template>
  <div class="travel-page">
    <section class="home-dispatch"><img src="/brand/swiss.jpg" :alt="t('瑞士山谷')" width="950" height="500" /><div><span class="eyebrow">YOUR NEXT CHAPTER</span><h1>{{ auth.nickname || t('同行者') }}{{ locale==='zh-CN'?'，':',' }}<br />{{ t('下一站想去哪里？') }}</h1><p>{{ t('告诉 AI 你想去哪、什么时候、几个人，剩下的交给它一步步帮你填好。','Tell the AI where, when and with whom — it fills in the rest with you, step by step.') }}</p><form class="hero-ask" @submit.prevent="startPlanning"><input v-model="idea" maxlength="2000" :placeholder="t('例如：12 月和室友去布拉格玩 4 天','e.g. Prague for 4 days in December with my roommate')" :aria-label="t('描述你想去的旅行','Describe the trip you want')" /><button class="btn gold" type="submit"><TravelIcon name="plus" :size="17" />{{ t('计划一次旅行') }}</button></form></div></section>
    <PassWallet reminders-only />
    <StartChecklist :groups="overview.groups.length" :trips="overview.trips.length" :loading="loading" />
    <header class="section-head"><div><h2>{{ t('我的旅行') }} <small>{{ activeTrips.length }}</small></h2><p class="muted">{{ t('汇总你在不同小组中的计划，以及个人旅行。','Your plans across every group, together with your personal trips.') }}</p></div><button class="icon-btn" :class="{spinning:loading}" :disabled="loading" :aria-label="t('刷新','Refresh')" :title="t('刷新','Refresh')" @click="load"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/></svg></button></header>
    <p v-if="error" class="error" role="alert">{{ error }} <button class="btn small" @click="load">{{ t('重新加载') }}</button></p>
    <p v-if="overview.errors.length" class="notice" role="alert">{{ t('部分旅行资料暂未取回，当前列表可能不完整。已显示的计划仍可打开，请刷新重试。','Some trip details could not be loaded. This list may be incomplete. You can open the available plans or refresh to retry.') }}</p>
    <p v-if="cardError" class="error" role="alert">{{ cardError }}</p>
    <p v-if="deletedNotice" class="notice" role="status">{{ deletedNotice }}</p>
    <p v-if="lastRemoved" class="notice card-undo" role="status">{{ t('已从列表隐藏：','Hidden from your list:') }} {{ lastRemoved.title }} <button class="btn small" @click="restoreCard(lastRemoved)">{{ t('撤销','Undo') }}</button></p>
    <nav class="filter-bar" :aria-label="t('筛选旅行','Filter trips')">
      <div class="tabs" role="tablist">
        <button role="tab" :aria-selected="filter==='upcoming'" :class="{on:filter==='upcoming'}" @click="filter='upcoming'">{{ t('接下来','Upcoming') }}<span>{{ upcoming.length }}</span></button>
        <button role="tab" :aria-selected="filter==='past'" :class="{on:filter==='past'}" @click="filter='past'">{{ t('旅行回忆','Memories') }}</button>
        <button role="tab" :aria-selected="filter==='all'" :class="{on:filter==='all'}" @click="filter='all'">{{ t('全部','All') }}<span>{{ activeTrips.length }}</span></button>
      </div>
      <select v-if="overview.groups.length" v-model="groupFilter" class="group-select" :aria-label="t('按小组筛选','Filter by group')"><option value="all">{{ t('所有小组与个人','All groups & personal') }}</option><option :value="-1">{{ t('只看个人旅行','Personal trips only') }}</option><option v-for="group in overview.groups" :key="group.id" :value="group.id">{{ group.group_name }}</option></select>
    </nav>
    <div v-if="loading && !overview.trips.length" class="loading" role="status">{{ t('正在取回你的旅行…') }}</div>
    <div v-else-if="!overview.trips.length && !error && !overview.errors.length" class="panel empty"><TravelIcon name="compass" :size="38" /><h2>{{ t('第一段旅程，还等你起笔。') }}</h2><p class="muted">{{ t('创建个人计划，或从小组里发起一次同行。','Create a personal plan or start a trip with your group.') }}</p><RouterLink class="btn primary" to="/travel/new">{{ t('创建我的旅行') }}</RouterLink></div>
    <div v-else-if="overview.trips.length && !visibleTrips.length" class="panel empty"><p>{{ t('当前筛选下没有旅行。','No trips match these filters.') }}</p><button class="btn" @click="filter='all';groupFilter='all'">{{ t('查看全部旅行','Show all trips') }}</button></div>
    <div class="trip-grid">
      <article v-for="trip in visibleTrips" :key="auth.uid+':'+trip.key" class="trip-card" :class="{deleting:deletingKey===trip.key}" :aria-busy="deletingKey===trip.key">
        <div class="card-media">
          <RouterLink :to="trip.href" class="card-cover-link" tabindex="-1" aria-hidden="true"><img v-if="imageUrl(trip)" :src="imageUrl(trip)" :alt="trip.title" width="550" height="310" loading="lazy" @error="imageFailed(trip)"/><div v-else class="card-cover-empty"><span>{{ t('下一段旅程','YOUR TRAVEL NOTEBOOK') }}</span><strong>{{ trip.title }}</strong><small>{{ trip.startDate.slice(0,7) }}</small></div></RouterLink>
          <a v-if="chosenCover(trip)?.page && imageUrl(trip)" class="card-cover-source" :href="chosenCover(trip)!.page" target="_blank" rel="noopener noreferrer">{{ chosenCover(trip)!.title }} · {{ t('图片来源','Photo source') }} ↗</a>
          <div class="card-options" @keydown.esc.stop="menuKey=''">
            <button class="card-menu-toggle" type="button" :aria-label="t('卡片选项：','Card options: ')+trip.title" :aria-expanded="menuKey===trip.key" aria-haspopup="menu" @click.stop="menuKey=menuKey===trip.key?'':trip.key"><svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg></button>
            <div v-if="menuKey===trip.key" class="card-menu" role="menu" :aria-label="t('卡片选项','Card options')"><button role="menuitem" @click="chooseCover(trip)"><TravelIcon name="image" :size="16"/>{{ t('选择封面','Choose cover') }}</button><button v-if="canDelete(trip)" role="menuitem" class="card-remove" :disabled="deletingKey===trip.key" @click="deleteCard(trip)">{{ deletingKey===trip.key?t('正在删除…','Deleting…'):t('删除旅行','Delete trip') }}</button><button v-else role="menuitem" @click="removeCard(trip)">{{ t('从我的列表隐藏','Hide from my list') }}</button></div>
          </div>
        </div>
        <RouterLink :to="trip.href" class="card-body-link">
        <div><span class="muted">{{ t(stageLabels[tripStage(trip)]) }} · <template v-if="trip.groupId != null">{{ t('团队旅行','Team trip') }}</template><template v-else-if="trip.travelerCount">{{ trip.travelerCount }} {{ t('人') }}</template><template v-else>{{ t('个人旅行','Personal trip') }}</template></span><h3>{{ trip.title }}</h3><p class="muted">{{ trip.startDate }} — {{ trip.endDate }}</p><p class="muted">{{ groupName(trip) }} · {{ participation(trip) }}</p><span class="row between"><span class="muted">{{ trip.itemCount == null ? t('安排数量暂不可用','Stop count unavailable') : trip.itemCount+' '+t('项安排') }}</span><TravelIcon name="arrow" :size="18" /></span></div>
        </RouterLink>
      </article>
    </div>
    <p v-if="hiddenTrips.length" class="hidden-link"><button type="button" @click="restoreVisible=true">{{ locale==='zh-CN'?`已隐藏 ${hiddenTrips.length} 张卡片 · 查看`:`${hiddenTrips.length} hidden card${hiddenTrips.length>1?'s':''} · View` }}</button></p>
    <ElDialog class="travel-page card-dialog" v-model="coverOpen" :title="t('选择封面','Choose cover') + ' · ' + (coverTrip?.title||'')" width="min(720px, 94vw)" append-to-body destroy-on-close>
      <p class="cover-dialog-hint">{{ t('从行程地点匹配的照片中选择，或使用自己的照片。','Choose a photo matched to your trip places, or use your own.') }}</p>
      <div class="cover-dialog-actions"><button class="btn" :class="{selected:selectedCover===null}" @click="selectedCover=null">{{ t('自动匹配封面','Automatic cover') }}</button><label class="btn cover-upload">{{ uploadBusy?t('正在准备照片…','Preparing photo…'):t('选择自己的照片','Choose your photo') }}<input type="file" accept="image/jpeg,image/png,image/webp" :disabled="uploadBusy" :aria-label="t('选择封面照片','Choose cover photo')" @change="uploadCover"/></label></div>
      <figure v-if="selectedCover" class="cover-preview"><img :src="selectedCover.url" :alt="selectedCover.title"/><figcaption>{{ selectedCover.page?selectedCover.title:t('自己的照片','Your photo') }}</figcaption></figure>
      <p v-if="galleryBusy" role="status" class="cover-dialog-hint">{{ t('正在查找行程地点的照片…','Finding photos of your trip places…') }}</p>
      <div class="cover-choices"><button v-for="media in gallery" :key="media.url" :aria-pressed="selectedCover?.url===media.url" :class="{chosen:selectedCover?.url===media.url}" @click="selectedCover=media"><img :src="media.url" :alt="media.title" loading="lazy"/><span>{{ media.title }}</span></button></div>
      <p v-if="!galleryBusy&&!gallery.length" class="cover-dialog-hint">{{ t('暂未找到合适的地点照片，可以选择自己的照片。','No matching place photos are available. You can choose your own photo.') }}</p>
      <p v-if="cardError" class="cover-dialog-error" role="alert">{{ cardError }}</p>
      <p class="cover-dialog-hint">{{ t('封面与卡片显示设置按账号保存在当前浏览器。','Covers and card display settings are saved for this account in this browser.') }}</p>
      <template #footer><button class="btn" @click="closeCover">{{ t('取消','Cancel') }}</button><button class="btn primary" :disabled="uploadBusy" @click="applyCover">{{ t('使用这个封面','Use this cover') }}</button></template>
    </ElDialog>
    <ElDialog class="travel-page card-dialog" v-model="restoreVisible" :title="t('已隐藏的卡片','Hidden cards')" width="min(560px,94vw)" append-to-body>
      <p class="cover-dialog-hint">{{ t('隐藏只影响你自己的列表，旅行本身仍然保留。','Hiding only affects your own list. The trips themselves are kept.') }}</p>
      <div v-for="trip in hiddenTrips" :key="trip.key" class="restore-card"><div><strong>{{ trip.title }}</strong><small>{{ trip.startDate }} — {{ trip.endDate }}</small></div><span class="row"><button v-if="canDelete(trip)" class="btn small danger" :disabled="deletingKey===trip.key" @click="deleteCard(trip)">{{ t('删除旅行','Delete trip') }}</button><button class="btn small" @click="restoreCard(trip)">{{ t('恢复显示','Show again') }}</button></span></div>
      <p v-if="!hiddenTrips.length" class="cover-dialog-hint">{{ t('没有隐藏的卡片。','No hidden cards.') }}</p>
    </ElDialog>
    <section class="tools" :aria-label="t('更多工具','More tools')">
      <h3>{{ t('更多工具','More tools') }}</h3>
      <div class="tool-grid">
        <RouterLink class="tool" to="/semester"><TravelIcon name="book" :size="19"/><span><strong>{{ t('我的交换学期','My exchange semester') }}</strong><small>{{ t('课表与可出行的空档','Classes and free windows to travel') }}</small></span></RouterLink>
        <RouterLink class="tool" to="/shares"><TravelIcon name="map" :size="19"/><span><strong>{{ t('同学的路线') }}</strong><small>{{ t('看看别人去过哪里','See where classmates have been') }}</small></span></RouterLink>
        <RouterLink class="tool" to="/contributions"><TravelIcon name="pin" :size="19"/><span><strong>{{ identity?.reviewer?t('投稿与人工审核'):t('分享一个地点') }}</strong><small>{{ t('推荐你喜欢的地方','Recommend a place you love') }}</small></span></RouterLink>
        <RouterLink v-if="onboardingEnabled" class="tool" to="/onboarding/guide"><TravelIcon name="message" :size="19"/><span><strong>{{ t('使用指南与 AI 工具','Guide & AI tools') }}</strong><small>{{ t('连接器、Skill 与授权','Connectors, skills and access') }}</small></span></RouterLink>
      </div>
      <p v-if="oldDrafts" class="muted">{{ locale==='zh-CN'?'本机仍保留旧访客草稿。':'Earlier guest drafts remain on this device.' }}</p>
    </section>
  </div>
</template>
<style scoped>
.home-dispatch{display:grid;grid-template-columns:1.4fr 1fr;min-height:310px;background:var(--tt-story);border-radius:3px;overflow:hidden}.home-dispatch>img{width:100%;height:310px;object-fit:cover}.home-dispatch>div{padding:35px 38px;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;color:#fff}.home-dispatch h1{color:#fff;font-size:32px;margin:15px 0}.home-dispatch p{font-size:12px;color:#D2DDED;margin:0 0 20px}.trip-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px}.trip-card{display:block;background:var(--tt-surface);border:1px solid var(--tt-border);border-radius:6px;overflow:hidden}.trip-card h3{margin:8px 0 10px;font-size:21px}.legacy-note{display:flex;gap:25px;align-items:center;justify-content:space-between;padding:28px 0;border-top:1px solid var(--tt-border);margin-top:40px}.legacy-note h3{margin:0 0 8px}.legacy-note p{margin:0}@media(max-width:800px){.home-dispatch{grid-template-columns:1fr}.home-dispatch>img{height:220px}.home-dispatch>div{padding:25px}.trip-grid{grid-template-columns:1fr 1fr}.legacy-note{display:block}.legacy-note>.row{margin-top:18px}}@media(max-width:500px){.trip-grid{grid-template-columns:1fr}}
.trip-grid{margin-top:22px}.trip-card{position:relative;overflow:visible}.card-media{position:relative;height:190px;border-radius:6px 6px 0 0}.card-cover-link{display:block;height:100%;overflow:hidden;border-radius:inherit}.card-cover-link img{width:100%;height:100%;object-fit:cover;display:block}.card-cover-empty{height:100%;padding:25px;box-sizing:border-box;background:var(--tt-story);color:#fff;display:flex;flex-direction:column;justify-content:center;gap:12px}.card-cover-empty span{font-size:9px;letter-spacing:.14em;color:#D6BD8B}.card-cover-empty strong{font-size:25px;line-height:1.3}.card-cover-empty small{font-size:11px;color:#D2DDED}.card-body-link{display:block;padding:22px}.card-body-link:focus-visible{outline:2px solid var(--tt-accent);outline-offset:3px}.card-cover-source{position:absolute;bottom:8px;left:10px;max-width:calc(100% - 20px);overflow:hidden;white-space:nowrap;text-overflow:ellipsis;padding:4px 7px;background:rgb(22 40 75 / .8);border-radius:3px;color:#fff;font-size:9px}.card-options{position:absolute;top:10px;right:10px;z-index:3}.card-menu-toggle{display:grid;place-items:center;width:36px;height:36px;border:1px solid var(--tt-border);border-radius:50%;background:var(--tt-surface);color:var(--tt-ink);cursor:pointer;box-shadow:0 2px 8px rgb(22 40 75 / .12)}.card-menu-toggle:focus-visible{outline:2px solid var(--tt-accent);outline-offset:3px}.card-menu{position:absolute;right:0;top:43px;min-width:168px;padding:6px;background:var(--tt-surface);border:1px solid var(--tt-border);box-shadow:0 8px 25px rgb(22 40 75 / .15);border-radius:6px}.card-menu button{display:flex;align-items:center;gap:9px;width:100%;border:0;background:none;padding:11px 12px;font:inherit;font-size:12px;text-align:left;cursor:pointer;color:var(--tt-ink);border-radius:3px}.card-menu button:hover,.card-menu button:focus-visible{background:var(--tt-surface-soft)}.card-menu button.card-remove{color:#963E32}.card-undo{display:flex;gap:14px;align-items:center;flex-wrap:wrap}.cover-dialog-hint{color:var(--tt-text-secondary);font-size:12px;line-height:1.7}.cover-dialog-actions{display:flex;gap:12px;flex-wrap:wrap;margin:18px 0}.cover-upload{position:relative;overflow:hidden}.cover-upload input{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%}.cover-preview{margin:16px 0}.cover-preview img{display:block;width:100%;height:200px;object-fit:cover;border-radius:5px}.cover-preview figcaption{font-size:11px;margin-top:6px;color:var(--tt-text-secondary)}.cover-choices{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:16px 0}.cover-choices button{padding:0;overflow:hidden;border:2px solid var(--tt-border);border-radius:6px;cursor:pointer;background:var(--tt-surface);color:var(--tt-ink);text-align:left;font:inherit}.cover-choices button.chosen{border-color:var(--tt-accent)}.cover-choices img{width:100%;height:125px;object-fit:cover;display:block}.cover-choices span{display:block;padding:10px 12px;font-size:12px}.cover-dialog-error{color:#963E32;font-size:12px}.restore-card{display:flex;justify-content:space-between;gap:18px;align-items:center;padding:18px 0;border-bottom:1px solid var(--tt-border)}.restore-card small{display:block;margin-top:7px;color:var(--tt-text-secondary)}
.hero-ask{display:flex;gap:8px;width:100%;max-width:460px;padding:6px;background:rgb(255 255 255 / .1);border:1px solid rgb(255 255 255 / .25);border-radius:8px;box-sizing:border-box}.travel-page .hero-ask input{flex:1;min-width:0;border:0;border-radius:5px;background:#fff;color:#16284B;font:400 13px var(--tt-font-sans);padding:0 12px;min-height:42px}.travel-page .hero-ask input::placeholder{color:#7A8699}.travel-page .hero-ask input:focus{outline:none}.hero-ask:focus-within{border-color:var(--tt-accent)}.hero-ask .btn{flex:none}
.icon-btn{display:grid;place-items:center;width:40px;height:40px;border:1px solid var(--tt-border);border-radius:50%;background:var(--tt-surface);color:var(--tt-ink);cursor:pointer;flex:none}.icon-btn:hover{border-color:var(--tt-primary)}.icon-btn.spinning svg{animation:spin 1s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}
.travel-page .section-head{align-items:center;flex-direction:row}
.filter-bar{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;border-bottom:1px solid var(--tt-border)}.tabs{display:flex;gap:4px}.tabs button{display:inline-flex;align-items:center;gap:7px;border:0;background:none;padding:12px 14px;margin-bottom:-1px;border-bottom:2px solid transparent;color:var(--tt-text-secondary);font:600 13px var(--tt-font-sans);cursor:pointer}.tabs button span{font-size:11px;padding:1px 7px;border-radius:999px;background:var(--tt-surface-soft);color:var(--tt-text-secondary)}.tabs button.on{color:var(--tt-ink);border-bottom-color:var(--tt-accent)}.tabs button:hover{color:var(--tt-ink)}
.travel-page select.group-select{width:auto;min-height:36px;padding:6px 30px 6px 12px;font-size:12px;margin-bottom:8px}
.hidden-link{margin:14px 0 0;text-align:center}.hidden-link button{border:0;background:none;color:var(--tt-text-secondary);font:500 12px var(--tt-font-sans);text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.tools{margin-top:44px;padding-top:26px;border-top:1px solid var(--tt-border)}.tools h3{margin:0 0 14px}.tool-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.tool{display:flex;gap:12px;align-items:flex-start;padding:16px;border:1px solid var(--tt-border);border-radius:8px;background:var(--tt-surface);color:var(--tt-ink);text-decoration:none;transition:border-color .15s}.tool:hover,.tool:focus-visible{border-color:var(--tt-primary)}.tool strong{display:block;font-size:13px}.tool small{display:block;margin-top:3px;color:var(--tt-text-secondary);font-size:11px;line-height:1.5}
@media(max-width:800px){.tool-grid{grid-template-columns:1fr 1fr}.hero-ask{max-width:none}}@media(max-width:500px){.hero-ask{flex-direction:column}.hero-ask input{min-height:40px}.tool-grid{grid-template-columns:1fr}.tabs button{padding:10px 9px}.travel-page select.group-select{width:100%}}
.trip-card.deleting{opacity:.5;pointer-events:none;transition:opacity .2s}
</style>

<script setup lang="ts">
import { t, locale, formatDateRange } from '@/i18n'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElDialog, ElMessageBox } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import { deleteTrip } from '@/travel/service'
import { loadTravelOverview, tripStage, type TravelOverview, type OverviewTrip } from '@/travel/overview'
import { readCardPreferences, saveCardPreference, prepareCardPhoto, type CardPreferences, type CardCover } from '@/travel/cardPreferences'
import { resolveTripCover } from '@/utils/tripCover'
import { useScopedTask } from '@/team/useScopedTask'
import TravelIcon from '@/components/common/TravelIcon.vue'
import PassWallet from '@/profile/PassWallet.vue'
import StartChecklist from '@/onboarding/StartChecklist.vue'
import '@/travel/travel.css'
const auth = useAuthStore(), overview = ref<TravelOverview>({groups:[],trips:[],errors:[]})
const {busy:loading,error,run} = useScopedTask(() => auth.uid)
/** First word of the display name only: "John Chen" → "John". */
const firstName = computed(() => (auth.nickname || '').trim().split(/\s+/)[0] || '')
const filter = ref<'upcoming'|'past'|'all'>('upcoming'), filterChosen = ref(false), groupFilter = ref<number|'all'>('all')
function chooseFilter(value:'upcoming'|'past'|'all') { filter.value=value; filterChosen.value=true }
const preferences = ref<CardPreferences>({}), menuKey = ref(''), cardError = ref(''), lastRemoved = ref<OverviewTrip|null>(null)
const coverTrip = ref<OverviewTrip|null>(null), selectedCover = ref<CardCover|null>(null), gallery = ref<CardCover[]>([]), galleryBusy = ref(false), uploadBusy = ref(false), restoreVisible = ref(false)
const coverOpen = computed({get:()=>coverTrip.value!==null,set:(value:boolean)=>{if(!value)closeCover()}})
const autoCovers = ref<Record<string,{signature:string;media:CardCover|null}>>({}), failedImages = ref<Record<string,string>>({})
let galleryGeneration=0
function groupName(trip: OverviewTrip) { return trip.groupId == null ? t('个人旅行','Personal trip') : overview.value.groups.find(group=>group.id===trip.groupId)?.group_name || t('团队旅行','Team trip') }
function isUpcoming(trip:OverviewTrip) { return trip.participation!=='declined' && ['upcoming','during'].includes(tripStage(trip)) }
const activeTrips = computed(()=>overview.value.trips.filter(trip=>!preferences.value[trip.key]?.hidden))
const hiddenTrips = computed(()=>overview.value.trips.filter(trip=>preferences.value[trip.key]?.hidden))
const upcoming = computed(() => activeTrips.value.filter(isUpcoming))
const pastCount = computed(() => activeTrips.value.filter(trip=>['past','cancelled'].includes(tripStage(trip))).length)
// Open on a tab that has trips: Memories when nothing is coming up, unless the user picked a tab.
watch(upcoming, list => { if (!filterChosen.value && !list.length && activeTrips.value.length) filter.value = 'past' })
const COVER_TONES = ['primary','success','warning','info'] as const
function tone(trip:OverviewTrip) { let sum=0; for (const ch of trip.key) sum+=ch.charCodeAt(0); return COVER_TONES[sum%COVER_TONES.length] }
function shortDate(value:string) { const d=new Date(value+'T00:00:00'); return Number.isNaN(d.getTime())?value:d.toLocaleDateString(locale.value,{day:'numeric',month:'short'}) }
function dates(trip:OverviewTrip) { return shortDate(trip.startDate)+' – '+shortDate(trip.endDate) }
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
  await run(()=>loadTravelOverview(uid),data=>{overview.value=data})
}
watch(()=>auth.uid,()=>{
  overview.value={groups:[],trips:[],errors:[]};filter.value='upcoming';filterChosen.value=false;groupFilter.value='all';menuKey.value='';lastRemoved.value=null;deletedNotice.value='';autoCovers.value={};failedImages.value={};closeCover();restoreVisible.value=false;cardError.value=''
  try { const saved=readCardPreferences(window.localStorage,auth.uid);preferences.value=saved.items;if(saved.error)cardError.value=t('暂时无法读取这台设备保存的卡片设置。','The card settings on this device could not be loaded.') }
  catch { preferences.value={};cardError.value=t('此浏览器暂时无法保存卡片设置。','This browser cannot currently save card settings.') }
  void load()
},{immediate:true})
</script>
<template>
  <div class="travel-page trips-home">
    <header class="home-head"><h1>{{ firstName ? t('下一站去哪儿，'+firstName+'？','Where to next, '+firstName+'?') : t('下一站去哪儿？','Where to next?') }}</h1><RouterLink class="new-trip" to="/travel/new"><TravelIcon name="plus" :size="16" />{{ t('新旅行','New trip') }}</RouterLink></header>
    <PassWallet reminders-only />
    <StartChecklist :groups="overview.groups.length" :trips="overview.trips.length" :loading="loading" />
    <p v-if="error" class="error" role="alert">{{ error }} <button class="btn small" @click="load">{{ t('重新加载') }}</button></p>
    <p v-if="overview.errors.length" class="notice" role="alert">{{ t('部分旅行资料暂未取回，当前列表可能不完整。','Some trip details could not be loaded, so this list may be incomplete.') }} <button class="btn small" @click="load">{{ t('重试','Retry') }}</button></p>
    <p v-if="cardError" class="error" role="alert">{{ cardError }}</p>
    <p v-if="deletedNotice" class="notice" role="status">{{ deletedNotice }}</p>
    <p v-if="lastRemoved" class="notice card-undo" role="status">{{ t('已从列表隐藏：','Hidden from your list:') }} {{ lastRemoved.title }} <button class="btn small" @click="restoreCard(lastRemoved)">{{ t('撤销','Undo') }}</button></p>
    <nav v-if="overview.trips.length" class="filter-bar" :aria-label="t('筛选旅行','Filter trips')">
      <div class="seg" role="tablist">
        <button role="tab" :aria-selected="filter==='upcoming'" @click="chooseFilter('upcoming')">{{ t('接下来','Upcoming') }} <span>{{ upcoming.length }}</span></button>
        <button role="tab" :aria-selected="filter==='past'" @click="chooseFilter('past')">{{ t('回忆','Memories') }} <span>{{ pastCount }}</span></button>
        <button role="tab" :aria-selected="filter==='all'" @click="chooseFilter('all')">{{ t('全部','All') }}</button>
      </div>
      <label v-if="overview.groups.length" class="group-pick" :class="{on:groupFilter!=='all'}"><TravelIcon name="users" :size="18" /><span class="sr-only">{{ t('按小组筛选','Filter by group') }}</span><select v-model="groupFilter"><option value="all">{{ t('所有小组与个人','All groups & personal') }}</option><option :value="-1">{{ t('只看个人旅行','Personal trips only') }}</option><option v-for="group in overview.groups" :key="group.id" :value="group.id">{{ group.group_name }}</option></select></label>
    </nav>
    <div v-if="loading && !overview.trips.length" class="trip-list" role="status" :aria-label="t('正在取回你的旅行…','Loading your trips…')"><div v-for="n in 3" :key="n" class="trip-row skeleton"><span class="thumb"></span><span class="row-text"><i></i><i></i></span></div></div>
    <div v-else-if="!overview.trips.length && !error && !overview.errors.length" class="empty-state"><TravelIcon name="compass" :size="32" /><p>{{ t('还没有旅行。创建一个，或让 Sense 帮你起草。','No trips yet. Create one, or ask Sense to draft it.') }}</p><RouterLink class="new-trip" to="/travel/new"><TravelIcon name="plus" :size="16" />{{ t('新旅行','New trip') }}</RouterLink></div>
    <div v-else-if="overview.trips.length && !visibleTrips.length" class="empty-state"><p>{{ t('当前筛选下没有旅行。','No trips match these filters.') }}</p><button class="btn small" @click="chooseFilter('all');groupFilter='all'">{{ t('查看全部旅行','Show all trips') }}</button></div>
    <div class="trip-list">
      <article v-for="trip in visibleTrips" :key="auth.uid+':'+trip.key" class="trip-row" :class="{deleting:deletingKey===trip.key}" :aria-busy="deletingKey===trip.key">
        <RouterLink :to="trip.href" class="row-link">
          <span class="thumb" :class="'tone-'+tone(trip)"><img v-if="imageUrl(trip)" :src="imageUrl(trip)" alt="" width="112" height="112" loading="lazy" :title="chosenCover(trip)?.page ? chosenCover(trip)!.title+' · Wikipedia' : undefined" @error="imageFailed(trip)"/><template v-else>{{ trip.title.charAt(0).toUpperCase() }}</template></span>
          <span class="row-text"><strong>{{ trip.title }}</strong><small>{{ dates(trip) }} · {{ groupName(trip) }}<template v-if="trip.itemCount != null"> · {{ trip.itemCount }} {{ t('项安排','stops') }}</template></small><em v-if="tripStage(trip)==='during'" class="tag now">{{ t('旅途中','On the road') }}</em><em v-else-if="trip.participation==='pending'" class="tag reply">{{ t('待你回应','Needs your reply') }}</em></span>
        </RouterLink>
        <div class="card-options" @keydown.esc.stop="menuKey=''">
          <button class="card-menu-toggle" type="button" :aria-label="t('旅行选项：','Trip options: ')+trip.title" :aria-expanded="menuKey===trip.key" aria-haspopup="menu" @click.stop="menuKey=menuKey===trip.key?'':trip.key"><TravelIcon name="more" :size="20" /></button>
          <div v-if="menuKey===trip.key" class="card-menu" role="menu" :aria-label="t('旅行选项','Trip options')"><button role="menuitem" @click="chooseCover(trip)"><TravelIcon name="image" :size="16"/>{{ t('选择封面','Choose cover') }}</button><button v-if="canDelete(trip)" role="menuitem" class="card-remove" :disabled="deletingKey===trip.key" @click="deleteCard(trip)">{{ deletingKey===trip.key?t('正在删除…','Deleting…'):t('删除旅行','Delete trip') }}</button><button v-else role="menuitem" @click="removeCard(trip)">{{ t('从我的列表隐藏','Hide from my list') }}</button></div>
        </div>
      </article>
    </div>
    <p v-if="hiddenTrips.length" class="hidden-link"><button type="button" @click="restoreVisible=true">{{ locale==='zh-CN'?`已隐藏 ${hiddenTrips.length} 次旅行 · 查看`:`${hiddenTrips.length} hidden trip${hiddenTrips.length>1?'s':''} · View` }}</button></p>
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
      <div v-for="trip in hiddenTrips" :key="trip.key" class="restore-card"><div><strong>{{ trip.title }}</strong><small>{{ formatDateRange(trip.startDate, trip.endDate) }}</small></div><span class="row"><button v-if="canDelete(trip)" class="btn small danger" :disabled="deletingKey===trip.key" @click="deleteCard(trip)">{{ t('删除旅行','Delete trip') }}</button><button class="btn small" @click="restoreCard(trip)">{{ t('恢复显示','Show again') }}</button></span></div>
      <p v-if="!hiddenTrips.length" class="cover-dialog-hint">{{ t('没有隐藏的卡片。','No hidden cards.') }}</p>
    </ElDialog>
  </div>
</template>
<style scoped>
/* Trips home (Figma 11 · R2): greeting + New trip, compact checklist, pill tabs, J2 rows. */
.trips-home{max-width:720px;margin:0 auto}
.home-head{display:flex;align-items:center;justify-content:space-between;gap:var(--tt-space-md);margin-bottom:var(--tt-space-base)}
.travel-page .home-head h1{margin:0;font-size:26px;line-height:1.2;letter-spacing:-.02em;color:var(--tt-ink)}
.new-trip{display:inline-flex;flex:none;align-items:center;gap:var(--tt-space-xs);min-height:40px;padding:0 var(--tt-space-base);border-radius:var(--tt-radius-full);background:var(--tt-ink);color:var(--tt-bg);font:600 14px var(--tt-font-sans);text-decoration:none;white-space:nowrap}
.new-trip:hover{background:var(--tt-primary);color:var(--tt-on-primary)}
.filter-bar{display:flex;align-items:center;gap:var(--tt-space-sm);margin:var(--tt-space-lg) 0 var(--tt-space-md)}
.seg{display:flex;flex:1;min-width:0;gap:2px;padding:4px;border-radius:var(--tt-radius-full);background:var(--tt-surface-soft)}
.seg button{flex:1;min-height:36px;padding:0 var(--tt-space-sm);border:0;border-radius:var(--tt-radius-full);background:none;color:var(--tt-text-secondary);font:600 13px var(--tt-font-sans);white-space:nowrap;cursor:pointer}
.seg button span{color:var(--tt-text-muted);font-weight:500}
.seg button[aria-selected=true]{background:var(--tt-ink);color:var(--tt-bg)}
.seg button[aria-selected=true] span{color:inherit;opacity:.7}
.group-pick{position:relative;display:grid;place-items:center;flex:none;width:44px;height:44px;border:1px solid var(--tt-border);border-radius:var(--tt-radius-full);background:var(--tt-surface);color:var(--tt-ink);cursor:pointer}
.group-pick.on{border-color:var(--tt-primary);color:var(--tt-primary);background:var(--tt-primary-soft)}
.travel-page .group-pick select{position:absolute;inset:0;width:100%;height:100%;min-height:0;opacity:0;cursor:pointer}
.trip-list{display:flex;flex-direction:column;gap:var(--tt-space-sm)}
.trip-row{position:relative;display:flex;align-items:center;border-radius:var(--tt-radius-xl);background:var(--tt-surface);border:1px solid var(--tt-border-light)}
.row-link{display:flex;flex:1;min-width:0;align-items:center;gap:var(--tt-space-md);padding:var(--tt-space-sm);color:var(--tt-ink);text-decoration:none;border-radius:inherit}
.row-link:focus-visible{outline:2px solid var(--tt-primary);outline-offset:2px}
.thumb{display:grid;place-items:center;flex:none;width:56px;height:56px;border-radius:var(--tt-radius-md);overflow:hidden;font:800 20px var(--tt-font-sans)}
.thumb img{width:100%;height:100%;object-fit:cover;display:block}
.tone-primary{background:var(--tt-primary-soft);color:var(--tt-primary-active)}
.tone-success{background:var(--tt-success-bg);color:var(--tt-success)}
.tone-warning{background:var(--tt-warning-bg);color:var(--tt-warning)}
.tone-info{background:var(--tt-surface-soft);color:var(--tt-text-secondary)}
.row-text{display:flex;flex-direction:column;gap:2px;min-width:0}
.row-text strong{font-size:15px;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.row-text small{font-size:12px;line-height:1.4;color:var(--tt-text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tag{align-self:flex-start;margin-top:2px;padding:1px var(--tt-space-sm);border-radius:var(--tt-radius-full);font:600 11px var(--tt-font-sans);font-style:normal}
.tag.now{background:var(--tt-success-bg);color:var(--tt-success)}
.tag.reply{background:var(--tt-warning-bg);color:var(--tt-warning)}
.card-options{position:relative;flex:none;padding-right:var(--tt-space-xs)}
.card-menu-toggle{display:grid;place-items:center;width:40px;height:40px;border:0;border-radius:var(--tt-radius-full);background:none;color:var(--tt-text-muted);cursor:pointer}
.card-menu-toggle:hover,.card-menu-toggle[aria-expanded=true]{background:var(--tt-surface-soft);color:var(--tt-ink)}
.card-menu{position:absolute;right:0;top:44px;z-index:5;min-width:190px;padding:var(--tt-space-xs);background:var(--tt-surface);border:1px solid var(--tt-border);border-radius:var(--tt-radius-lg);box-shadow:var(--tt-shadow-lg)}
.card-menu button{display:flex;align-items:center;gap:var(--tt-space-sm);width:100%;min-height:42px;border:0;background:none;padding:0 var(--tt-space-md);font:400 14px var(--tt-font-sans);text-align:left;cursor:pointer;color:var(--tt-ink);border-radius:var(--tt-radius-md)}
.card-menu button:hover,.card-menu button:focus-visible{background:var(--tt-surface-soft)}
.card-menu button.card-remove{color:var(--tt-danger)}
.trip-row.deleting{opacity:.5;pointer-events:none;transition:opacity .2s}
.skeleton .thumb{background:var(--tt-surface-soft)}
.skeleton .row-text{flex:1;gap:var(--tt-space-sm)}
.skeleton i{display:block;height:12px;width:60%;border-radius:var(--tt-radius-full);background:var(--tt-surface-soft)}
.skeleton i+i{width:85%}
.skeleton{padding:var(--tt-space-sm);animation:pulse 1.2s ease-in-out infinite alternate}
@keyframes pulse{to{opacity:.55}}
.empty-state{display:flex;flex-direction:column;align-items:center;gap:var(--tt-space-md);padding:var(--tt-space-2xl) var(--tt-space-lg);border-radius:var(--tt-radius-xl);background:var(--tt-surface);color:var(--tt-text-secondary);text-align:center}
.empty-state p{margin:0;line-height:1.5}
.card-undo{display:flex;gap:var(--tt-space-md);align-items:center;flex-wrap:wrap}
.hidden-link{margin:var(--tt-space-md) 0 0;text-align:center}.hidden-link button{border:0;background:none;color:var(--tt-text-secondary);font:500 12px var(--tt-font-sans);text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.cover-dialog-hint{color:var(--tt-text-secondary);font-size:12px;line-height:1.7}.cover-dialog-actions{display:flex;gap:12px;flex-wrap:wrap;margin:18px 0}.cover-upload{position:relative;overflow:hidden}.cover-upload input{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%}.cover-preview{margin:16px 0}.cover-preview img{display:block;width:100%;height:200px;object-fit:cover;border-radius:var(--tt-radius-md)}.cover-preview figcaption{font-size:11px;margin-top:6px;color:var(--tt-text-secondary)}.cover-choices{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:16px 0}.cover-choices button{padding:0;overflow:hidden;border:2px solid var(--tt-border);border-radius:var(--tt-radius-md);cursor:pointer;background:var(--tt-surface);color:var(--tt-ink);text-align:left;font:inherit}.cover-choices button.chosen{border-color:var(--tt-primary)}.cover-choices img{width:100%;height:125px;object-fit:cover;display:block}.cover-choices span{display:block;padding:10px 12px;font-size:12px}.cover-dialog-error{color:var(--tt-danger);font-size:12px}.restore-card{display:flex;justify-content:space-between;gap:18px;align-items:center;padding:18px 0;border-bottom:1px solid var(--tt-border)}.restore-card small{display:block;margin-top:7px;color:var(--tt-text-secondary)}
@media(max-width:420px){.travel-page .home-head h1{font-size:23px}.seg button{font-size:12px;padding:0 var(--tt-space-xs)}}
</style>

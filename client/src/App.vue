<script setup lang="ts">
import { t, locale } from '@/i18n'
import en from 'element-plus/es/locale/lang/en'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { warmupDb } from '@/utils/cloudbase'
import { googleOAuthCallback } from '@/utils/googleOAuth'
import { useAuthGuard } from '@/utils/authGuard'
import ActiveTravelEntry from '@/components/trip/ActiveTravelEntry.vue'
import SmartAssistant from '@/components/assistant/SmartAssistant.vue'
import SenseBrand from '@/components/common/SenseBrand.vue'
import TravelIcon from '@/components/common/TravelIcon.vue'
import {useStartGuide} from '@/onboarding/startGuide'
import { cancelActiveVoiceInput } from '@/composables/useVoiceInput'
import { ASK_SENSE_BUTTON_ID, askSense } from '@/composables/askSense'
import { initTheme } from '@/composables/theme'
import MeMenu from '@/components/common/MeMenu.vue'

const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()
const startGuide = useStartGuide()
const { requireAuth } = useAuthGuard()
const isWelcomeRoute = computed(() => route.path === '/welcome')
/** Onboarding and first trip mode show only the core screens: no main navigation. */
const isOnboardingRoute=computed(()=>route.path.startsWith('/onboarding')||route.path==='/connect/authorize'||startGuide.state.value.firstRun&&(route.path==='/travel/new'||/^\/travel\/[\w-]+$/.test(route.path)))
const isInTripRoute = computed(() => /^\/trip\/\d+\/live/.test(route.path) || Boolean(route.meta.fullscreenMap))
const hasPlanningAssistant=computed(()=>route.name==='travel-workspace'||/^\/(?:group\/\d+\/)?trip\/\d+$/.test(route.path))
const isAuthRoute = computed(() => route.path === '/auth')
/** Tab bar: two tabs, Ask Sense in the middle, two tabs. "Me" lives on the avatar in the top bar. */
const tabs = [
  { path: '/world-map', label: ['探索', 'Explore'], icon: 'globe' },
  { path: '/home', label: ['旅行', 'Trips'], icon: 'bag' },
  { path: '/coordination', label: ['小组', 'Groups'], icon: 'users' },
  { path: '/schedule', label: ['日历', 'Calendar'], icon: 'calendar' },
] as const
const senseReady = computed(() => authStore.isAuthed && !isOnboardingRoute.value && !isInTripRoute.value)
async function onAskSense() {
  if (!authStore.isAuthed) { await requireAuth(t('和 Sense 对话', 'talk to Sense'), route.fullPath); return }
  askSense()
}
function navActive(path: string) {
  if (path === '/world-map') return route.path === path || route.path.startsWith('/destinations/')
  if (path === '/home') return route.path === path || /^\/(travel|trip|group|plan)\//.test(route.path)
  return route.path === path
}
async function onLockedNav(item: { path: string; label: readonly [string, string] }) {
  if (await requireAuth((locale.value==='en-US'?'view ':'查看') + t(item.label[0], item.label[1]), item.path)) router.push(item.path)
}
async function startPlan() {
  await router.push('/travel/new')
}
function focusContent() {
  const content = document.getElementById('page-content')
  content?.focus()
  content?.scrollIntoView({ block: 'start' })
}
watch(() => route.fullPath, () => { cancelActiveVoiceInput(); window.scrollTo({ top: 0 }) })
watch(() => authStore.uid, cancelActiveVoiceInput, {flush:'sync'})
watch(locale, value => {
  dayjs.locale(value === 'zh-CN' ? 'zh-cn' : 'en')
  document.documentElement.lang = value
  cancelActiveVoiceInput()
}, { immediate: true })
watch([locale, isWelcomeRoute], ([, welcome]) => {
  document.title = welcome
    ? t('SenseTrip · 和朋友一起去旅行', 'SenseTrip · Weekends away with friends')
    : 'SenseTrip'
}, { immediate: true })
onMounted(async () => {
  initTheme()
  warmupDb()
  await router.isReady()
})
</script>

<template>
  <el-config-provider :locale="locale === 'zh-CN' ? zhCn : en">
  <div v-if="authStore.ready" class="app-layout" :class="{ 'is-intrip': isInTripRoute, 'is-welcome': isWelcomeRoute, 'is-bare': isAuthRoute, 'has-tabs': !isInTripRoute && !isWelcomeRoute && !isAuthRoute && !isOnboardingRoute, 'is-warm': route.path === '/onboarding' }">
    <a class="skip-link" href="#page-content" @click.prevent="focusContent">{{ t("跳到页面内容") }}</a>
    <header v-if="!isInTripRoute && !isWelcomeRoute && !isAuthRoute" class="site-header">
      <div class="header-inner">
        <RouterLink to="/welcome" class="brand-link" :aria-label="t('SenseTrip 首页', 'SenseTrip home')"><SenseBrand /></RouterLink>
        <button v-if="!isOnboardingRoute" type="button" class="new-trip" @click="startPlan"><TravelIcon name="plus" :size="17" /><span>{{ t('计划一次旅行', 'Plan a trip') }}</span></button>
        <nav v-if="!isOnboardingRoute" class="tab-bar" :aria-label="t('主导航', 'Main navigation')">
          <template v-for="(item, i) in tabs" :key="item.path">
            <button v-if="i === 2" :id="ASK_SENSE_BUTTON_ID" type="button" class="tab-sense" :disabled="authStore.isAuthed && !senseReady" @click="onAskSense"><span class="sense-orb" aria-hidden="true">✦</span><span>{{ t('问问 Sense', 'Ask Sense') }}</span></button>
            <RouterLink v-if="authStore.isAuthed" :to="item.path" :class="{ active: navActive(item.path) }" :aria-current="navActive(item.path) ? 'page' : undefined"><TravelIcon :name="item.icon" :size="22" /><span>{{ t(item.label[0], item.label[1]) }}</span></RouterLink>
            <button v-else type="button" @click="onLockedNav(item)"><TravelIcon :name="item.icon" :size="22" /><span>{{ t(item.label[0], item.label[1]) }}</span></button>
          </template>
        </nav>
        <div class="header-actions"><MeMenu /></div>
      </div>
    </header>
    <ActiveTravelEntry v-if="!isInTripRoute && !isOnboardingRoute && !isWelcomeRoute && !isAuthRoute && authStore.isAuthed" />
    <main id="page-content" class="main-content" tabindex="-1"><RouterView :key="$route.path" /></main>
    <SmartAssistant v-if="!isInTripRoute && !isOnboardingRoute && !isWelcomeRoute && !hasPlanningAssistant && route.path !== '/auth' && authStore.isAuthed" />
  </div>
  <div v-else class="loading-screen"><SenseBrand variant="logo" /><div class="spinner" /><p>{{ googleOAuthCallback ? t('正在确认 Google 登录…') : t('正在打开你的旅行地图…') }}</p></div>
  </el-config-provider>
</template>

<style scoped>
/* App shell. Below 1024: top bar + bottom tab bar. 1024 and up: left rail (specs/web-design-web-3/SPEC.md · 电脑端). */
.app-layout{min-height:100vh;display:flex;flex-direction:column;background:var(--tt-bg)}
.skip-link{position:fixed;top:10px;left:10px;z-index:9999;padding:12px 18px;background:var(--tt-primary);color:var(--tt-on-primary);transform:translateY(-150%)}
.skip-link:not(:focus){clip-path:inset(50%);width:1px;height:1px;padding:0;overflow:hidden;white-space:nowrap}
.skip-link:focus{transform:none}

/* padding-top keeps the bar below the status bar when Safari draws the page under it (viewport-fit=cover). */
.site-header{position:sticky;top:0;z-index:1500;padding-top:env(safe-area-inset-top,0px);background:var(--tt-bg);border-bottom:1px solid var(--tt-border-light)}
.header-inner{display:flex;align-items:center;gap:var(--tt-space-md);min-height:60px;padding:0 var(--tt-space-lg)}
.brand-link{display:inline-flex;align-items:center;margin-right:auto}
.header-actions{display:flex;align-items:center;gap:var(--tt-space-sm)}
.header-actions>*{flex-shrink:0}
.new-trip{display:none}

/* Tab bar (phone) */
.tab-bar{position:fixed;left:0;right:0;bottom:0;z-index:1500;display:grid;grid-template-columns:repeat(5,1fr);align-items:end;padding:var(--tt-space-xs) var(--tt-space-sm) calc(var(--tt-space-xs) + env(safe-area-inset-bottom,0px));background:var(--tt-surface);border-top:1px solid var(--tt-border)}
.tab-bar>a,.tab-bar>button{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:2px;min-height:52px;padding:var(--tt-space-xs) 0;border:0;background:none;color:var(--tt-text-muted);font:500 11px var(--tt-font-sans);cursor:pointer}
.tab-bar>.active{color:var(--tt-primary);font-weight:700}
/* Fill below the bar so page content never shows between the bar and the screen edge while Safari's toolbar animates. */
.tab-bar::after{content:'';position:absolute;left:0;right:0;top:100%;height:120px;background:var(--tt-surface)}
.tab-sense{position:relative}
.tab-sense>span:last-child{color:var(--tt-ink);font-weight:700}
.sense-orb{display:grid;place-items:center;width:52px;height:52px;margin-top:-26px;border-radius:var(--tt-radius-full);background:var(--tt-agent-gradient);color:var(--tt-on-primary);font-size:22px;box-shadow:var(--tt-shadow-cta);border:4px solid var(--tt-surface)}
.tab-sense:disabled{cursor:default}
.tab-sense:disabled .sense-orb{filter:grayscale(.6);opacity:.6}
.has-tabs{padding-bottom:calc(68px + env(safe-area-inset-bottom,0px))}

.main-content{flex:1;width:100%;min-width:0;max-width:1200px;margin:0 auto;padding:var(--tt-space-xl) var(--tt-space-lg) var(--tt-space-3xl);outline:0}
.loading-screen{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:var(--tt-space-xl);color:var(--tt-text-secondary);font-size:13px}
.spinner{width:28px;height:28px;border:2px solid var(--tt-border);border-top-color:var(--tt-primary);border-radius:50%;animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.is-intrip .main-content{padding:0;max-width:none}
.is-welcome .main-content,.is-bare .main-content{max-width:none;padding:0}
.is-warm .site-header{border-bottom-color:transparent}
@media(min-width:768px){.header-inner,.main-content{padding-left:var(--tt-space-2xl);padding-right:var(--tt-space-2xl)}}

/* Desktop: left rail */
@media(min-width:1024px){
  .has-tabs{padding:0 0 0 240px}
  .has-tabs .site-header{position:fixed;inset:0 auto 0 0;width:240px;border-bottom:0;border-right:1px solid var(--tt-border);background:var(--tt-surface)}
  .has-tabs .header-inner{height:100%;flex-direction:column;align-items:stretch;gap:var(--tt-space-lg);padding:var(--tt-space-xl) var(--tt-space-base)}
  .has-tabs .brand-link{margin:0 0 var(--tt-space-sm) var(--tt-space-sm)}
  .has-tabs .new-trip{display:inline-flex}
  .has-tabs .tab-bar{position:static;display:flex;flex-direction:column;align-items:stretch;gap:var(--tt-space-xs);padding:0;border:0;background:none}
  .has-tabs .tab-bar>a,.has-tabs .tab-bar>button{flex-direction:row;justify-content:flex-start;gap:var(--tt-space-md);min-height:44px;padding:0 var(--tt-space-md);border-radius:var(--tt-radius-md);font-size:14px;color:var(--tt-text-secondary)}
  .has-tabs .tab-bar>a:hover,.has-tabs .tab-bar>button:hover{background:var(--tt-surface-soft);color:var(--tt-ink)}
  .has-tabs .tab-bar>.active{background:var(--tt-primary-soft);color:var(--tt-primary)}
  .has-tabs .tab-sense{order:-1;margin-bottom:var(--tt-space-sm);border:1px solid var(--tt-border)!important}
  .has-tabs .sense-orb{width:28px;height:28px;margin:0;border:0;font-size:14px;box-shadow:none}
  .has-tabs .header-actions{margin-top:auto;padding:0 var(--tt-space-sm)}
  .has-tabs .tab-bar::after{display:none}
  .has-tabs .main-content{padding:var(--tt-space-2xl) var(--tt-space-3xl) var(--tt-space-4xl)}
}
</style>

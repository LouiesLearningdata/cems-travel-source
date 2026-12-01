<script setup lang="ts">
import { t, locale, setLocale } from '@/i18n'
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
import CemsBrand from '@/components/common/CemsBrand.vue'
import TravelIcon from '@/components/common/TravelIcon.vue'
import {onboardingEnabled} from '@/onboarding/service'
import {useStartGuide} from '@/onboarding/startGuide'
import { cancelActiveVoiceInput } from '@/composables/useVoiceInput'

const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()
const startGuide = useStartGuide()
const { requireAuth, goLogin } = useAuthGuard()
const loggingOut = ref(false)
const isDark = ref(false)
const isWelcomeRoute = computed(() => route.path === '/welcome')
const isOnboardingRoute=computed(()=>route.path.startsWith('/onboarding')||route.path==='/connect/authorize')
const isInTripRoute = computed(() => /^\/trip\/\d+\/live/.test(route.path) || Boolean(route.meta.fullscreenMap))
const hasPlanningAssistant=computed(()=>route.name==='travel-workspace'||/^\/(?:group\/\d+\/)?trip\/\d+$/.test(route.path))
const navItems = [
  { path: '/world-map', label: '交换地图', icon: 'globe', auth: true },
  { path: '/home', label: '我的旅行', icon: 'bag', auth: true },
  { path: '/coordination', label: '团队协调', icon: 'users', auth: true },
  { path: '/schedule', label: '我的排期', icon: 'calendar', auth: true },
] as const
const mobileItems = [...navItems, { path: '/profile', label: '我的', icon: 'user', auth: true }] as const
const avatarText = computed(() => (authStore.nickname || t('我')).charAt(0).toUpperCase())
function navActive(path: string) {
  if (path === '/world-map') return route.path === path || route.path.startsWith('/destinations/')
  if (path === '/home') return route.path === path || /^\/(travel|trip|group|plan)\//.test(route.path)
  return route.path === path
}
function toggleTheme() {
  isDark.value = !isDark.value
  document.documentElement.setAttribute('data-theme', isDark.value ? 'dark' : 'light')
  localStorage.setItem('tt-theme', isDark.value ? 'dark' : 'light')
}
async function onLockedNav(item: { path: string; label: string }) {
  if (await requireAuth((locale.value==='en-US'?'view ':'查看') + t(item.label), item.path)) router.push(item.path)
}
async function onLogout() {
  loggingOut.value = true
  try { await authStore.signOut(); router.push('/home') }
  catch (error) { console.error(t('登出失败'), error) }
  finally { loggingOut.value = false }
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
    ? t('CEMS Travel · 与朋友们一起探索世界', 'CEMS Travel · Explore the world with friends')
    : t('CEMS Travel · 一起探索欧洲', 'CEMS Travel · Explore Europe together')
}, { immediate: true })
onMounted(async () => {
  isDark.value = localStorage.getItem('tt-theme') === 'dark'
  document.documentElement.setAttribute('data-theme', isDark.value ? 'dark' : 'light')
  warmupDb()
  await router.isReady()
})
</script>

<template>
  <el-config-provider :locale="locale === 'zh-CN' ? zhCn : en">
  <div v-if="authStore.ready" class="app-layout" :class="{ 'is-intrip': isInTripRoute, 'is-welcome': isWelcomeRoute }">
    <a class="skip-link" href="#page-content" @click.prevent="focusContent">{{ t("跳到页面内容") }}</a>
    <header v-if="!isInTripRoute" class="site-header">
      <div class="header-inner">
        <RouterLink to="/welcome" class="brand-link" :aria-label="t('CEMS Travel 首页')"><CemsBrand :tagline="!isWelcomeRoute" /></RouterLink>
        <nav v-if="!isOnboardingRoute && !isWelcomeRoute" class="desktop-nav" :aria-label="t('主导航')">
          <template v-for="item in navItems" :key="item.path">
            <RouterLink v-if="!item.auth || authStore.isAuthed" :to="item.path" :class="{ active: navActive(item.path) }" :aria-current="navActive(item.path) ? 'page' : undefined"><TravelIcon :name="item.icon" :size="17" />{{ t(item.label) }}</RouterLink>
            <button v-else type="button" @click="onLockedNav(item)"><TravelIcon :name="item.icon" :size="17" />{{ t(item.label) }}</button>
          </template>
        </nav>
        <div class="header-actions">
          <RouterLink v-if="isWelcomeRoute" class="welcome-trips" :to="authStore.isAuthed ? '/home' : '/world-map'">
            {{ authStore.isAuthed ? t('我的旅行') : t('探索欧洲', 'Explore Europe') }}
          </RouterLink>
          <button type="button" class="locale-button" :aria-label="locale === 'zh-CN' ? 'Switch to English' : '切换中文'" @click="setLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN')">{{ locale === 'zh-CN' ? 'EN' : '中文' }}</button>
          <button v-if="!isOnboardingRoute && !isWelcomeRoute" type="button" class="new-trip" :aria-label="t('计划一次旅行')" @click="startPlan"><TravelIcon name="plus" :size="17" /><span>{{ t("计划一次旅行") }}</span></button>
          <button type="button" class="theme-button" @click="toggleTheme" :aria-label="isDark ? t('切换浅色模式') : t('切换深色模式')" :title="isDark ? t('切换浅色模式') : t('切换深色模式')"><TravelIcon :name="isDark ? 'sun' : 'moon'" :size="19" /></button>
          <el-dropdown v-if="authStore.isAuthed" trigger="click">
            <button class="account-button" type="button" :aria-label="t('打开账号菜单')"><span class="header-avatar">{{ avatarText }}</span><TravelIcon name="down" :size="13" /></button>
            <template #dropdown><el-dropdown-menu><el-dropdown-item disabled>{{ authStore.nickname || t('我的账号') }}</el-dropdown-item><el-dropdown-item @click="router.push('/route-map')">{{ t('同学路线地图','Peer route map') }}</el-dropdown-item><el-dropdown-item @click="router.push('/semester')">{{ t('我的交换学期', 'My exchange semester') }}</el-dropdown-item><el-dropdown-item @click="startGuide.setDismissed(false); router.push('/home')">{{ t('新手任务清单','Getting-started checklist') }}</el-dropdown-item><el-dropdown-item v-if="onboardingEnabled" @click="router.push('/onboarding/guide')">{{ t('使用指南与 AI 工具','Guide & AI tools') }}</el-dropdown-item><el-dropdown-item @click="router.push('/profile')">{{ t("个人设置") }}</el-dropdown-item><el-dropdown-item :disabled="loggingOut" divided @click="onLogout">{{ loggingOut ? t('正在退出…') : t('退出登录') }}</el-dropdown-item></el-dropdown-menu></template>
          </el-dropdown>
          <RouterLink v-else-if="isWelcomeRoute" class="login-link" :to="{ path: '/auth', query: { redirect: '/home' } }">{{ t('登录', 'Sign in') }} <TravelIcon name="arrow" :size="16" /></RouterLink>
          <button v-else type="button" class="login-link" @click="goLogin">{{ t("登录 / 注册") }} <TravelIcon name="arrow" :size="16" /></button>
        </div>
      </div>
    </header>
    <ActiveTravelEntry v-if="!isInTripRoute && !isOnboardingRoute && !isWelcomeRoute && authStore.isAuthed" />
    <main id="page-content" class="main-content" tabindex="-1"><RouterView :key="$route.path" /></main>
    <footer v-if="!isInTripRoute && !isWelcomeRoute" class="site-footer"><span>CEMS Travel</span><p>{{ t("把同学的经验，变成自己的旅程。") }}</p><RouterLink to="/world-map">{{ t("一起探索欧洲") }} <TravelIcon name="arrow" :size="15" /></RouterLink></footer>
    <nav v-if="!isInTripRoute && !isOnboardingRoute && !isWelcomeRoute" class="mobile-nav" :aria-label="t('手机主导航')">
      <template v-for="item in mobileItems" :key="item.path">
        <RouterLink v-if="!item.auth || authStore.isAuthed" :to="item.path" :class="{ active: navActive(item.path) }" :aria-current="navActive(item.path) ? 'page' : undefined"><TravelIcon :name="item.icon" :size="21" /><span>{{ t(item.label) }}</span></RouterLink>
        <button v-else type="button" @click="onLockedNav(item)"><TravelIcon :name="item.icon" :size="21" /><span>{{ t(item.label) }}</span></button>
      </template>
    </nav>
    <SmartAssistant v-if="!isInTripRoute && !isOnboardingRoute && !isWelcomeRoute && !hasPlanningAssistant && route.path !== '/auth' && authStore.isAuthed" />
  </div>
  <div v-else class="loading-screen"><CemsBrand /><div class="spinner" /><p>{{ googleOAuthCallback ? t('正在确认 Google 登录…') : t('正在打开你的旅行地图…') }}</p></div>
  </el-config-provider>
</template>

<style scoped>
.app-layout{min-height:100vh;display:flex;flex-direction:column;background:var(--tt-bg)}
.skip-link{position:fixed;top:10px;left:10px;z-index:9999;padding:12px 18px;background:var(--tt-primary);color:var(--tt-on-primary);transform:translateY(-150%)}
.skip-link:not(:focus){clip-path:inset(50%);width:1px;height:1px;padding:0;overflow:hidden;white-space:nowrap}
.skip-link:focus{transform:none}
.site-header{background:var(--tt-surface);border-bottom:1px solid var(--tt-border);position:relative;z-index:1500}
.header-inner{max-width:1440px;margin:auto;display:flex;align-items:center;gap:52px;min-height:88px;padding:0 44px}
.brand-link{display:inline-flex;align-items:center}
.desktop-nav{display:flex;align-self:stretch;gap:28px}
.desktop-nav>a,.desktop-nav>button{display:flex;align-items:center;gap:7px;border:0;border-bottom:2px solid transparent;background:none;color:var(--tt-text-secondary);font:600 13px var(--tt-font-sans);padding:0 0 2px;white-space:nowrap;cursor:pointer}
.desktop-nav .active{color:var(--tt-ink);border-bottom-color:var(--tt-accent)}
.desktop-nav>a:hover,.desktop-nav>button:hover{color:var(--tt-ink)}
.header-actions{display:flex;align-items:center;gap:18px;margin-left:auto}
.header-actions>*{flex-shrink:0}.locale-button{white-space:nowrap}
.new-trip,.theme-button,.account-button,.login-link{background:none;border:0;padding:8px 0;display:flex;align-items:center;gap:7px;color:var(--tt-ink);font:600 12px var(--tt-font-sans);cursor:pointer;white-space:nowrap;min-height:40px}
.new-trip{margin-right:2px}
.locale-button{border:1px solid var(--tt-border);border-radius:5px;background:var(--tt-surface);color:var(--tt-ink);min-width:40px;min-height:36px;padding:6px 8px;font:600 12px var(--tt-font-sans);cursor:pointer}
.theme-button{width:36px;justify-content:center;border-radius:50%}
.theme-button:hover{background:var(--tt-surface-soft)}
.login-link{font-size:12px}
.header-avatar{display:grid;place-items:center;width:31px;height:31px;border-radius:50%;background:var(--tt-primary);color:var(--tt-on-primary);font-size:13px}
.main-content{flex:1;width:100%;min-width:0;max-width:1440px;margin:0 auto;padding:32px 44px 52px;outline:0}
.site-footer{max-width:1440px;width:100%;margin:auto;padding:24px 44px;display:flex;align-items:center;gap:28px;border-top:1px solid var(--tt-border);font-size:12px;color:var(--tt-text-secondary)}
.site-footer>span{font:700 15px 'DM Sans',sans-serif;color:var(--tt-ink)}
.site-footer p{margin:0}.site-footer a{display:flex;align-items:center;gap:9px;margin-left:auto;font-size:12px}
.mobile-nav{display:none}
.loading-screen{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:24px;color:var(--tt-text-secondary);font-size:13px}
.spinner{width:28px;height:28px;border:2px solid var(--tt-border);border-top-color:var(--tt-primary);border-radius:50%;animation:spin .8s linear infinite}
.is-intrip .main-content{padding:0;max-width:none}
@keyframes spin{to{transform:rotate(360deg)}}
@media(max-width:1100px){.header-inner{gap:28px;padding:0 28px}.desktop-nav{gap:20px}.header-actions{gap:10px}.new-trip span{display:none}.main-content{padding:28px}.site-footer{padding:24px 28px}}
@media(max-width:760px){.header-inner{min-height:76px;padding:0 20px;gap:12px}.desktop-nav,.new-trip{display:none}.header-actions{gap:8px}.theme-button{width:30px}.login-link{font-size:11px}.login-link svg{display:none}.main-content{padding:24px 20px 36px}.app-layout{padding-bottom:calc(68px + env(safe-area-inset-bottom,0px))}.mobile-nav{display:flex;position:fixed;left:0;bottom:0;right:0;z-index:1500;background:var(--tt-surface);border-top:1px solid var(--tt-border);padding:5px 12px calc(5px + env(safe-area-inset-bottom,0px));min-height:68px;justify-content:space-around}.mobile-nav>a,.mobile-nav>button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;flex:1;background:none;border:0;font:500 10px var(--tt-font-sans);color:var(--tt-text-secondary);padding:6px 0;min-height:52px}.mobile-nav .active{color:var(--tt-ink);font-weight:750}.mobile-nav .active svg{stroke:var(--tt-accent)}.site-footer{padding:24px 20px;gap:10px;flex-wrap:wrap}.site-footer p{font-size:10px}.site-footer a{font-size:10px}.is-intrip{padding-bottom:0}}
@media(max-width:360px){.header-inner{padding:0 14px}.header-actions{gap:3px}.main-content{padding:20px 14px 28px}.theme-button{width:26px}.site-footer{padding:20px 14px}.site-footer a{margin-left:0;flex-basis:100%}}
@media(max-width:1000px) and (min-width:761px){.header-inner{gap:20px;padding:0 24px}.desktop-nav{gap:13px}.desktop-nav>a,.desktop-nav>button{font-size:11px}.header-actions{gap:9px}.login-link{font-size:11px}}
@media(max-width:1200px) and (min-width:761px){.header-inner{flex-wrap:wrap;gap:0 20px;padding-top:15px}.header-actions{margin-left:auto}.desktop-nav{order:3;flex-basis:100%;justify-content:center;min-height:44px;gap:28px;margin-top:4px}.desktop-nav>a,.desktop-nav>button{font-size:12px}}
@media(max-width:600px){.header-inner{flex-wrap:wrap;gap:0;padding-top:14px}.header-actions{width:100%;margin-left:0;justify-content:flex-end;padding:7px 0 10px;gap:12px}}
.is-welcome{position:relative;padding-bottom:0}
.is-welcome .main-content{max-width:none;padding:0}
.is-welcome .site-header{position:absolute;inset:0 0 auto;background:linear-gradient(180deg,rgb(8 22 30 / .66),transparent);border:0}
.is-welcome .header-inner{width:min(100%,1392px);min-height:84px;flex-wrap:nowrap;gap:16px;padding:0 clamp(20px,5vw,72px)}
.is-welcome .header-actions{width:auto;margin-left:auto;align-items:center;gap:clamp(8px,2vw,24px);padding:0}
.is-welcome .brand-link :deep(.cems-brand){color:#fff}
.is-welcome .brand-link :deep(.cems-brand-light){display:none}
.is-welcome .brand-link :deep(.cems-brand-dark){display:block}
.is-welcome :is(.theme-button,.welcome-trips,.locale-button,.account-button,.login-link){color:#fff}
.is-welcome .locale-button{min-height:40px;background:transparent;border-color:rgb(255 255 255 / .48)}
.is-welcome .theme-button:hover{background:rgb(255 255 255 / .16)}
.is-welcome .welcome-trips{font-size:13px;font-weight:600;white-space:nowrap}
.is-welcome :is(.welcome-trips,.login-link):hover{text-decoration:underline}
@media(max-width:600px){
  .is-welcome .header-inner{min-height:68px;padding-inline:20px;gap:12px}
  .is-welcome .header-actions{gap:10px}
  .is-welcome .welcome-trips{display:none}
}
@media(max-width:360px){
  .is-welcome .header-inner{padding-inline:16px}
  .is-welcome .header-actions{gap:5px}
  .is-welcome .brand-link :deep(.cems-brand){gap:5px}
  .is-welcome .brand-link :deep(.cems-brand img){width:28px;height:28px}
}
</style>

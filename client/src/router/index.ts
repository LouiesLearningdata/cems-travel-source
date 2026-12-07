import { createRouter, createWebHashHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { googleOAuthCallback, googleLoginError, readGoogleLogin, safeLoginRedirect } from '@/utils/googleOAuth'
import {onboardingEnabled,localPreview,loadOnboarding} from '@/onboarding/service'
import AuthView from '@/views/AuthView.vue'
import HomeView from '@/views/HomeView.vue'
import ScheduleView from '@/views/ScheduleView.vue'
import GroupCreateView from '@/views/GroupCreateView.vue'
import GroupJoinView from '@/views/GroupJoinView.vue'
import GroupDetailView from '@/views/GroupDetailView.vue'
import { getIdentity } from '@/travel/service'
import { acceptsTravelIdentity } from '@/utils/localTest'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/welcome' },
    { path: '/welcome', component: () => import('@/views/LandingView.vue') },
    { path: '/auth', component: AuthView },
    ...(localPreview?[{path:'/connect/authorize',component:()=>import('@/views/ConnectAuthorizeView.vue'),meta:{requiresAuth:true,onboardingFlow:true}}]:[]),
    ...(onboardingEnabled?[{path:'/onboarding',component:()=>import('@/views/OnboardingView.vue'),meta:{requiresAuth:true,onboardingFlow:true}},{path:'/onboarding/case',component:()=>import('@/views/OnboardingCaseView.vue'),meta:{requiresAuth:true,onboardingFlow:true}},{path:'/onboarding/guide',component:()=>import('@/views/GettingStartedGuideView.vue'),meta:{requiresAuth:true,onboardingFlow:true}}]:[]),
    // ---- 游客可浏览：首页（无个人数据）、探索目的地、浏览器旅行草稿 ----
    { path: '/home', component: () => import('@/views/TravelHomeView.vue'), meta: { requiresAuth: true } },
    { path: '/semester', component: () => import('@/views/SemesterView.vue'), meta: { requiresAuth: true } },
    { path: '/travel/:id/share', component: () => import('@/views/RouteStoryEditorView.vue'), meta: { requiresAuth: true } },
    { path: '/route-map/:id?', component: () => import('@/views/RouteStoryMapView.vue'), meta: { requiresAuth: true, fullscreenMap: true } },
    { path: '/route-review', component: () => import('@/views/RouteStoryReviewView.vue'), meta: { requiresAuth: true } },
    { path: '/coordination', component: () => import('@/views/CoordinationHomeView.vue'), meta: { requiresAuth: true } },
    { path: '/travel/:id/coordinate', component: () => import('@/views/CoordinationView.vue'), meta: { requiresAuth: true } },
    { path: '/encounters', component: () => import('@/views/EncountersView.vue'), meta: { requiresAuth: true } },
    { path: '/navigate', component: () => import('@/views/NavigationView.vue'), meta: { requiresAuth: true } },
    { path: '/legacy', component: HomeView, meta: { requiresAuth: true } },
    { path: '/travel/plan/:id?', redirect: to => to.params.id
      ? {path:'/travel/'+to.params.id,query:{tab:'plan',day:to.query.day,assistant:to.query.view==='itinerary'?undefined:'open'}}
      : '/travel/new' },
    { path: '/travel/new', component: () => import('@/views/TravelSetupView.vue'), meta: { requiresAuth: true } },
    { path: '/travel/join/:code', component: () => import('@/views/TravelJoinView.vue'), meta: { requiresAuth: true } },
    { path: '/travel/:id', name:'travel-workspace', component: () => import('@/views/TravelWorkspaceView.vue'), meta: { requiresAuth: true } },
    { path: '/contributions', component: () => import('@/views/ContributionsView.vue'), meta: { requiresAuth: true } },
    { path: '/shares', component: () => import('@/views/RouteSharesView.vue'), meta: { requiresAuth: true } },
    { path: '/shares/:id', component: () => import('@/views/RouteSharesView.vue'), meta: { requiresAuth: true } },
    // 旅行广场已下线（页面已删除，数据库数据未动）；旧链接跳回首页。
    { path: '/plaza', redirect: '/home' },
    { path: '/world-map', component: () => import('@/views/WorldMapView.vue'), meta: { requiresAuth: true } },
    { path: '/destinations/:id', component: () => import('@/views/DestinationGuideView.vue'), meta: { requiresAuth: true } },
    { path: '/plan/:draftId', redirect: '/home', meta: { requiresAuth: true } },
    // ---- 需要登录：涉及个人数据与写操作 ----
    { path: '/schedule', component: ScheduleView, meta: { requiresAuth: true } },
    { path: '/group/create', component: GroupCreateView, meta: { requiresAuth: true } },
    { path: '/group/join', component: GroupJoinView, meta: { requiresAuth: true } },
    {
      path: '/group/:id',
      component: GroupDetailView,
      meta: { requiresAuth: true },
    },
    {
      path: '/group/:id/trip/:proposalId',
      component: () => import('@/views/TripWorkbenchView.vue'),
      meta: { requiresAuth: true },
    },
    // 个人提案（无群组）与群组提案共用同一套工作台；无群组时走这条路径
    {
      path: '/trip/:proposalId',
      component: () => import('@/views/TripWorkbenchView.vue'),
      meta: { requiresAuth: true },
    },
    // 旅行中模式：全屏地图 + 底部 sheet（docs/archive/SPEC-InTripMode.md D1）
    {
      path: '/trip/:proposalId/live',
      component: () => import('@/views/InTripView.vue'),
      meta: { requiresAuth: true },
    },
    { path: '/profile', component: () => import('@/views/ProfileView.vue'), meta: { requiresAuth: true } },
  ],
})

// Keep a single completion promise: code can only be exchanged once, even if
// navigation changes while the provider request is still running.
let oauthCompletion: Promise<{ path: string; query?: Record<string, string> }> | undefined
let oauthHandled = false
let verifiedAccountUid = ''
// Accounts whose onboarding is finished or optional (created before the live launch); checked once per page load.
const onboardingSettled=new Set<string>()
router.beforeEach(async (to) => {
  const authStore = useAuthStore()
  if (googleOAuthCallback && !oauthHandled) {
    if (!oauthCompletion) {
      const redirect = readGoogleLogin()?.redirect || '/home'
      oauthCompletion = authStore.completeGoogleLogin()
        .then((path) => ({ path }))
        .catch((error) => ({ path: '/auth', query: { redirect, oauthError: googleLoginError(error) } }))
    }
    const destination = await oauthCompletion
    oauthHandled = true
    return destination.query ? destination : destination.path
  }
  if (!authStore.ready) {
    try {
      await authStore.ensureSession()
    } catch (e) {
      console.error('[auth] session init failed', e)
    }
  }
  // 需要登录的页面：带上 redirect，登录后自动回到原页面
  if (to.meta.requiresAuth && !authStore.isAuthed) {
    return { path: '/auth', query: { redirect: to.fullPath } }
  }
  if (!authStore.isAuthed) verifiedAccountUid = ''
  if (to.meta.requiresAuth && authStore.uid !== verifiedAccountUid) {
    try {
      const identity = await getIdentity()
      if (!acceptsTravelIdentity(identity) || identity.uid !== authStore.uid) return { path: '/auth', query: { redirect: to.fullPath, oauthError: identity.test ? '测试模式已关闭或已到期，请重新启动本地测试' : '请使用 Google 或已验证邮箱登录后使用旅行功能' } }
      // Test access is checked again on every navigation so its expiry is respected.
      if (!identity.test) verifiedAccountUid = identity.uid
    } catch (error) {
      return { path: '/auth', query: { redirect: to.fullPath, oauthError: error instanceof Error ? error.message : '暂未完成账号验证，请重试' } }
    }
  }
  if(onboardingEnabled&&authStore.isAuthed&&to.meta.requiresAuth&&!to.meta.onboardingFlow&&!['/schedule','/profile'].includes(to.path)&&!sessionStorage.getItem('cems:onboarding-paused:'+authStore.uid)){if(!onboardingSettled.has(authStore.uid)){try{const state=await loadOnboarding();if(!state.completedAt&&state.required!==false)return{path:'/onboarding',query:to.path==='/travel/new'&&typeof to.query.welcome==='string'?{welcome:to.query.welcome}:undefined};onboardingSettled.add(authStore.uid)}catch{/* A failed check never locks anyone out of their trips. */}}}
  if (to.path === '/auth' && authStore.isAuthed && !to.query.oauthError) {
    return safeLoginRedirect(to.query.redirect)
  }
  return true
})

export default router

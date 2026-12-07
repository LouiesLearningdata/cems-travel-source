<script setup lang="ts">
/** Avatar menu in the top bar: language, appearance, the less-used pages, sign in/out (Figma 11 · R1). */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { t, locale, setLocale } from '@/i18n'
import { useAuthStore } from '@/stores/auth'
import { useAuthGuard } from '@/utils/authGuard'
import { onboardingEnabled } from '@/onboarding/service'
import { useStartGuide } from '@/onboarding/startGuide'
import { isDark, setDark } from '@/composables/theme'
import TravelIcon from './TravelIcon.vue'

const auth = useAuthStore(), route = useRoute(), router = useRouter(), startGuide = useStartGuide(), { goLogin } = useAuthGuard()
const open = ref(false), root = ref<HTMLElement | null>(null), signingOut = ref(false)
const initial = computed(() => (auth.nickname || t('我', 'Me')).charAt(0).toUpperCase())
const links = computed(() => [
  { to: '/semester', icon: 'book' as const, label: t('我的交换学期', 'My exchange semester') },
  { to: '/shares', icon: 'map' as const, label: t('同学的路线', 'Classmates’ routes') },
  { to: '/contributions', icon: 'pin' as const, label: t('分享一个地点', 'Share a place') },
  ...(onboardingEnabled ? [{ to: '/onboarding/guide', icon: 'sparkles' as const, label: t('使用指南与 AI 工具', 'Guide & AI tools') }] : []),
  { to: '/profile', icon: 'user' as const, label: t('个人设置', 'Profile & settings') },
])
function close() { open.value = false }
function outside(event: PointerEvent) { if (event.target instanceof Node && !root.value?.contains(event.target)) close() }
watch(open, value => value ? document.addEventListener('pointerdown', outside) : document.removeEventListener('pointerdown', outside))
watch(() => route.fullPath, close)
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside))
function showChecklist() { startGuide.setDismissed(false); close(); void router.push('/home') }
async function signOut() {
  signingOut.value = true
  try { await auth.signOut(); close(); await router.push('/home') }
  catch (error) { console.error(t('登出失败', 'Sign-out failed'), error) }
  finally { signingOut.value = false }
}
</script>

<template>
  <div ref="root" class="me" @keydown.esc="close">
    <button type="button" class="me-button" :aria-expanded="open" aria-haspopup="true" :aria-label="t('打开我的菜单', 'Open my menu')" @click="open = !open">
      <span v-if="auth.isAuthed" class="avatar">{{ initial }}</span>
      <span v-else class="avatar guest"><TravelIcon name="user" :size="18" /></span>
    </button>
    <div v-if="open" class="panel">
      <div v-if="auth.isAuthed" class="who"><span class="avatar">{{ initial }}</span><strong>{{ auth.nickname || t('我的账号', 'My account') }}</strong></div>
      <div class="setting"><span>{{ t('语言', 'Language') }}</span>
        <span class="segmented" role="group" :aria-label="t('语言', 'Language')">
          <button type="button" :aria-pressed="locale === 'en-US'" @click="setLocale('en-US')">English</button>
          <button type="button" :aria-pressed="locale === 'zh-CN'" @click="setLocale('zh-CN')">中文</button>
        </span>
      </div>
      <div class="setting"><span>{{ t('外观', 'Appearance') }}</span>
        <span class="segmented" role="group" :aria-label="t('外观', 'Appearance')">
          <button type="button" :aria-pressed="!isDark" @click="setDark(false)">{{ t('浅色', 'Light') }}</button>
          <button type="button" :aria-pressed="isDark" @click="setDark(true)">{{ t('深色', 'Dark') }}</button>
        </span>
      </div>
      <template v-if="auth.isAuthed">
        <hr />
        <RouterLink v-for="link in links" :key="link.to" :to="link.to" class="item"><TravelIcon :name="link.icon" :size="18" />{{ link.label }}</RouterLink>
        <button type="button" class="item" @click="showChecklist"><TravelIcon name="check" :size="18" />{{ t('新手任务清单', 'Getting-started checklist') }}</button>
        <hr />
        <button type="button" class="item danger" :disabled="signingOut" @click="signOut">{{ signingOut ? t('正在退出…', 'Signing out…') : t('退出登录', 'Sign out') }}</button>
      </template>
      <template v-else>
        <hr />
        <button type="button" class="item strong" @click="close(); goLogin()">{{ t('登录', 'Sign in') }}</button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.me{position:relative}
.me-button{display:grid;place-items:center;width:40px;height:40px;padding:0;border:0;border-radius:var(--tt-radius-full);background:none;cursor:pointer}
.avatar{display:grid;place-items:center;flex:none;width:36px;height:36px;border-radius:var(--tt-radius-full);background:var(--tt-primary-soft);color:var(--tt-primary-active);font:700 14px var(--tt-font-sans)}
.avatar.guest{background:var(--tt-surface-soft);color:var(--tt-ink)}
.panel{position:absolute;right:0;top:calc(100% + var(--tt-space-sm));z-index:1600;width:min(300px,calc(100vw - 2 * var(--tt-space-base)));padding:var(--tt-space-md);border:1px solid var(--tt-border);border-radius:var(--tt-radius-xl);background:var(--tt-surface);box-shadow:var(--tt-shadow-lg);display:flex;flex-direction:column;gap:var(--tt-space-xs)}
.who{display:flex;align-items:center;gap:var(--tt-space-md);padding:var(--tt-space-xs) var(--tt-space-xs) var(--tt-space-sm)}
.who strong{font-size:15px;color:var(--tt-ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.setting{display:flex;align-items:center;justify-content:space-between;gap:var(--tt-space-sm);padding:var(--tt-space-xs);font:600 14px var(--tt-font-sans);color:var(--tt-ink)}
.segmented{display:inline-flex;padding:3px;border-radius:var(--tt-radius-full);background:var(--tt-surface-soft)}
.segmented button{min-height:30px;padding:0 var(--tt-space-md);border:0;border-radius:var(--tt-radius-full);background:none;color:var(--tt-text-secondary);font:600 12px var(--tt-font-sans);cursor:pointer}
.segmented button[aria-pressed=true]{background:var(--tt-surface);color:var(--tt-ink);box-shadow:var(--tt-shadow-sm)}
hr{width:100%;margin:var(--tt-space-xs) 0;border:0;border-top:1px solid var(--tt-border-light)}
.item{display:flex;align-items:center;gap:var(--tt-space-md);min-height:42px;padding:0 var(--tt-space-sm);border:0;border-radius:var(--tt-radius-md);background:none;color:var(--tt-ink);font:400 14px var(--tt-font-sans);text-align:left;text-decoration:none;cursor:pointer}
.item:hover,.item:focus-visible{background:var(--tt-surface-soft)}
.item.danger{color:var(--tt-danger);font-weight:600}
.item.strong{color:var(--tt-primary);font-weight:600}
@media(min-width:1024px){.panel{top:auto;bottom:calc(100% + var(--tt-space-sm));left:0;right:auto}}
</style>

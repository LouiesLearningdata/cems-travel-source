<script setup lang="ts">
import ActionButton from '@/components/common/ActionButton.vue'
import { t } from '@/i18n'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import EmailAuthPanel from '@/components/auth/EmailAuthPanel.vue'
import { safeLoginRedirect } from '@/utils/googleOAuth'
import SenseBrand from '@/components/common/SenseBrand.vue'
import TravelIcon from '@/components/common/TravelIcon.vue'
import { localTest } from '@/utils/localTest'
const route = useRoute(), auth = useAuthStore(), busy = ref(false), error = ref('')
const router = useRouter(), testPassword = ref(''), testBusy = ref(false), emailBusy = ref(false)
const step = ref<'choose' | 'email'>('choose')
const isolatedPreview = localTest.enabled && import.meta.env.VITE_LOCAL_PREVIEW === 'true'
const testUid = ref(localTest.accounts[0]?.uid || '')
const redirect = computed(() => safeLoginRedirect(route.query.redirect || '/home'))
const heading = computed(() => redirect.value.startsWith('/travel/join') ? t('登录后加入这次旅行', 'Sign in to join this trip') : redirect.value.startsWith('/group/join') ? t('登录后加入这个小组', 'Sign in to join this group') : t('登录，开始规划旅行', 'Sign in to plan your trip'))
async function login() { busy.value = true; error.value = ''; try { await auth.signInWithGoogle(redirect.value) } catch (e) { error.value = e instanceof Error ? e.message : t('Google 登录暂未完成，请重试'); busy.value = false } }
async function testLogin() {
  if (testBusy.value || !testPassword.value) return
  testBusy.value = true; error.value = ''
  try { await auth.signInForLocalTest(testPassword.value, testUid.value); testPassword.value = ''; await router.replace(redirect.value) }
  catch (e) { error.value = e instanceof Error ? e.message : t('测试登录暂未完成，请重试') }
  finally { testBusy.value = false }
}
</script>

<template>
  <div class="auth-page">
    <section v-if="step === 'email'" class="auth-card email-step">
      <button type="button" class="back-button" :aria-label="t('返回', 'Back')" :disabled="emailBusy" @click="step = 'choose'"><TravelIcon name="back" :size="18" /></button>
      <EmailAuthPanel @busy="emailBusy = $event" />
    </section>
    <section v-else class="auth-card">
      <div class="auth-hero"><SenseBrand variant="logo" /></div>
      <h1>{{ heading }}</h1>
      <p v-if="isolatedPreview" class="lede">{{ t('本地测试：输入测试密码即可进入，资料仅保存在这台电脑。', 'Local preview: enter the test password. Your data stays on this computer.') }}</p>
      <template v-else>
        <ActionButton class="google-button" variant="ink" :disabled="testBusy" :loading="busy" :settled-status="error ? 'error' : 'idle'" :busy-label="t('正在前往 Google…', 'Opening Google…')" @click="login"><span class="google-mark" aria-hidden="true"><svg viewBox="0 0 48 48" width="18" height="18"><path fill="#4285F4" d="M43.61 24.46c0-1.36-.12-2.66-.35-3.92H24v7.42h11a9.4 9.4 0 0 1-4.08 6.17v5.13h6.6c3.87-3.56 6.09-8.8 6.09-14.8Z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.82 13.46-4.94l-6.6-5.13c-1.83 1.23-4.17 1.98-6.86 1.98-5.3 0-9.8-3.58-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44Z"/><path fill="#FBBC05" d="M12.6 27.5a12 12 0 0 1 0-7V15.2H5.8a20 20 0 0 0 0 17.6l6.8-5.3Z"/><path fill="#EA4335" d="M24 12.09c3 0 5.68 1.03 7.8 3.04l5.85-5.85A19.6 19.6 0 0 0 24 4 20 20 0 0 0 5.8 15.2l6.8 5.3c1.6-4.83 6.1-8.4 11.4-8.4Z"/></svg></span>{{ t('使用 Google 继续', 'Continue with Google') }}</ActionButton>
        <div class="or"><span>{{ t('或', 'or') }}</span></div>
        <button type="button" class="email-button" :disabled="busy || testBusy" @click="step = 'email'"><TravelIcon name="mail" :size="18" />{{ t('使用邮箱继续', 'Continue with email') }}</button>
      </template>
      <form v-if="localTest.enabled" class="test-login" @submit.prevent="testLogin"><strong>{{ t('本地测试账号', 'Local test account') }}</strong><label for="test-account">{{ t('选择测试账号', 'Choose a test account') }}</label><select id="test-account" v-model="testUid" :disabled="testBusy || busy" @change="testPassword = ''"><option v-for="account in localTest.accounts" :key="account.uid" :value="account.uid">{{ account.nickname }} · {{ account.username }}</option></select><label for="test-password">{{ t('测试密码', 'Test password') }}</label><input id="test-password" v-model="testPassword" type="password" autocomplete="current-password" :disabled="testBusy || busy" required /><ActionButton type="submit" variant="primary" :disabled="busy || !testPassword || !testUid" :loading="testBusy" :settled-status="error ? 'error' : 'success'" :busy-label="t('正在进入…', 'Signing in…')">{{ t('使用测试账号进入', 'Enter with test account') }}</ActionButton></form>
      <p v-if="error || route.query.oauthError" class="error" role="alert">{{ t(error) || route.query.oauthError }}</p>
      <p v-if="!isolatedPreview" class="fine-print"><TravelIcon name="lock" :size="13" />{{ t('Google 登录无需另设密码。照片和日记在你分享前仅自己可见。', 'Google needs no extra password. Photos and diaries stay private until you share them.') }}</p>
      <RouterLink class="back-link" to="/welcome"><TravelIcon name="back" :size="14" />{{ t('返回产品介绍', 'Back to the tour') }}</RouterLink>
    </section>
  </div>
</template>

<style scoped>
.auth-page{min-height:100dvh;display:flex;justify-content:center;align-items:flex-start;padding:calc(var(--tt-space-xl) + env(safe-area-inset-top,0px)) var(--tt-space-lg) calc(var(--tt-space-3xl) + env(safe-area-inset-bottom,0px));background:linear-gradient(180deg,var(--tt-primary-soft) 0,var(--tt-bg) 46%)}
.auth-card{width:100%;max-width:400px;display:flex;flex-direction:column}
.auth-hero{display:flex;justify-content:center;padding:var(--tt-space-lg) 0 var(--tt-space-sm)}
.auth-card h1{font-size:24px;line-height:1.3;margin:var(--tt-space-xl) 0 var(--tt-space-lg);color:var(--tt-ink)}
.lede{font-size:14px;line-height:1.5;color:var(--tt-text-secondary);margin:0 0 var(--tt-space-lg)}
.google-button,.email-button{display:flex;gap:var(--tt-space-sm);align-items:center;justify-content:center;width:100%;min-height:52px;border-radius:var(--tt-radius-full);font:600 15px var(--tt-font-sans);cursor:pointer}
.google-button :deep(.action-button__original){display:inline-flex;align-items:center;gap:var(--tt-space-sm)}
.google-mark{display:grid;place-items:center;width:24px;height:24px;border-radius:var(--tt-radius-full);background:var(--tt-surface)}
.email-button{border:1px solid var(--tt-border-strong);background:var(--tt-surface);color:var(--tt-ink)}
.email-button:hover{border-color:var(--tt-ink)}
.google-button:disabled,.email-button:disabled{opacity:.6;cursor:wait}
.or{display:flex;align-items:center;gap:var(--tt-space-md);margin:var(--tt-space-md) 0;font-size:12px;color:var(--tt-text-muted)}
.or:before,.or:after{content:'';height:1px;flex:1;background:var(--tt-border)}
.fine-print{display:flex;gap:var(--tt-space-sm);align-items:flex-start;font-size:12px;line-height:1.5;color:var(--tt-text-muted);margin:var(--tt-space-lg) 0 0}
.fine-print :deep(svg){flex:none;margin-top:2px}
.error{font-size:13px;color:var(--tt-danger);margin:var(--tt-space-md) 0 0}
.back-link{display:flex;align-items:center;justify-content:center;gap:var(--tt-space-xs);margin-top:var(--tt-space-4xl);font-size:13px;color:var(--tt-text-secondary)}
.back-button{display:grid;place-items:center;width:40px;height:40px;border-radius:var(--tt-radius-full);border:1px solid var(--tt-border);background:var(--tt-surface);color:var(--tt-ink);cursor:pointer;margin-bottom:var(--tt-space-xl)}
.email-step{padding-top:var(--tt-space-sm)}
.test-login{width:100%;padding:var(--tt-space-base);margin:var(--tt-space-lg) 0 0;border:1px solid var(--tt-border);border-radius:var(--tt-radius-lg);background:var(--tt-surface-soft);display:grid;gap:var(--tt-space-sm)}
.test-login strong{font-size:14px}
.test-login label{font-size:12px;color:var(--tt-text-secondary)}
.test-login input,.test-login select{width:100%;min-height:42px;border:1px solid var(--tt-border);border-radius:var(--tt-radius-md);padding:var(--tt-space-sm) var(--tt-space-md);font:inherit;background:var(--tt-surface);color:var(--tt-ink)}
@media(min-width:768px){.auth-page{align-items:center}.auth-card{padding:var(--tt-space-2xl);background:var(--tt-surface);border:1px solid var(--tt-border);border-radius:var(--tt-radius-xl);box-shadow:var(--tt-shadow-lg);max-width:460px}}
</style>

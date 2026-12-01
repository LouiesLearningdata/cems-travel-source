<template>
  <div class="auth-view">
    <aside class="auth-story"><div class="auth-story-photo"><img :src="brandAssets + 'swiss.jpg'" :alt="t('瑞士劳特布伦嫩的山谷与小镇')" width="850" height="1000" /><span>{{ t("瑞士 · 给日常换一扇窗") }}</span></div><div class="auth-story-copy"><h2>{{ t("交换的日子，") }}<br />{{ t("一起去远方。") }}</h2><p>{{ t("让一个想去的地方，成为一段和同学共同出发的旅程。") }}</p><RouterLink to="/world-map">{{ t("先看看欧洲地图") }} <TravelIcon name="arrow" :size="17" /></RouterLink></div></aside>

    <div class="auth-card">
      <div class="auth-header">
        <CemsBrand :tagline="false" />
        <h1>{{ mode === 'login' ? t('欢迎回来，继续下一段旅程。') : mode === 'reset' ? t('重新找回你的旅行账号。') : t('给下一次出发，留个位置。') }}</h1>
        <p class="subtitle">{{ t("你的计划、同伴和旅行里的日常，都在这里。") }}</p>
        <p class="guest-tip"> {{ t("不登录也能规划：选择国家或地区，安排每天的旅行") }}<br /> {{ t("登录后可使用群组旅行并同步个人排期") }} </p>
        <button type="button" class="btn-guest" @click="goBrowse">{{ t("免登录，开始规划 →") }}</button>
      </div>

      <div v-if="mode !== 'reset'" class="social-login">
        <button type="button" class="btn-google" :disabled="loading" @click="handleGoogleLogin">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 48 48">
            <path fill="#4285F4" d="M43.61 24.46c0-1.36-.12-2.66-.35-3.92H24v7.42h11a9.4 9.4 0 0 1-4.08 6.17v5.13h6.6c3.87-3.56 6.09-8.8 6.09-14.8Z"/>
            <path fill="#34A853" d="M24 44c5.5 0 10.1-1.82 13.46-4.94l-6.6-5.13c-1.83 1.23-4.17 1.98-6.86 1.98-5.3 0-9.8-3.58-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44Z"/>
            <path fill="#FBBC05" d="M12.6 27.5a12 12 0 0 1 0-7V15.2H5.8a20 20 0 0 0 0 17.6l6.8-5.3Z"/>
            <path fill="#EA4335" d="M24 12.09c3 0 5.68 1.03 7.8 3.04l5.85-5.85A19.6 19.6 0 0 0 24 4 20 20 0 0 0 5.8 15.2l6.8 5.3c1.6-4.83 6.1-8.4 11.4-8.4Z"/>
          </svg>
          {{ googleLoading ? t('正在前往 Google…') : t('使用 Google 账号继续') }}
        </button>
        <p class="social-tip">{{ t("首次使用会创建旅行账号，无需设置新密码") }}</p>
        <p v-if="googleError" class="error" role="alert">{{ googleError }}</p>
        <div class="auth-divider"><span>{{ t("或使用邮箱") }}</span></div>
      </div>

      <!-- 登录表单 -->
      <form v-if="mode === 'login'" class="auth-form" @submit.prevent="handleLogin">
        <div class="field">
          <label for="auth-login-email">{{ t("邮箱") }}</label>
          <input id="auth-login-email"
            v-model.trim="loginForm.email"
            type="email"
            :placeholder="t('请输入邮箱')"
            autocomplete="email"
            :disabled="loading"
            required
          />
        </div>
        <div class="field">
          <label for="auth-login-password">{{ t("密码") }}</label>
          <input id="auth-login-password"
            v-model="loginForm.password"
            type="password"
            :placeholder="t('请输入密码')"
            autocomplete="current-password"
            :disabled="loading"
            required
          />
        </div>
        <p v-if="resetSuccess" class="success">{{ t("密码已重置，请使用新密码登录") }}</p>
        <p v-if="error" class="error">{{ t(error) }}</p>
        <button type="submit" class="btn-primary" :disabled="loading">
          {{ loading ? t('登录中…') : t('登录') }}
        </button>
        <div class="auth-links">
          <a href="#" @click.prevent="switchMode('reset')">{{ t("忘记密码？") }}</a>
        </div>
        <p class="switch-mode"> {{ t("还没有账号？") }}<a href="#" @click.prevent="switchMode('register')">{{ t("立即注册") }}</a>
        </p>
      </form>

      <!-- 找回密码表单 -->
      <form v-else-if="mode === 'reset'" class="auth-form" @submit.prevent="handleResetPassword">
        <p class="reset-tip"> {{ t("输入注册时使用的邮箱，我们会发送验证码；验证通过后即可设置新密码。") }} </p>
        <div class="field">
          <label for="auth-reset-email">{{ t("邮箱") }}</label>
          <input id="auth-reset-email"
            v-model.trim="resetForm.email"
            type="email"
            :placeholder="t('请输入注册邮箱')"
            autocomplete="email"
            :disabled="loading || codeSent"
            required
          />
        </div>
        <div class="field">
          <label for="auth-reset-code">{{ t("验证码") }}</label>
          <div class="code-row">
            <input id="auth-reset-code"
              v-model.trim="resetForm.code"
              type="text"
              :placeholder="t('输入邮箱验证码')"
              maxlength="6"
              :disabled="loading || !codeSent"
              required
            />
            <button
              type="button"
              class="btn-code"
              :disabled="countdown > 0 || loading || !resetForm.email || codeSent"
              @click="handleSendResetCode"
            >
              {{ countdown > 0 ? `${countdown}s` : (codeSent ? t('已发送') : t('发送验证码')) }}
            </button>
          </div>
        </div>
        <div class="field">
          <label for="auth-reset-password">{{ t("新密码") }}</label>
          <input id="auth-reset-password"
            v-model="resetForm.password"
            type="password"
            :placeholder="t('设置新密码（至少 8 位）')"
            autocomplete="new-password"
            :disabled="loading"
            minlength="8"
            required
          />
          <ul class="pwd-rules">
            <li :class="resetRules.lengthOk ? 'pass' : (resetForm.password ? 'fail' : '')">
              <span class="rule-icon" role="img" :aria-label="resetRules.lengthOk ? t('已满足') : t('尚未满足')"><TravelIcon :name="resetRules.lengthOk ? 'check' : 'circle'" :size="13" /></span> {{ t("在 8 ~ 30 位字符数以内") }}<span class="tip">{{ t("（推荐 12 位以上）") }}</span>
            </li>
            <li :class="resetRules.noSlashStart ? 'pass' : (resetForm.password ? 'fail' : '')">
              <span class="rule-icon" role="img" :aria-label="resetRules.noSlashStart ? t('已满足') : t('尚未满足')"><TravelIcon :name="resetRules.noSlashStart ? 'check' : 'circle'" :size="13" /></span> {{ t('不能以 / 开头','Cannot start with /') }} </li>
            <li :class="resetRules.typesOk ? 'pass' : (resetForm.password ? 'fail' : '')">
              <span class="rule-icon" role="img" :aria-label="resetRules.typesOk ? t('已满足') : t('尚未满足')"><TravelIcon :name="resetRules.typesOk ? 'check' : 'circle'" :size="13" /></span> {{ t("至少包含其中三项") }} <ul class="rule-sub">
                <li :class="resetRules.hasLower ? 'sub-pass' : ''">{{ t("小写字母 a ~ z") }}</li>
                <li :class="resetRules.hasUpper ? 'sub-pass' : ''">{{ t("大写字母 A ~ Z") }}</li>
                <li :class="resetRules.hasDigit ? 'sub-pass' : ''">{{ t("数字 0 ~ 9") }}</li>
                <li :class="resetRules.hasSpecial ? 'sub-pass' : ''">()!@#$%^&amp;*|?&lt;&gt;</li>
              </ul>
            </li>
          </ul>
        </div>
        <div class="field">
          <label for="auth-reset-confirmPassword">{{ t("确认新密码") }}</label>
          <input id="auth-reset-confirmPassword"
            v-model="resetForm.confirmPassword"
            type="password"
            :placeholder="t('再次输入新密码')"
            autocomplete="new-password"
            :disabled="loading"
            minlength="8"
            required
          />
        </div>
        <p v-if="error" class="error">{{ t(error) }}</p>
        <p v-else-if="codeSent" class="success"> {{ t("验证码已发送，请查收邮箱（留意垃圾箱）") }} </p>
        <button type="submit" class="btn-primary" :disabled="loading || !codeSent">
          {{ loading ? t('重置中…') : t('重置密码') }}
        </button>
        <p class="switch-mode"> {{ t("想起来了？") }}<a href="#" @click.prevent="switchMode('login')">{{ t("返回登录") }}</a>
        </p>
      </form>

      <!-- 注册表单 -->
      <form v-else class="auth-form" @submit.prevent="handleRegister">
        <div class="field">
          <label for="auth-register-email">{{ t("邮箱") }}</label>
          <input id="auth-register-email"
            v-model.trim="registerForm.email"
            type="email"
            :placeholder="t('请输入邮箱')"
            autocomplete="email"
            :disabled="loading || codeSent"
            required
          />
        </div>
        <div class="field">
          <label for="auth-register-nickname">{{ t("昵称") }}</label>
          <input id="auth-register-nickname"
            v-model.trim="registerForm.nickname"
            type="text"
            :placeholder="t('你的昵称')"
            :disabled="loading || codeSent"
            required
          />
        </div>
        <div class="field">
          <label for="auth-register-password">{{ t("密码") }}</label>
          <input id="auth-register-password"
            v-model="registerForm.password"
            type="password"
            :placeholder="t('设置密码（至少 8 位）')"
            autocomplete="new-password"
            :disabled="loading || codeSent"
            minlength="8"
            required
          />
          <ul class="pwd-rules">
            <li :class="passwordRules.lengthOk ? 'pass' : (registerForm.password ? 'fail' : '')">
              <span class="rule-icon" role="img" :aria-label="passwordRules.lengthOk ? t('已满足') : t('尚未满足')"><TravelIcon :name="passwordRules.lengthOk ? 'check' : 'circle'" :size="13" /></span> {{ t("在 8 ~ 30 位字符数以内") }}<span class="tip">{{ t("（推荐 12 位以上）") }}</span>
            </li>
            <li :class="passwordRules.noSlashStart ? 'pass' : (registerForm.password ? 'fail' : '')">
              <span class="rule-icon" role="img" :aria-label="passwordRules.noSlashStart ? t('已满足') : t('尚未满足')"><TravelIcon :name="passwordRules.noSlashStart ? 'check' : 'circle'" :size="13" /></span> {{ t('不能以 / 开头','Cannot start with /') }} </li>
            <li :class="passwordRules.typesOk ? 'pass' : (registerForm.password ? 'fail' : '')">
              <span class="rule-icon" role="img" :aria-label="passwordRules.typesOk ? t('已满足') : t('尚未满足')"><TravelIcon :name="passwordRules.typesOk ? 'check' : 'circle'" :size="13" /></span> {{ t("至少包含其中三项") }} <ul class="rule-sub">
                <li :class="passwordRules.hasLower ? 'sub-pass' : ''">{{ t("小写字母 a ~ z") }}</li>
                <li :class="passwordRules.hasUpper ? 'sub-pass' : ''">{{ t("大写字母 A ~ Z") }}</li>
                <li :class="passwordRules.hasDigit ? 'sub-pass' : ''">{{ t("数字 0 ~ 9") }}</li>
                <li :class="passwordRules.hasSpecial ? 'sub-pass' : ''">()!@#$%^&amp;*|?&lt;&gt;</li>
              </ul>
            </li>
          </ul>
        </div>
        <div class="field">
          <label for="auth-register-confirmPassword">{{ t("确认密码") }}</label>
          <input id="auth-register-confirmPassword"
            v-model="registerForm.confirmPassword"
            type="password"
            :placeholder="t('再次输入密码')"
            autocomplete="new-password"
            :disabled="loading || codeSent"
            minlength="8"
            required
          />
        </div>
        <div class="field">
          <label for="auth-register-code">{{ t("验证码") }}</label>
          <div class="code-row">
            <input id="auth-register-code"
              v-model.trim="registerForm.code"
              type="text"
              :placeholder="t('输入邮箱验证码')"
              maxlength="6"
              :disabled="loading || !codeSent"
              required
            />
            <button
              type="button"
              class="btn-code"
              :disabled="countdown > 0 || loading || !registerForm.email || codeSent || !passwordValid || !registerForm.confirmPassword || registerForm.password !== registerForm.confirmPassword"
              @click="handleSendCode"
            >
              {{ countdown > 0 ? `${countdown}s` : (codeSent ? t('已发送') : t('发送验证码')) }}
            </button>
          </div>
        </div>
        <p v-if="error" class="error">{{ t(error) }}</p>
        <p v-if="codeSent && !error" class="success">{{ t("验证码已发送，请查收邮箱") }}</p>
        <button type="submit" class="btn-primary" :disabled="loading || !codeSent">
          {{ loading ? t('注册中…') : t('注册') }}
        </button>
        <p class="switch-mode"> {{ t("已有账号？") }}<a href="#" @click.prevent="switchMode('login')">{{ t("返回登录") }}</a>
        </p>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import CemsBrand from '@/components/common/CemsBrand.vue'
import TravelIcon from '@/components/common/TravelIcon.vue'
const brandAssets = import.meta.env.BASE_URL + 'brand/'

import { reactive, ref, computed, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { clearGoogleLogin, googleLoginError, safeLoginRedirect } from '@/utils/googleOAuth'

const authStore = useAuthStore()
const router = useRouter()
const route = useRoute()

/** 登录后要回到的页面（由守卫或登录守卫写入 redirect 参数） */
function redirectTarget(): string {
  return safeLoginRedirect(route.query.redirect)
}

/** 游客浏览：不登录直接进入可公开访问的首页 */
function goBrowse() {
  router.push('/world-map')
}

type Mode = 'login' | 'register' | 'reset'
const mode = ref<Mode>('login')
const loading = ref(false)
const error = ref('')
const googleLoading = ref(false)
const googleError = ref(typeof route.query.oauthError === 'string' ? route.query.oauthError : '')
onMounted(() => {
  if (route.query.oauthError) {
    const { oauthError, ...query } = route.query
    // Keep the message in the component; remove it from the address bar without
    // triggering the already-signed-in redirect guard after a failed attempt.
    const url = router.resolve({ path: '/auth', query }).href
    window.history.replaceState(window.history.state, '', url)
  }
})

function restoreGoogleButton() {
  if (googleLoading.value) {
    googleLoading.value = false
    loading.value = false
    clearGoogleLogin()
  }
}
onMounted(() => window.addEventListener('pageshow', restoreGoogleButton))

async function handleGoogleLogin() {
  if (loading.value) return
  loading.value = true
  googleLoading.value = true
  googleError.value = ''
  error.value = ''
  try {
    await authStore.signInWithGoogle(redirectTarget())
  } catch (e) {
    googleError.value = googleLoginError(e)
    restoreGoogleButton()
  }
}
// 找回密码成功后回到登录页的提示
const resetSuccess = ref(false)

const codeSent = ref(false)
const countdown = ref(0)
let timer: ReturnType<typeof setInterval> | null = null

const loginForm = reactive({
  email: '',
  password: '',
})

const resetForm = reactive({
  email: '',
  code: '',
  password: '',
  confirmPassword: '',
})

const registerForm = reactive({
  email: '',
  nickname: '',
  code: '',
  password: '',
  confirmPassword: '',
})

// 注册与找回密码共用同一套密码强度规则
function makePasswordRules(pwd: string) {
  const lengthOk = pwd.length >= 8 && pwd.length <= 30
  const lengthRecommended = pwd.length >= 12
  const noSlashStart = !pwd.startsWith('/')
  const hasLower = /[a-z]/.test(pwd)
  const hasUpper = /[A-Z]/.test(pwd)
  const hasDigit = /[0-9]/.test(pwd)
  const hasSpecial = /[!@#$%^&*()|?<>]/.test(pwd)
  const typeCount = [hasLower, hasUpper, hasDigit, hasSpecial].filter(Boolean).length
  const typesOk = typeCount >= 3

  return {
    lengthOk,
    lengthRecommended,
    noSlashStart,
    hasLower,
    hasUpper,
    hasDigit,
    hasSpecial,
    typesOk,
    typeCount,
  }
}

const passwordRules = computed(() => makePasswordRules(registerForm.password))
const resetRules = computed(() => makePasswordRules(resetForm.password))

const passwordValid = computed(
  () =>
    passwordRules.value.lengthOk &&
    passwordRules.value.noSlashStart &&
    passwordRules.value.typesOk,
)

const resetPasswordValid = computed(
  () =>
    resetRules.value.lengthOk &&
    resetRules.value.noSlashStart &&
    resetRules.value.typesOk,
)

// 把底层网络错误翻译成用户能看懂的提示
function friendlyError(e: any, fallback: string): string {
  const msg = String(e?.message || e || '')
  // 浏览器把 CORS 拒绝（403，域名未加入 CloudBase 安全域名）也报成 "Failed to fetch"，
  // 仅靠文案分不清是断网还是配置问题，这里把原始错误打到控制台便于定位。
  console.error(t('[auth] 请求失败'), { origin: window.location.origin, raw: msg, error: e })
  if (/超时|timeout/i.test(msg)) {
    return t('连接超时：服务暂时不可用，请稍后重试')
  }
  if (/failed to fetch|networkerror|load failed|network/i.test(msg)) {
    return (locale.value==='zh-CN'?`无法连接到服务（当前域名 ${window.location.origin}）。若使用自定义域名，请确认已加入 CloudBase 安全域名`:`Unable to connect from ${window.location.origin}. Check that a custom domain is listed in CloudBase's allowed domains.`)
  }
  return msg || fallback
}

function switchMode(m: Mode) {
  mode.value = m
  error.value = ''
  if (m !== 'login') resetSuccess.value = false
  codeSent.value = false
  countdown.value = 0
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}

function startCountdown(seconds: number) {
  countdown.value = seconds
  timer = setInterval(() => {
    countdown.value--
    if (countdown.value <= 0) {
      if (timer) {
        clearInterval(timer)
        timer = null
      }
    }
  }, 1000)
}

onUnmounted(() => {
  if (timer) clearInterval(timer)
  window.removeEventListener('pageshow', restoreGoogleButton)
})

async function handleLogin() {
  error.value = ''
  loading.value = true
  try {
    await authStore.signIn(loginForm.email, loginForm.password)
    router.push(redirectTarget())
  } catch (e: any) {
    error.value = friendlyError(e, t('登录失败，请检查邮箱和密码'))
  } finally {
    loading.value = false
  }
}

async function handleSendCode() {
  error.value = ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(registerForm.email)) {
    error.value = t('请输入有效的邮箱地址')
    return
  }
  if (!registerForm.nickname.trim()) {
    error.value = t('请先填写昵称')
    return
  }
  if (!passwordValid.value) {
    error.value = t('密码不符合强度要求，请参考下方规则')
    return
  }
  if (registerForm.password !== registerForm.confirmPassword) {
    error.value = t('两次输入的密码不一致')
    return
  }
  loading.value = true
  try {
    await authStore.sendSignUpCode(registerForm.email, registerForm.nickname, registerForm.password)
    codeSent.value = true
    startCountdown(60)
  } catch (e: any) {
    error.value = friendlyError(e, t('验证码发送失败，请稍后重试'))
  } finally {
    loading.value = false
  }
}

async function handleRegister() {
  error.value = ''
  if (!codeSent.value) {
    error.value = t('请先发送邮箱验证码')
    return
  }
  if (!registerForm.code) {
    error.value = t('请输入验证码')
    return
  }
  loading.value = true
  try {
    await authStore.confirmSignUp(registerForm.code)
    router.push(redirectTarget())
  } catch (e: any) {
    error.value = friendlyError(e, t('注册失败，请稍后重试'))
  } finally {
    loading.value = false
  }
}

async function handleSendResetCode() {
  error.value = ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resetForm.email)) {
    error.value = t('请输入有效的邮箱地址')
    return
  }
  loading.value = true
  try {
    await authStore.sendResetCode(resetForm.email)
    codeSent.value = true
    startCountdown(60)
  } catch (e: any) {
    error.value = friendlyError(e, t('验证码发送失败，请确认邮箱是否正确'))
  } finally {
    loading.value = false
  }
}

async function handleResetPassword() {
  error.value = ''
  if (!codeSent.value) {
    error.value = t('请先发送邮箱验证码')
    return
  }
  if (!resetForm.code) {
    error.value = t('请输入验证码')
    return
  }
  if (!resetPasswordValid.value) {
    error.value = t('新密码不符合强度要求，请参考下方规则')
    return
  }
  if (resetForm.password !== resetForm.confirmPassword) {
    error.value = t('两次输入的新密码不一致')
    return
  }
  loading.value = true
  try {
    await authStore.confirmResetPassword(resetForm.code, resetForm.password)
    // 重置密码不会建立会话，需回到登录页用新密码登录
    loginForm.email = resetForm.email
    loginForm.password = ''
    resetForm.code = ''
    resetForm.password = ''
    resetForm.confirmPassword = ''
    switchMode('login')
    resetSuccess.value = true
  } catch (e: any) {
    error.value = friendlyError(e, t('重置失败，请稍后重试'))
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.btn-google {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-height: 46px;
  padding: 10px 16px;
  border: 1px solid #747775;
  border-radius: 6px;
  background: #fff;
  color: #1f1f1f;
  font: 500 14px var(--tt-font-sans);
  cursor: pointer;
}
.btn-google:hover:not(:disabled) { background: #f8faff; box-shadow: 0 1px 3px #0002; }
.btn-google:focus-visible { outline: 3px solid #4285f4; outline-offset: 3px; }
.btn-google:disabled { cursor: wait; opacity: .6; }
.social-tip { margin: 10px 0 16px; text-align: center; color: var(--tt-text-muted); font-size: 12px; }
.auth-divider { display: flex; align-items: center; gap: 14px; margin: 20px 0; color: var(--tt-text-muted); font-size: 12px; }
.auth-divider::before, .auth-divider::after { content: ''; height: 1px; flex: 1; background: var(--tt-border); }

.auth-view {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--tt-bg);
  padding: 1rem;
  position: relative;
  overflow: hidden;
}

/* ---- 装饰背景 ---- */
.auth-bg-decor {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
}

.blob {
  position: absolute;
  border-radius: 50%;
  filter: blur(80px);
  opacity: 0.15;
}

.blob-1 {
  width: 400px;
  height: 400px;
  background: var(--tt-primary);
  top: -100px;
  right: -80px;
}

.blob-2 {
  width: 300px;
  height: 300px;
  background: #FFB400;
  bottom: -60px;
  left: -60px;
  opacity: 0.1;
}

.blob-3 {
  width: 250px;
  height: 250px;
  background: var(--tt-primary);
  top: 40%;
  left: 50%;
  transform: translateX(-50%);
  opacity: 0.06;
}

:root[data-theme="dark"] .blob {
  opacity: 0.08;
}
:root[data-theme="dark"] .blob-2 {
  opacity: 0.05;
}

/* ---- 卡片 ---- */
.auth-card {
  position: relative;
  z-index: 1;
  background: var(--tt-surface);
  border: 1px solid var(--tt-border-light);
  border-radius: var(--tt-radius-xl);
  padding: 2.5rem 2rem;
  width: 100%;
  max-width: 420px;
  box-shadow: var(--tt-shadow-xl);
}

.auth-header {
  text-align: center;
  margin-bottom: 2rem;
}

.logo-circle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 64px;
  border-radius: var(--tt-radius-lg);
  background: var(--tt-primary-soft);
  color: var(--tt-primary);
  margin-bottom: 1rem;
}

.logo-circle svg {
  width: 32px;
  height: 32px;
}

.auth-header h1 {
  font-size: 1.75rem;
  font-weight: 800;
  letter-spacing: -0.03em;
  color: var(--tt-ink);
  margin: 0 0 0.25rem;
}

.subtitle {
  color: var(--tt-text-secondary);
  font-size: 0.9375rem;
  margin: 0;
  font-weight: 500;
}

/* 游客提示 + 免登录浏览入口 */
.guest-tip {
  margin: 0.75rem 0 0;
  font-size: 0.75rem;
  line-height: 1.7;
  color: var(--tt-text-muted);
}

.btn-guest {
  margin-top: 0.875rem;
  padding: 0.5rem 1.125rem;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-full);
  background: var(--tt-surface-soft);
  color: var(--tt-text-secondary);
  font-size: 0.8125rem;
  font-weight: 600;
  font-family: var(--tt-font-sans);
  cursor: pointer;
  transition: all var(--tt-transition-fast);
}

.btn-guest:hover {
  background: var(--tt-primary-soft);
  border-color: var(--tt-primary-border);
  color: var(--tt-primary);
}

/* ---- 表单 ---- */
.auth-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.field label {
  font-size: 0.8125rem;
  font-weight: 700;
  color: var(--tt-ink-soft);
  letter-spacing: 0.01em;
}

.field input {
  padding: 0.75rem 0.875rem;
  border: 1.5px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
  font-size: 0.9375rem;
  font-family: var(--tt-font-sans);
  color: var(--tt-ink);
  background: var(--tt-surface);
  transition: border-color var(--tt-transition-fast), box-shadow var(--tt-transition-fast);
  outline: none;
}

.field input::placeholder {
  color: var(--tt-text-muted);
}

.field input:focus {
  border-color: var(--tt-primary);
  box-shadow: 0 0 0 3px var(--tt-primary-soft);
}

.field input:disabled {
  background: var(--tt-surface-soft);
  cursor: not-allowed;
  opacity: 0.6;
}

.code-row {
  display: flex;
  gap: 0.5rem;
}

.code-row input {
  flex: 1;
}

.btn-code {
  padding: 0.75rem 0.875rem;
  border: 1.5px solid var(--tt-primary);
  border-radius: var(--tt-radius-sm);
  background: var(--tt-surface);
  color: var(--tt-primary);
  font-size: 0.8125rem;
  font-weight: 700;
  font-family: var(--tt-font-sans);
  cursor: pointer;
  white-space: nowrap;
  transition: all var(--tt-transition-fast);
}

.btn-code:hover:not(:disabled) {
  background: var(--tt-primary-soft);
}

.btn-code:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.error {
  color: var(--tt-danger);
  font-size: 0.8125rem;
  margin: 0;
  padding: 0.625rem 0.875rem;
  background: var(--tt-danger-bg);
  border-radius: var(--tt-radius-sm);
  border: 1px solid var(--tt-danger);
  font-weight: 500;
}

.success {
  color: var(--tt-success);
  font-size: 0.8125rem;
  margin: 0;
  padding: 0.625rem 0.875rem;
  background: var(--tt-success-bg);
  border-radius: var(--tt-radius-sm);
  border: 1px solid var(--tt-success);
  font-weight: 500;
}

.btn-primary {
  padding: 0.875rem;
  background: var(--tt-primary);
  color: #fff;
  border: none;
  border-radius: var(--tt-radius-sm);
  font-size: 1rem;
  font-weight: 700;
  font-family: var(--tt-font-sans);
  cursor: pointer;
  transition: background var(--tt-transition-fast), transform 0.1s;
  margin-top: 0.5rem;
}

.btn-primary:hover:not(:disabled) {
  background: var(--tt-primary-hover);
}

.btn-primary:active:not(:disabled) {
  transform: scale(0.98);
}

.btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* 登录表单下方的「忘记密码」入口 */
.auth-links {
  display: flex;
  justify-content: flex-end;
  margin-top: 0.625rem;
}

.auth-links a {
  color: var(--tt-text-secondary);
  font-size: 0.8125rem;
  text-decoration: none;
}

.auth-links a:hover {
  color: var(--tt-primary);
  text-decoration: underline;
}

/* 找回密码表单顶部的说明 */
.reset-tip {
  margin: 0 0 0.25rem;
  font-size: 0.8125rem;
  line-height: 1.6;
  color: var(--tt-text-secondary);
}

.switch-mode {
  text-align: center;
  font-size: 0.8125rem;
  color: var(--tt-text-secondary);
  margin: 0.5rem 0 0;
}

.switch-mode a {
  color: var(--tt-primary);
  text-decoration: none;
  font-weight: 700;
}

.switch-mode a:hover {
  text-decoration: underline;
}

/* ---- 密码规则 ---- */
.pwd-rules {
  list-style: none;
  padding: 0.625rem 0.875rem;
  margin: 0.25rem 0 0;
  font-size: 0.75rem;
  color: var(--tt-text-secondary);
  background: var(--tt-surface-soft);
  border: 1px solid var(--tt-border-light);
  border-radius: var(--tt-radius-sm);
  line-height: 1.6;
}

.pwd-rules li {
  display: flex;
  align-items: flex-start;
  gap: 0.4rem;
  flex-wrap: wrap;
}

.pwd-rules li.fail {
  color: var(--tt-danger);
}

.pwd-rules li.pass {
  color: var(--tt-success);
}

.rule-icon {
  display: inline-block;
  width: 1em;
  flex-shrink: 0;
}

.pwd-rules .tip {
  color: var(--tt-text-muted);
}

.rule-sub {
  list-style: disc;
  padding-left: 1.25rem;
  margin: 0.15rem 0 0;
  flex-basis: 100%;
  color: var(--tt-text-muted);
}

.rule-sub li.sub-pass {
  color: var(--tt-success);
}

/* ============================================================
   移动端适配
   ============================================================ */
@media (max-width: 768px) {
  .auth-view {
    padding: 16px;
    align-items: flex-start;
    padding-top: 40px;
  }

  .auth-card {
    border-radius: var(--tt-radius-lg);
    padding: 24px 20px;
    max-width: 100%;
  }

  .auth-header {
    margin-bottom: 1.5rem;
  }

  .logo-circle {
    width: 56px;
    height: 56px;
  }

  .logo-circle svg {
    width: 28px;
    height: 28px;
  }

  .auth-header h1 {
    font-size: 1.5rem;
  }

  .subtitle {
    font-size: 0.85rem;
  }

  .auth-form {
    gap: 0.875rem;
  }

  .field label {
    font-size: 0.8rem;
  }

  .field input {
    padding: 0.7rem 0.8rem;
    font-size: 16px;
    border-radius: var(--tt-radius-sm);
  }

  .code-row {
    gap: 0.4rem;
  }

  .btn-code {
    padding: 0.7rem 0.8rem;
    font-size: 0.75rem;
  }

  .btn-primary {
    padding: 0.8rem;
    font-size: 0.95rem;
  }

  .pwd-rules {
    font-size: 0.7rem;
    padding: 0.5rem 0.7rem;
  }

  .rule-sub {
    padding-left: 1rem;
  }
}

/* Dispatch sign-in surface. Authentication handlers and provider flow stay intact. */
.auth-view{min-height:0;display:grid;grid-template-columns:minmax(0,1fr) minmax(350px,470px);gap:80px;align-items:start;max-width:1180px;margin:0 auto;padding:12px 0 30px;overflow:visible}
.auth-story{position:sticky;top:24px;background:var(--tt-story);border-radius:3px;overflow:hidden}
.auth-story-photo{height:390px;position:relative}.auth-story-photo>img{width:100%;height:100%;object-fit:cover;display:block}.auth-story-photo>span{position:absolute;bottom:18px;left:22px;font-size:10px;color:#FFF;background:rgb(16 31 58 / .72);padding:7px 10px;border-radius:4px}
.auth-story-copy{padding:32px 36px;color:#FFF}.auth-story-copy h2{font-size:31px;line-height:1.6;color:#FFF;font-weight:700;letter-spacing:-.03em}.auth-story-copy p{font-size:12px;line-height:1.9;color:#D9E1EE;margin:16px 0 22px}.auth-story-copy a{display:inline-flex;align-items:center;gap:15px;color:#E4B964;font-size:12px;font-weight:600}
.auth-card{max-width:none;padding:18px 0;background:transparent;border:0;border-radius:0;box-shadow:none;animation:none}
.auth-header{text-align:left;margin-bottom:25px}.auth-header>.cems-brand{margin-bottom:26px}.auth-header h1{font-size:25px;font-weight:700;line-height:1.6;letter-spacing:-.025em;margin:0 0 10px}.subtitle{font-size:12px;line-height:1.9}.guest-tip{font-size:10px;color:var(--tt-text-secondary);margin-top:17px;line-height:1.9}.btn-guest{margin-top:12px;border:0;border-radius:0;padding:3px 0;min-height:34px;text-align:left;background:none;color:var(--tt-ink);text-decoration:underline;text-decoration-color:var(--tt-accent);text-underline-offset:5px;font-size:11px}
.auth-divider{margin:20px 0;color:var(--tt-text-secondary);font-size:11px}.social-tip{font-size:10px;color:var(--tt-text-secondary)}.btn-google{background:var(--tt-surface);color:var(--tt-ink);border-color:var(--tt-border-strong);border-radius:7px;font-size:13px}.btn-google:hover:not(:disabled){background:var(--tt-surface-hover);box-shadow:none}.field label{font-size:12px;font-weight:600}.field input{font-size:13px;min-height:46px;border-width:1px;border-radius:7px}.btn-primary{border-radius:7px;font-size:13px;min-height:46px;color:var(--tt-on-primary)}.switch-mode,.auth-links,.reset-tip{font-size:12px}.switch-mode a,.auth-links a{font-weight:600}.btn-code{font-size:11px;border-width:1px}.pwd-rules{font-size:11px}
@media(max-width:1100px){.auth-view{gap:40px;grid-template-columns:minmax(0,1fr) minmax(330px,420px)}.auth-story-photo{height:360px}.auth-story-copy{padding:28px}.auth-story-copy h2{font-size:28px}}
@media(max-width:760px){.auth-view{display:block;padding:0;max-width:470px}.auth-story{display:none}.auth-card{padding:0 0 25px}.auth-header>.cems-brand{display:none}.auth-header h1{font-size:25px;line-height:1.65}.auth-header{margin-bottom:22px}.subtitle{font-size:12px}.guest-tip{font-size:11px}.btn-guest{font-size:12px}.field input{font-size:14px;min-height:48px}.btn-google{min-height:48px}.social-tip{font-size:10px}.switch-mode,.auth-links{font-size:12px}}
.rule-icon{display:inline-flex;align-items:center;justify-content:center;vertical-align:-2px}
</style>

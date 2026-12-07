<script setup lang="ts">
/** Email sign-in. Password only for sign-in; an email code is sent only to create an account or reset a password. */
import {computed,onBeforeUnmount,ref,watch} from 'vue'
import {useRoute,useRouter} from 'vue-router'
import {useAuthStore} from '@/stores/auth'
import {t} from '@/i18n'
import ActionButton from '@/components/common/ActionButton.vue'
import {safeLoginRedirect} from '@/utils/googleOAuth'
import {emailPasswordValid} from '@/utils/emailVerification'
const props=withDefaults(defineProps<{disabled?:boolean;redirectTo?:string}>(),{disabled:false})
const emit=defineEmits<{busy:[value:boolean]}>(),auth=useAuthStore(),route=useRoute(),router=useRouter()
type Mode='login'|'register'|'reset'
const mode=ref<Mode>('login'),email=ref(''),password=ref(''),confirmPassword=ref(''),nickname=ref(''),code=ref(''),codeSent=ref(false),countdown=ref(0),busy=ref(false),error=ref(''),notice=ref(''),showPassword=ref(false)
let timer:ReturnType<typeof setInterval>|undefined,active=true
const locked=computed(()=>busy.value||props.disabled)
const passwordFields=computed(()=>mode.value!=='reset'||codeSent.value)
const confirmField=computed(()=>mode.value==='register'||mode.value==='reset'&&codeSent.value)
const passwordType=computed(()=>showPassword.value?'text':'password')
const actionLabel=computed(()=>mode.value==='login'?t('登录','Sign in'):!codeSent.value?t('发送验证码','Send code'):mode.value==='register'?t('验证并创建账号','Verify and create account'):t('设置新密码','Set new password'))
function resetFlow(){auth.cancelEmailVerification();codeSent.value=false;code.value='';error.value='';notice.value='';countdown.value=0;clearInterval(timer)}
function switchMode(next:Mode){if(locked.value)return;resetFlow();mode.value=next;password.value='';confirmPassword.value=''}
function changeEmail(){if(locked.value)return;resetFlow()}
function startCountdown(){clearInterval(timer);countdown.value=60;timer=setInterval(()=>{countdown.value--;if(countdown.value<=0)clearInterval(timer)},1000)}
function validEmail(){if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim()))throw Error('EMAIL_INVALID')}
function validPassword(){if(!emailPasswordValid(password.value))throw Error('EMAIL_PASSWORD_WEAK');if(password.value!==confirmPassword.value)throw Error('EMAIL_PASSWORD_MISMATCH')}
function message(cause:unknown){const raw=cause instanceof Error?cause.message:String((cause as{message?:string})?.message||'');if(raw==='EMAIL_NICKNAME_REQUIRED')return t('请填写昵称。','Enter a display name.');if(raw==='EMAIL_INVALID')return t('请输入有效的邮箱。','Enter a valid email address.');if(raw==='EMAIL_PASSWORD_WEAK')return t('密码需为8–30位，不能以 / 开头，并包含大小写字母、数字、符号中的至少三类。','Use 8–30 characters, do not start with /, and include at least three of lowercase letters, uppercase letters, numbers and symbols.');if(raw==='EMAIL_PASSWORD_MISMATCH')return t('两次密码输入不一致。','The passwords do not match.');if(/rate|limit|频繁/i.test(raw))return t('操作较频繁，请稍后再试。','Too many attempts. Please try again later.');if(/timeout|network|fetch|超时/i.test(raw))return t('连接暂未完成，请检查网络后重试。','Connection failed. Check your network and try again.');if(mode.value==='login')return t('邮箱或密码不正确。','That email and password don’t match.');return t('验证码不正确或已过期，可重新发送。','That code is wrong or has expired. Send a new one.')}
async function run(task:()=>Promise<void>){if(locked.value)return;busy.value=true;emit('busy',true);error.value='';notice.value='';try{await task()}catch(cause){if(active)error.value=message(cause)}finally{busy.value=false;if(active)emit('busy',false)}}
async function sendCode(){validEmail()
 if(mode.value==='register'){validPassword();if(!nickname.value.trim())throw Error('EMAIL_NICKNAME_REQUIRED');await auth.sendSignUpCode(email.value.trim(),nickname.value.trim(),password.value)}
 else await auth.sendResetCode(email.value.trim())
 if(!active)return;codeSent.value=true;startCountdown();notice.value=t('验证码已发往 '+email.value.trim()+'。','We sent a code to '+email.value.trim()+'.')}
function resend(){if(countdown.value||locked.value)return;void run(sendCode)}
async function finish(){password.value='';confirmPassword.value='';code.value='';await router.replace(safeLoginRedirect(props.redirectTo||route.query.redirect||'/home'))}
function submit(){void run(async()=>{validEmail()
 if(mode.value==='login'){await auth.signIn(email.value.trim(),password.value);if(active)await finish();return}
 if(!codeSent.value){await sendCode();return}
 if(!/^\d{6}$/.test(code.value.trim()))throw Error('EMAIL_CODE_REQUIRED')
 if(mode.value==='reset'){validPassword();await auth.confirmResetPassword(code.value,password.value);if(active){resetFlow();mode.value='login';password.value='';confirmPassword.value='';notice.value=t('密码已更新，请用新密码登录。','Password updated. Sign in with your new password.')}return}
 await auth.confirmSignUp(code.value);if(active)await finish()
 })}
watch(()=>route.query.oauthError,()=>{error.value=''})
onBeforeUnmount(()=>{active=false;clearInterval(timer);auth.cancelEmailVerification();emit('busy',false)})
</script>

<template>
  <div class="email-auth-panel">
    <h1 class="email-title">{{ mode==='login'?t('用邮箱登录','Sign in with email'):mode==='register'?t('创建账号','Create your account'):t('重设密码','Reset your password') }}</h1>
    <p class="email-lede">{{ mode==='login'?t('适用于用邮箱创建的账号。用 Google 注册的？返回并选择「使用 Google 继续」。','For accounts created with email. Signed up with Google? Go back and use Continue with Google.'):mode==='register'?t('任何个人邮箱都可以。我们只发一次 6 位验证码确认邮箱属于你。','Any personal email works. We send a 6-digit code once to check it is yours.'):t('我们会向你的邮箱发送 6 位验证码，用来设置新密码。','We email you a 6-digit code to set a new password.') }}</p>
    <form @submit.prevent="submit">
      <fieldset :disabled="locked">
        <div class="email-field"><label for="personal-email">{{ t('邮箱','Email') }}</label>
          <span class="input-wrap"><input id="personal-email" v-model="email" type="email" autocomplete="email" maxlength="254" :readonly="codeSent" required /><button v-if="codeSent" type="button" class="link inline-edit" :disabled="locked" @click="changeEmail">{{ t('修改','Edit') }}</button></span>
        </div>
        <label v-if="mode==='register'" class="email-field" for="email-nickname">{{ t('昵称','Display name') }}
          <input id="email-nickname" v-model="nickname" autocomplete="nickname" maxlength="60" :readonly="codeSent" required />
        </label>
        <div v-if="passwordFields" class="email-field">
          <span class="field-head"><label for="email-password">{{ mode==='reset'?t('新密码','New password'):t('密码','Password') }}</label><button type="button" class="link" :aria-pressed="showPassword" @click="showPassword=!showPassword">{{ showPassword?t('隐藏','Hide'):t('显示','Show') }}</button></span>
          <input id="email-password" v-model="password" :type="passwordType" :autocomplete="mode==='login'?'current-password':'new-password'" :readonly="mode==='register'&&codeSent" :minlength="mode==='login'?undefined:8" :maxlength="mode==='login'?undefined:30" required />
        </div>
        <template v-if="confirmField">
          <label class="email-field" for="email-confirm-password">{{ t('确认密码','Confirm password') }}
            <input id="email-confirm-password" v-model="confirmPassword" :type="passwordType" autocomplete="new-password" :readonly="mode==='register'&&codeSent" minlength="8" maxlength="30" required />
          </label>
          <p class="email-note">{{ t('8–30 位，含大小写字母、数字、符号中的三类。','8–30 characters with three of: lowercase, uppercase, numbers, symbols.') }}</p>
        </template>
        <label v-if="codeSent" class="email-field" for="email-verification-code">{{ t('邮箱验证码','Email verification code') }}
          <input id="email-verification-code" v-model="code" class="code-input" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" minlength="6" maxlength="6" required />
        </label>
        <button v-if="mode==='login'" type="button" class="link forgot" @click="switchMode('reset')">{{ t('忘记密码？','Forgot password?') }}</button>
        <p v-if="error" class="email-error" role="alert">{{ error }}</p>
        <p v-if="notice" class="email-notice" role="status">{{ notice }}</p>
        <ActionButton type="submit" variant="primary" class="email-submit" :disabled="props.disabled" :loading="busy" :settled-status="error?'error':'idle'" :busy-label="t('正在处理…','Working…')">{{ actionLabel }}</ActionButton>
        <div v-if="codeSent" class="email-code-actions">
          <button type="button" class="link" :disabled="locked||countdown>0" @click="resend">{{ countdown>0?(t('重新发送','Resend')+' · '+countdown+'s'):t('重新发送验证码','Resend code') }}</button>
        </div>
        <p class="email-switch">
          <template v-if="mode==='login'">{{ t('还没有账号？','New here?') }} <button type="button" class="link" @click="switchMode('register')">{{ t('创建账号','Create an account') }}</button></template>
          <template v-else>{{ mode==='register'?t('已有账号？','Already have an account?'):'' }} <button type="button" class="link" @click="switchMode('login')">{{ mode==='register'?t('登录','Sign in'):t('返回登录','Back to sign in') }}</button></template>
        </p>
      </fieldset>
    </form>
  </div>
</template>

<style scoped>
.email-auth-panel{width:100%}
.email-title{font-size:26px;line-height:1.25;margin:0;color:var(--tt-ink)}
.email-lede{font-size:14px;line-height:1.5;color:var(--tt-text-secondary);margin:var(--tt-space-sm) 0 var(--tt-space-xs)}
.input-wrap{position:relative;display:block}
.inline-edit{position:absolute;right:var(--tt-space-md);top:50%;transform:translateY(-50%);margin-top:calc(var(--tt-space-xs) / 2)}
.email-auth-panel fieldset{margin:0;padding:0;border:0;min-width:0}
.email-field{display:block;font-size:14px;font-weight:600;color:var(--tt-ink);margin:var(--tt-space-md) 0 0}
.field-head{display:flex;justify-content:space-between;align-items:center}
.email-field input{display:block;width:100%;height:48px;margin-top:var(--tt-space-xs);padding:0 var(--tt-space-md);background:var(--tt-surface);color:var(--tt-ink);border:1px solid var(--tt-border-strong);border-radius:var(--tt-radius-md);font:400 16px var(--tt-font-sans);min-width:0}
.email-field input:focus{outline:2px solid var(--tt-primary);outline-offset:1px;border-color:var(--tt-primary)}
.email-field input[readonly]{background:var(--tt-surface-soft);color:var(--tt-text-secondary)}
.code-input{letter-spacing:.4em;font-variant-numeric:tabular-nums}
.email-note{font-size:12px;color:var(--tt-text-muted);line-height:1.6;margin:var(--tt-space-xs) 0 0}
.link{background:none;border:0;padding:var(--tt-space-xs) 0;font:600 14px var(--tt-font-sans);color:var(--tt-primary);cursor:pointer}
.link:disabled{color:var(--tt-text-muted);cursor:default}
.forgot{display:block;margin:var(--tt-space-xs) 0 0 auto}
.email-submit{width:100%;margin-top:var(--tt-space-lg);min-height:52px}
.email-error,.email-notice{font-size:14px;line-height:1.6;margin:var(--tt-space-md) 0 0}
.email-error{color:var(--tt-danger)}
.email-notice{color:var(--tt-text-secondary)}
.email-code-actions{display:flex;justify-content:flex-end;gap:var(--tt-space-md);margin-top:var(--tt-space-sm)}
.email-switch{text-align:center;font-size:14px;color:var(--tt-text-secondary);margin:var(--tt-space-lg) 0 0}
</style>

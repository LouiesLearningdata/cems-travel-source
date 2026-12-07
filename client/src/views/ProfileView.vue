<template>
  <div class="profile-view">
    <header class="profile-heading"><h1>{{ t('个人中心', 'My profile') }}</h1></header>
    <section class="profile-card">
      <div class="avatar" aria-hidden="true">{{ avatarText }}</div>
      <div class="profile-identity">
        <h2 class="profile-name">{{ authStore.nickname || t('未设置昵称', 'No display name set') }}</h2>
        <p v-if="authStore.email" class="profile-email">{{ authStore.email }}</p>
        <p v-else class="profile-email muted">{{ t('未绑定邮箱', 'No email linked') }}</p>
      </div>
      <button type="button" class="btn small profile-account-link" @click="openAccount">
        <TravelIcon name="user" :size="17" />{{ t('账号设置', 'Account settings') }}
      </button>
    </section>

    <PassWallet />
    <ProfileExchange />

    <section ref="accountSection" class="profile-settings" aria-labelledby="profile-settings-title">
      <h2 id="profile-settings-title">{{ t('账号与授权', 'Account & access') }}</h2>
      <div class="profile-setting-grid">
        <button v-for="item in settingItems" :key="item.id" type="button" :aria-expanded="accountPanel === item.id"
          :aria-controls="'profile-setting-' + item.id" @click="toggleSetting(item.id)">
          <TravelIcon :name="item.icon" :size="20" />
          <span>{{ t(item.zh, item.en) }}<small v-if="item.id === 'agent'">{{ t('只读 / 读写', 'Read only / read and write') }}</small></span>
          <TravelIcon :name="accountPanel === item.id ? 'down' : 'chevron'" :size="15" />
        </button>
      </div>
      <div v-show="accountPanel === 'identity'" id="profile-setting-identity" class="profile-setting-panel">
        <div class="section-card">
          <h3 class="section-title">{{ t('修改昵称', 'Change display name') }}</h3>
          <div class="nickname-row">
            <input
              v-model.trim="nicknameInput"
              type="text"
              class="nickname-input"
              :placeholder="t('输入新昵称', 'Enter a new display name')"
              maxlength="20"
              @keyup.enter="onSaveNickname"
            />
            <button class="btn-save" :disabled="saving || !nicknameInput" @click="onSaveNickname">
              {{ saving ? t('保存中…', 'Saving…') : t('保存', 'Save') }}
            </button>
      </div>
      <p v-if="nicknameMsg" :class="['msg', nicknameMsgType]">{{ nicknameMsg }}</p>
    </div>

    <!-- 时区：决定日程的「本地墙上时间」如何换算成 UTC，跨时区匹配全靠它 -->
    <div class="section-card">
      <h3 class="section-title">{{ t('我的时区', 'My time zone') }}</h3>
      <p class="zone-desc"> {{ t('日程按你所在时区的本地时间记录，匹配旅行时间时会自动换算成 UTC 再比较。 去外地旅行前可以临时改成目的地时区。', 'Events use your local time zone and are compared in UTC. You can change it when travelling.') }} </p>
      <div class="nickname-row">
        <el-select v-model="timezone" filterable :placeholder="t('选择时区', 'Select a time zone')" style="flex: 1">
          <el-option v-for="tz in TIMEZONES" :key="tz" :label="tz" :value="tz" />
        </el-select>
        <button class="btn-save" :disabled="tzSaving || !timezone" @click="onSaveTimezone">
          {{ tzSaving ? t('保存中…', 'Saving…') : t('保存', 'Save') }}
        </button>
      </div>
      <p v-if="tzMsg" :class="['msg', tzMsgType]">{{ tzMsg }}</p>
    </div>

      </div>

      <div v-show="accountPanel === 'about'" id="profile-setting-about" class="profile-setting-panel">
        <form class="section-card profile-about" @submit.prevent="saveAbout">
          <p v-if="aboutTask.busy.value && !aboutLoaded" class="zone-desc" role="status">{{ t('正在读取个人介绍…', 'Loading your introduction…') }}</p>
          <fieldset :disabled="!aboutLoaded || aboutTask.busy.value">
            <label class="field">{{ t('个人简介', 'Bio') }}<textarea v-model="bio" rows="3" maxlength="300" /></label>
            <div class="links-block">
              <h3 class="section-title">{{ t('社交链接', 'Social links') }}</h3>
              <div v-for="(link, index) in socialLinks" :key="index" class="link-row">
                <select v-model="link.platform" class="nickname-input platform-select" :aria-label="t('平台', 'Platform')">
                  <option v-for="platform in SOCIAL_PLATFORMS" :key="platform.key" :value="platform.key">{{ t(platform.label) }}</option>
                </select>
                <input v-model.trim="link.url" class="nickname-input link-url" type="url" maxlength="300"
                  :aria-label="t('社交链接', 'Social link') + ' ' + (index + 1)" :placeholder="t(platformMeta(link.platform).placeholder)" />
                <button type="button" class="link-remove" :aria-label="t('移除链接', 'Remove link') + ' ' + (index + 1)" @click="socialLinks.splice(index, 1)">
                  <TravelIcon name="close" :size="15" />
                </button>
              </div>
              <button v-if="socialLinks.length < 6" class="link-add" type="button" @click="socialLinks.push({ platform: 'other', url: '' })">{{ t('＋ 添加链接', '+ Add link') }}</button>
            </div>
            <button type="submit" class="btn-save">{{ t('保存简介与链接', 'Save bio and links') }}</button>
          </fieldset>
          <p v-if="aboutTask.error.value" class="msg error" role="alert">{{ aboutTask.error.value }}</p>
          <p v-if="aboutTask.notice.value" class="msg success" role="status">{{ aboutTask.notice.value }}</p>
          <button v-if="!aboutLoaded && aboutTask.error.value" class="btn small" type="button" @click="loadAbout">{{ t('重试', 'Retry') }}</button>
        </form>
      </div>

      <div v-show="accountPanel === 'voice'" id="profile-setting-voice" class="profile-setting-panel">
        <div class="section-card">
          <h3 class="section-title">{{ t('语音输入检测', 'Voice connection check') }}</h3>
          <p class="zone-desc">{{ t('先检查语音服务能否连接。此检测不开启麦克风，不录音，也不发送聊天内容。', 'Check the voice service connection without opening the microphone, recording audio or sending chat content.') }}</p>
          <div class="nickname-row"><button class="btn-save" :disabled="speechChecking" @click="checkSpeech">{{ speechChecking ? t('正在检测…', 'Checking…') : t('检测语音连接', 'Check voice connection') }}</button><button v-if="speechChecking" class="btn-save" @click="cancelSpeechCheck">{{ t('取消检测', 'Cancel check') }}</button></div>
          <p v-if="speechMessage" :class="['msg',speechReport?.ok?'success':'error']" role="status">{{ speechMessageText }}</p>
          <details v-if="speechReport" class="zone-desc"><summary>{{ t('排查详情', 'Diagnostic details') }}</summary><p>{{ t('检测时间：', 'Checked at:') }}{{ formatDate(speechReport.checkedAt, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) }}<br />{{ t('返回码：', 'Response code:') }}{{ speechReport.code }}<br />{{ t('引擎：', 'Engine:') }}{{ speechReport.engine }}<br />{{ t('会话编号：', 'Session ID:') }}{{ speechReport.voiceId }}</p></details>
        </div>
      </div>

      <div v-show="accountPanel === 'agent'" id="profile-setting-agent" class="profile-setting-panel">
        <!-- Agent 授权码：把令牌发给外部 Agent，让它帮你读/写日程，而不交出登录态 -->
        <div class="section-card">
          <h3 class="section-title">{{ t('Agent 授权码', 'Agent access tokens') }}</h3>
          <p class="zone-desc"> {{ t('签发一枚令牌给 AI Agent，它就能凭令牌读取你的群组空闲、或按你的指令更新排期。 令牌明文只在签发时显示一次，请立刻复制；可随时撤销。', 'Give an agent a token to read group availability or update your schedule as instructed. Copy it when issued: the full token is shown once. You can revoke it anytime.') }} </p>

          <div class="grant-form">
            <el-input v-model="grantLabel" :placeholder="t('备注（如：旅行规划 Agent）', 'Label (e.g. Trip planning agent)')" style="flex: 1" />
            <el-select v-model="grantScope" style="width: 130px">
              <el-option :label="t('只读', 'Read only')" value="read" />
              <el-option :label="t('可读可写', 'Read and write')" value="read_write" />
            </el-select>
            <el-input-number v-model="grantDays" :min="1" :max="365" :step="1" style="width: 110px" />
            <button class="btn-save" :disabled="granting" @click="onCreateGrant">{{ t('签发', 'Issue token') }}</button>
      </div>

      <el-table :data="grants" size="small" style="margin-top: 12px" :empty-text="t('还没有授权码', 'No access tokens')">
        <el-table-column prop="label" :label="t('备注', 'Notes')" min-width="120" show-overflow-tooltip />
        <el-table-column :label="t('权限', 'Permissions')" width="100">
          <template #default="{ row }">{{ row.scope === 'read' ? t('只读', 'Read only') : t('可读可写', 'Read and write') }}</template>
        </el-table-column>
        <el-table-column :label="t('到期', 'Expires')" width="120">
          <template #default="{ row }">{{ row.expires_at ? row.expires_at.slice(0, 10) : t('永久', 'Never') }}</template>
        </el-table-column>
        <el-table-column :label="t('状态', 'Status')" width="90">
          <template #default="{ row }">
            <span v-if="row.revoked_at" class="tag tag-revoked">{{ t('已撤销', 'Revoked') }}</span>
            <span v-else-if="row.expires_at && row.expires_at < nowIso" class="tag tag-expired">{{ t('已过期', 'Expired') }}</span>
            <span v-else class="tag tag-active">{{ t('有效', 'Active') }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('最近使用', 'Last used')" width="120">
          <template #default="{ row }">{{ row.last_used_at ? row.last_used_at.slice(5, 16).replace('T', ' ') : '—' }}</template>
        </el-table-column>
        <el-table-column :label="t('操作', 'Actions')" width="80" fixed="right">
          <template #default="{ row }">
            <el-button
              v-if="!row.revoked_at && !(row.expires_at && row.expires_at < nowIso)"
              text
              type="danger"
              size="small"
              @click="onRevoke(row)"
            >{{ t('撤销', 'Revoke') }}</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

      </div>

      <!-- 新令牌明文弹窗：仅此一次可见 -->
      <el-dialog v-model="tokenDialogVisible" :title="t('授权码已生成', 'Access token created')" width="480px" :close-on-click-modal="false">
        <el-alert type="warning" :closable="false" show-icon style="margin-bottom: 12px"> {{ t('这串令牌只显示这一次，请立即复制保存；之后无法再查看。', 'This token is shown once. Copy and save it now.') }} </el-alert>
        <el-input v-model="newToken" readonly>
          <template #append>
            <el-button @click="copyToken">{{ t('复制', 'Copy') }}</el-button>
          </template>
        </el-input>
        <template #footer>
          <el-button type="primary" @click="tokenDialogVisible = false">{{ t('我已保存', 'I have saved it') }}</el-button>
        </template>
      </el-dialog>

      <div class="profile-account-actions">
        <button type="button" class="btn-logout" :disabled="loggingOut" @click="onLogout">
          {{ loggingOut ? t('退出中…', 'Signing out…') : t('退出登录', 'Sign out') }}
        </button>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { t, locale, formatDate, registerMessages } from '@/i18n'
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import { db } from '@/utils/cloudbase'
import { api } from '@/travel/service'
import type { SpeechSession } from '@/utils/voiceSession'
import { checkSpeechConnection, type SpeechConnectionReport } from '@/utils/speechConnection'
import { cancelActiveVoiceInput } from '@/composables/useVoiceInput'
import { useScopedTask } from '@/team/useScopedTask'
import { SOCIAL_PLATFORMS, platformMeta, readSocialProfile, writeSocialProfile, type SocialLink } from '@/stores/socialProfile'
import TravelIcon from '@/components/common/TravelIcon.vue'
import PassWallet from '@/profile/PassWallet.vue'
import ProfileExchange from '@/profile/ProfileExchange.vue'

const router = useRouter()
const authStore = useAuthStore()

const settingItems = [
  { id: 'identity', icon: 'globe', zh: '昵称与时区', en: 'Name & time zone' },
  { id: 'about', icon: 'user', zh: '简介与社交链接', en: 'Bio & social links' },
  { id: 'agent', icon: 'lock', zh: 'Agent 令牌', en: 'Agent tokens' },
  { id: 'voice', icon: 'message', zh: '语音检测', en: 'Voice check' },
] as const
type AccountPanel = typeof settingItems[number]['id']
const accountPanel = ref<AccountPanel | null>(null)
const accountSection = ref<HTMLElement>()
const bio = ref('')
const socialLinks = ref<SocialLink[]>([])
const aboutLoaded = ref(false)
const aboutTask = useScopedTask(() => authStore.uid, () => t('暂时无法读取或保存个人简介与链接，请重试。', 'Could not load or save your bio and links. Try again.'))

function openAccount() {
  accountPanel.value ??= 'identity'
  accountSection.value?.scrollIntoView({ block: 'start' })
  accountSection.value?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
}

function toggleSetting(panel: AccountPanel) {
  accountPanel.value = accountPanel.value === panel ? null : panel
  if (accountPanel.value === 'about' && !aboutLoaded.value) void loadAbout()
}

async function loadAbout() {
  await aboutTask.run(() => readSocialProfile(authStore.uid), result => {
    bio.value = result.bio
    socialLinks.value = result.links
    aboutLoaded.value = true
  })
}

async function saveAbout() {
  if (!aboutLoaded.value) return
  const links = socialLinks.value.filter(link => link.url)
  if (links.some(link => !/^https?:\/\//.test(link.url))) {
    aboutTask.error.value = t('社交链接须以 https:// 或 http:// 开头。', 'Social links must begin with https:// or http://.')
    return
  }
  await aboutTask.run(() => writeSocialProfile(bio.value, links), result => {
    bio.value = result.bio
    socialLinks.value = result.links
    aboutTask.notice.value = t('简介与社交链接已保存。', 'Bio and social links saved.')
  })
}

watch(() => authStore.uid, () => {
  bio.value = ''
  socialLinks.value = []
  aboutLoaded.value = false
  accountPanel.value = null
})


const speechChecking=ref(false),speechMessage=ref(''),speechReport=ref<SpeechConnectionReport>()
const speechMessageText = computed(() => {
  const report = speechReport.value
  if (!report) return t(speechMessage.value)
  if (report.code === 0) return t('腾讯语音连接正常。麦克风授权和实际转写仍需单独测试。', 'Voice service connected. Microphone access and transcription still need a separate test.')
  if (report.code === 4004) return t('腾讯语音额度校验未通过（4004），不一定是资源包用完；请核对接入地区与资源包关联。', 'Voice quota validation failed (4004). Check the service region and package association; this does not necessarily mean the package is exhausted.')
  if (report.code === 4006) return t('腾讯语音连接数已达上限（4006），请结束其他语音连接后重试。', 'Voice connection limit reached (4006). Close other voice sessions and try again.')
  return t(`腾讯未接受语音连接（${report.code}），请稍后重试。`, `The voice connection was declined (${report.code}). Please try again later.`)
})
let speechController:AbortController|undefined
function cancelSpeechCheck(){speechController?.abort();speechMessage.value=t('检测已取消', 'Check cancelled');speechReport.value=undefined}
async function checkSpeech(){
  if(speechChecking.value)return
  cancelActiveVoiceInput()
  const uid=authStore.uid,controller=new AbortController();speechController=controller
  speechChecking.value=true;speechMessage.value='';speechReport.value=undefined
  try{
    const report=await checkSpeechConnection({requestSession:signal=>api<SpeechSession>('/speech/session',{lang:locale.value},{signal,timeoutMs:15000}),createSocket:url=>new WebSocket(url)},controller.signal)
    if(!controller.signal.aborted&&uid===authStore.uid){speechReport.value=report;speechMessage.value=report.message}
  }catch(error){if(!controller.signal.aborted&&uid===authStore.uid)speechMessage.value=error instanceof Error?t(error.message):t('检测未完成，请重试', 'Check did not complete. Please try again.')}
  finally{if(speechController===controller){speechChecking.value=false;speechController=undefined}}
}
watch(()=>authStore.uid,()=>{speechController?.abort();speechReport.value=undefined;speechMessage.value=''})
onBeforeUnmount(()=>speechController?.abort())

const nicknameInput = ref(authStore.nickname)
const saving = ref(false)
const nicknameMsg = ref('')
const nicknameMsgType = ref<'success' | 'error'>('success')
const loggingOut = ref(false)

const avatarText = computed(() => {
  const n = authStore.nickname
  if (!n) return '?'
  return n.charAt(0).toUpperCase()
})

// 旅行常用时区（IANA）。要加更多直接往这里补即可。
const TIMEZONES = [
  'Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Tokyo', 'Asia/Seoul', 'Asia/Singapore',
  'Asia/Bangkok', 'Asia/Kuala_Lumpur', 'Asia/Dubai', 'Asia/Istanbul',
  'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Madrid', 'Europe/Rome',
  'Europe/Amsterdam', 'Europe/Vienna', 'Europe/Zurich', 'Europe/Athens',
  'Europe/Moscow', 'Europe/Lisbon', 'Europe/Prague', 'Europe/Stockholm',
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
  'America/Toronto', 'America/Vancouver', 'America/Mexico_City', 'America/Sao_Paulo',
  'Australia/Sydney', 'Australia/Melbourne', 'Pacific/Auckland', 'UTC',
]
const timezone = ref('Asia/Shanghai')
const tzSaving = ref(false)
const tzMsg = ref('')
const tzMsgType = ref<'success' | 'error'>('success')

// ---- 授权码 ----
interface Grant {
  id: number
  label: string
  scope: string
  expires_at: string | null
  revoked_at: string | null
  last_used_at: string | null
  create_time: string
}
const grants = ref<Grant[]>([])
const grantLabel = ref('')
const grantScope = ref<'read' | 'read_write'>('read_write')
const grantDays = ref(30)
const granting = ref(false)
const tokenDialogVisible = ref(false)
const newToken = ref('')
const nowIso = computed(() => new Date().toISOString())

async function loadTimezone() {
  try {
    const { data, error } = await db.from('profiles').select('timezone').eq('uid', authStore.uid).single()
    if (error) throw error
    timezone.value = (data as any)?.timezone || 'Asia/Shanghai'
  } catch {
    // 资料未建时用默认值
  }
}

async function loadGrants() {
  try {
    const { data, error } = await db
      .from('agent_grants')
      .select('id,label,scope,expires_at,revoked_at,last_used_at,create_time')
      .order('create_time', { ascending: false } as any)
    if (error) throw error
    grants.value = (data as Grant[]) || []
  } catch (e: any) {
    console.error('[profile] 加载授权码失败', e)
  }
}

async function onSaveTimezone() {
  if (!timezone.value) return
  tzSaving.value = true
  tzMsg.value = ''
  try {
    const { data, error } = await (db as any).rpc('set_my_timezone', { p_timezone: timezone.value })
    if (error) throw error
    if (!(data as any)?.ok) throw new Error((data as any)?.reason || t('保存失败', 'Could not save'))
    tzMsg.value = t('时区已保存，历史日程会按新时区重新换算', 'Time zone saved. Existing events will use this time zone.')
    tzMsgType.value = 'success'
  } catch (e: any) {
    tzMsg.value = e?.message ? t(e.message) : t('保存失败', 'Could not save')
    tzMsgType.value = 'error'
  } finally {
    tzSaving.value = false
  }
}

async function onCreateGrant() {
  granting.value = true
  try {
    const { data, error } = await (db as any).rpc('create_agent_grant', {
      p_label: grantLabel.value.trim(),
      p_scope: grantScope.value,
      p_days: grantDays.value,
    })
    if (error) throw error
    const r = data as any
    if (!r?.ok) throw new Error(r?.reason || t('签发失败', 'Could not issue token'))
    newToken.value = r.token
    tokenDialogVisible.value = true
    grantLabel.value = ''
    await loadGrants()
  } catch (e: any) {
    ElMessage.error(e?.message ? t(e.message) : t('签发失败', 'Could not issue token'))
  } finally {
    granting.value = false
  }
}

async function copyToken() {
  try {
    await navigator.clipboard.writeText(newToken.value)
    ElMessage.success(t('授权码已复制', 'Token copied'))
  } catch {
    ElMessage.info(newToken.value)
  }
}

async function onRevoke(row: Grant) {
  try {
    const { data, error } = await (db as any).rpc('revoke_agent_grant', { p_id: row.id })
    if (error) throw error
    if (!(data as any)?.ok) throw new Error(t('撤销失败', 'Could not revoke token'))
    ElMessage.success(t('已撤销', 'Revoked'))
    await loadGrants()
  } catch (e: any) {
    ElMessage.error(e?.message ? t(e.message) : t('撤销失败', 'Could not revoke token'))
  }
}

async function onSaveNickname() {
  if (!nicknameInput.value) return
  saving.value = true
  nicknameMsg.value = ''
  try {
    await authStore.setNickname(nicknameInput.value)
    nicknameMsg.value = t('昵称已更新', 'Display name updated')
    nicknameMsgType.value = 'success'
  } catch (e: any) {
    nicknameMsg.value = e?.message ? t(e.message) : t('保存失败', 'Could not save')
    nicknameMsgType.value = 'error'
  } finally {
    saving.value = false
  }
}

async function onLogout() {
  loggingOut.value = true
  try {
    await authStore.signOut()
    router.push('/auth')
  } catch (e: any) {
    console.error('登出失败', e)
  } finally {
    loggingOut.value = false
  }
}

onMounted(async () => {
  await Promise.all([loadTimezone(), loadGrants()])
})

registerMessages({
  '未取得语音连接配置，请确认登录和网络后重试': 'Voice configuration unavailable. Check your login and network, then try again.',
  '语音连接配置无效，请重新检测': 'Voice configuration is invalid. Run the check again.',
  '腾讯语音连接超时，请检查网络后重试': 'Voice connection timed out. Check your network and try again.',
  '无法建立语音连接，请检查网络后重试': 'Could not establish a voice connection. Check your network and try again.',
  '无法连接腾讯语音服务，请检查网络后重试': 'Could not connect to the voice service. Check your network and try again.',
  '腾讯语音连接在确认前已断开，请重试': 'Voice connection closed before confirmation. Please try again.',
  '语音服务返回了无法读取的结果': 'The voice service returned an unreadable response.'
})
</script>

<style scoped>
.profile-view { max-width: 1120px; margin: 0 auto; display: grid; gap: 20px; }
.profile-heading h1 { margin: 0 0 3px; font-size: 34px; font-weight: 750; letter-spacing: -.03em; }
.profile-card, .profile-settings { border: 1px solid var(--tt-border); border-radius: var(--tt-radius-lg); background: var(--tt-surface); }
.profile-card { display: flex; align-items: center; gap: 18px; padding: 17px 22px; }
.avatar { display: grid; place-items: center; flex-shrink: 0; width: 58px; height: 58px; border-radius: 50%; background: var(--tt-success-bg); color: var(--tt-success); font-size: 24px; font-weight: 750; }
.profile-identity { flex: 1; min-width: 0; padding-left: 16px; border-left: 1px solid var(--tt-border); }
.profile-name { margin: 0 0 4px; color: var(--tt-ink); font-size: 20px; font-weight: 700; overflow-wrap: anywhere; }
.profile-email { margin: 0; color: var(--tt-text-secondary); font-size: 13px; overflow-wrap: anywhere; }
.profile-account-link { flex-shrink: 0; }
.profile-settings { padding: 18px 22px; scroll-margin-top: 16px; }
.profile-settings h2 { margin: 0 0 14px; font-size: 23px; font-weight: 750; }
.profile-setting-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.profile-setting-grid button { display: flex; align-items: center; gap: 9px; min-height: 54px; padding: 9px 12px; text-align: left; font: 650 13px var(--tt-font-sans); color: var(--tt-ink); background: var(--tt-surface); border: 1px solid var(--tt-border); border-radius: var(--tt-radius-sm); cursor: pointer; }
.profile-setting-grid button:hover, .profile-setting-grid button[aria-expanded=true] { background: var(--tt-surface-soft); }
.profile-setting-grid svg { flex-shrink: 0; color: var(--tt-success); }
.profile-setting-grid span { flex: 1; min-width: 0; }
.profile-setting-grid small { display: block; margin-top: 3px; color: var(--tt-text-secondary); font-size: 11px; font-weight: 500; }
.profile-setting-panel { margin-top: 12px; }
.section-card { min-width: 0; padding: 16px 0 12px; border-top: 1px solid var(--tt-border); }
.section-title { margin: 0 0 12px; font-size: 16px; font-weight: 700; color: var(--tt-ink); }
.nickname-row { display: flex; gap: 10px; }
.nickname-input { min-width: 0; flex: 1; padding: 9px 12px; border: 1px solid var(--tt-border); border-radius: var(--tt-radius-sm); color: var(--tt-ink); background: var(--tt-surface); font: 13px var(--tt-font-sans); }
.btn-save, .btn-logout { border: 1px solid transparent; border-radius: var(--tt-radius-sm); padding: 9px 14px; background: var(--tt-primary); color: var(--tt-on-primary); font: 650 13px var(--tt-font-sans); cursor: pointer; white-space: nowrap; }
.btn-save:disabled, .btn-logout:disabled { opacity: .55; cursor: default; }
.btn-logout { background: transparent; color: var(--tt-danger); border-color: var(--tt-border); }
.profile-account-actions { display: flex; justify-content: flex-end; margin-top: 14px; }
.zone-desc { margin: 0 0 12px; color: var(--tt-text-secondary); font-size: 13px; line-height: 1.7; }
.msg { margin: 9px 0 0; font-size: 13px; }
.msg.success { color: var(--tt-success); }
.msg.error { color: var(--tt-danger); }
.grant-form { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.profile-about fieldset { margin: 0; padding: 0; border: 0; }
.profile-about textarea { resize: vertical; }
.links-block { margin: 14px 0; }
.link-row { display: flex; gap: 8px; margin: 8px 0; }
.platform-select { flex: 0 1 140px; }
.link-remove, .link-add { padding: 7px 10px; background: var(--tt-surface); color: var(--tt-text-secondary); border: 1px solid var(--tt-border); border-radius: var(--tt-radius-sm); font: 600 12px var(--tt-font-sans); cursor: pointer; }
.link-remove { display: grid; place-items: center; }
.tag { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 11px; font-weight: 600; }
.tag-active { background: var(--tt-success-bg); color: var(--tt-success); }
.tag-expired { background: var(--tt-warning-bg); color: var(--tt-warning); }
.tag-revoked { background: var(--tt-surface-soft); color: var(--tt-text-secondary); }
@media (max-width: 760px) {
  .profile-view { gap: 14px; }
  .profile-heading h1 { font-size: 27px; }
  .profile-card, .profile-settings { padding: 14px 15px; }
  .profile-card { gap: 10px; }
  .profile-identity { padding-left: 0; border: 0; }
  .avatar { width: 42px; height: 42px; font-size: 18px; }
  .profile-name { font-size: 16px; }
  .profile-email { font-size: 11px; }
  .profile-account-link svg { display: none; }
  .profile-setting-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .profile-setting-grid button { padding: 8px; gap: 6px; }
  .profile-settings h2 { font-size: 20px; }
  .grant-form .el-input { width: 100%; }
}
</style>

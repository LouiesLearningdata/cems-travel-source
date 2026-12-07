<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { t } from '@/i18n'
import { useAuthStore } from '@/stores/auth'
import TravelIcon from '@/components/common/TravelIcon.vue'
import { getSemester, listSemesters } from '@/semester/service'
import { localPreview } from './service'
import { connectedApps } from './connection'
import { skillRepoUrl, skillZipUrl, useStartGuide } from './startGuide'

const props = defineProps<{ groups: number; trips: number; loading: boolean }>()
const auth = useAuthStore()
const guide = useStartGuide()
const hasWish = ref(false)
const agentLinked = ref(false)
const open = ref('')

// Wishes and agent connections are not part of the travel overview, so read them here.
watch(() => auth.uid, async uid => {
  hasWish.value = false; agentLinked.value = false
  if (!uid) return
  try {
    const semesters = await listSemesters()
    for (const item of semesters.slice(0, 3)) {
      const record = await getSemester(item.id)
      if (record.data.wishes.some(wish => wish.priority !== 'skip')) { if (auth.uid === uid) hasWish.value = true; break }
    }
  } catch { /* Leave the step open; the user can still follow it. */ }
  if (localPreview) {
    try { if (auth.uid === uid) agentLinked.value = (await connectedApps()).items.length > 0 } catch { /* Manual confirmation remains. */ }
  }
}, { immediate: true })

const steps = computed(() => [
  { id: 'circles', icon: 'globe' as const, done: guide.tipSeen('map'),
    title: t('看懂交换地图的三个圈', 'Read the three circles on the exchange map'),
    text: t('以交换城市为圆心：一日游是火车当天往返，周末游是直飞 3 小时内，学期假期是直飞 3 到 7 小时。', 'Centered on your exchange city: day trips by train, weekends within a 3-hour nonstop flight, semester breaks for 3 to 7 hours.') },
  { id: 'wish', icon: 'heart' as const, done: hasWish.value,
    title: t('把想去的地方加进心愿单', 'Add places to your wishlist'),
    text: t('在地图上点一个地点，按 ♥ 加入心愿，再给它选一个圈和出发日期。小组成员能看到你分享的心愿。', 'Tap a place on the map, press ♥, then pick its circle and a date. Group members can see the wishes you share.') },
  { id: 'group', icon: 'users' as const, done: props.groups > 0, featured: true,
    title: t('建立或加入一个旅行小组', 'Create or join a travel group'),
    text: t('小组是你长期的旅伴圈，比如室友或同课同学。在小组里共享排期和心愿，之后每次出行都从这里发起。', 'A group is your circle of regular companions, like roommates or classmates. Share calendars and wishes there, and start every trip from it.') },
  { id: 'trip', icon: 'bag' as const, done: props.trips > 0,
    title: t('创建第一次旅程', 'Create your first trip'),
    text: t('选目的地和日期，并在「和小队同行」里选择小组。成员确认参加后，就能一起排行程。', 'Choose a destination and dates, and pick your group under “Travel with a group”. Once members confirm, you plan the itinerary together.') },
  { id: 'agent', icon: 'message' as const, done: agentLinked.value || guide.state.value.agent,
    title: t('把旅行助手接入你的 AI', 'Connect the travel assistant to your AI'),
    text: t('安装我们的 Skill，就能在 Codex 或 Claude Desktop 里查看心愿、创建旅行、保存候选路线。', 'Install our skill to read wishes, create trips and save itinerary candidates from Codex or Claude Desktop.') },
])
const doneCount = computed(() => steps.value.filter(step => step.done).length)
const allDone = computed(() => doneCount.value === steps.value.length)
const nextStep = computed(() => steps.value.find(step => !step.done))
const current = computed(() => nextStep.value?.id || '')
const expanded = (id: string) => open.value ? open.value === id : current.value === id
function toggle(id: string) { open.value = expanded(id) ? '-' : id }
</script>

<template>
  <section v-if="!guide.state.value.dismissed" class="start-guide" :aria-label="t('开始使用', 'Get started')">
    <header class="start-head">
      <h2>{{ allDone ? t('都准备好了', 'You’re all set') : t('开始使用', 'Get started') }}</h2>
      <strong class="start-count">{{ doneCount }}/{{ steps.length }}</strong>
      <button type="button" class="start-close" :aria-label="t('隐藏开始使用清单', 'Hide the get-started list')" :title="t('可在头像菜单里重新打开', 'Reopen it from your avatar menu')" @click="guide.setDismissed(true)"><TravelIcon name="close" :size="16" /></button>
    </header>
    <span class="start-bar" role="progressbar" :aria-valuenow="doneCount" aria-valuemin="0" :aria-valuemax="steps.length" :aria-label="t('完成进度', 'Progress')"><i :style="{ width: doneCount / steps.length * 100 + '%' }"></i></span>
    <button v-if="guide.state.value.collapsed" type="button" class="start-next" :aria-expanded="false" @click="guide.setCollapsed(false)">
      <TravelIcon :name="nextStep?.icon || 'check'" :size="18" />
      <span>{{ nextStep ? t('下一步：', 'Next: ') + nextStep.title : t('查看全部步骤', 'See all steps') }}</span>
      <TravelIcon name="down" :size="16" />
    </button>
    <button v-else type="button" class="start-next" :aria-expanded="true" @click="guide.setCollapsed(true)"><span>{{ t('收起步骤', 'Hide steps') }}</span><TravelIcon name="down" :size="16" class="flip" /></button>
    <ol v-if="!guide.state.value.collapsed" class="start-steps">
      <li v-for="(step, index) in steps" :key="step.id" :class="{ done: step.done, featured: step.featured, open: expanded(step.id) }">
        <button type="button" class="start-row" :aria-expanded="expanded(step.id)" @click="toggle(step.id)">
          <span class="start-mark"><TravelIcon v-if="step.done" name="check" :size="15" /><template v-else>{{ index + 1 }}</template></span>
          <span class="start-title">{{ step.title }}<em v-if="step.featured && !step.done">{{ t('最重要', 'Key step') }}</em></span>
          <TravelIcon :name="step.icon" :size="18" class="start-icon" />
        </button>
        <div v-if="expanded(step.id)" class="start-detail">
          <p>{{ step.text }}</p>
          <div v-if="step.id === 'circles' || step.id === 'wish'" class="start-actions">
            <RouterLink class="btn small primary" to="/world-map">{{ t('打开交换地图', 'Open the exchange map') }} <TravelIcon name="arrow" :size="15" /></RouterLink>
          </div>
          <template v-else-if="step.id === 'group'">
            <div class="start-choice">
              <RouterLink class="start-option" to="/group/create"><strong>{{ t('建立小组', 'Create a group') }}</strong><small>{{ t('起个名字，把 6 位邀请码发给同学。', 'Name it, then share the 6-character code.') }}</small></RouterLink>
              <RouterLink class="start-option" to="/group/join"><strong>{{ t('加入小组', 'Join a group') }}</strong><small>{{ t('输入同学发来的邀请码。', 'Enter the code a classmate sent you.') }}</small></RouterLink>
            </div>
            <p class="start-note">{{ t('包括发起人在内两人确认即可成行；没去的成员仍留在小组里，下次再一起。', 'Two confirmed travelers, including the organizer, is enough. Members who skip a trip stay in the group.') }}</p>
          </template>
          <div v-else-if="step.id === 'trip'" class="start-actions">
            <RouterLink class="btn small primary" to="/travel/new">{{ t('创建旅程', 'Create a trip') }} <TravelIcon name="arrow" :size="15" /></RouterLink>
            <RouterLink class="btn small" to="/coordination">{{ t('在团队协调里发起同行', 'Plan a group trip in coordination') }}</RouterLink>
          </div>
          <template v-else-if="step.id === 'agent'">
            <ol class="start-agent">
              <li>{{ t('从 GitHub 下载 Skill 接入包。', 'Download the skill package from GitHub.') }}
                <span class="start-actions"><a class="btn small primary" :href="skillRepoUrl" target="_blank" rel="noopener noreferrer">{{ t('打开 GitHub', 'Open GitHub') }} ↗</a><a class="btn small" :href="skillZipUrl" target="_blank" rel="noopener noreferrer">{{ t('只下载 Skill', 'Skill only') }} ↗</a></span>
              </li>
              <li><b>Codex</b>：{{ t('把解压后的', 'Put the unzipped') }} <code>cems-travel</code> {{ t('文件夹放进', 'folder in') }} <code>~/.codex/skills/</code>{{ t('，新开会话输入', ', open a new session and type') }} <code>$cems-travel</code>。</li>
              <li><b>Claude Desktop</b>：{{ t('按 GitHub 说明把 cems-travel 加入 MCP 配置，重启后即可在对话中使用。', 'Add cems-travel to the MCP config as the GitHub guide shows, then restart.') }}</li>
              <li>{{ t('第一次使用时 AI 会打开网页授权页，登录后自己勾选允许的权限。', 'On first use your AI opens a sign-in page where you choose what it may access.') }}</li>
            </ol>
            <p v-if="!localPreview" class="start-note">{{ t('正式网站的 MCP 服务即将开放，现在可以先下载并安装 Skill。', 'The MCP service for the live site is coming soon. You can install the skill now.') }}</p>
            <label v-if="!agentLinked" class="start-confirm"><input type="checkbox" :checked="guide.state.value.agent" @change="guide.setAgent(($event.target as HTMLInputElement).checked)" />{{ t('我已经接好了', 'I’ve connected it') }}</label>
          </template>
        </div>
      </li>
    </ol>
    <p v-if="props.loading" class="start-note" role="status">{{ t('正在读取你的小组和旅程…', 'Loading your groups and trips…') }}</p>
  </section>
</template>

<style scoped>
.start-guide{margin:0 0 var(--tt-space-base);padding:var(--tt-space-base);border:1px solid var(--tt-border);border-radius:var(--tt-radius-xl);background:var(--tt-surface);color:var(--tt-text)}
.start-head{display:flex;align-items:center;gap:var(--tt-space-sm)}
.start-head h2{flex:1;margin:0;font-size:15px;line-height:1.3;color:var(--tt-ink)}
.start-count{font-size:13px;color:var(--tt-text-muted)}
.start-close{display:grid;place-items:center;width:32px;height:32px;margin:-6px -6px -6px 0;border:0;border-radius:var(--tt-radius-full);background:none;color:var(--tt-ink);cursor:pointer}
.start-close:hover{background:var(--tt-surface-soft)}
.start-bar{display:block;height:6px;margin:var(--tt-space-sm) 0 var(--tt-space-xs);border-radius:var(--tt-radius-full);background:var(--tt-surface-soft);overflow:hidden}
.start-bar i{display:block;height:100%;border-radius:inherit;background:var(--tt-primary);transition:width var(--tt-transition)}
.start-next{display:flex;align-items:center;gap:var(--tt-space-sm);width:100%;min-height:40px;padding:0;border:0;background:none;color:var(--tt-ink);font:600 14px var(--tt-font-sans);text-align:left;cursor:pointer}
.start-next span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.flip{transform:rotate(180deg)}
.start-steps{list-style:none;margin:var(--tt-space-sm) 0 0;padding:0;display:grid;gap:8px}
.start-steps>li{border:1px solid var(--tt-border-light);border-radius:var(--tt-radius-lg);background:var(--tt-surface)}
.start-steps>li.featured:not(.done){border-color:var(--tt-primary-border);background:var(--tt-primary-soft)}
.start-row{display:grid;grid-template-columns:auto 1fr auto;gap:12px;align-items:center;width:100%;padding:13px 16px;border:0;background:none;color:inherit;text-align:left;cursor:pointer;font:inherit}
.start-mark{display:grid;place-items:center;width:26px;height:26px;border-radius:50%;border:1.5px solid var(--tt-border-strong);font-size:12px;font-weight:700;color:var(--tt-text-secondary)}
.done .start-mark{background:var(--tt-success);border-color:var(--tt-success);color:var(--tt-on-primary)}
.start-title{font-size:15px;font-weight:650;color:var(--tt-ink)}
.done .start-title{color:var(--tt-text-muted);text-decoration:line-through;text-decoration-thickness:1px}
.start-title em{margin-inline-start:8px;padding:2px 8px;border-radius:99px;background:var(--tt-primary);color:var(--tt-on-primary);font-size:11px;font-style:normal;vertical-align:2px}
.start-icon{color:var(--tt-text-muted)}
.start-detail{padding:0 16px 16px 54px;font-size:13px;line-height:1.8;color:var(--tt-text-secondary)}
.start-detail p{margin:0 0 10px}
.start-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
.start-choice{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.start-option{display:grid;gap:3px;padding:13px 15px;border:1px solid var(--tt-primary-border);border-radius:var(--tt-radius-md);background:var(--tt-surface);color:var(--tt-ink);text-decoration:none}
.start-option:hover{border-color:var(--tt-primary);box-shadow:var(--tt-shadow-sm)}
.start-option small{color:var(--tt-text-secondary);font-size:12px}
.start-note{margin:10px 0 0;font-size:12px;color:var(--tt-text-muted)}
.start-agent{margin:0;padding-left:18px;display:grid;gap:8px}
.start-agent code{padding:1px 5px;border-radius:5px;background:var(--tt-bg-secondary);font-family:var(--tt-font-mono);font-size:12px}
.start-confirm{display:inline-flex;gap:8px;align-items:center;margin-top:12px;font-size:13px;color:var(--tt-text)}
@media(max-width:700px){.start-detail{padding:0 14px 14px}.start-choice{grid-template-columns:1fr}}
</style>

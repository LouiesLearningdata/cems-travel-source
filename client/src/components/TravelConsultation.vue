<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import { computed, nextTick, ref, watch } from 'vue'
import { renderMarkdown } from '@/utils/markdown'
import { chatWithAssistant } from '@/utils/agentApi'
import { preferenceConfig, type GuestPlan, type TravelConsultation } from '@/utils/guestPlan'
import TravelIcon from '@/components/common/TravelIcon.vue'
import VoiceButton from '@/components/common/VoiceButton.vue'
const props = withDefaults(defineProps<{ plan: GuestPlan; disabled: boolean; active?:boolean }>(),{active:true})
const emit = defineEmits<{ (e: 'update', state: TravelConsultation): void; (e: 'confirm', brief: string): void; (e: 'busy', busy: boolean): void; (e:'research', kind:'flight'|'hotel'):void }>()
const state = ref<TravelConsultation>(props.plan.consultation || {messages: [], summary: '', summaryFor: ''})
const input = ref('')
const voiceActive = ref(false)
const loading = ref(false)
const interrupted = state.value.messages.at(-1)?.role === 'user'
const error = ref(interrupted ? '上次对话尚未收到回复。你的回答已保存，可以重试。' : '')
const lastTask = ref<'chat' | 'summary' | null>(interrupted ? 'chat' : null)
const thread = ref<HTMLElement>()
const root = ref<HTMLElement>()
const userTurns = computed(() => state.value.messages.filter(m => m.role === 'user').length)
const canReview = computed(() => userTurns.value >= 2 && state.value.messages.at(-1)?.role === 'assistant')
const currentContext = computed(() => preferenceConfig(props.plan))
const reviewOpen = computed(() => state.value.summaryFor === currentContext.value)
const reviewReady = computed(() => !!state.value.summary.trim() && reviewOpen.value)
const greeting = computed(() => locale.value==='en-US' ? `Let's plan ${props.plan.destinations.join(', ')} together. ${props.plan.startDate && props.plan.endDate ? `Your dates are ${props.plan.startDate} to ${props.plan.endDate}.` : 'When would you like to leave, and for how many days? Undecided dates are fine.'} Who are you traveling with, and what matters most to you?` : `想去${props.plan.destinations.join('、')}，很期待和你一起把想法聊清楚。${props.plan.startDate && props.plan.endDate ? `看到你选了 ${props.plan.startDate} 至 ${props.plan.endDate}。` : t('你打算什么时候出发，大约玩几天？日期没定也没关系。')}这次是和谁一起旅行，最想获得什么样的体验？`)
watch(state, s => emit('update', JSON.parse(JSON.stringify(s))), {deep:true})
watch(currentContext, () => { state.value.summary = ''; state.value.summaryFor = '' })
watch(loading, value => emit('busy', value))
async function focus() { root.value?.scrollIntoView({behavior:'smooth',block:'start'}); await nextTick(); root.value?.querySelector('textarea')?.focus() }
function discuss(text:string) {input.value=text; void focus()}
defineExpose({ focus, discuss })
async function scroll() { await nextTick(); if (thread.value) thread.value.scrollTop = thread.value.scrollHeight }
async function ask(task: 'chat' | 'summary', retry = false) {
  if (loading.value || props.disabled || voiceActive.value) return
  if (!retry && task === 'chat') {
    if (!input.value.trim()) return
    state.value.messages.push({role:'user',content:input.value.trim()}); input.value = ''
    state.value.summary = ''; state.value.summaryFor = ''
  }
  if (task === 'summary' && !canReview.value) return
  loading.value = true; error.value = ''; lastTask.value = task
  const context = currentContext.value
  const transcript = state.value.messages.map(m => `${m.role === 'user' ? t('旅行者') : t('助手')}：${m.content}`).join('\n\n')
  const instructions = task === 'chat'
    ? t('回复控制在300字以内，不做长篇攻略，不为未知偏好设置默认假设。先用一两句话回应用户刚说的内容，再只问1–2个最有价值的澄清问题。根据已有答案动态追问，不重复已回答的问题。逐步覆盖时间与天数、同行人和行动限制、预算及币种与是否含机票、出发地与进出城市、必去与不想去、交通住宿、旅行节奏。没确定的事情可以讨论取舍，不要替用户决定。若用户想查机票或酒店，提醒可以切到机票酒店查询，不要自行编造实时价格或库存；比较已收藏参考时仅依据原文，缺失条件继续追问。提供早餐不等于房费含早餐，链接日期不符不能视为已验证的指定日期报价，单程价格不能当往返总价；原文未知的退改条件不能用常识推测，必须列入待核验事项。信息充分时提示可以点击“整理需求，进入确认”。本轮不要生成逐日行程，不要宣称已开始生成。')
    : t('控制在500字以内，保留所有关键限制和待核验事项。请整理一份简洁的旅行需求摘要供用户修改和确认。按目的地、时间、同行情况、预算、兴趣与必去、交通住宿、节奏与限制列出。区分用户已确认的内容和仍待确定的内容；未知写“待确认”，冲突单独指出，不要擅自补全。不要输出逐日行程，不要声称用户已经确认或生成已经启动。')
  try {
    const result = await chatWithAssistant({message:`你现在处于旅行规划前的需求访谈阶段。这是免登录的旅行意愿访谈，不需要账号。只根据本次草稿和下列对话沟通，不读取账号数据，不调用工具、不跳转页面。${instructions}\n\n当前表单（日期与目的地以此为准；表单与对话冲突时提醒用户核对）：${context}\n\n完整访谈记录：\n${transcript}`,pageContext:{route:'/plan/' + props.plan.id,proposalDestination:props.plan.destinations.join('、')},history:[]})
    if (context !== currentContext.value) throw new Error(t('旅行偏好刚刚改变，请根据新偏好重试。'))
    if (result.truncated) throw new Error(t('助手回复未完整返回，你的回答已保留，请重试。'))
    if (!result.reply?.trim()) throw new Error(t('助手暂未返回内容，请重试。'))
    if (task === 'summary') { state.value.summary = result.reply.trim(); state.value.summaryFor = context }
    else state.value.messages.push({role:'assistant',content:result.reply.trim()})
    lastTask.value = null
  } catch (e) { error.value = e instanceof Error ? e.message : t('助手暂时无法连接，你的回答已经保存，请重试。') }
  finally { loading.value = false; await scroll() }
}
function confirm() {
  if (!reviewReady.value || loading.value || props.disabled) return
  emit('confirm', state.value.summary.trim())
}
</script>
<template>
  <section ref="root" class="consultation" :aria-label="t('旅行助手需求访谈')">
    <header><div class="avatar"><TravelIcon name="book" :size="21" /></div><h2>{{ t("先聊聊，你期待怎样的旅行？") }}</h2><span class="phase">{{ reviewReady ? t('确认需求') : t('了解意愿') }}</span></header>
    <p class="intro">{{ t("不用一次想清楚。我们边聊边完善，确认需求后再生成路线。") }}</p><div class="starters"><button :disabled="disabled || loading" @click="emit('research','flight')">{{ t("先查机票与到达时间 →") }}</button><button :disabled="disabled || loading" @click="emit('research','hotel')">{{ t("先查酒店与住宿预算 →") }}</button></div>
    <div ref="thread" class="conversation" role="log" aria-live="polite" :aria-label="t('旅行需求对话')">
      <article class="message assistant"><strong>{{ t("旅行助手") }}</strong><p>{{ greeting }}</p></article>
      <article v-for="(message, index) in state.messages" :key="index" class="message" :class="message.role"><strong>{{ message.role === 'user' ? t('你') : t('旅行助手') }}</strong><div v-if="message.role==='assistant'" class="assistant-markdown" v-html="renderMarkdown(message.content)" /><p v-else>{{ message.content }}</p></article>
      <p v-if="loading" class="thinking" role="status">{{ lastTask === 'summary' ? t('正在整理你的旅行意愿…') : t('正在结合你的回答，想想还需要确认什么…') }}</p>
    </div>
    <div v-if="!userTurns" class="starters"><button v-for="text in [t('日期还没定，想先聊聊怎么玩'), t('和家人一起，想轻松一点'), t('我有几个一定想去的地方')]" :key="text" :disabled="disabled || loading || voiceActive" @click="input = text">{{ t(text) }}</button></div>
    <div class="composer"><el-input v-model="input" :aria-label="t('告诉旅行助手你的想法')" type="textarea" :rows="3" maxlength="2000" show-word-limit :disabled="disabled || loading" :readonly="voiceActive" :placeholder="t('说说你的想法，也可以点击麦克风输入')" @keydown.ctrl.enter.prevent="ask('chat')" @keydown.meta.enter.prevent="ask('chat')" /><div class="composer-actions"><VoiceButton :key="plan.id" v-model="input" :max-length="2000" :disabled="disabled||loading||!active" @active="voiceActive=$event" /><span>{{ t("说完后核对文字，再发送") }}</span><el-button type="primary" :disabled="!input.trim() || disabled || loading || voiceActive" @click="ask('chat')">{{ t("发送给助手") }}</el-button></div></div>
    <div v-if="error" class="chat-error" role="alert">{{ t(error) }} <el-button v-if="lastTask" :disabled="disabled || loading" link type="primary" @click="ask(lastTask!, true)">{{ t("重试刚才的请求") }}</el-button></div>
    <div v-if="!reviewOpen" class="review-action"><span>{{ canReview ? t('已经聊过几轮了，你可以继续补充，也可以整理需求。') : t('先和助手聊一聊旅行期待，再确认需求。') }}</span><el-button :disabled="!canReview || disabled || loading" @click="ask('summary')">{{ t("整理需求，进入确认") }}</el-button></div>
    <section v-if="reviewOpen" class="review"><h3>{{ t("这是不是你想要的旅行？") }}</h3><p>{{ t("核对并修改下面的摘要。仍待确定的部分可继续和助手讨论；出发和返回日期请在左侧表单中填写。") }}</p><el-input v-model="state.summary" :aria-label="t('待确认的旅行需求摘要')" type="textarea" :autosize="{minRows:8,maxRows:18}" :disabled="disabled || loading" /><div class="review-buttons"><el-button :disabled="disabled || loading" @click="state.summary = ''; state.summaryFor = ''; focus()">{{ t("继续聊，补充需求") }}</el-button><el-button type="primary" :disabled="!reviewReady || disabled || loading" @click="confirm">{{ t("确认需求并生成行程") }}</el-button></div></section>
  </section>
</template>
<style scoped>
.assistant-markdown{font-size:14px;line-height:1.85;overflow-wrap:anywhere}.assistant-markdown :deep(p){margin:8px 0}.assistant-markdown :deep(ul),.assistant-markdown :deep(ol){padding-left:20px}.assistant-markdown :deep(a){color:var(--tt-primary)}

.consultation{border:1px solid var(--tt-border);border-radius:18px;padding:26px;background:var(--tt-surface);scroll-margin-top:24px}.consultation header{display:flex;align-items:center;gap:12px}.avatar{display:grid;place-items:center;width:44px;height:44px;border-radius:14px;color:var(--tt-primary);background:var(--tt-primary-soft);font-size:26px}.kicker{font-size:12px;color:var(--tt-primary)}h2{font-size:20px;margin:5px 0}.phase{margin-left:auto;font-size:12px;color:var(--tt-text-secondary);white-space:nowrap}.intro,.review>p{font-size:13px;color:var(--tt-text-secondary);line-height:1.8}.conversation{max-height:440px;overflow:auto;margin:22px 0;display:flex;flex-direction:column;gap:16px;padding-right:6px}.message{max-width:93%;padding:16px 18px;border-radius:14px;background:var(--tt-surface-soft,#f6f6f6);align-self:flex-start}.message.user{align-self:flex-end;background:var(--tt-primary-soft)}.message strong{font-size:12px;color:var(--tt-text-secondary)}.message p{white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.85;margin:8px 0 0}.starters{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px}.starters button{font:inherit;font-size:12px;border:1px solid var(--tt-border);border-radius:20px;background:var(--tt-surface);color:var(--tt-text-secondary);padding:8px 12px;cursor:pointer}.composer-actions,.review-action,.review-buttons{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px}.composer-actions span,.review-action span,.thinking{font-size:12px;color:var(--tt-text-secondary);line-height:1.7}.review-action{padding-top:20px;border-top:1px solid var(--tt-border);margin-top:20px}.review{margin-top:24px;padding:20px;border:1px solid var(--tt-primary);border-radius:14px;background:var(--tt-primary-soft)}.review h3{font-size:17px;margin-top:0}.review-buttons{justify-content:flex-end}.chat-error{font-size:13px;color:var(--el-color-danger);margin:12px 0;line-height:1.8}

.consultation{border-radius:10px;padding:25px}.consultation header{align-items:center;gap:11px}.consultation header h2{font-size:20px;font-weight:650;letter-spacing:-.02em;line-height:1.7;margin:0;flex:1}.avatar{width:34px;height:34px;border-radius:7px;font-size:18px;flex-shrink:0}.phase{font-size:10px;margin-left:4px}.intro{font-size:12px;line-height:1.9}.message{border-radius:8px;padding:17px 19px}.message p{font-size:13px;line-height:1.95}.message strong{font-size:10px}.starters button,.booking-prompts button{border-radius:6px;font-size:11px;min-height:36px}.composer-actions span,.review-action span{font-size:10px}.composer-actions .el-button,.review-action .el-button{font-size:11px}.review{border-radius:9px}
@media(max-width:760px){.consultation{padding:21px 19px}.consultation header{flex-wrap:wrap;gap:10px}.consultation header h2{font-size:19px;flex-basis:calc(100% - 48px)}.phase{margin-left:44px}.intro{font-size:12px}.conversation{margin:20px 0;max-height:410px}.message{padding:15px}.message p{font-size:13px}.composer-actions,.review-action{flex-wrap:wrap}.composer-actions span,.review-action span{flex-basis:100%}.composer-actions .el-button,.review-action .el-button{margin-left:auto}.booking-prompts{gap:8px}.booking-prompts button{font-size:10px;min-height:36px}.starters button{font-size:11px;min-height:38px}}
</style>

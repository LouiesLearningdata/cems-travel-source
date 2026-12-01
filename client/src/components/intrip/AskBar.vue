<script setup lang="ts">
import { t as tr } from '@/i18n'
import {nextTick,ref,watch} from 'vue'
import {renderAssistantMarkdown} from '@/utils/markdown'
import VoiceButton from '@/components/common/VoiceButton.vue'
export interface TravelChatMessage { role:'user'|'assistant';content:string;tools?:{tool:string;ok:boolean}[] }
const props=withDefaults(defineProps<{messages?:TravelChatMessage[];error?:string|null;loading?:boolean;editable?:boolean;visible?:boolean;reviewCount?:number}>(),{messages:()=>[],error:null,loading:false})
const emit=defineEmits<{ask:[text:string];stop:[]}>(),draft=ref(''),log=ref<HTMLElement>(),review=ref<HTMLElement>()
const voiceDraft=ref(''),voiceActive=ref(false),voiceError=ref('')
const recording=ref(false)
function startVoice(){if(props.loading)return;voiceDraft.value=draft.value;voiceActive.value=true;voiceError.value=''}
function voiceResult(text:string){if(props.loading||!voiceActive.value||!text.trim())return;const separator=voiceDraft.value&&!/\s$/.test(voiceDraft.value)?' ':'';draft.value=(voiceDraft.value+separator+text.trim()).slice(0,2000)}
function voiceFailed(message:string){if(props.loading)return;voiceActive.value=false;voiceError.value=message}
function submit(){const text=draft.value.trim();if(!text||props.loading||recording.value)return;voiceActive.value=false;voiceError.value='';emit('ask',text);draft.value=''}
const labels:Record<string,string>={maps_search_place:'地点查询',maps_nearby:'附近搜索',maps_place_details:'营业信息',maps_directions:'前往路线'}
function onEnter(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  submit()
}
function scrollToReview() {
  if (!review.value || !log.value) return
  log.value.scrollTop += review.value.getBoundingClientRect().top - log.value.getBoundingClientRect().top - 12
}
defineExpose({ scrollToReview })
watch(() => [props.messages.length, props.loading, props.error, props.visible, props.reviewCount], async () => {
  await nextTick()
  if (!props.visible || !log.value) return
  if (props.reviewCount && !props.loading) scrollToReview()
  else log.value.scrollTop = log.value.scrollHeight
})
watch(()=>props.loading,loading=>{if(loading)voiceActive.value=false},{flush:'sync'})
</script>
<template>
  <section class="travel-chat" :aria-label="tr('随行助手对话')">
    <div ref="log" class="chat-log" role="log" aria-live="polite" aria-relevant="additions">
      <div v-if="!messages.length" class="chat-welcome">
        <div class="chat-prompts">
          <button type="button" :disabled="loading" @click="emit('ask', tr('下一站怎么走？', 'How do I get to the next stop?'))">{{ tr('下一站怎么走？', 'How do I get to the next stop?') }}</button>
          <button type="button" :disabled="loading" @click="emit('ask', tr('附近有什么好吃的？', 'Where can I eat nearby?'))">{{ tr('附近有什么好吃的？', 'Where can I eat nearby?') }}</button>
          <button v-if="editable" type="button" :disabled="loading" @click="emit('ask', tr('我们晚了，帮我调整剩余行程。', 'We’re running late. Help me adjust the remaining stops.'))">{{ tr('晚了，调整接下来的行程', 'Adjust the rest of today') }}</button>
        </div>
      </div>
      <article v-for="(message,index) in messages" :key="index" :class="['chat-message',message.role]"><small>{{ message.role==='user'?tr('我'):tr('随行助手') }}</small><p v-if="message.role==='user'">{{ message.content }}</p><div v-else class="chat-markdown" v-html="renderAssistantMarkdown(message.content)" /><div v-if="message.tools?.length" class="chat-tools"><span v-for="(tool,i) in message.tools" :key="i">{{ tr(labels[tool.tool]||'地图查询') }} · {{ tool.ok?tr('已查询'):tr('暂不可用') }}</span></div></article>
      <p v-if="loading" role="status">{{ tr('正在结合行程与地图查询…') }}</p><p v-if="error" class="chat-error" role="alert">{{ tr(error) }}</p>
      <div v-if="reviewCount" ref="review"><slot /></div>
    </div>
    <form class="chat-form" @submit.prevent="submit">
      <label for="travel-chat-message">{{ tr('问随行助手') }}</label>
      <div class="composer-row">
        <textarea id="travel-chat-message" v-model="draft" maxlength="2000" rows="1" :placeholder="tr('说说你现在想做什么…')" :disabled="loading" :readonly="recording" @keydown.enter.exact="onEnter" />
        <VoiceButton v-if="!loading" class="voice-inline" :class="{ recording }" :disabled="!visible" :show-error="false" @active="recording=$event" @start="startVoice" @result="voiceResult" @end="voiceActive=false" @error="voiceFailed" />
        <button v-if="loading" type="button" @click="emit('stop')">{{ tr('停止') }}</button>
        <button v-else type="submit" :disabled="!draft.trim() || recording">{{ tr('发送') }}</button>
      </div>
      <p v-if="voiceError" class="chat-error" role="alert">{{ tr(voiceError) }}</p>
    </form>
  </section>
</template>
<style scoped>
.travel-chat{display:flex;flex-direction:column;min-height:0;flex:1;overflow:hidden}.chat-log{flex:1;min-height:44px;overflow:auto;padding:14px 16px}.chat-welcome{font-size:13px;line-height:1.9;color:var(--tt-text-secondary)}.chat-welcome strong{color:var(--tt-primary)}.chat-prompts{display:flex;gap:8px;flex-wrap:wrap}.chat-prompts button{border:1px solid var(--tt-border);background:var(--tt-surface);color:var(--tt-primary);font:inherit;font-size:13px;border-radius:8px;padding:8px 10px;min-height:44px;text-align:left;cursor:pointer}.chat-message{padding:14px;margin:0 0 14px;border:1px solid var(--tt-border);border-radius:8px;line-height:1.8;font-size:13px;overflow-wrap:anywhere}.chat-message.user{background:var(--tt-surface-soft);margin-left:26px}.chat-message.assistant{margin-right:12px}.chat-message small{font-size:10px;color:var(--tt-accent-ink)}.chat-message p{margin:7px 0 0;white-space:pre-wrap}.chat-markdown :deep(p){margin:7px 0}.chat-markdown :deep(ul),.chat-markdown :deep(ol){padding-left:20px}.chat-markdown :deep(a){color:var(--tt-primary);text-decoration:underline}.chat-tools{display:flex;gap:7px;flex-wrap:wrap;font-size:10px;color:var(--tt-text-secondary);margin-top:8px}.chat-error{font-size:12px;color:var(--tt-danger,#a33333)}.chat-form{border-top:1px solid var(--tt-border);padding:9px 13px;flex:none;background:var(--tt-surface)}.chat-form label{display:block;font-size:11px;margin-bottom:7px;color:var(--tt-text-secondary)}.composer-row{display:flex;align-items:flex-end;gap:6px;flex-wrap:wrap}.chat-form textarea{flex:1;min-width:0;resize:vertical;min-height:44px;max-height:132px;border:1px solid var(--tt-border);border-radius:6px;padding:10px;font:inherit;font-size:16px;background:var(--tt-bg);color:var(--tt-primary)}.composer-row>button{border:0;background:var(--tt-primary);color:var(--tt-on-primary,#fff);font:inherit;font-size:12px;padding:8px 12px;border-radius:6px;cursor:pointer;min-height:44px}.composer-row>button:disabled{opacity:.5;cursor:default}button:focus-visible,textarea:focus-visible{outline:2px solid var(--tt-accent);outline-offset:2px}
.composer-row .voice-inline :deep(.vb) { width: 44px; height: 44px; }
.composer-row .voice-inline:not(.recording) :deep(.voice-status) { display: none; }
.composer-row .voice-inline.recording { order: 1; width: 100%; }
</style>

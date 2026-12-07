<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import { useVoiceInput } from '@/composables/useVoiceInput'
import { ref, watch } from 'vue'
const props=withDefaults(defineProps<{lang?:string;modelValue?:string;maxLength?:number;disabled?:boolean;showError?:boolean;/** Icon only while idle; the status text still shows while listening or connecting. */compact?:boolean}>(),{maxLength:4000,disabled:false,showError:true,compact:false})
const emit=defineEmits<{(e:'start'):void;(e:'result',text:string,isFinal:boolean):void;(e:'end'):void;(e:'error',message:string):void;(e:'active',value:boolean):void;(e:'update:modelValue',text:string):void}>()
const draftError=ref('')
let base=''
const {supported,listening,processing,error,cancel,toggle}=useVoiceInput({
  get lang() { return props.lang || locale.value },
  onState:phase=>{if(phase==='connecting'){draftError.value='';base=props.modelValue??''}emit('active',phase!=='idle')},
  onStart:()=>emit('start'),
  onResult:(text,final)=>{
    if(props.disabled)return
    if(props.modelValue!==undefined){
      const joined=base+(base&&text&&!/\s$/.test(base)?' ':'')+text
      const limit=Math.max(1,props.maxLength)
      emit('update:modelValue',joined.slice(0,limit))
      if(joined.length>limit)draftError.value=(locale.value==='zh-CN'?`输入最多 ${limit} 字，已保留可填入的文字，请核对后发送`:`Input is limited to ${limit} characters. Review the retained text before sending.`)
    }
    emit('result',text,final)
  },
  onEnd:()=>emit('end'),onError:message=>emit('error',message),
})
watch(()=>props.disabled,disabled=>{if(disabled)cancel()},{flush:'sync'})
</script>
<template><div class="voice-control"><button v-if="supported" type="button" class="vb" :class="{listening,processing}" :aria-pressed="listening" :aria-label="listening?t('结束语音输入并检查文字'):t('开始语音输入')" :title="processing?t('正在连接或识别语音'):listening?t('点击结束，然后核对文字'):t('点击开始说话')" :disabled="processing||disabled" @click="toggle" @keydown.escape="cancel"><svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg><span v-if="listening" class="vb-wave"/></button><button v-if="listening||processing" type="button" class="voice-cancel" @click="cancel">{{ t("取消") }}</button><span v-if="!compact||listening||processing||error" class="voice-status" role="status">{{ listening?t('说完点击结束'):processing?t('正在连接或识别…'):error?t('可继续键入'):supported?t('点击说话'):t('请键入文字') }}</span><span v-if="draftError||(showError&&error)" class="voice-error" role="alert">{{ draftError||error }}</span></div></template>
<style scoped>
.voice-control{flex-wrap:wrap;max-width:100%;min-width:0}.voice-error{flex-basis:100%;font-size:11px;line-height:1.7;color:var(--tt-danger);overflow-wrap:anywhere}.vb:disabled{opacity:.5;cursor:default}
.voice-control{display:inline-flex;align-items:center;gap:8px}.voice-status{font-size:10px;color:var(--tt-text-secondary);white-space:nowrap}.voice-cancel{border:0;background:none;color:var(--tt-text-secondary);font-size:11px;cursor:pointer}.vb{position:relative;display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;flex-shrink:0;border:1px solid var(--tt-border);background:var(--tt-surface);color:var(--tt-text-secondary);border-radius:7px;cursor:pointer;touch-action:none;user-select:none}.vb:hover{border-color:var(--tt-ink);color:var(--tt-ink)}.vb.listening{background:var(--tt-primary);border-color:var(--tt-primary);color:var(--tt-on-primary)}.vb.processing{opacity:.65}.vb-wave{position:absolute;inset:-4px;border-radius:11px;border:2px solid var(--tt-accent);animation:vb-pulse 1.2s ease-out infinite}@keyframes vb-pulse{0%{opacity:.7;transform:scale(.96)}100%{opacity:0;transform:scale(1.15)}}@media(prefers-reduced-motion:reduce){.vb-wave{animation:none}}
</style>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { t } from '@/i18n'
import { useStartGuide, type GuideTip } from './startGuide'

/**
 * Explains a screen the first time the user lands on it: what the page is for, what to do, and
 * what the Agent does here. Shown once per user and page; the "?" button opens it again.
 */
const props = defineProps<{ id: string; title: string; purpose: string; steps: string[]; agent?: string }>()
const guide = useStartGuide()
const open = ref(false), button = ref<HTMLButtonElement | null>(null)
const tip = () => ('page:' + props.id) as GuideTip

function show() { open.value = true; void nextTick(() => button.value?.focus()) }
function close() { open.value = false; guide.markTip(tip()) }
function onKey(event: KeyboardEvent) { if (open.value && event.key === 'Escape') close() }
watch(() => [props.id, guide.state.uid], () => { if (guide.state.uid && !guide.tipSeen(tip())) show() }, { immediate: true })
window.addEventListener('keydown', onKey)
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <button type="button" class="page-guide-help" :aria-label="t('这个页面怎么用', 'How this page works')" @click="show"><b aria-hidden="true">?</b><span>{{ t('怎么用', 'How this works') }}</span></button>
  <Teleport to="body">
    <div v-if="open" class="page-guide-backdrop" @click.self="close">
      <section class="page-guide" role="dialog" aria-modal="true" :aria-labelledby="'page-guide-' + id">
        <span class="page-guide-eyebrow">{{ t('这个页面', 'On this page') }}</span>
        <h2 :id="'page-guide-' + id">{{ title }}</h2>
        <p>{{ purpose }}</p>
        <ol><li v-for="item in steps" :key="item">{{ item }}</li></ol>
        <p v-if="agent" class="page-guide-agent"><strong>{{ t('Sense 会做的事', 'What Sense does') }}</strong>{{ agent }}</p>
        <button ref="button" type="button" class="btn primary" @click="close">{{ t('知道了，开始', 'Got it') }}</button>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.page-guide-help{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--tt-border);background:var(--tt-surface);color:var(--tt-text-secondary);border-radius:999px;padding:4px 11px 4px 5px;font:500 12px var(--tt-font-sans);cursor:pointer;flex:none}
.page-guide-help b{display:grid;place-items:center;width:20px;height:20px;border-radius:50%;background:var(--tt-primary);color:var(--tt-on-primary);font-size:11px}
.page-guide-help:hover,.page-guide-help:focus-visible{color:var(--tt-ink);border-color:var(--tt-primary)}
.page-guide-backdrop{position:fixed;inset:0;z-index:3000;display:grid;place-items:center;padding:20px;background:rgb(28 14 8 / .45)}
.page-guide{width:min(460px,100%);max-height:calc(100vh - 40px);overflow:auto;background:var(--tt-surface);color:var(--tt-ink);border-radius:12px;padding:24px 24px 20px;box-shadow:0 18px 50px rgb(28 14 8 / .25);font-family:var(--tt-font-sans)}
.page-guide-eyebrow{font-size:11px;letter-spacing:.06em;color:var(--tt-accent-ink);font-weight:650;text-transform:uppercase}
.page-guide h2{font-size:20px;line-height:1.4;margin:6px 0 8px}
.page-guide p{font-size:13px;line-height:1.75;color:var(--tt-text-secondary);margin:0 0 12px}
.page-guide ol{margin:0 0 14px;padding-left:20px;display:grid;gap:7px;font-size:13px;line-height:1.7}
.page-guide-agent{display:grid;gap:3px;padding:10px 12px;border-radius:8px;background:var(--tt-surface-soft)}
.page-guide-agent strong{font-size:12px;color:var(--tt-ink)}
.page-guide .btn{width:100%;min-height:44px;justify-content:center;border:0;border-radius:8px;background:var(--tt-primary);color:var(--tt-on-primary);font:600 14px var(--tt-font-sans);cursor:pointer}
</style>

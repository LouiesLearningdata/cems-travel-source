<template>
  <div class="route-sheet" role="dialog" :aria-label="tr('前往方式')">
    <header>
      <div>
        <span class="rs-kicker">{{ tr('怎么去') }}</span>
        <strong>{{ targetName }}</strong>
      </div>
      <button type="button" class="rs-close" @click="emit('close')" :aria-label="tr('关闭')">✕</button>
    </header>

    <p v-if="note" class="rs-note">{{ note }}</p>

    <ul v-if="options.length">
      <li v-for="opt in options" :key="opt.id" :class="{ active: selectedId === opt.id }">
        <button type="button" @click="emit('select', opt)">
          <span class="rs-emoji">{{ opt.emoji }}</span>
          <span class="rs-body">
            <span class="rs-label">
              {{ tr(opt.label) }}
              <em v-if="recommendedId === opt.id">{{ tr('· 推荐') }}</em>
            </span>
            <span class="rs-meta">
              <b>{{ durationText(opt) }}</b>
              <span>{{ distanceText(opt) }}</span>
              <span v-if="opt.costText">{{ opt.costText }}</span>
              <span v-if="opt.source === 'estimate'" class="rs-est">{{ tr('直线估算') }}</span>
            </span>
            <span v-if="opt.lines.length" class="rs-lines">{{ opt.lines.join(' → ') }}</span>
            <span v-if="opt.summary" class="rs-summary">{{ opt.summary }}</span>
          </span>
          <span class="rs-check">{{ selectedId === opt.id ? '✓' : '' }}</span>
        </button>
        <a v-if="navigationUrls[opt.id]" :href="navigationUrls[opt.id]" target="_blank" rel="noopener noreferrer">{{ tr('在 Google Maps 中导航 →') }}</a>
      </li>
    </ul>
    <p v-else-if="loading" class="rs-empty" role="status">{{ tr('正在算路…', 'Calculating routes…') }}</p>
    <div v-if="missingModes.length" class="rs-fallback">
      <strong>{{ tr('在 Google Maps 中打开', 'Open in Google Maps') }}</strong>
      <div><a v-for="mode in missingModes" :key="mode.id" :href="navigationUrls[mode.id]" target="_blank" rel="noopener noreferrer">{{ tr(mode.label, mode.en) }}</a></div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { computed } from 'vue'
import type { TripOption } from '@/utils/route'
import { formatShortDistance, formatShortDuration } from '@/utils/tripProgress'

const props = withDefaults(
  defineProps<{
    targetName: string
    options: TripOption[]
    selectedId?: string | null
    /** LLM 推荐的那一种：UI 打「推荐」标记，用户仍可自选 */
    recommendedId?: string | null
    loading?: boolean
    navigationUrls?: Record<string,string>
    note?: string
  }>(),
  { selectedId: null, recommendedId: null, loading: false, note: '', navigationUrls:()=>({}) }
)

const emit = defineEmits<{
  (e: 'select', option: TripOption): void
  (e: 'close'): void
}>()

const missingModes = computed(() => [
  { id: 'walk', label: '步行', en: 'Walking' },
  { id: 'transit', label: '公共交通', en: 'Transit' },
  { id: 'car', label: '驾车', en: 'Driving' },
].filter(mode => props.navigationUrls[mode.id] && !props.options.some(option => option.id === mode.id)))

function durationText(o: TripOption): string {
  return o.durationSeconds ? formatShortDuration(o.durationSeconds) : '—'
}
function distanceText(o: TripOption): string {
  return formatShortDistance(o.distanceMeters)
}
</script>

<style scoped>
.route-sheet {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 900;
  background: var(--tt-surface);
  border-radius: 16px 16px 0 0;
  box-shadow: 0 -10px 30px rgba(0, 0, 0, 0.18);
  padding: 14px 14px calc(14px + env(safe-area-inset-bottom, 0px));
  max-height: 82%;
  overflow-y: auto;
}
header {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.rs-kicker {
  display: block;
  font-size: 11px;
  letter-spacing: 0.08em;
  color: var(--tt-primary, var(--tt-primary));
  font-weight: 800;
}
header strong {
  font-size: 15px;
}
.rs-close {
  margin-left: auto;
  border: none;
  background: none;
  font-size: 16px;
  color: var(--tt-text-muted);
  cursor: pointer;
  min-width: 44px;
  min-height: 44px;
}
.rs-note {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--tt-text-secondary);
}
ul {
  list-style: none;
  margin: 10px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
li button {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--tt-border, #ebe3e0);
  border-radius: 12px;
  background: var(--tt-surface);
  cursor: pointer;
  text-align: left;
  min-height: 64px;
}
li.active button {
  border-color: var(--tt-primary, var(--tt-primary));
  background: var(--tt-primary-soft);
}
.rs-emoji {
  font-size: 22px;
}
.rs-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.rs-label {
  font-size: 14px;
  font-weight: 700;
}
.rs-label em {
  font-style: normal;
  font-size: 11px;
  color: var(--tt-primary, var(--tt-primary));
}
.rs-meta {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--tt-text-secondary);
}
.rs-meta b {
  color: var(--tt-ink);
}
.rs-est {
  color: var(--tt-text-muted);
}
.rs-lines,
.rs-summary {
  font-size: 11px;
  color: var(--tt-text-muted);
  overflow-wrap: anywhere;
}
.rs-check {
  color: var(--tt-primary, var(--tt-primary));
  font-weight: 800;
  width: 20px;
  text-align: center;
}
.rs-empty {
  margin: 12px 0 0;
  font-size: 13px;
  color: var(--tt-text-secondary);
}
.route-sheet li>a, .rs-fallback a { display: inline-flex; align-items: center; min-height: 44px; padding: 6px 12px; color: var(--tt-primary); font-size: 13px; text-decoration: underline; }
.rs-fallback { margin-top: 10px; color: var(--tt-ink); font-size: 13px; }
.rs-fallback div { display: flex; flex-wrap: wrap; gap: 7px; }
.rs-fallback a { border: 1px solid var(--tt-border); border-radius: 8px; text-decoration: none; }
header strong { overflow-wrap: anywhere; }
</style>

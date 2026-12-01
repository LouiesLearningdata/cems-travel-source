<template>
  <div class="style-picker">
    <div v-if="prompt" class="sp-prompt">✨ {{ prompt }}</div>

    <div class="sp-grid">
      <button
        v-for="s in list"
        :key="s.key"
        type="button"
        class="sp-card"
        :class="{ active: modelValue === s.key }"
        @click="$emit('update:modelValue', s.key)"
      >
        <span class="sp-label">{{ tr(s.label) }}</span>
        <span class="sp-desc">{{ tr(s.desc) }}</span>
        <span class="sp-meta">{{ tr('约') }} {{ s.dailyPoiCount }} {{ tr('个/天 ·') }} {{ s.activeHours[0] }}–{{ s.activeHours[1] }}</span>
      </button>
    </div>

    <div v-if="followups && followups.length" class="sp-followups">
      <span v-for="(f, i) in followups" :key="i" class="sp-followup">💬 {{ f }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { computed } from 'vue'
import { TRIP_STYLES, type TripStyleDef } from '@/constants'

const props = withDefaults(
  defineProps<{
    modelValue: string
    prompt?: string
    followups?: string[]
    styles?: TripStyleDef[]
  }>(),
  { prompt: '', followups: () => [], styles: undefined }
)

defineEmits<{ (e: 'update:modelValue', v: string): void }>()

const list = computed(() => props.styles || TRIP_STYLES)
</script>

<style scoped>
.style-picker {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.sp-prompt {
  font-size: 14px;
  font-weight: 600;
  color: var(--tt-ink, #222);
  background: var(--tt-primary-soft, rgba(255, 56, 92, 0.08));
  border-radius: var(--tt-radius-md, 12px);
  padding: 10px 14px;
}
.sp-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 10px;
}
.sp-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: left;
  padding: 14px;
  border: 1.5px solid var(--tt-border, #ebe3e0);
  border-radius: var(--tt-radius-lg, 16px);
  background: var(--tt-surface, #fff);
  cursor: pointer;
  transition: border-color var(--tt-transition-fast, 0.15s ease), box-shadow var(--tt-transition-fast, 0.15s ease);
}
.sp-card:hover {
  border-color: var(--tt-primary-border, rgba(255, 56, 92, 0.3));
  box-shadow: var(--tt-shadow-hover, 0 4px 12px rgba(0, 0, 0, 0.08));
}
.sp-card.active {
  border-color: var(--tt-primary, var(--tt-primary));
  background: var(--tt-primary-soft, rgba(255, 56, 92, 0.06));
}
.sp-label {
  font-size: 15px;
  font-weight: 700;
  color: var(--tt-ink, #222);
}
.sp-desc {
  font-size: 12px;
  color: var(--tt-text-secondary, #717171);
  line-height: 1.5;
}
.sp-meta {
  font-size: 11px;
  color: var(--tt-text-muted, #b0b0b0);
  margin-top: 2px;
}
.sp-followups {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.sp-followup {
  font-size: 12px;
  color: var(--tt-text-secondary, #717171);
  background: var(--tt-surface-hover, #f2f0ee);
  border-radius: var(--tt-radius-full, 9999px);
  padding: 4px 10px;
}
</style>

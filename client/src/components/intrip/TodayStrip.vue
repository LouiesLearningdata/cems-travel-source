<template>
  <div class="today-strip">
    <div class="today-head">
      <button v-if="days && days.length > 1" type="button" class="day-step" :disabled="pos <= 0" :aria-label="tr('前一天')" @click="step(-1)">‹</button>
      <span class="today-day">{{ tr('第') }} {{ dayIndex }} {{ tr('天') }}</span>
      <span class="today-date">{{ date }}</span>
      <span class="today-count">{{ items.length }} {{ tr('站') }}</span>
      <button v-if="days && days.length > 1" type="button" class="day-step" :disabled="pos >= days.length - 1" :aria-label="tr('后一天')" @click="step(1)">›</button>
    </div>
    <nav v-if="days && days.length > 1" class="day-tabs" :aria-label="tr('切换查看日期')">
      <button
        v-for="d in days"
        :key="d.date"
        type="button"
        class="day-tab"
        :class="{ 'is-active': d.date === date, 'is-empty': !d.count }"
        :aria-current="d.date === date ? 'date' : undefined"
        @click="emit('select-day', d.date)"
      >
        <strong>{{ tr('第') }} {{ d.index }} {{ tr('天') }}</strong>
        <span>{{ d.date.slice(5) }} · {{ d.count }} {{ tr('站') }}</span>
      </button>
    </nav>
    <ol v-if="!summaryOnly && items.length" class="today-list">
      <li v-for="(it, i) in items" :key="it.id" :class="{ 'is-done': it.done }">
        <span class="today-idx">{{ i + 1 }}</span>
        <span class="today-emoji">{{ emoji(it.category) }}</span>
        <span class="today-name">{{ it.content }}</span>
        <span v-if="it.done" class="today-done">✓</span>
      </li>
    </ol>
    <p v-if="!items.length" class="today-empty">{{ days && days.length ? tr('这一天还没有安排，可切换到其他日期查看。') : tr('今天还没有安排，从下面的「附近」挑一个加进来。') }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import type { ItineraryCategory } from '@/stores/group'

const props = defineProps<{
  date: string
  dayIndex: number
  /** done 由 visit_status 推导：已去/跳过的站打勾，方便一眼看出今天的进度 */
  items: { id: number; content: string; category: ItineraryCategory; done?: boolean }[]
  /** 行前预览时传入整趟旅程的日期，用于切换查看不同天；旅行中不传 */
  summaryOnly?: boolean
  days?: { date: string; index: number; count: number }[]
}>()
const emit = defineEmits<{ 'select-day': [date: string] }>()
const pos = computed(() => props.days?.findIndex((d) => d.date === props.date) ?? -1)
function step(delta: number) {
  const next = props.days?.[pos.value + delta]
  if (next) emit('select-day', next.date)
}

const CAT_EMOJI: Record<string, string> = {
  attraction: '🏛️',
  food: '🍽️',
  accommodation: '🏨',
  transport: '🚆',
  note: '📝',
}
function emoji(category: ItineraryCategory): string {
  return CAT_EMOJI[category] ?? '📍'
}
</script>

<style scoped>
.today-strip {
  padding: 12px 14px;
  border-bottom: 1px solid var(--tt-border, #ebe3e0);
  background: var(--tt-surface);
}
.today-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  font-size: 12px;
  color: var(--tt-text-secondary);
}
.today-day {
  font-size: 13px;
  font-weight: 800;
  color: var(--tt-ink);
}
.today-list {
  list-style: none;
  margin: 10px 0 0;
  padding: 0;
  display: flex;
  gap: 8px;
  overflow-x: auto;
}
.today-list li {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border: 1px solid var(--tt-border, #ebe3e0);
  border-radius: 999px;
  white-space: nowrap;
  font-size: 12px;
}
.today-list li.is-done {
  background: #f4f8f5;
  border-color: #cfe3d4;
  color: #6f8a76;
}
.today-idx {
  font-weight: 800;
  color: var(--tt-primary, var(--tt-primary));
}
.today-done {
  color: #2d7a41;
  font-weight: 800;
}
.day-step {
  border: 1px solid var(--tt-border, #ebe3e0);
  background: var(--tt-surface);
  color: var(--tt-ink);
  width: 44px;
  height: 44px;
  border-radius: 999px;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}
.day-step:disabled {
  opacity: 0.35;
  cursor: default;
}
.day-tabs {
  display: flex;
  gap: 6px;
  margin-top: 10px;
  overflow-x: auto;
  scrollbar-width: thin;
}
.day-tab {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-height: 44px;
  padding: 6px 12px;
  border: 1px solid var(--tt-border, #ebe3e0);
  border-radius: 10px;
  background: var(--tt-surface);
  color: var(--tt-text-secondary);
  font-size: 11px;
  cursor: pointer;
}
.day-tab strong {
  font-size: 12px;
  color: var(--tt-ink);
}
.day-tab.is-empty {
  opacity: 0.6;
}
.day-tab.is-active {
  border-color: var(--tt-ink);
  background: var(--tt-ink);
  color: #fff;
  opacity: 1;
}
.day-tab.is-active strong {
  color: #fff;
}
.today-empty {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--tt-text-muted);
}
</style>

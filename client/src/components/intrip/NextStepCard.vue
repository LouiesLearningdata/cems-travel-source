<template>
  <section class="next-step" :aria-label="tr('当前进度与下一步')">
    <div class="ns-progress">
      <div class="ns-bar" role="progressbar" :aria-valuenow="progress.done" :aria-valuemin="0" :aria-valuemax="progress.total">
        <span :style="{ width: percent + '%' }" />
      </div>
      <span class="ns-count">{{ tr('今天') }} {{ progress.done }}/{{ progress.total }} {{ tr('站') }}</span>
    </div>

    <div v-if="nextItem" class="ns-main">
      <div class="ns-info">
        <span class="ns-kicker">{{ tr('下一步') }}</span>
        <strong class="ns-name">{{ nextItem.content }}</strong>
        <p v-if="leg" class="ns-leg">
          <span class="ns-mode">{{ leg.modeLabel }}</span>
          <span>{{ leg.durationSeconds ? formatShortDuration(leg.durationSeconds) : '' }}</span>
          <span v-if="leg.distanceMeters">{{ formatShortDistance(leg.distanceMeters) }}</span>
          <span v-if="leg.costText">{{ leg.costText }}</span>
          <span v-if="leg.source === 'estimate'" class="ns-est">{{ tr('估算') }}</span>
        </p>
        <p v-else class="ns-leg is-empty">{{ tr('还没选前往方式，问助手或点「换方式」看看') }}</p>
        <DirectionsLink :target="navigationTarget" />
      </div>
      <div class="ns-actions">
        <button type="button" class="is-primary"  :disabled="busy || readOnly" @click="emit('arrive', nextItem)">{{ tr('已到达') }}</button>
        <button type="button"  :disabled="busy || readOnly" @click="emit('skip', nextItem)">{{ tr('跳过') }}</button>
        <button type="button" :disabled="busy" @click="emit('change-leg', nextItem)">{{ tr('换方式') }}</button>
      </div>
    </div>

    <p v-else class="ns-finished">
      {{ progress.total ? tr('今天的安排都走完了 🎉') : tr('今天还没有安排，去下面挑个地方加进来') }}
    </p>
  </section>
</template>

<script setup lang="ts">
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { computed } from 'vue'
import DirectionsLink from '@/components/common/DirectionsLink.vue'
import type { TravelItineraryItem } from '@/stores/group'
import { formatShortDistance, formatShortDuration, type DayProgress, type TripLeg } from '@/utils/tripProgress'

const props = defineProps<{
  progress: DayProgress
  leg: TripLeg | null
  busy?: boolean
  readOnly?: boolean
}>()

const emit = defineEmits<{
  (e: 'arrive', item: TravelItineraryItem): void
  (e: 'skip', item: TravelItineraryItem): void
  (e: 'change-leg', item: TravelItineraryItem): void
}>()

const nextItem = computed(() => props.progress.nextItem)
const navigationTarget = computed(() => ({
  name: nextItem.value?.content || '',
  latitude: typeof nextItem.value?.detail?.lat === 'number' ? nextItem.value.detail.lat : null,
  longitude: typeof nextItem.value?.detail?.lon === 'number' ? nextItem.value.detail.lon : null,
}))
const percent = computed(() =>
  props.progress.total ? Math.round((props.progress.done / props.progress.total) * 100) : 0
)
</script>

<style scoped>
.next-step {
  padding: 12px 14px;
  border-bottom: 1px solid var(--tt-border, #ebe3e0);
  background: var(--tt-surface-soft);
}
.ns-progress {
  display: flex;
  align-items: center;
  gap: 10px;
}
.ns-bar {
  flex: 1;
  height: 6px;
  border-radius: 999px;
  background: var(--tt-primary-soft);
  overflow: hidden;
}
.ns-bar span {
  display: block;
  height: 100%;
  background: var(--tt-primary);
  transition: width 0.3s ease;
}
.ns-count {
  font-size: 12px;
  color: var(--tt-text-secondary);
  white-space: nowrap;
}
.ns-main {
  margin-top: 10px;
  display: flex;
  gap: 12px;
  align-items: flex-start;
}
.ns-info {
  flex: 1;
  min-width: 0;
}
.ns-kicker {
  font-size: 11px;
  letter-spacing: 0.08em;
  color: var(--tt-primary);
  font-weight: 800;
}
.ns-name {
  display: block;
  font-size: 16px;
  font-weight: 800;
  margin-top: 2px;
  overflow-wrap: anywhere;
}
.ns-leg {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--tt-text-secondary);
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.ns-leg.is-empty {
  color: var(--tt-text-muted);
}
.ns-mode {
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--tt-primary-soft);
  color: var(--tt-primary);
  font-weight: 700;
}
.ns-est {
  color: var(--tt-text-muted);
}
.ns-actions {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ns-actions button {
  min-height: 34px;
  padding: 0 12px;
  font-size: 12px;
  font-weight: 700;
  border-radius: 8px;
  border: 1px solid var(--tt-border, #ebe3e0);
  background: var(--tt-surface);
  cursor: pointer;
  white-space: nowrap;
}
.ns-actions button.is-primary {
  background: var(--tt-primary);
  border-color: transparent;
  color: var(--tt-on-primary);
}
.ns-actions button:disabled {
  opacity: 0.6;
  cursor: progress;
}
.ns-finished {
  margin: 10px 0 0;
  font-size: 13px;
  color: var(--tt-text-secondary);
}
@media (max-width: 480px) {
  .ns-actions {
    flex-direction: row;
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  .ns-actions button {
    min-height: 44px;
    flex: 1 1 auto;
  }
}
</style>

<template>
  <div class="pick-hint" role="status">
    <p class="pick-hint-title">{{ title }}</p>
    <p v-if="hint" class="pick-hint-desc">{{ hint }}</p>
    <div class="pick-hint-actions">
      <button v-if="pickMode" type="button" class="is-primary" @click="emit('confirm')">{{ tr('用地图中心作为我的位置') }}</button>
      <template v-else>
        <button type="button" @click="emit('start')">{{ tr('手动选点') }}</button>
        <button type="button" @click="emit('retry')">{{ tr('重新定位') }}</button>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
const props = withDefaults(defineProps<{ reason?: string | null; pickMode?: boolean }>(), {
  reason: null,
  pickMode: false,
})

const emit = defineEmits<{
  (e: 'start'): void
  (e: 'confirm'): void
  (e: 'retry'): void
}>()

import { computed } from 'vue'

/** iOS Safari 首次会静默拒绝定位，这里给出可操作的下一步，而不是只说「定位失败」 */
const title = computed(() => props.reason || '暂时取不到你的位置')
const hint = computed(() =>
  /权限|被拒绝|denied/i.test(title.value)
    ? '浏览器或系统拒绝了定位授权。可以在系统设置里允许本站定位，或直接用地图选点继续。'
    : '也可以直接用地图选点继续搜索。'
)
</script>

<style scoped>
.pick-hint {
  border: 1px dashed var(--tt-border, #ebe3e0);
  border-radius: var(--tt-radius-md, 12px);
  padding: 14px;
  background: var(--tt-surface-soft, #f7f5f3);
}
.pick-hint-title {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
}
.pick-hint-desc {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--tt-text-secondary);
}
.pick-hint-actions {
  margin-top: 10px;
  display: flex;
  gap: 8px;
}
button {
  font-size: 12px;
  font-weight: 600;
  border-radius: 8px;
  padding: 6px 12px;
  border: 1px solid var(--tt-border, #ebe3e0);
  background: var(--tt-surface);
  cursor: pointer;
}
button.is-primary {
  background: var(--tt-primary, var(--tt-primary));
  border-color: transparent;
  color: var(--tt-on-primary);
}
</style>

<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import ActionButton from '@/components/common/ActionButton.vue'
const props = defineProps<{ items: { id: number; content: string; sort_order: number }[] }>()
defineEmits<{ open: [] }>()
const ordered = computed(() => [...props.items].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id))
</script>
<template>
  <section class="day-summary" :aria-label="t('当天安排', 'Day overview')">
    <ol v-if="ordered.length"><li v-for="item in ordered" :key="item.id"><span>{{ item.content }}</span></li></ol>
    <p v-else>{{ t('当天还没有保存安排。', 'No arrangements saved for this day.') }}</p>
    <ActionButton variant="primary" @click="$emit('open')">{{ t('进入旅行工作台', 'Open trip workspace') }}</ActionButton>
  </section>
</template>
<style scoped>
.day-summary{padding:18px 0 3px;border-top:1px solid var(--tt-border,#DFDFD8)}.day-summary ol{counter-reset:stop;list-style:none;padding:0;margin:0 0 20px}.day-summary li{display:flex;align-items:flex-start;gap:12px;padding:12px 0;border-bottom:1px solid var(--tt-border,#DFDFD8);font-size:14px;line-height:1.65;color:var(--tt-ink,#16284B)}.day-summary li::before{counter-increment:stop;content:counter(stop);display:grid;place-items:center;flex:none;width:25px;height:25px;background:var(--tt-bg,#F4F2EA);border-radius:50%;font-size:11px}.day-summary li span{overflow-wrap:anywhere;white-space:pre-wrap}.day-summary p{font-size:13px;color:var(--tt-muted,#627084);line-height:1.8;margin:0 0 18px}
</style>

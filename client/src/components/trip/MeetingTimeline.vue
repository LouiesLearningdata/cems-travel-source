<template>
  <div class="meeting-timeline">
    <div class="mt-head">{{ scope === 'mine' ? tr('我的交通与住宿时间') : tr('团队交通与住宿时间') }}</div>
    <el-empty v-if="!items.length" :description="tr('暂无机票/酒店记录')" :image-size="60" />
    <div v-for="b in items" :key="b.id" class="mt-item">
      <div class="mt-time">{{ b.start_time || '—' }}</div>
      <div class="mt-main">
        <span class="mt-who">{{ nicknameOf(b.user_id) }}</span>
        <span class="mt-title">{{ b.title || b.location || typeLabel(b.type) }}</span>
      </div>
      <span class="mt-type">{{ typeIcon(b.type) }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useTripRuntime } from './tripRuntime'
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { computed } from 'vue'
import { memberNickname, bookingTypeIcon as typeIcon, bookingTypeLabel as typeLabel } from '@/constants'

const props = defineProps<{
  scope?: 'team' | 'mine'
  members: { uid: string; nickname: string }[]
}>()

const runtime = useTripRuntime(), store = runtime.trip
const items = computed(() => store.timeline.filter(b => props.scope !== 'mine' || b.user_id === runtime.auth.uid))

const nicknameOf = (id: string) => memberNickname(props.members, id)
</script>

<style scoped>
.meeting-timeline {
  border: 1px solid var(--tt-border-light);
  border-radius: var(--tt-radius-lg);
  padding: 14px;
  background: var(--tt-surface);
}
.mt-head {
  font-size: 14px;
  font-weight: 700;
  margin-bottom: 10px;
}
.mt-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
  border-bottom: 1px dashed var(--tt-border-light);
  font-size: 13px;
}
.mt-time {
  color: var(--tt-ink);
  font-weight: 600;
  min-width: 110px;
  font-size: 12px;
}
.mt-main {
  flex: 1;
  min-width: 0;
}
.mt-who {
  font-weight: 600;
  margin-right: 6px;
}
.mt-title {
  color: var(--tt-text-secondary);
}
.mt-type {
  font-size: 16px;
}
.mt-item{flex-wrap:wrap;gap:8px}.mt-title{overflow-wrap:anywhere}.mt-time{min-width:0}
</style>

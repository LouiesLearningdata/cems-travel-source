<template>
  <div class="trip-banner" role="region" :aria-label="t('旅行中入口')">
    <span class="tb-dot" aria-hidden="true" />
    <div class="tb-text">
      <strong>{{ t("旅行中 · 第") }} {{ dayIndex }} {{ t("天") }}</strong>
      <span>{{ todayCount ? `今天还有 ${todayCount} 站` : t('今天还没安排') }}</span>
    </div>
    <el-button type="primary" size="small" @click="enter">{{ t("进入旅行中 →") }}</el-button>
  </div>
</template>

<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import { useRouter } from 'vue-router'
import { ElButton } from 'element-plus'

const props = defineProps<{ proposalId: number; dayIndex: number; todayCount: number }>()

const router = useRouter()
function enter() {
  router.push(`/trip/${props.proposalId}/live`)
}
</script>

<style scoped>
.trip-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  margin-bottom: 12px;
  border-radius: var(--tt-radius-md, 12px);
  background: var(--tt-surface-soft);
  border: 1px solid #ffd9e1;
}
.tb-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--tt-primary);
  box-shadow: 0 0 0 4px rgba(255, 56, 92, 0.15);
}
.tb-text {
  flex: 1;
  display: flex;
  align-items: baseline;
  gap: 10px;
  font-size: 13px;
}
.tb-text strong {
  font-weight: 800;
}
.tb-text span {
  color: var(--tt-text-secondary);
}
</style>

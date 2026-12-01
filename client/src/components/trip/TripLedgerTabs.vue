<template>
  <div class="trip-ledger-tabs">
    <el-tabs v-model="active">
      <el-tab-pane :label="t('💸 记账')" name="expense">
        <LedgerExpenseTab :proposal-id="proposalId" :members="members" />
      </el-tab-pane>
      <el-tab-pane :label="t('✈️ 机票 / 酒店')" name="booking">
        <LedgerBookingTab :proposal-id="proposalId" :members="members" />
      </el-tab-pane>
      <el-tab-pane :label="t('🤝 汇合时刻表')" name="timeline">
        <MeetingTimeline :members="members" />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import { ref } from 'vue'
import LedgerExpenseTab from './LedgerExpenseTab.vue'
import LedgerBookingTab from './LedgerBookingTab.vue'
import MeetingTimeline from './MeetingTimeline.vue'

defineProps<{
  proposalId: number
  members: { uid: string; nickname: string }[]
}>()

const active = ref('expense')
</script>

<style scoped>
.trip-ledger-tabs {
  padding: 4px 2px;
}
</style>

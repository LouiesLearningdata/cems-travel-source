<template>
  <div class="trip-workbench-view">
    <div class="twv-head">
      <el-button link @click="goBack">{{ groupId ? tr('‹ 返回群组') : tr('‹ 返回我的日程') }}</el-button>
      <el-button link @click="router.push('/home')">{{ tr('我的旅行') }}</el-button>
    </div>
    <TripWorkbench v-if="proposalId" :proposal-id="proposalId" :group-id="groupId" />
    <el-empty v-else :description="tr('参数缺失')" />
  </div>
</template>

<script setup lang="ts">
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import TripWorkbench from '@/components/trip/TripWorkbench.vue'

const route = useRoute()
const router = useRouter()

/** 群组提案从 /group/:id/trip/:proposalId 进入；个人提案走 /trip/:proposalId，此时没有群组 */
const groupId = computed(() => (route.params.id ? Number(route.params.id) : undefined))
const proposalId = computed(() => Number(route.params.proposalId))

function goBack() {
  if (groupId.value) router.push(`/group/${groupId.value}`)
  else router.push('/schedule')
}
</script>

<style scoped>
.trip-workbench-view {
  max-width: 1600px;
  margin: 0 auto;
  padding: 12px 8px;
}
.twv-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 14px;
}
.twv-head h2 {
  font-size: 20px;
  font-weight: 800;
  margin: 0;
}
</style>

<template>
  <div class="trip-workbench-view">
    <TripWorkbench v-if="proposalId" :proposal-id="proposalId" :group-id="groupId" />
    <el-empty v-else :description="tr('参数缺失')" />
  </div>
</template>

<script setup lang="ts">
import { t as tr } from '@/i18n'
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import TripWorkbench from '@/components/trip/TripWorkbench.vue'

const route = useRoute()

/** 群组提案从 /group/:id/trip/:proposalId 进入；个人提案走 /trip/:proposalId，此时没有群组 */
const groupId = computed(() => (route.params.id ? Number(route.params.id) : undefined))
const proposalId = computed(() => Number(route.params.proposalId))
</script>

<style scoped>
.trip-workbench-view {
  max-width: 1600px;
  margin: 0 auto;
  padding: 12px 8px;
}
</style>

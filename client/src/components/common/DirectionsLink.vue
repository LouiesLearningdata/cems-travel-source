<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import { computed } from 'vue'
import { navigationPath, type NavigationTarget } from '@/utils/navigation'
import TravelIcon from './TravelIcon.vue'

const props = withDefaults(defineProps<{ target: NavigationTarget; label?: string }>(), { label: '从当前位置出发' })
const to = computed(() => navigationPath(props.target))
</script>

<template>
  <RouterLink :to="to" class="directions-link" @click.stop>
    <TravelIcon name="compass" :size="16" />{{ t(label) }}
  </RouterLink>
</template>

<style scoped>
.directions-link{display:inline-flex;align-items:center;gap:7px;min-height:36px;padding:5px 0;color:var(--tt-primary);font:600 12px var(--tt-font-sans);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px;overflow-wrap:anywhere}
.directions-link:hover{text-decoration-thickness:2px}.directions-link:focus-visible{outline:2px solid var(--tt-accent);outline-offset:4px;border-radius:2px}
</style>

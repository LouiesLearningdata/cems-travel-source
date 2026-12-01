<script setup lang="ts">
import { t } from '@/i18n'
import TravelIcon from '@/components/common/TravelIcon.vue'
import { useStartGuide, type GuideTip } from './startGuide'

const props = defineProps<{ tip: GuideTip; icon: string; title: string; points: string[] }>()
const guide = useStartGuide()
type IconName = InstanceType<typeof TravelIcon>['$props']['name']
const iconName = props.icon as IconName
</script>

<template>
  <aside v-if="!guide.tipSeen(props.tip)" class="guide-tip" role="note" :aria-label="props.title">
    <span class="guide-tip-icon"><TravelIcon :name="iconName" :size="19" /></span>
    <div class="guide-tip-body">
      <span class="guide-tip-eyebrow">{{ t('新手提示', 'Getting started') }}</span>
      <h2>{{ props.title }}</h2>
      <ul><li v-for="point in props.points" :key="point">{{ point }}</li></ul>
      <slot />
    </div>
    <button type="button" class="btn small" @click="guide.markTip(props.tip)">{{ t('知道了', 'Got it') }}</button>
  </aside>
</template>

<style scoped>
.guide-tip{display:grid;grid-template-columns:auto 1fr auto;gap:14px;align-items:start;margin:0 0 16px;padding:16px 18px;border:1px solid var(--tt-primary-border);border-radius:var(--tt-radius-lg);background:var(--tt-primary-soft);color:var(--tt-text)}
.guide-tip-icon{display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:var(--tt-surface);color:var(--tt-primary)}
.guide-tip-eyebrow{font-size:11px;letter-spacing:.06em;color:var(--tt-accent-ink);font-weight:650}
.guide-tip h2{font-size:16px;margin:2px 0 8px;color:var(--tt-primary)}
:slotted(.guide-tip-actions){display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.guide-tip ul{margin:0;padding-left:18px;display:grid;gap:5px;font-size:13px;line-height:1.7;color:var(--tt-text-secondary)}
@media(max-width:600px){.guide-tip{grid-template-columns:1fr;gap:10px}.guide-tip-icon{display:none}.guide-tip>.btn{justify-self:start}}
</style>

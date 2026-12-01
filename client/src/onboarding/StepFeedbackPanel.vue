<script setup lang="ts">
import {t} from '@/i18n'
import TravelIcon from '@/components/common/TravelIcon.vue'
import type {StepFeedback} from './stepFeedback'
defineProps<{value:StepFeedback}>()
</script>
<template><section class="onboarding-feedback" role="status" aria-live="polite"><TravelIcon name="check" :size="21"/><div><strong>{{ value.title }}</strong><p>{{ value.detail }}</p><p class="onboarding-feedback-next"><b>{{ t('接下来','Next') }} · </b>{{ value.next }}</p></div></section></template>
<style scoped>.onboarding-feedback{display:flex;align-items:flex-start;gap:14px;padding:20px 22px;margin:0 0 28px;border:1px solid var(--tt-border);border-left:3px solid var(--tt-accent);border-radius:6px;background:var(--tt-surface);color:var(--tt-primary)}.onboarding-feedback>svg{flex-shrink:0;margin-top:1px;color:var(--tt-success)}.onboarding-feedback strong{font-size:15px;line-height:1.65}.onboarding-feedback p{font-size:12px;line-height:1.9;margin:7px 0 0;color:var(--tt-text-secondary)}.onboarding-feedback .onboarding-feedback-next{color:var(--tt-primary)}@media(max-width:600px){.onboarding-feedback{padding:17px 15px;gap:11px}.onboarding-feedback strong{font-size:14px}}
</style>

<script setup lang="ts">
import { t } from '@/i18n'
withDefaults(defineProps<{ tagline?: boolean }>(), { tagline: true })
const base = import.meta.env.BASE_URL + 'brand/'
</script>

<template>
  <span class="cems-brand">
    <img class="cems-brand-light" :src="base + 'cems-travel.svg'" alt="" width="42" height="42" />
    <img class="cems-brand-dark" :src="base + 'cems-travel-inverse.svg'" alt="" width="42" height="42" />
    <span><strong>CEMS Travel</strong><small v-if="tagline">{{ t('交换的日子，一起去远方','Go further together during your exchange') }}</small></span>
  </span>
</template>

<style scoped>
.cems-brand{display:inline-flex;align-items:center;gap:9px;white-space:nowrap;color:var(--tt-ink)}
.cems-brand img{flex-shrink:0;display:block}
.cems-brand strong{display:block;font-family:'DM Sans',sans-serif;font-size:22px;font-weight:750;letter-spacing:-.035em;line-height:1.2}
.cems-brand small{display:block;font-size:9px;font-weight:400;color:var(--tt-text-secondary);margin-top:5px;letter-spacing:.06em}
.cems-brand .cems-brand-dark{display:none}
:global([data-theme='dark'] .cems-brand .cems-brand-light){display:none}
:global([data-theme='dark'] .cems-brand .cems-brand-dark){display:block}
@media(max-width:600px){.cems-brand img{width:34px;height:34px}.cems-brand strong{font-size:19px}.cems-brand small{font-size:8px;letter-spacing:0}}
</style>

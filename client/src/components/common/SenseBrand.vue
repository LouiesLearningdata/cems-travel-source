<script setup lang="ts">
/** SenseTrip brand: `wordmark` for headers and the top bar, `logo` (large illustration) for sign-in, welcome and loading. */
withDefaults(defineProps<{ variant?: 'wordmark' | 'logo' }>(), { variant: 'wordmark' })
</script>

<template>
  <img v-if="variant === 'logo'" class="sense-brand logo" src="/brand/sensetrip-logo.png" alt="SenseTrip" width="1128" height="1190" />
  <img v-else class="sense-brand wordmark" src="/brand/sensetrip-wordmark.png" alt="SenseTrip" width="1364" height="424" />
</template>

<style scoped>
.sense-brand{display:block;width:auto;object-fit:contain}
.wordmark{height:var(--tt-space-2xl)}
.logo{height:calc(var(--tt-space-5xl) * 3)}
@media(max-width:600px){.wordmark{height:calc(var(--tt-space-xl) + var(--tt-space-xs))}.logo{height:calc(var(--tt-space-5xl) * 2.5)}}
</style>

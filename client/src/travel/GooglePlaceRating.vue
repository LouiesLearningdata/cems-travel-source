<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '@/i18n'
import type { Place } from '../../../server/shared/travel'
import { googleRatingPlaceId, loadGoogleRatingWidgets, ratingWidgetTag } from './googleRatingPlace'

const props = defineProps<{ place: Place; destination: string }>()
const host = ref<HTMLElement>()
const status = ref<'waiting' | 'loading' | 'ready' | 'unavailable'>('waiting')
const controller = new AbortController()
let observer: IntersectionObserver | undefined
let loadTimer: number | undefined

async function showRating() {
  if (status.value !== 'waiting') return
  observer?.disconnect()
  status.value = 'loading'
  const { signal } = controller
  try {
    const placeId = await googleRatingPlaceId(props.place, props.destination, signal)
    if (!placeId) throw new Error('No verified Google place')
    signal.throwIfAborted()
    await loadGoogleRatingWidgets()
    signal.throwIfAborted()

    const widget = document.createElement(ratingWidgetTag)
    widget.setAttribute('orientation', 'horizontal')
    widget.setAttribute('truncation-preferred', '')
    const place = document.createElement('gmp-place-details-place-request')
    place.setAttribute('place', placeId)
    const attribution = document.createElement('gmp-place-attribution')
    attribution.setAttribute('light-scheme-color', 'gray')
    attribution.setAttribute('dark-scheme-color', 'white')
    widget.append(place, document.createElement('gmp-place-rating'), attribution)

    const unavailable = () => {
      window.clearTimeout(loadTimer)
      widget.remove()
      if (!signal.aborted) status.value = 'unavailable'
    }
    widget.addEventListener('gmp-error', unavailable, { once: true })
    widget.addEventListener('gmp-load', () => {
      window.clearTimeout(loadTimer)
      if (!signal.aborted) status.value = 'ready'
    }, { once: true })
    loadTimer = window.setTimeout(unavailable, 15000)
    host.value?.append(widget)
  } catch {
    if (!controller.signal.aborted) status.value = 'unavailable'
  }
}

onMounted(() => {
  if (!('IntersectionObserver' in window) || !host.value) {
    void showRating()
    return
  }
  observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) void showRating()
  })
  observer.observe(host.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  controller.abort()
  window.clearTimeout(loadTimer)
})
</script>

<template>
  <div class="place-google-rating" :data-rating-status="status">
    <div ref="host" class="rating-content"></div>
    <span v-if="status === 'unavailable'" class="rating-unavailable">{{ t('Google Maps 评分暂缺','Google Maps rating unavailable') }}</span>
  </div>
</template>

<style scoped>
.place-google-rating { position:relative; z-index:1; width:180px; max-width:100%; }
.rating-content { min-height:16px; width:100%; }
.rating-content :deep(gmp-advanced-place-details-compact) {
  display:block;
  width:100%;
  height:auto;
  margin:0;
  padding:0;
  border:0;
  background:transparent;
  color-scheme:light;
  --gmp-mat-color-surface:transparent;
  --gmp-mat-color-on-surface:var(--tt-text);
  --gmp-mat-color-on-surface-variant:var(--tt-text-secondary);
  --gmp-mat-font-body-small:500 12px/1.2 var(--tt-font-sans);
  --gmp-mat-font-label-large:600 11px/1.2 var(--tt-font-sans);
  --gmp-mat-spacing-extra-small:2px;
  --gmp-mat-spacing-small:4px;
  --gmp-mat-spacing-medium:6px;
  --gmp-mat-spacing-large:8px;
}
:global([data-theme='dark'] .rating-content gmp-advanced-place-details-compact) { color-scheme:dark; }
.place-google-rating[data-rating-status='unavailable'] .rating-content { display:none; }
.rating-unavailable { color:var(--tt-text-secondary); font-size:11px; }
</style>

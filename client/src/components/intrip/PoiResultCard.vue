<template>
  <article class="poi-card" :class="{ 'is-added': added, 'is-planned': Boolean(poi.inPlan) }">
    <div class="poi-photo" :aria-hidden="!photo">
      <img v-if="photo" :src="photo" :alt="poi.name" loading="lazy" @error="onPhotoError" />
      <span v-else class="poi-photo-empty">{{ kindEmoji }}</span>
    </div>

    <div class="poi-body">
      <header>
        <h3>{{ poi.name || tr('未命名地点') }}</h3>
        <span v-if="poi.inPlan" class="badge is-plan">{{ tr('已在计划 ·') }} {{ poi.inPlan.date.slice(5) }}</span>
        <span v-else-if="added" class="badge is-added">{{ tr('已加入今天') }}</span>
      </header>

      <p class="poi-meta">
        <span v-if="poi.rating">⭐ {{ poi.rating.toFixed(1) }}</span>
        <span v-if="poi.userRatingCount">({{ formatCount(poi.userRatingCount) }})</span>
        <span v-if="price">{{ price }}</span>
        <span v-if="poi.openNow === true" class="is-open">{{ tr('🟢 营业中') }}</span>
        <span v-else-if="poi.openNow === false" class="is-closed">{{ tr('⭕ 未营业') }}</span>
        <span>📍 {{ distanceText }}</span>
      </p>

      <p v-if="poi.reasonText" class="poi-reason">{{ poi.reasonText.split(' · ').map(segment => tr(segment)).join(' · ') }}</p>
      <p v-if="detail?.openingHoursText?.length" class="poi-hours">
        🕐 {{ detail.openingHoursText[0] }}
      </p>

      <footer>
        <a v-if="navigationUrl" :href="navigationUrl" target="_blank" rel="noopener noreferrer" class="ghost">{{ tr('导航', 'Navigate') }}</a>
        <button v-if="!readOnly" type="button" class="is-primary" :disabled="busy || adding || added || plannedToday" @click="emit('add', poi)">
          {{ adding ? tr('加入中…') : (added || plannedToday) ? tr('已加入今天') : tr('加入今天') }}
        </button>
        <a v-if="poi.googleMapsUri" :href="poi.googleMapsUri" target="_blank" rel="noopener" class="ghost"> {{ tr('在地图查看 ↗') }} </a>
        <button v-if="poi.placeId" type="button" class="ghost" @click="emit('detail', poi)">
          {{ expanded ? tr('收起') : tr('详情') }}
        </button>
      </footer>
    </div>
  </article>
</template>

<script setup lang="ts">
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { computed, ref } from 'vue'
import { directionsUrl } from '@/utils/navigation'
import { kindMeta, photoUrl, priceLabel, type PoiDetail } from '@/utils/places'
import { formatDistance } from '@/utils/geoLocation'
import type { ScoredPoi } from '@/utils/rankPoi'

const props = defineProps<{
  poi: ScoredPoi
  added?: boolean
  adding?: boolean
  detail?: PoiDetail | null
  expanded?: boolean
  readOnly?: boolean
  plannedToday?: boolean
  busy?: boolean
}>()

const emit = defineEmits<{
  (e: 'add', poi: ScoredPoi): void
  (e: 'detail', poi: ScoredPoi): void
}>()

/** 图片加载失败（Google 配额/代理异常）时退回 emoji 占位，不留破图 */
const navigationUrl = computed(() => props.poi.name.trim() ? directionsUrl({ name: props.poi.name, latitude: props.poi.lat, longitude: props.poi.lon, placeId: props.poi.placeId }, null) : '')
const photoBroken = ref(false)
const photo = computed(() => (photoBroken.value ? '' : photoUrl(props.poi.photoName)))
function onPhotoError() {
  photoBroken.value = true
}

const kindEmoji = computed(() => kindMeta(props.poi.kind).emoji)
const price = computed(() => priceLabel(props.poi.priceLevel))
const distanceText = computed(() => formatDistance(props.poi.distanceMeters))

function formatCount(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
}
</script>

<style scoped>
.poi-card {
  display: flex;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--tt-border, #ebe3e0);
  border-radius: var(--tt-radius-md, 12px);
  background: var(--tt-surface);
}
.poi-card.is-planned {
  border-color: #cfe3d4;
  background: #f6fbf7;
}
.poi-photo {
  flex: 0 0 76px;
  width: 76px;
  height: 76px;
  border-radius: 10px;
  overflow: hidden;
  background: var(--tt-surface-soft, #f7f5f3);
  display: grid;
  place-items: center;
  font-size: 26px;
}
.poi-photo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.poi-body {
  flex: 1;
  min-width: 0;
}
.poi-body header {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.poi-body h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
}
.badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
}
.badge.is-plan {
  background: #e3f2e6;
  color: #2d7a41;
}
.badge.is-added {
  background: #ffe6ec;
  color: var(--tt-primary, var(--tt-primary));
}
.poi-meta {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--tt-text-secondary);
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.poi-meta .is-open {
  color: #2d7a41;
}
.poi-reason,
.poi-hours {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--tt-text-muted);
}
.poi-body footer {
  margin-top: 10px;
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
button,
.ghost {
  font-size: 12px;
  font-weight: 600;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 6px 12px;
  border: 1px solid var(--tt-border, #ebe3e0);
  background: var(--tt-surface);
  cursor: pointer;
  text-decoration: none;
  color: inherit;
}
button.is-primary {
  background: var(--tt-primary, var(--tt-primary));
  border-color: transparent;
  color: var(--tt-on-primary);
}
button:disabled {
  opacity: 0.6;
  cursor: progress;
}
</style>

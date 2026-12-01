<template>
  <div class="place-card" :class="{ dragging }">
    <span v-if="draggable" class="pc-handle" :title="tr('拖动调整顺序')">⠿</span>
    <div class="pc-img-wrap">
      <img
        v-if="localImg"
        :src="localImg"
        :alt="place.name"
        loading="lazy"
        referrerpolicy="no-referrer"
        class="pc-img"
        @error="onImgError"
      />
      <span v-if="localImg && place.image_credit" class="pc-img-credit" :title="place.image_credit">{{ place.image_credit }}</span>
      <div v-if="!localImg" class="pc-img-ph">{{ catEmoji() }}</div>
    </div>
    <div class="pc-body">
      <div class="pc-name-row">
        <button type="button" class="pc-name" @click="$emit('select')">{{ place.name }}</button>
        <span v-if="place.visit_duration" class="pc-dur">⏱ {{ place.visit_duration }}</span>
      </div>
      <template v-if="place.intro">
        <p class="pc-intro" :class="{ open: introOpen }">{{ place.intro }}</p>
        <div class="pc-intro-meta">
          <button v-if="place.intro.length > 64" type="button" class="pc-more" :aria-expanded="introOpen" @click="introOpen = !introOpen">{{ introOpen ? tr('收起', 'Less') : tr('展开介绍', 'More') }}</button>
          <span v-if="place.intro_sources?.length" class="pc-sources">{{ tr('资料：', 'Sources: ') }}<a v-for="(s, i) in place.intro_sources" :key="s.url" :href="s.url" target="_blank" rel="noopener noreferrer">{{ host(s.url) }}{{ i < place.intro_sources.length - 1 ? '、' : '' }}</a></span>
        </div>
      </template>
      <p v-else-if="place.intro_loading" class="pc-intro loading" role="status">{{ tr('正在联网搜索这个地方的介绍…', 'Searching for an introduction…') }}</p>
      <p v-else-if="place.description" class="pc-desc">{{ place.description }}</p>
      <div v-if="place.transport_to_next" class="pc-transport"> {{ tr('⬇ 下一站：') }}{{ segmentLabel(place.transport_to_next) }}
      </div>
      <MountainTrailCard v-if="place.mountain_trail_id" :trail-id="place.mountain_trail_id" />
      <div class="pc-actions">
        <button class="pc-map" type="button" @click.stop="openMap">{{ tr('📍 在地图中打开') }}</button>
        <DirectionsLink :target="{name:place.name,latitude:place.lat,longitude:place.lon}" />
        <span v-if="place.tips" class="pc-tips">💡 {{ place.tips }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { ref, watch } from 'vue'
import DirectionsLink from '@/components/common/DirectionsLink.vue'
import MountainTrailCard from './MountainTrailCard.vue'
import { mapMarkerUrl } from '@/utils/mapLink'
import { segmentLabel } from '@/utils/transport'
import type { TransportSegment } from '@/utils/agentApi'

const props = withDefaults(
  defineProps<{
    place: {
      name: string
      category?: string
      description?: string
      visit_duration?: string
      tips?: string
      image_url?: string | null
      /** 自动补图的来源署名（Wikipedia / Google Maps 等），需随图显示 */
      image_credit?: string | null
      /** 联网搜索生成的景点介绍（特点与和城市的关系） */
      intro?: string | null
      intro_loading?: boolean
      intro_sources?: { title: string; url: string }[]
      lat?: number | null
      lon?: number | null
      /** 到下一个地点的当地交通方式 */
      transport_to_next?: TransportSegment | null
      /** 关联的瑞士山区徒步路线 id（来自 swiss-mountains 知识库） */
      mountain_trail_id?: string | null
    }
    draggable?: boolean
    dragging?: boolean
  }>(),
  { draggable: false, dragging: false }
)

defineEmits<{ (e: 'select'): void }>()
const localImg = ref(props.place.image_url)
watch(() => props.place.image_url, value => { localImg.value = value })
const introOpen = ref(false)
function host(url: string) { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' } }
function onImgError() {
  localImg.value = null
}

const CAT_EMOJI: Record<string, string> = {
  attraction: '🏛️',
  food: '🍽️',
  accommodation: '🏨',
  transport: '🚆',
  note: '📝',
}
function catEmoji() {
  return CAT_EMOJI[props.place.category || ''] || '📍'
}

function openMap() {
  const url = mapMarkerUrl({
    lat: props.place.lat ?? null,
    lon: props.place.lon ?? null,
    name: props.place.name,
  })
  window.open(url, '_blank', 'noopener')
}
</script>

<style scoped>
.place-card {
  display: flex;
  gap: 10px;
  padding: 8px;
  border: 1px solid var(--tt-border-light, #f5f0ee);
  border-radius: var(--tt-radius-md, 12px);
  background: var(--tt-surface, #fff);
}
.place-card.dragging {
  box-shadow: var(--tt-shadow-lg, 0 12px 32px rgba(0, 0, 0, 0.08));
}
.pc-handle {
  cursor: grab;
  color: var(--tt-text-muted, #b0b0b0);
  font-size: 16px;
  align-self: center;
}
.pc-img-wrap {
  width: 76px;
  height: 62px;
  border-radius: 8px;
  overflow: hidden;
  flex-shrink: 0;
  position: relative;
  background: var(--tt-surface-hover, #f2f0ee);
  display: flex;
  align-items: center;
  justify-content: center;
}
.pc-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.pc-img-credit {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 1px 4px;
  font-size: 9px;
  line-height: 1.4;
  color: #fff;
  background: rgba(0, 0, 0, 0.45);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pc-img-ph {
  font-size: 22px;
  opacity: 0.6;
}
.pc-body {
  flex: 1;
  min-width: 0;
}
.pc-name-row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  align-items: baseline;
}
.pc-name {
  font-weight: 700;
  font-size: 13px;
  color: var(--tt-ink, #222);
}
.pc-dur {
  font-size: 11px;
  color: var(--tt-text-muted, #b0b0b0);
  flex-shrink: 0;
}
.pc-desc {
  font-size: 12px;
  color: var(--tt-text-secondary, #717171);
  line-height: 1.5;
  margin: 3px 0 4px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.pc-transport {
  font-size: 11px;
  color: #0f8a6d;
  background: #e6f7f2;
  border-radius: 6px;
  padding: 3px 8px;
  margin-bottom: 5px;
  line-height: 1.5;
}
.pc-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.pc-map {
  border: none;
  background: var(--tt-primary-soft, rgba(255, 56, 92, 0.08));
  color: var(--tt-primary, var(--tt-primary));
  font-size: 11px;
  border-radius: 9999px;
  padding: 3px 10px;
  cursor: pointer;
}
.pc-tips {
  font-size: 11px;
  color: var(--tt-warning, #b85200);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pc-name{border:0;background:none;text-align:left;padding:0;cursor:pointer;font-family:inherit;overflow-wrap:anywhere;color:var(--tt-text)}
.place-card{border:0;padding:12px}.pc-actions{flex-wrap:wrap}.pc-map{min-height:32px;font-size:12px}.pc-tips{white-space:normal;font-size:12px}.pc-dur{font-size:12px;color:var(--tt-text-secondary)}.pc-name-row{flex-wrap:wrap}.pc-transport{font-size:12px;color:var(--tt-text-secondary);background:var(--tt-surface-soft)}
@media(max-width:420px){.pc-img-wrap{width:52px;height:52px}.pc-name{font-size:14px}}
.pc-intro{margin:4px 0 0;font-size:13px;line-height:1.75;color:var(--tt-ink-soft,#364662);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.pc-intro.open{display:block}
.pc-intro.loading{color:var(--tt-text-muted,#6c7482);background:linear-gradient(90deg,var(--tt-surface-soft,#f2f1ea),var(--tt-surface-hover,#ededE6),var(--tt-surface-soft,#f2f1ea));background-size:200% 100%;animation:pc-shine 1.6s linear infinite;border-radius:6px;padding:4px 8px}
@keyframes pc-shine{to{background-position:-200% 0}}
@media (prefers-reduced-motion:reduce){.pc-intro.loading{animation:none}}
.pc-intro-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;margin-top:2px;font-size:11px;color:var(--tt-text-muted,#6c7482)}
.pc-more{border:0;background:none;padding:0;font:inherit;font-size:12px;color:var(--tt-primary,#16284b);cursor:pointer;text-decoration:underline;text-underline-offset:2px}
.pc-sources a{color:inherit}
</style>

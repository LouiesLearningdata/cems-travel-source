<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import { computed, ref } from 'vue'
import geography from '@/data/europe-geography.json'
import { readyDestinations, type DestinationId } from '@/data/cems-destinations'
import TravelIcon from '@/components/common/TravelIcon.vue'
const props = withDefaults(defineProps<{ selected?: DestinationId; visibleIds?: DestinationId[]; compact?: boolean }>(), { compact: false })
const emit = defineEmits<{ select: [id: DestinationId] }>()
const zoom = ref(1)
const pins = computed(() => readyDestinations.filter(d => !props.visibleIds || props.visibleIds.includes(d.id)))
function point(id: DestinationId) {
  const location = geography.points[id]
  return { left: location[0] / 10 + '%', top: location[1] / 6.2 + '%' }
}
/** 瑞士整块国土可点（与瑞士标记等效），点了去看下面的山区路线 */
function onShapeClick(name: string) {
  if (name === 'Switzerland') emit('select', 'swiss')
}
</script>

<template>
  <section class="europe-map" :class="{ compact }" :aria-label="t('欧洲旅行地图')">
    <div class="map-heading"><span><TravelIcon name="globe" :size="15" />{{ t("欧洲旅行地图") }}</span><span class="map-note">{{ t("从已整理的指南出发") }}</span></div>
    <div class="map-viewport">
      <div class="map-drawing" :style="{ transform: 'scale(' + zoom + ')' }">
        <svg class="country-map" viewBox="0 0 1000 620" role="img" :aria-label="t('欧洲地理背景；可点击巴塞罗那、瑞士和维也纳的目的地标记')">
          <path v-for="(line, i) in geography.meridians" :key="i" :d="line" class="meridian" />
          <path
            v-for="shape in geography.shapes"
            :key="shape.name"
            :d="shape.d"
            class="country-shape"
            :class="{ 'ready-country': shape.name === 'Switzerland' && pins.some(d => d.id === 'swiss'), 'pickable': shape.name === 'Switzerland' }"
            @click="onShapeClick(shape.name)"
          />
          <text v-for="label in geography.labels" :key="label.name" :x="label.x" :y="label.y" class="country-label">{{ t(label.name) }}</text>
          <text x="140" y="395" class="sea-label">{{ t("北 大 西 洋") }}</text><text x="530" y="590" class="sea-label">{{ t("地 中 海") }}</text>
        </svg>
        <button v-for="d in pins" :key="d.id" type="button" class="map-pin" :class="[d.id, { selected: selected === d.id }]" :style="point(d.id)" :aria-pressed="selected === d.id" :aria-label="t('选择') + t(d.name) + t('指南')" @click="$emit('select', d.id)">
          <span class="pin-dot" /><span class="pin-label">{{ t(d.name) }}<small>{{ t(d.kind) }}</small></span>
        </button>
      </div>
    </div>
    <div class="map-bottom"><span><i class="legend-dot" />{{ t("有起步指南") }}<span class="legend-muted">{{ t("其余地区逐步完善") }}</span></span><div class="map-zoom"><button type="button" :aria-label="t('缩小欧洲地图')" :disabled="zoom <= 1" @click="zoom = Math.max(1, zoom - .15)">−</button><button type="button" :aria-label="t('重置欧洲地图')" @click="zoom = 1"><TravelIcon name="compass" :size="16" /></button><button type="button" :aria-label="t('放大欧洲地图')" :disabled="zoom >= 1.45" @click="zoom = Math.min(1.45, zoom + .15)">+</button></div></div>
  </section>
</template>

<style scoped>
.europe-map{height:570px;background:var(--tt-map-ground);position:relative;overflow:hidden;border-radius:10px}
.map-heading{position:absolute;top:20px;left:22px;right:22px;display:flex;justify-content:space-between;align-items:center;gap:8px;z-index:2;font-size:11px;color:var(--tt-ink)}
.map-heading>span:first-child{display:flex;align-items:center;gap:7px;font-weight:700}.map-note{font-size:10px;color:var(--tt-text-secondary)}
.map-viewport{position:absolute;inset:40px 8px 34px;overflow:hidden;display:grid;place-items:center;container-type:size}
.map-drawing{position:relative;width:min(100cqw,161.29cqh);aspect-ratio:1000 / 620;transform-origin:50% 65%;transition:transform .3s ease}
.country-map{position:absolute;inset:0;width:100%;height:100%}
.country-shape{fill:var(--tt-map-land);stroke:var(--tt-map-border);stroke-width:1.1;stroke-linejoin:round}
.country-shape.ready-country{fill:var(--tt-accent)}
.country-shape.pickable{cursor:pointer}
.country-shape.pickable:hover{fill:var(--tt-accent);opacity:.85}
.meridian{fill:none;stroke:var(--tt-map-land);stroke-width:.7;opacity:.7}
.country-label{font:11px var(--tt-font-sans);fill:var(--tt-map-label);text-anchor:middle;letter-spacing:.06em}
.sea-label{font:10px var(--tt-font-sans);fill:var(--tt-map-label);text-anchor:middle;letter-spacing:.16em}
.map-pin{position:absolute;transform:translate(-50%,-50%);padding:12px;border:0;background:none;cursor:pointer;z-index:3;color:var(--tt-ink)}
.pin-dot{display:block;width:10px;height:10px;border:2px solid var(--tt-surface);border-radius:50%;background:var(--tt-ink);box-shadow:0 0 0 1px var(--tt-ink)}
.selected .pin-dot{background:var(--tt-accent);box-shadow:0 0 0 2px var(--tt-accent)}
.pin-label{display:block;position:absolute;background:var(--tt-surface);border-radius:5px;padding:9px 12px;white-space:nowrap;font:700 12px var(--tt-font-sans);text-align:left;line-height:1.4;box-shadow:0 3px 8px rgb(22 40 75 / .06)}
.pin-label small{display:block;margin-top:4px;color:var(--tt-text-secondary);font-size:9px;font-weight:400}
.selected .pin-label{background:var(--tt-story);color:var(--tt-story-text)}.selected .pin-label small{color:#CFD9E7}
.barcelona .pin-label{right:33px;top:21px}.swiss .pin-label{right:25px;bottom:30px}.vienna .pin-label{left:28px;bottom:21px}
.map-bottom{position:absolute;bottom:17px;left:22px;right:22px;display:flex;justify-content:space-between;align-items:flex-end;gap:10px;font-size:10px;z-index:4;color:var(--tt-ink);pointer-events:none}
.map-bottom>span{background:var(--tt-surface);padding:6px 9px;border-radius:5px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.legend-dot{width:5px;height:5px;border-radius:50%;background:var(--tt-accent)}.legend-muted{color:var(--tt-text-secondary);margin-left:7px;font-size:9px}
.map-zoom{display:flex;flex-direction:column;gap:1px;pointer-events:auto}
.map-zoom button{display:grid;place-items:center;background:var(--tt-surface);border:0;color:var(--tt-ink);width:29px;height:30px;font-size:17px;cursor:pointer}.map-zoom button:disabled{color:var(--tt-text-muted);cursor:default}
.map-zoom button:first-child{border-radius:5px 5px 0 0}.map-zoom button:last-child{border-radius:0 0 5px 5px}.map-zoom button:hover:not(:disabled){background:var(--tt-accent-light)}
.compact{height:100%;min-height:180px}.compact .map-heading,.compact .map-bottom{display:none}.compact .map-viewport{inset:0}.compact .pin-label{padding:6px 9px;font-size:10px}.compact .pin-label small{display:none}.compact .barcelona .pin-label{right:auto;left:26px;top:16px}
@media(max-width:760px){.europe-map{height:465px}.map-heading{left:15px;right:15px;top:17px;font-size:10px}.map-note{font-size:9px}.map-viewport{inset:30px -35px 40px}.pin-label{font-size:11px;padding:8px 10px}.country-label{font-size:12px}.map-bottom{left:14px;right:14px;bottom:14px}.map-bottom>span{max-width:calc(100% - 43px);font-size:9px}.legend-muted{font-size:8px;margin-left:0}.compact .map-viewport{inset:0}.compact{min-height:220px;height:100%}}
@media(prefers-reduced-motion:reduce){.map-drawing{transition:none}}
</style>

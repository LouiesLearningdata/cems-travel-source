<template>
  <section class="drawer" :class="[ `is-${snap}`, { embedded } ]" :aria-label="tr('附近地点')">
    <button v-if="!embedded" class="drawer-handle" type="button" :aria-expanded="snap !== 'peek'" @click="cycle">
      <span class="grip" />
      <span class="handle-text">
        {{ handleText }}
      </span>
      <span class="handle-caret">{{ snap === 'full' ? '⌄' : '⌃' }}</span>
    </button>

    <div v-show="embedded || snap !== 'peek'" class="drawer-body">
      <div class="filters">
        <div class="chips" role="group" :aria-label="tr('地点分类')">
          <button
            v-for="k in kinds"
            :key="k.key"
            type="button"
            :aria-pressed="k.key === kind"
            @click="emit('update:kind', k.key)"
          >
            <span>{{ k.emoji }}</span>{{ tr(k.label) }}
          </button>
        </div>
        <div class="row">
          <div class="radii" role="group" :aria-label="tr('搜索半径')">
            <button
              v-for="r in radii"
              :key="r.value"
              type="button"
              :aria-pressed="r.value === radius"
              @click="emit('update:radius', r.value)"
            >
              {{ tr(r.label) }}
            </button>
          </div>
          <label class="switch">
            <input type="checkbox" :checked="openNow" @change="emit('update:openNow', !openNow)" /> {{ tr('只看营业中') }} </label>
        </div>
      </div>

      <p v-if="notice" class="notice">{{ notice }}</p>

      <div v-if="loading" class="skeletons" aria-busy="true">
        <div v-for="i in 3" :key="i" class="skeleton" />
      </div>

      <ul v-else class="results">
        <li v-for="poi in pois" :key="poi.placeId || poi.name">
          <PoiResultCard
            :poi="poi"
            :added="added.includes(poi.placeId)"
            :adding="addingId === poi.placeId"
            :read-only="readOnly"
            :planned-today="Boolean(date && poi.inPlan?.date === date)"
            :busy="busy"
            :detail="detailId === poi.placeId ? detail : null"
            :expanded="detailId === poi.placeId"
            @add="emit('add', $event)"
            @detail="emit('detail', $event)"
          />
        </li>
      </ul>
    </div>
  </section>
</template>

<script setup lang="ts">
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { computed } from 'vue'
import PoiResultCard from '@/components/intrip/PoiResultCard.vue'
import { POI_KIND_META, RADIUS_OPTIONS, type PoiDetail, type PoiKind } from '@/utils/places'
import type { ScoredPoi } from '@/utils/rankPoi'

const props = withDefaults(
  defineProps<{
    kind: PoiKind
    radius: number
    openNow: boolean
    pois: ScoredPoi[]
    loading?: boolean
    notice?: string | null
    added?: string[]
    date?: string
    addingId?: string | null
    detailId?: string | null
    detail?: PoiDetail | null
    embedded?: boolean
    readOnly?: boolean
    busy?: boolean
    snap?: 'peek' | 'half' | 'full'
  }>(),
  { loading: false, notice: null, added: () => [], addingId: null, detailId: null, detail: null, snap: 'half' }
)

const emit = defineEmits<{
  (e: 'update:kind', kind: PoiKind): void
  (e: 'update:radius', radius: number): void
  (e: 'update:openNow', value: boolean): void
  (e: 'update:snap', snap: 'peek' | 'half' | 'full'): void
  (e: 'add', poi: ScoredPoi): void
  (e: 'detail', poi: ScoredPoi): void
}>()

const kinds = POI_KIND_META
const radii = RADIUS_OPTIONS

const handleText = computed(() => {
  if (props.loading) return tr('正在搜索附近…')
  const label = tr(POI_KIND_META.find((k) => k.key === props.kind)?.label ?? '')
  return props.pois.length ? tf('{0} · 附近 {1} 个', [label,props.pois.length]) : tf('{0} · 暂无结果', [label])
})

/** 三档吸附：收起（只露标题）→ 半屏 → 全屏 */
function cycle() {
  const next = props.snap === 'peek' ? 'half' : props.snap === 'half' ? 'full' : 'peek'
  emit('update:snap', next)
}
</script>

<style scoped>
.drawer {
  background: var(--tt-surface);
  border-top: 1px solid var(--tt-border, #ebe3e0);
  border-radius: 16px 16px 0 0;
  box-shadow: 0 -8px 24px rgba(0, 0, 0, 0.12);
  display: flex;
  flex-direction: column;
  /* 三档高度：peek 只露把手，half 约 40%，full 铺满剩余空间 */
  height: 68px;
  transition: height 0.24s ease;
  flex: 0 0 auto;
}
.drawer.embedded { height: auto; border: 0; border-radius: 0; box-shadow: none; }
.drawer.embedded .drawer-body { overflow: visible; }
.drawer.is-half:not(.embedded) {
  height: 46vh;
}
.drawer.is-full:not(.embedded) {
  height: 78vh;
}
.drawer-handle {
  all: unset;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  cursor: pointer;
  box-sizing: border-box;
  width: 100%;
}
.grip {
  width: 36px;
  height: 4px;
  border-radius: 999px;
  background: #d8d0cc;
}
.handle-text {
  flex: 1;
  font-size: 13px;
  font-weight: 700;
}
.handle-caret {
  color: var(--tt-text-muted);
}
.drawer-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 14px 16px;
}
.filters {
  position: sticky;
  top: 0;
  background: var(--tt-surface);
  padding-bottom: 8px;
  z-index: 2;
}
.chips {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 6px;
}
.chips button,
.radii button {
  border: 1px solid var(--tt-border, #ebe3e0);
  background: var(--tt-surface);
  border-radius: 999px;
  padding: 6px 12px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  min-height: 44px;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.chips button[aria-pressed='true'],
.radii button[aria-pressed='true'] {
  background: var(--tt-primary, var(--tt-primary));
  border-color: transparent;
  color: var(--tt-on-primary);
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.radii {
  display: flex;
  gap: 6px;
}
.switch {
  font-size: 12px;
  color: var(--tt-text-secondary);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.notice {
  margin: 6px 0 10px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--tt-surface-soft, #f7f5f3);
  font-size: 12px;
  color: var(--tt-text-secondary);
}
.results {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.skeletons {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.skeleton {
  height: 100px;
  border-radius: 12px;
  background: linear-gradient(90deg, #f2efed 25%, #f9f7f6 37%, #f2efed 63%);
  background-size: 400% 100%;
  animation: shimmer 1.4s ease infinite;
}
@keyframes shimmer {
  0% {
    background-position: 100% 50%;
  }
  100% {
    background-position: 0 50%;
  }
}
</style>

<template>
  <section class="smx" :aria-label="t('瑞士山区徒步路线浏览')">
    <header class="smx-head">
      <div>
        <h3>{{ t("瑞士 · 山区徒步") }}</h3>
        <p> {{ t("数值来自格劳宾登州官方旅游局 graubuenden.ch；天气与缆车页为各缆车公司官方页面。") }} <span v-if="kb?.updatedAt">{{ t("数据更新于") }} {{ kb.updatedAt }}</span>
        </p>
      </div>
      <span class="smx-count">{{ totalTrails }} {{ t("条路线 ·") }} {{ regions.length }} {{ t("个地区") }}</span>
    </header>

    <div class="smx-regions" role="tablist" :aria-label="t('瑞士地区')">
      <button
        v-for="r in regions"
        :key="r.key"
        type="button"
        role="tab"
        class="smx-region"
        :class="{ active: activeRegion === r.key }"
        :aria-selected="activeRegion === r.key"
        @click="activeRegion = r.key"
      >
        <strong>{{ t(r.nameZh) }}<small v-if="locale==='zh-CN'">{{ r.nameLocal }}</small></strong>
        <span>{{ r.resorts.length }} {{ t("个山区 ·") }} {{ r.trailCount }} {{ t("条路线") }}</span>
      </button>
      <span class="smx-more">{{ t("其余各州将按同样流程陆续整理") }}</span>
    </div>

    <div class="smx-filters">
      <div class="smx-chips" role="group" :aria-label="t('按难度筛选')">
        <button
          v-for="opt in difficultyOptions"
          :key="opt.key"
          type="button"
          :aria-pressed="difficulty === opt.key"
          @click="difficulty = opt.key"
        >
          {{ t(opt.label) }}
        </button>
      </div>
      <label class="smx-search">
        <input v-model="query" type="search" :placeholder="t('找路线或山区名')" :aria-label="t('搜索路线')" maxlength="60" />
      </label>
      <label class="smx-sort"> {{ t("排序") }} <select v-model="sort" :aria-label="t('路线排序方式')">
          <option value="default">{{ t("推荐") }}</option>
          <option value="distance">{{ t("距离") }}</option>
          <option value="duration">{{ t("耗时") }}</option>
          <option value="gain">{{ t("爬升") }}</option>
        </select>
      </label>
    </div>

    <p v-if="!resortsOfActive.length" class="smx-empty">{{ t("这个筛选条件下暂无路线，换个难度或清空搜索试试。") }}</p>

    <div class="smx-resorts">
      <article v-for="resort in resortsOfActive" :key="resort.id" class="smx-resort">
        <button
          type="button"
          class="resort-head"
          :aria-expanded="expanded === resort.id"
          @click="toggleResort(resort.id)"
        >
          <strong>{{ t(resort.nameZh) }}<small v-if="locale==='zh-CN'">{{ resort.nameLocal }}</small></strong>
          <span class="resort-meta">
            {{ t(resort.townZh) }}
            <template v-if="resort.altBaseM && resort.altTopM">{{ t("· 缆车") }} {{ resort.altBaseM }}→{{ resort.altTopM }}m</template>
            · {{ matchedTrails(resort).length }} {{ t("条路线") }} </span>
          <span class="resort-tags">
            <i v-for="tag in (resort.tags || []).slice(0, 4)" :key="tag">{{ t(tag) }}</i>
          </span>
        </button>

        <div v-if="expanded === resort.id" class="resort-body">
          <p v-if="resort.introZh" class="resort-intro">{{ t(resort.introZh) }}</p>
          <p v-if="resort.accessZh" class="resort-access">🚆 {{ t(resort.accessZh) }}</p>

          <ul class="trail-list">
            <li v-for="trail in matchedTrails(resort)" :key="trail.id" class="trail-item">
              <div class="trail-row">
                <label class="trail-pick" :aria-label="t('选择') + t(trail.nameZh)">
                  <input v-model="picked" type="checkbox" :value="trail.id" />
                </label>
                <button type="button" class="trail-main" :aria-expanded="openTrail === trail.id" @click="openTrail = openTrail === trail.id ? '' : trail.id">
                  <span class="trail-badge" :class="badgeClass(trail.sac)">{{ sacLabel(trail.sac) }}</span>
                  <span class="trail-name">{{ t(trail.nameZh) }}<small v-if="locale==='zh-CN'">{{ trail.nameEn }}</small></span>
                  <span class="trail-figures">
                    <template v-if="trail.distanceKm">{{ trail.distanceKm }} km</template>
                    <template v-if="trail.durationHours">· {{ trail.durationHours }} h</template>
                    <template v-if="trail.elevationGainM != null">· ↑{{ Math.round(trail.elevationGainM) }} m</template>
                    <template v-if="trail.highestPointM">{{ t("· 最高") }} {{ Math.round(trail.highestPointM) }} m</template>
                  </span>
                </button>
              </div>
              <p v-if="trail.liftStation" class="trail-lift">🚠 {{ trail.liftStation }}</p>
              <MountainTrailCard v-if="openTrail === trail.id" :trail-id="trail.id" />
            </li>
          </ul>
        </div>
      </article>
    </div>

    <footer v-if="picked.length" class="smx-picked">
      <span>{{ t("已选") }} {{ picked.length }} {{ t("条路线") }}</span>
      <button type="button" class="smx-btn" @click="copyPicked">{{ t("复制清单") }}</button>
      <button type="button" class="smx-btn primary" @click="planWithPicked">{{ t("带着它们去规划") }}</button>
    </footer>
    <p v-if="copied" class="smx-toast" role="status">{{ t("已复制路线清单") }}</p>
  </section>
</template>

<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import MountainTrailCard from '@/components/trip/MountainTrailCard.vue'
import {
  loadSwissMountains,
  sacLabel,
  type SwissMountainKb,
  type SwissMountainResort,
  type MountainTrailLite,
} from '@/composables/useMountainKb'

const router = useRouter()
const kb = ref<SwissMountainKb | null>(null)
const activeRegion = ref('')
const expanded = ref('')
const openTrail = ref('')
const difficulty = ref<'all' | 'T1' | 'T2' | 'T3'>('all')
const query = ref('')
const sort = ref<'default' | 'distance' | 'duration' | 'gain'>('default')
const picked = ref<string[]>([])
const copied = ref(false)

const difficultyOptions = [
  { key: 'all' as const, label: '全部' },
  { key: 'T1' as const, label: 'T1 轻松' },
  { key: 'T2' as const, label: 'T2 中等' },
  { key: 'T3' as const, label: 'T3 有挑战' },
]

const regions = computed(() => {
  if (!kb.value) return []
  return [
    {
      key: kb.value.cantonNameLocal,
      nameZh: kb.value.cantonNameZh,
      nameLocal: kb.value.cantonNameLocal,
      resorts: kb.value.resorts,
      trailCount: kb.value.resorts.reduce((n, r) => n + r.trails.length, 0),
    },
  ]
})

const totalTrails = computed(() => regions.value.reduce((n, r) => n + r.trailCount, 0))
const resortsOfActive = computed<SwissMountainResort[]>(
  () => regions.value.find((r) => r.key === activeRegion.value)?.resorts ?? []
)

onMounted(async () => {
  kb.value = await loadSwissMountains()
  if (regions.value.length) activeRegion.value = regions.value[0].key
  // 默认展开第一个度假区，避免进入后一片空白
  if (resortsOfActive.value.length) expanded.value = resortsOfActive.value[0].id
})

function byDifficulty(t: MountainTrailLite) {
  return difficulty.value === 'all' || t.sac === difficulty.value
}
function byQuery(t: MountainTrailLite) {
  const q = query.value.trim().toLocaleLowerCase()
  if (!q) return true
  return [t.nameZh, t.nameEn, t.liftStation || '', ...(t.highlightsZh || [])]
    .join(' ')
    .toLocaleLowerCase()
    .includes(q)
}
function matchedTrails(resort: SwissMountainResort): MountainTrailLite[] {
  const list = resort.trails.filter((t) => byDifficulty(t) && byQuery(t))
  const value = (t: MountainTrailLite) =>
    sort.value === 'distance' ? t.distanceKm ?? 0
      : sort.value === 'duration' ? t.durationHours ?? 0
      : sort.value === 'gain' ? t.elevationGainM ?? 0
      : 0
  return sort.value === 'default' ? list : [...list].sort((a, b) => value(b) - value(a))
}

function toggleResort(id: string) {
  expanded.value = expanded.value === id ? '' : id
  openTrail.value = ''
}
function badgeClass(sac: string | null) {
  return sac === 'T1' ? 't1' : sac === 'T3' ? 't3' : 't2'
}
function pickedNames() {
  const all = kb.value?.resorts.flatMap((r) => r.trails) ?? []
  return picked.value
    .map((id) => all.find((t) => t.id === id))
    .filter(Boolean)
    .map((trail) => `${locale.value==='zh-CN'?trail!.nameZh:trail!.nameEn}｜${sacLabel(trail!.sac)}｜${trail!.distanceKm}km｜${trail!.durationHours}h`)
}
async function copyPicked() {
  try {
    await navigator.clipboard.writeText(pickedNames().join('\n'))
    copied.value = true
    setTimeout(() => (copied.value = false), 2400)
  } catch {
    copied.value = false
  }
}
function planWithPicked() {
  void router.push({ path: '/travel/new', query: { destination: 'swiss', trails: picked.value.join(',') } })
}
</script>

<style scoped>
.smx {
  margin-top: 22px;
  padding: 20px 22px;
  border: 1px solid var(--tt-border, #e8e6e3);
  border-radius: 12px;
  background: var(--tt-surface, #fff);
}
.smx-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
}
.smx-head h3 {
  margin: 0;
  font-size: 17px;
  font-weight: 750;
  letter-spacing: -0.02em;
}
.smx-head p {
  margin: 7px 0 0;
  font-size: 11px;
  line-height: 1.85;
  color: var(--tt-text-secondary, #717171);
  max-width: 44em;
}
.smx-count {
  font-size: 11px;
  color: var(--tt-text-secondary, #717171);
  white-space: nowrap;
}
.smx-regions {
  display: flex;
  align-items: stretch;
  gap: 10px;
  flex-wrap: wrap;
  margin: 16px 0 14px;
}
.smx-region {
  text-align: left;
  border: 1px solid var(--tt-border, #e8e6e3);
  border-radius: 10px;
  padding: 11px 14px;
  background: var(--tt-surface, #fff);
  cursor: pointer;
  min-width: 190px;
  color: var(--tt-ink, #222);
}
.smx-region:hover { background: var(--tt-surface-hover, #f7f5f3); }
.smx-region.active {
  border-color: var(--tt-primary, #ff385c);
  background: var(--tt-primary-soft, rgba(255, 56, 92, 0.08));
}
.smx-region strong {
  display: flex;
  align-items: baseline;
  gap: 7px;
  font-size: 13px;
  flex-wrap: wrap;
}
.smx-region strong small {
  font: 400 10px 'DM Sans', sans-serif;
  color: var(--tt-text-secondary, #717171);
}
.smx-region > span {
  display: block;
  margin-top: 5px;
  font-size: 11px;
  color: var(--tt-text-secondary, #717171);
}
.smx-more {
  align-self: center;
  font-size: 10px;
  color: var(--tt-text-muted, #909090);
}
.smx-filters {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--tt-border-light, #f0eeec);
}
.smx-chips { display: flex; gap: 5px; flex-wrap: wrap; }
.smx-chips button {
  border: 0;
  border-radius: 9999px;
  padding: 7px 13px;
  font: 500 12px var(--tt-font-sans, sans-serif);
  color: var(--tt-text-secondary, #717171);
  background: var(--tt-surface-hover, #f4f2f0);
  cursor: pointer;
  min-height: 32px;
}
.smx-chips button[aria-pressed='true'] {
  background: var(--tt-primary, #ff385c);
  color: #fff;
  font-weight: 650;
}
.smx-search { flex: 1; min-width: 160px; }
.smx-search input {
  width: 100%;
  border: 1px solid var(--tt-border, #e8e6e3);
  border-radius: 8px;
  padding: 8px 12px;
  font: 12px var(--tt-font-sans, sans-serif);
  color: var(--tt-ink, #222);
  min-height: 34px;
}
.smx-search input:focus { outline: 2px solid var(--tt-accent, #0f6fd6); outline-offset: 1px; }
.smx-sort {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 11px;
  color: var(--tt-text-secondary, #717171);
}
.smx-sort select {
  border: 1px solid var(--tt-border, #e8e6e3);
  border-radius: 8px;
  padding: 7px 9px;
  font: 12px var(--tt-font-sans, sans-serif);
  background: var(--tt-surface, #fff);
  color: var(--tt-ink, #222);
  min-height: 34px;
}
.smx-empty {
  padding: 34px 0;
  text-align: center;
  font-size: 12px;
  color: var(--tt-text-secondary, #717171);
}
.smx-resorts {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 12px;
}
.smx-resort {
  border: 1px solid var(--tt-border-light, #f0eeec);
  border-radius: 10px;
  overflow: hidden;
}
.resort-head {
  display: block;
  width: 100%;
  text-align: left;
  border: 0;
  background: var(--tt-surface, #fff);
  padding: 13px 15px;
  cursor: pointer;
  color: var(--tt-ink, #222);
}
.resort-head:hover { background: var(--tt-surface-hover, #f7f5f3); }
.resort-head strong {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 13px;
  flex-wrap: wrap;
}
.resort-head strong small {
  font: 400 10px 'DM Sans', sans-serif;
  color: var(--tt-text-secondary, #717171);
}
.resort-meta {
  display: block;
  margin-top: 5px;
  font-size: 11px;
  color: var(--tt-text-secondary, #717171);
}
.resort-tags { display: flex; gap: 5px; flex-wrap: wrap; margin-top: 7px; }
.resort-tags i {
  font-style: normal;
  font-size: 10px;
  padding: 2px 7px;
  border-radius: 9999px;
  background: var(--tt-surface-hover, #f4f2f0);
  color: var(--tt-text-secondary, #717171);
}
.resort-body {
  padding: 0 15px 14px;
  border-top: 1px solid var(--tt-border-light, #f0eeec);
}
.resort-intro,
.resort-access {
  font-size: 11px;
  line-height: 1.85;
  color: var(--tt-text-secondary, #717171);
  margin: 10px 0 0;
}
.trail-list { list-style: none; margin: 10px 0 0; padding: 0; }
.trail-item {
  padding: 9px 0;
  border-top: 1px dashed var(--tt-border-light, #f0eeec);
}
.trail-item:first-child { border-top: 0; }
.trail-row { display: flex; align-items: flex-start; gap: 8px; }
.trail-pick { display: flex; align-items: center; padding-top: 3px; }
.trail-pick input { width: 15px; height: 15px; accent-color: var(--tt-primary, #ff385c); cursor: pointer; }
.trail-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 9px;
  flex-wrap: wrap;
  border: 0;
  background: none;
  text-align: left;
  padding: 0;
  cursor: pointer;
  color: var(--tt-ink, #222);
  font-family: inherit;
}
.trail-badge {
  font-size: 10px;
  font-weight: 700;
  color: #fff;
  border-radius: 9999px;
  padding: 2px 8px;
  flex-shrink: 0;
}
.trail-badge.t1 { background: #2f9e6f; }
.trail-badge.t2 { background: #d98b1f; }
.trail-badge.t3 { background: #c9453d; }
.trail-name { font-size: 12px; font-weight: 650; }
.trail-name small {
  display: block;
  font: 400 10px 'DM Sans', sans-serif;
  color: var(--tt-text-secondary, #717171);
  margin-top: 2px;
}
.trail-figures {
  font-size: 11px;
  color: var(--tt-text-secondary, #717171);
  margin-left: auto;
  white-space: nowrap;
}
.trail-lift {
  margin: 4px 0 0 23px;
  font-size: 10px;
  color: var(--tt-text-secondary, #717171);
}
.smx-picked {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--tt-border-light, #f0eeec);
  font-size: 12px;
}
.smx-btn {
  border: 1px solid var(--tt-border, #e8e6e3);
  background: var(--tt-surface, #fff);
  border-radius: 9999px;
  padding: 8px 15px;
  font: 500 12px var(--tt-font-sans, sans-serif);
  color: var(--tt-ink, #222);
  cursor: pointer;
  min-height: 34px;
}
.smx-btn.primary {
  background: var(--tt-primary, #ff385c);
  border-color: var(--tt-primary, #ff385c);
  color: #fff;
  font-weight: 650;
}
.smx-toast {
  margin: 9px 0 0;
  font-size: 11px;
  color: #2f9e6f;
}
@media (max-width: 760px) {
  .smx { padding: 16px 15px; }
  .smx-head h3 { font-size: 15px; }
  .smx-region { min-width: 100%; }
  .trail-figures { margin-left: 0; }
}
</style>

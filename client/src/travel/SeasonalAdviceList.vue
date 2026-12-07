<script setup lang="ts">
import { t } from '@/i18n'
import type { SeasonalAdvice } from '../../../server/shared/seasonalAdvice'

defineProps<{ advice: SeasonalAdvice[] }>()
const label = (kind: SeasonalAdvice['kind']) =>
  kind === 'avoid' ? t('尽量避开', 'Better avoid') : kind === 'caution' ? t('注意', 'Heads-up') : t('最佳季节', 'Best season')
const monthText = (months: number[]) => months.map(m => t(m + ' 月', new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2020, m - 1, 1))))).join(t('、', ', '))
</script>

<template>
  <section v-if="advice.length" class="seasonal" :aria-label="t('季节提醒', 'Seasonal advice')">
    <h4>{{ t('这个时间去，要知道', 'Good to know for these dates') }}</h4>
    <article v-for="item in advice" :key="item.id" class="seasonal-item" :class="item.kind">
      <header>
        <span class="seasonal-kind">{{ label(item.kind) }}</span>
        <strong>{{ t(item.region.zh, item.region.en) }} · {{ monthText(item.months) }}</strong>
      </header>
      <p class="seasonal-title">{{ t(item.title.zh, item.title.en) }}</p>
      <p>{{ t(item.detail.zh, item.detail.en) }}</p>
      <p class="seasonal-action">→ {{ t(item.action.zh, item.action.en) }}</p>
      <p class="seasonal-sources">
        <template v-for="(source, index) in item.sources" :key="source.url"><a :href="source.url" target="_blank" rel="noopener noreferrer">{{ source.title }}</a><span v-if="index < item.sources.length - 1"> · </span></template>
        · {{ t('核实于', 'checked') }} {{ item.verifiedAt }}
      </p>
    </article>
  </section>
</template>

<style scoped>
.seasonal{display:grid;gap:8px;margin:10px 0;color:var(--tt-ink);text-align:left}
.seasonal h4{margin:0;font-size:.82rem}
.seasonal-item{display:grid;gap:4px;padding:10px 12px;border-radius:10px;border:1px solid #e4d9c3;background:#fbf7ec;font-size:.76rem;line-height:1.45}
.seasonal-item.avoid{border-color:#e9c3b0;background:#fbeee6}
.seasonal-item.best{border-color:#c4dccf;background:#eef6f1}
.seasonal-item header{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.seasonal-item p{margin:0}
.seasonal-kind{padding:1px 8px;border-radius:999px;background:#f6ead2;color:#7a5414;font-size:.68rem;font-weight:700}
.avoid .seasonal-kind{background:#f7d9ca;color:#913e19}
.best .seasonal-kind{background:#d6eadf;color:#2b5e4d}
.seasonal-title{font-weight:700}
.seasonal-action{color:#24426b}
.seasonal-sources{color:#586477;font-size:.7rem;overflow-wrap:anywhere}
.seasonal-sources a{color:#37567f;text-underline-offset:2px}
</style>

<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import { punctualityFor } from '../../../server/shared/punctuality'

const props = defineProps<{ leg: { mode: string; from: string; to: string } }>()
const entry = computed(() => punctualityFor(props.leg)[0])
const level = computed(() => !entry.value ? '' : entry.value.level === 'high' ? t('准点高', 'Very punctual') : entry.value.level === 'medium' ? t('准点一般', 'Fairly punctual') : t('常晚点', 'Often late'))
</script>

<template>
  <details v-if="entry" class="punctuality" :class="entry.level">
    <summary>
      <span class="punctuality-chip">⏱ {{ level }}</span>
      {{ t(entry.name.zh, entry.name.en) }} · {{ t('换乘至少留 ' + entry.transferMinutes + ' 分钟', 'leave ' + entry.transferMinutes + '+ min to change') }}
    </summary>
    <p>{{ t(entry.stat.zh, entry.stat.en) }}</p>
    <p>→ {{ t(entry.advice.zh, entry.advice.en) }}</p>
    <p class="punctuality-muted">
      <template v-for="(source, index) in entry.sources" :key="source.url"><a :href="source.url" target="_blank" rel="noopener noreferrer">{{ source.title }}</a><span v-if="index < entry.sources.length - 1"> · </span></template>
      · {{ t('预留时间是 Sense 按准点数据给的建议，不是运营方承诺', 'Buffers are Sense advice based on punctuality data, not operator promises') }}
    </p>
  </details>
</template>

<style scoped>
.punctuality{margin:0 13px 9px;border-radius:8px;background:var(--tt-surface-soft);font-size:.72rem;color:var(--tt-ink);line-height:1.45}
.punctuality summary{cursor:pointer;padding:6px 9px;color:#4a4f5a}
.punctuality summary:focus-visible{outline:2px solid #37567f;outline-offset:2px}
.punctuality p{margin:0;padding:0 9px 6px}
.punctuality-chip{display:inline-block;margin-right:4px;padding:0 6px;border-radius:999px;background:#e3ecf6;color:#24426b;font-weight:700}
.punctuality.low{background:#fbeee6}
.punctuality.low .punctuality-chip{background:#f7d9ca;color:#913e19}
.punctuality.high .punctuality-chip{background:#e2efe9;color:#2b5e4d}
.punctuality-muted{color:#586477;font-size:.68rem;overflow-wrap:anywhere}
.punctuality a{color:#37567f;text-underline-offset:2px}
</style>

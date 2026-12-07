<script setup lang="ts">
import { t } from '@/i18n'
import type { Bilingual } from '../../../server/shared/ticketApps'
import type { EmergencyPlaybook } from '../../../server/shared/emergencyPlaybooks'

defineProps<{ playbook: EmergencyPlaybook }>()
const tr = (text: Bilingual) => t(text.zh, text.en)
</script>

<template>
  <section class="emergency" :aria-label="t('应急指引','Emergency guide')">
    <header><span aria-hidden="true">🛟</span><strong>{{ tr(playbook.title) }} · {{ t('应急指引','What to do') }}</strong></header>
    <div>
      <span class="emergency-label">{{ t('现在就做','Do this now') }}</span>
      <ol><li v-for="step in playbook.now" :key="step.en">{{ tr(step) }}</li></ol>
    </div>
    <details>
      <summary>{{ t('你的权利','Your rights') }}</summary>
      <ul><li v-for="right in playbook.rights" :key="right.en">{{ tr(right) }}</li></ul>
      <p class="emergency-muted">{{ tr(playbook.scope) }}</p>
    </details>
    <div>
      <span class="emergency-label">{{ t('助手可以帮你','The assistant can') }}</span>
      <ul><li v-for="item in playbook.agentCan" :key="item.en">{{ tr(item) }}</li></ul>
    </div>
    <p class="emergency-muted">
      <template v-for="(source, index) in playbook.sources" :key="source.url"><a :href="source.url" target="_blank" rel="noopener noreferrer">{{ source.title }}</a><span v-if="index < playbook.sources.length - 1"> · </span></template>
      · {{ t('不是法律意见，以航司、运营方或平台答复为准。','Not legal advice — the airline, operator or platform decides.') }}
    </p>
  </section>
</template>

<style scoped>
.emergency{display:grid;gap:7px;margin-top:8px;padding:10px 12px;border:1px solid #e9c3b0;border-radius:11px;background:#fff8f3;color:var(--tt-ink);font-size:.76rem;line-height:1.45;text-align:left}
.emergency header{display:flex;gap:6px;align-items:center;font-size:.8rem}
.emergency ol,.emergency ul{margin:2px 0 0;padding-left:1.2em}
.emergency p{margin:0}
.emergency summary{cursor:pointer;font-weight:700}
.emergency summary:focus-visible{outline:2px solid #37567f;outline-offset:2px}
.emergency-label{display:block;color:#913e19;font-size:.7rem;font-weight:700}
.emergency-muted{color:#586477;font-size:.7rem;overflow-wrap:anywhere}
.emergency a{color:#37567f;text-underline-offset:2px}
</style>

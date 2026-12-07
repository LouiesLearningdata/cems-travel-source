<script setup lang="ts">
import { t } from '@/i18n'
import type { Bilingual, TicketAppAdvice } from '../../../server/shared/ticketApps'

defineProps<{ advice: TicketAppAdvice[]; heading?: boolean }>()
const tr = (text: Bilingual) => t(text.zh, text.en)
const role = (value: TicketAppAdvice['role']) =>
  value === 'buy' ? t('买这段票', 'Buy here') : value === 'compare' ? t('比价后再买', 'Compare first') : t('市内交通', 'City transit')
const payment = (value: TicketAppAdvice['app']['payment']['verdict']) =>
  value === 'app-needed' ? t('需提前买票', 'Buy before boarding') : value === 'tap-partly' ? t('部分可刷卡', 'Tap in places') : t('可直接刷卡', 'Tap to ride')
const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent
const ios = /iPhone|iPad|iPod/i.test(agent), android = /Android/i.test(agent)
</script>

<template>
  <section v-if="advice.length" class="ticket-apps" :aria-label="t('购票 App 建议', 'Ticket app advice')">
    <h4 v-if="heading">{{ t('出发前在这些 App 买票、注册', 'Buy and register in these apps before you go') }}</h4>
    <details v-for="item in advice" :key="item.app.id + item.role" class="ticket-app">
      <summary>
        <span class="ticket-app-name">📱 {{ item.app.name }}</span>
        <span class="ticket-app-role" :class="item.role">{{ role(item.role) }}</span>
        <span class="ticket-app-pay" :class="item.app.payment.verdict">💳 {{ payment(item.app.payment.verdict) }}</span>
        <span v-if="item.app.account.pitfall" class="ticket-app-flag">{{ t('出发前注意', 'Check before you go') }}</span>
        <span class="ticket-app-reason">{{ tr(item.reason) }}</span>
      </summary>
      <div class="ticket-app-body">
        <p class="ticket-app-covers">{{ tr(item.app.covers) }}</p>
        <div>
          <span class="ticket-app-label">{{ t('能不能直接刷银行卡', 'Can I just tap a bank card?') }}</span>
          <p>{{ tr(item.app.payment.text) }}</p>
        </div>
        <div>
          <span class="ticket-app-label">{{ t('怎么买更省', 'How to pay less') }}</span>
          <ul><li v-for="saving in item.app.savings" :key="saving.en">{{ tr(saving) }}</li></ul>
        </div>
        <div>
          <span class="ticket-app-label">{{ t('注册需要', 'Signing up needs') }}</span>
          <p>{{ tr(item.app.account.fields) }}</p>
          <p class="ticket-app-muted">{{ tr(item.app.account.guest) }}</p>
        </div>
        <p v-if="item.app.account.pitfall" class="ticket-app-pitfall">⚠ {{ tr(item.app.account.pitfall) }}</p>
        <div class="ticket-app-links">
          <a v-if="!android" :href="item.app.ios" target="_blank" rel="noopener noreferrer">App Store ↗</a>
          <a v-if="!ios" :href="item.app.android" target="_blank" rel="noopener noreferrer">Google Play ↗</a>
          <a :href="item.app.web" target="_blank" rel="noopener noreferrer">{{ t('官网', 'Website') }} ↗</a>
        </div>
        <p class="ticket-app-muted ticket-app-sources">
          {{ t('来源', 'Sources') }}:
          <template v-for="(source, index) in item.app.sources" :key="source.url"><a :href="source.url" target="_blank" rel="noopener noreferrer">{{ source.title }}</a><span v-if="index < item.app.sources.length - 1"> · </span></template>
          · {{ t('核实于', 'checked') }} {{ item.app.verifiedAt }}
        </p>
        <p class="ticket-app-muted">{{ t('注册由你本人在官方 App 完成，验证码和密码不经过 SenseTrip。', 'You sign up in the official app yourself — codes and passwords never pass through SenseTrip.') }}</p>
      </div>
    </details>
  </section>
</template>

<style scoped>
.ticket-apps{display:grid;gap:6px;padding:10px 13px;border-top:1px dashed var(--tt-border-strong);color:var(--tt-ink);text-align:left}
.ticket-apps h4{margin:0 0 2px;font-size:.78rem;font-weight:700}
.ticket-app{border:1px solid #e4d9c3;border-radius:9px;background:#fbf7ec}
.ticket-app summary{cursor:pointer;list-style:none;display:flex;flex-wrap:wrap;align-items:center;gap:4px 7px;padding:8px 10px;font-size:.76rem}
.ticket-app summary::-webkit-details-marker{display:none}
.ticket-app summary:focus-visible{outline:2px solid #37567f;outline-offset:2px;border-radius:9px}
.ticket-app-name{font-weight:700}
.ticket-app-role{padding:1px 7px;border-radius:999px;background:#e3ecf6;color:#24426b;font-size:.68rem;font-weight:600}
.ticket-app-role.compare{background:#f6ead2;color:#7a5414}
.ticket-app-role.city{background:#e2efe9;color:#2b5e4d}
.ticket-app-pay{padding:1px 7px;border-radius:999px;background:#eceae4;color:#4a4f5a;font-size:.68rem;font-weight:600}
.ticket-app-pay.tap{background:#e2efe9;color:#2b5e4d}
.ticket-app-flag{padding:1px 7px;border-radius:999px;background:#f7e1d6;color:#913e19;font-size:.68rem;font-weight:600}
.ticket-app-reason{flex-basis:100%;color:#586477;font-size:.72rem;overflow-wrap:anywhere}
.ticket-app-body{display:grid;gap:7px;padding:0 10px 10px;font-size:.74rem;line-height:1.45}
.ticket-app-body p,.ticket-app-body ul{margin:0}
.ticket-app-body ul{padding-left:1.1em}
.ticket-app-label{display:block;color:#586477;font-size:.68rem;font-weight:600;margin-bottom:2px}
.ticket-app-covers{font-weight:600}
.ticket-app-muted{color:#586477;font-size:.7rem}
.ticket-app-pitfall{padding:6px 8px;border-radius:7px;background:#fbeee6;color:#913e19}
.ticket-app-links{display:flex;flex-wrap:wrap;gap:10px}
.ticket-app-body a{color:#37567f;text-underline-offset:2px;overflow-wrap:anywhere}
.ticket-app-sources{overflow-wrap:anywhere}
</style>

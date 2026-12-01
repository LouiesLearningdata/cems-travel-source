<template>
  <div class="ledger-expense">
    <div class="expense-overview"><div><span>{{ scope === 'mine' ? tr('我的付款 · 人民币折算') : tr('团队支出 · 人民币折算') }}</span><strong>¥{{ (scope === 'mine' ? myPaid : teamTotal).toFixed(2) }}</strong></div><div><span>{{ tr('我的应摊 · 人民币折算') }}</span><strong>¥{{ myShare.toFixed(2) }}</strong></div><div><span>{{ myNet >= 0 ? tr('我的应收余额') : tr('我的应付余额') }}</span><strong>¥{{ Math.abs(myNet).toFixed(2) }}</strong></div></div>
    <div class="ledger-toolbar"><span>{{ scope === 'mine' ? tr('仅显示我付款或参与分摊的费用') : tr('一起花费，每一笔都有记录') }}</span><el-button type="primary" @click="editorOpen = !editorOpen">{{ editorOpen ? tr('收起表单') : tr('＋ 记一笔费用') }}</el-button></div>
    <!-- 新增费用 -->
    <div v-show="editorOpen" class="card">
      <h4 class="card-title"><TravelIcon name="wallet" :size="19" />{{ tr('记一笔费用') }}</h4>
      <div class="grid">
        <el-input v-model="form.title" :placeholder="tr('费用标题，如 圣母院门票')" />
        <el-select v-model="form.category" :placeholder="tr('类别')">
          <el-option v-for="c in EXPENSE_CATEGORIES" :key="c.key" :label="tr(c.label)" :value="c.key" />
        </el-select>
        <el-input-number v-model="form.amount" :min="0" :precision="2" :controls="false" :placeholder="tr('金额')" />
        <el-select v-model="form.currency">
          <el-option v-for="c in CURRENCY_OPTIONS" :key="c" :label="c" :value="c" />
        </el-select>
        <el-date-picker v-model="form.date" type="date" value-format="YYYY-MM-DD" :placeholder="tr('消费日期')" />
      </div>

      <div class="split">
        <div class="split-head">
          <span>{{ tr('参与分摊（') }}{{ selectedUids.length }} {{ tr('人）') }}</span>
          <el-radio-group v-model="splitMode" size="small">
            <el-radio-button value="equal">{{ tr('等额') }}</el-radio-button>
            <el-radio-button value="custom">{{ tr('自定义') }}</el-radio-button>
          </el-radio-group>
        </div>
        <div class="members">
          <el-checkbox v-for="m in members" :key="m.uid" v-model="picked[m.uid]">{{ m.nickname || tr('旅人') }}</el-checkbox>
        </div>
        <div v-if="splitMode === 'custom' && selectedUids.length" class="custom">
          <div v-for="uid in selectedUids" :key="uid" class="custom-row">
            <span>{{ nicknameOf(uid) }}</span>
            <el-input-number v-model="customShares[uid]" :min="0" :precision="2" :controls="false" size="small" />
          </div>
          <div class="custom-sum" :class="{ bad: Math.round(customSum * 100) !== Math.round(Number(form.amount) * 100) }"> {{ tr('合计') }} {{ form.currency }} {{ customSum.toFixed(2) }} {{ tr('/ 应为') }} {{ form.currency }} {{ Number(form.amount || 0).toFixed(2) }}
          </div>
        </div>
        <div v-else-if="selectedUids.length" class="custom-sum muted"> {{ tr('每人约') }} {{ form.currency }} {{ (Number(form.amount || 0) / selectedUids.length).toFixed(2) }}
        </div>
      </div>

      <el-button type="primary" :loading="saving" @click="submit">{{ tr('保存费用') }}</el-button>
    </div>

    <!-- 费用明细 -->
    <div class="card">
      <h4 class="card-title">{{ tr('费用明细（') }}{{ visibleExpenses.length }}）</h4>
      <el-empty v-if="!visibleExpenses.length" :description="tr('还没有费用记录')" />
      <div v-for="e in visibleExpenses" :key="e.id" class="item">
        <div class="item-main">
          <span class="item-cat"><TravelIcon :name="expenseIcon(e.category)" :size="19" /></span>
          <span class="item-title">{{ e.title }}</span>
          <span class="item-amount">{{ e.currency }} {{ e.amount }}</span>
        </div>
        <div class="item-sub">
          <span>{{ e.expense_date }} {{ tr('· 付款：') }}{{ nicknameOf(e.payer_id) }} {{ tr('· 分摊') }} {{ e.splits?.length || 0 }} {{ tr('人') }}</span>
          <el-button v-if="e.payer_id === uid" link size="small" type="danger" @click="remove(e)">{{ tr('删除') }}</el-button>
        </div>
      </div>
    </div>

    <!-- 结算建议 -->
    <div class="card">
      <h4 class="card-title"><TravelIcon name="book" :size="19" />{{ tr('结算建议（基准 CNY）') }}</h4>
      <template v-if="store.summary">
        <p class="settlement-note">{{ tr('以下是转账建议，不代表已经付款。金额采用账目中的固定参考汇率。') }}</p>
        <el-empty v-if="!visibleSettlements.length" :description="scope === 'mine' ? '暂无与我相关的转账建议' : '暂无转账建议'" />
        <div v-for="(s, i) in visibleSettlements" :key="i" class="settle-row">
          <span>{{ nicknameOf(s.from) }}</span>
          <span class="arrow">→</span>
          <span>{{ nicknameOf(s.to) }}</span>
          <span class="settle-amount">¥{{ s.amount_cny }}</span>
        </div>
      </template>
      <el-empty v-else :description="tr('暂无结算数据')" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { useTripRuntime } from './tripRuntime'
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import TravelIcon from '@/components/common/TravelIcon.vue'
function expenseIcon(category: string): 'coffee' | 'train' | 'bag' | 'compass' | 'wallet' {
  if (category === 'food') return 'coffee'
  if (category === 'transport') return 'train'
  if (category === 'accommodation' || category === 'shopping') return 'bag'
  if (category === 'attraction' || category === 'ticket') return 'compass'
  return 'wallet'
}

import { computed, reactive, ref, onMounted, watch } from 'vue'
import { ElMessage } from 'element-plus'
import type { TripExpense } from '@/stores/trip'
import { EXPENSE_CATEGORIES, CURRENCY_OPTIONS } from '@/constants'

const props = defineProps<{
  scope?: 'team' | 'mine'
  proposalId: number
  members: { uid: string; nickname: string }[]
}>()

const runtime = useTripRuntime(), store = runtime.trip
const uid = runtime.auth.uid
const editorOpen = ref(false)
const tripExpenses = computed(() => store.expenses.filter(e => e.proposal_id === props.proposalId))
const visibleExpenses = computed(() => tripExpenses.value.filter(e => props.scope !== 'mine' || e.payer_id === uid || e.splits?.some(s => s.user_id === uid)))
const visibleSettlements = computed(() => (store.summary?.settlements || []).filter(s => props.scope !== 'mine' || s.from === uid || s.to === uid))
const teamTotal = computed(() => tripExpenses.value.reduce((sum, e) => sum + Number(e.amount) * Number(e.rate), 0))
const myPaid = computed(() => tripExpenses.value.filter(e => e.payer_id === uid).reduce((sum, e) => sum + Number(e.amount) * Number(e.rate), 0))
const myShare = computed(() => tripExpenses.value.reduce((sum, e) => sum + (e.splits || []).filter(s => s.user_id === uid).reduce((n, s) => n + Number(s.share_amount) * Number(e.rate), 0), 0))
const myNet = computed(() => Number(store.summary?.net?.find(n => n.user_id === uid)?.net_cny ?? myPaid.value - myShare.value))

const form = reactive({
  title: '',
  category: 'food',
  amount: 0,
  currency: 'EUR',
  date: new Date().toISOString().slice(0, 10),
})
const splitMode = ref<'equal' | 'custom'>('equal')
const picked = reactive<Record<string, boolean>>({})
const customShares = reactive<Record<string, number>>({})
const saving = ref(false)

const selectedUids = computed(() => props.members.filter((m) => picked[m.uid]).map((m) => m.uid))
const customSum = computed(() => selectedUids.value.reduce((n, u) => n + (Number(customShares[u]) || 0), 0))

function nicknameOf(id: string) {
  return props.members.find((m) => m.uid === id)?.nickname || '旅人'
}
function catIcon(key: string) {
  return EXPENSE_CATEGORIES.find((c) => c.key === key)?.label.split(' ')[0] || '📝'
}

async function load() {
  try {
    await store.loadExpenses(props.proposalId)
  } catch (e: any) {
    ElMessage.error(e?.message || tr('费用加载失败'))
  }
}

async function submit() {
  if (!form.title.trim()) return ElMessage.warning(tr('请填写费用标题'))
  if (!(Number(form.amount) > 0)) return ElMessage.warning(tr('请填写金额'))
  if (!selectedUids.value.length) return ElMessage.warning(tr('请选择参与分摊的成员'))

  let splits: { user_id: string; share_amount: number }[]
  if (splitMode.value === 'custom') {
    if (Math.round(customSum.value * 100) !== Math.round(Number(form.amount) * 100)) {
      return ElMessage.warning(tr('自定义分摊合计与总额不一致'))
    }
    splits = selectedUids.value.map((u) => ({ user_id: u, share_amount: Number(customShares[u]) || 0 }))
  } else {
    const n = selectedUids.value.length
    const per = Math.floor((Number(form.amount) / n) * 100) / 100
    let acc = 0
    splits = selectedUids.value.map((u, i) => {
      const share = i === n - 1 ? Number((Number(form.amount) - acc).toFixed(2)) : per
      acc += share
      return { user_id: u, share_amount: share }
    })
  }

  saving.value = true
  try {
    await store.addExpense(
      {
        proposal_id: props.proposalId,
        title: form.title,
        category: form.category,
        amount: Number(form.amount),
        currency: form.currency,
        expense_date: form.date,
      },
      splits
    )
    ElMessage.success(tr('费用已记录'))
    editorOpen.value = false
    form.title = ''
    form.amount = 0
    Object.keys(customShares).forEach((k) => delete customShares[k])
  } catch (e: any) {
    ElMessage.error(e?.message || tr('保存失败'))
  } finally {
    saving.value = false
  }
}

async function remove(e: TripExpense) {
  try {
    await store.removeExpense(e.id!, props.proposalId)
    ElMessage.success(tr('已删除'))
  } catch (err: any) {
    ElMessage.error(err?.message || tr('删除失败'))
  }
}

watch(() => props.members, members => { members.forEach(m => { if (!(m.uid in picked)) picked[m.uid] = true }) }, { immediate: true })
onMounted(load)
</script>

<style scoped>
.ledger-expense {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.card {
  border: 1px solid var(--tt-border-light, #f5f0ee);
  border-radius: var(--tt-radius-lg, 16px);
  padding: 16px;
  background: var(--tt-surface, #fff);
}
.card-title {
  margin: 0 0 12px;
  font-size: 15px;
  font-weight: 700;
}
.grid {
  display: grid;
  grid-template-columns: 2fr 1fr 1fr 0.8fr 1fr;
  gap: 10px;
  margin-bottom: 14px;
}
.split {
  margin-bottom: 14px;
}
.split-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 8px;
}
.members {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.custom {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.custom-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
}
.custom-sum {
  font-size: 12px;
  color: var(--tt-success, #008a05);
}
.custom-sum.bad {
  color: var(--tt-danger, #c13515);
}
.muted {
  color: var(--tt-text-muted, #b0b0b0);
}
.item {
  padding: 8px 0;
  border-bottom: 1px solid var(--tt-border-light, #f5f0ee);
}
.item-main {
  display: flex;
  align-items: center;
  gap: 8px;
}
.item-title {
  flex: 1;
  font-size: 14px;
  font-weight: 600;
}
.item-amount {
  font-weight: 700;
  color: var(--tt-primary, var(--tt-primary));
}
.item-sub {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--tt-text-muted, #b0b0b0);
  margin-top: 2px;
}
.total {
  font-size: 14px;
  font-weight: 700;
  margin-bottom: 8px;
}
.settle-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  font-size: 13px;
}
.arrow {
  color: var(--tt-text-muted, #b0b0b0);
}
.settle-amount {
  margin-left: auto;
  font-weight: 700;
  color: var(--tt-primary, var(--tt-primary));
}
@media (max-width: 768px) {
  .grid {
    grid-template-columns: 1fr;
  }
}
.expense-overview{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;padding:24px;background:var(--tt-surface-soft);border-radius:16px}.expense-overview>div{display:flex;flex-direction:column;gap:10px}.expense-overview span{font-size:12px;color:var(--tt-text-secondary)}.expense-overview strong{font-size:26px;letter-spacing:-.6px;font-variant-numeric:tabular-nums}.ledger-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:8px 0}.ledger-toolbar>span,.settlement-note{font-size:13px;color:var(--tt-text-secondary);line-height:1.8}.grid>*{min-width:0}.grid .el-date-editor{width:100%}.item-sub{color:var(--tt-text-secondary);gap:8px;line-height:1.7}.item-title{overflow-wrap:anywhere}.item-main,.item-sub{flex-wrap:wrap}.split-head{gap:12px;flex-wrap:wrap}.muted{color:var(--tt-text-secondary)}
@media(max-width:600px){.expense-overview{padding:18px;grid-template-columns:1fr;gap:18px}.expense-overview>div{flex-direction:row;justify-content:space-between;align-items:center;gap:12px}.expense-overview strong{font-size:22px}}

.expense-overview{padding:26px 0;background:none;border-radius:0;border-top:1px solid var(--tt-border);border-bottom:1px solid var(--tt-border);gap:30px}.expense-overview span{font-size:11px}.expense-overview strong{font-size:31px;font-weight:650;color:var(--tt-ink);letter-spacing:-.03em}.ledger-toolbar{margin:12px 0 4px}.ledger-toolbar>span{font-size:12px}.card{border-radius:10px;padding:22px;background:var(--tt-surface)}.card-title{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:650;margin-bottom:22px}.grid{gap:13px}.item{padding:17px 0}.item-cat{width:32px;height:32px;background:var(--tt-primary-soft);color:var(--tt-ink);border-radius:7px;display:grid;place-items:center;flex-shrink:0}.item-main{gap:12px}.item-title{font-size:13px;font-weight:600}.item-amount{font-family:'DM Sans',sans-serif;font-size:16px;color:var(--tt-ink);font-weight:650;font-variant-numeric:tabular-nums}.item-sub{padding-left:44px;font-size:10px;margin-top:6px}.settlement-note{font-size:11px;line-height:1.9}.settle-row{font-size:12px;padding:14px 0}.settle-amount{color:var(--tt-ink);font-size:16px;font-weight:650}
@media(max-width:760px){.expense-overview{padding:21px 0;gap:19px}.expense-overview>div{align-items:center}.expense-overview strong{font-size:25px}.expense-overview span{font-size:10px}.card{padding:19px}.ledger-toolbar>span{font-size:11px}.item-sub{padding-left:0}.item-title{font-size:12px}.item-amount{font-size:15px}}
</style>

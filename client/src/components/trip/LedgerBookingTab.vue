<template>
  <div class="ledger-booking">
    <div class="ledger-toolbar"><span>{{ scope === 'mine' ? tr('仅显示由我记录的预订') : tr('查看团队共享的交通与住宿记录') }}</span><el-button type="primary" @click="editorOpen = !editorOpen">{{ editorOpen ? tr('收起表单') : tr('＋ 添加预订') }}</el-button></div>
    <!-- 录入/编辑 -->
    <div v-show="editorOpen" class="card">
      <h4 class="card-title">{{ tr('添加机票 / 酒店') }}</h4>

      <div class="tools">
        <div class="tool">
          <input ref="fileRef" type="file" accept="image/jpeg,image/png,image/webp" hidden @change="onVoucher" />
          <el-button size="small" :loading="parsing" @click="pickVoucher">{{ tr('🖼️ 上传凭证识别') }}</el-button>
        </div>
        <div class="tool">
          <el-input v-model="searchQuery" size="small" :placeholder="tr('查携程：如 10月1日 北京→巴黎 航班')" style="width: 100%">
            <template #append>
              <el-button size="small" :loading="searching" @click="doSearch">{{ tr('🔍 查携程') }}</el-button>
            </template>
          </el-input>
        </div>
      </div>

      <el-alert
        v-if="searchMarkdown"
        type="info"
        :closable="true"
        :title="tr('携程参考结果（确认后填写下方表单保存）')"
        class="search-alert"
        @close="searchMarkdown = ''"
      >
        <div class="search-md" v-html="searchHtml"></div>
        <el-button size="small" @click="adoptSearch">{{ tr('采用此结果填入表单') }}</el-button>
      </el-alert>

      <div class="booking-review" v-if="pendingSource === 'ai'">{{ tr('已识别信息，请核对日期、机场和乘客后保存。当前仅保存提取的信息，原始图片不会留存。') }}</div>
      <div class="grid">
        <el-select v-model="form.type" @change="onTypeChange">
          <el-option v-for="t in BOOKING_TYPES" :key="t.key" :label="tr(t.label)" :value="t.key" />
        </el-select>
        <el-input v-model="form.title" :placeholder="tr('标题，如 张三 · CA933 北京→巴黎')" />
        <el-input v-model="form.start_time" :placeholder="tr('开始时间 2026-10-01 13:30')" />
        <el-input v-model="form.end_time" :placeholder="tr('结束时间 2026-10-01 18:15')" />
        <el-input v-model="form.location" :placeholder="tr('地点（机场/酒店）')" />
        <div class="row">
          <el-input-number v-model="form.amount" :min="0" :precision="2" :controls="false" :placeholder="tr('金额')" />
          <el-select v-model="form.currency" style="width: 90px">
            <el-option v-for="c in CURRENCY_OPTIONS" :key="c" :label="c" :value="c" />
          </el-select>
        </div>
      </div>

      <!-- 机票专属 -->
      <div v-if="form.type === 'flight'" class="grid detail">
        <el-input v-model="detail.airline" :placeholder="tr('航空公司')" />
        <el-input v-model="detail.flight_no" :placeholder="tr('航班号 CA933')" />
        <el-input v-model="detail.dep_airport" :placeholder="tr('出发机场 PEK')" />
        <el-input v-model="detail.arr_airport" :placeholder="tr('到达机场 CDG')" />
        <el-input v-model="detail.seat" :placeholder="tr('座位')" />
        <el-input v-model="detail.ticket_no" :placeholder="tr('票号')" />
        <el-input v-model="detail.passenger" :placeholder="tr('乘客')" />
        <el-input v-model="detail.booking_ref" :placeholder="tr('预订编号 PNR')" />
      </div>
      <!-- 酒店专属 -->
      <div v-else-if="form.type === 'hotel'" class="grid detail">
        <el-input v-model="detail.hotel_name" :placeholder="tr('酒店名称')" />
        <el-input v-model="detail.check_in" :placeholder="tr('入住日期')" />
        <el-input v-model="detail.check_out" :placeholder="tr('退房日期')" />
        <el-input v-model="detail.room_type" :placeholder="tr('房型')" />
        <el-input v-model="detail.guests" :placeholder="tr('入住人数')" />
        <el-input v-model="detail.booking_ref" :placeholder="tr('预订编号')" />
      </div>

      <div class="booking-status-field"><label>{{ tr('预订状态') }}</label><el-select v-model="form.status" :aria-label="tr('预订状态')"><el-option value="pending" :label="tr('待确认 / 查询候选')"/><el-option value="booked" :label="tr('已预订')"/><el-option value="cancelled" :label="tr('已取消')"/></el-select></div>
      <div class="actions">
        <el-button type="primary" :loading="saving" @click="submit">{{ form.id ? tr('更新') : tr('保存') }}</el-button>
        <el-button v-if="form.type === 'flight' && form.id" @click="syncMemberInfo">{{ tr('设为我的抵达信息') }}</el-button>
        <el-button v-if="form.id" @click="resetForm">{{ tr('取消编辑') }}</el-button>
      </div>
    </div>

    <!-- 列表 -->
    <div class="card">
      <h4 class="card-title">{{ scope === 'mine' ? tr('我的预订') : tr('预订明细') }}（{{ visibleBookings.length }}）</h4>
      <el-empty v-if="!visibleBookings.length" :description="tr('还没有机票/酒店记录')" />
      <div v-for="b in visibleBookings" :key="b.id" class="item">
        <div class="item-main">
          <span>{{ typeIcon(b.type) }}</span>
          <span class="item-title">{{ b.title || b.location || typeLabel(b.type) }}</span>
          <span class="booking-state">{{ b.status === 'booked' ? tr('已预订') : b.status === 'cancelled' ? tr('已取消') : tr('待确认') }}</span><span class="item-src" :class="b.source">{{ sourceLabel(b.source) }}</span>
        </div>
        <div class="item-sub">
          <span>{{ nicknameOf(b.user_id) }} · {{ b.start_time || '—' }}</span>
          <span>
            <el-button v-if="b.user_id === uid" link size="small" @click="edit(b)">{{ tr('编辑') }}</el-button>
            <el-button v-if="b.user_id === uid" link size="small" type="danger" @click="remove(b.id!)">{{ tr('删除') }}</el-button>
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useTripRuntime } from './tripRuntime'
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { computed, reactive, ref, onMounted } from 'vue'
import { renderAssistantMarkdown } from '@/utils/markdown'
import { ElMessage } from 'element-plus'
import type { TripBooking } from '@/stores/trip'
import { type ParsedBooking } from '@/utils/agentApi'
import { BOOKING_TYPES, CURRENCY_OPTIONS, BOOKING_SOURCE } from '@/constants'

const props = defineProps<{
  scope?: 'team' | 'mine'
  proposalId: number
  members: { uid: string; nickname: string }[]
}>()

const emit = defineEmits<{ (e: 'updated'): void }>()
const editorOpen = ref(false)
const runtime = useTripRuntime(), store = runtime.trip, agentStore = runtime.agent
const uid = runtime.auth.uid
const { parseBookingVoucher,searchBooking } = runtime.api
/** Ctrip Wendao answers in Markdown and wraps names in <…>; render it (raw HTML off, images off) and drop those brackets, keeping <https://…> link targets. */
const searchHtml = computed(() => renderAssistantMarkdown(searchMarkdown.value.replace(/<(?!https?:)([^<>\n]{1,80})>/g, '$1')))
const visibleBookings = computed(() => store.bookings.filter(b => b.proposal_id === props.proposalId && (props.scope !== 'mine' || b.user_id === uid)))

const fileRef = ref<HTMLInputElement>()
const parsing = ref(false)
const searching = ref(false)
const searchQuery = ref('')
const searchMarkdown = ref('')
const saving = ref(false)

const form = reactive({
  id: undefined as number | undefined,
  type: 'flight',
  status: 'booked',
  voucher_url: '',
  title: '',
  start_time: '',
  end_time: '',
  location: '',
  amount: null as number | null,
  currency: 'EUR',
})
const detail = reactive<Record<string, string>>({})

function nicknameOf(id: string) {
  return props.members.find((m) => m.uid === id)?.nickname || tr('旅人')
}
function typeIcon(key: string) {
  return BOOKING_TYPES.find((t) => t.key === key)?.label.split(' ')[0] || '📌'
}
function typeLabel(key: string) {
  return tr(BOOKING_TYPES.find((t) => t.key === key)?.label || key)
}
function sourceLabel(s: string) {
  return tr(s === BOOKING_SOURCE.ai ? 'AI识别' : s === BOOKING_SOURCE.ctrip ? '携程' : '手动')
}

async function load() {
  try {
    await store.loadBookings(props.proposalId)
  } catch (e: any) {
    ElMessage.error(e?.message || tr('台账加载失败'))
  }
}

function resetForm() {
  form.id = undefined
  form.status = 'booked'
  form.voucher_url = ''
  pendingSource.value = BOOKING_SOURCE.manual
  form.title = ''
  form.start_time = ''
  form.end_time = ''
  form.location = ''
  form.amount = null
  Object.keys(detail).forEach((k) => delete detail[k])
}

function onTypeChange() {
  Object.keys(detail).forEach((k) => delete detail[k])
}

function pickVoucher() {
  fileRef.value?.click()
}

async function onVoucher(e: Event) {
  const files = (e.target as HTMLInputElement).files
  if (!files?.length) return
  const file = files[0]
  if (file.size > 2 * 1024 * 1024) {
    ElMessage.warning(tr('图片超过 2MB，请压缩后上传'))
    ;(e.target as HTMLInputElement).value = ''
    return
  }
  const base64 = await fileToBase64(file)
  parsing.value = true
  try {
    const result = await parseBookingVoucher({
      type: form.type === 'hotel' ? 'hotel' : 'flight',
      source_type: 'screenshot',
      screenshots: [{ base64, mimeType: file.type }],
    })
    if (!result.success) {
      ElMessage.warning(result.fallback_hint)
      return
    }
    applyParsed(result.booking, 'ai')
    ElMessage.success(tr('识别成功，请核对后保存'))
  } catch (err: any) {
    ElMessage.error(err?.message || tr('识别失败'))
  } finally {
    parsing.value = false
    ;(e.target as HTMLInputElement).value = ''
  }
}

function applyParsed(b: ParsedBooking, source: string) {
  editorOpen.value = true
  form.type = b.type || form.type
  form.title = b.title || form.title
  form.start_time = b.start_time || form.start_time
  form.end_time = b.end_time || form.end_time
  form.location = b.location || form.location
  form.amount = typeof b.amount === 'number' ? b.amount : form.amount
  form.currency = b.currency || form.currency
  Object.keys(detail).forEach((k) => delete detail[k])
  Object.entries(b.detail || {}).forEach(([k, v]) => {
    if (v !== null && v !== undefined && v !== '') detail[k] = String(v)
  })
  pendingSource.value = source
}

const pendingSource = ref<string>(BOOKING_SOURCE.manual)

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

async function doSearch() {
  const q = searchQuery.value.trim()
  if (q.length < 2) return ElMessage.warning(tr('请输入查询内容'))
  searching.value = true
  try {
    const res = await searchBooking({ kind: form.type === 'hotel' ? 'hotel' : 'flight', query: q })
    if (!res.available) {
      ElMessage.warning(res.message || tr('携程查询暂不可用，请手动填写'))
      return
    }
    searchMarkdown.value = res.markdown
  } catch (e: any) {
    ElMessage.error(e?.message || tr('查询失败'))
  } finally {
    searching.value = false
  }
}

function adoptSearch() {
  form.status = 'pending'
  // 携程返回为 Markdown 文本，仅作参考：填入标题占位，用户据此手工补全结构化字段
  form.title = form.title || searchQuery.value
  form.location = form.location || ''
  pendingSource.value = BOOKING_SOURCE.ctrip
  ElMessage.info(tr('已标记来源为携程，请补全结构化字段后保存'))
}

async function submit() {
  if (!form.title.trim() && !form.location.trim()) return ElMessage.warning(tr('请填写标题或地点'))
  saving.value = true
  try {
    const payload: TripBooking = {
      id: form.id,
      proposal_id: props.proposalId,
      user_id: uid || '',
      type: form.type,
      title: form.title.trim(),
      start_time: form.start_time,
      end_time: form.end_time,
      location: form.location,
      amount: form.amount,
      currency: form.currency,
      status: form.status,
      detail: Object.keys(detail).length ? { ...detail } : null,
      voucher_url: form.voucher_url,
      source: pendingSource.value,
    }
    await store.saveBooking(payload)
    ElMessage.success(tr('预订信息已保存'))
    emit('updated')
    editorOpen.value = false
    resetForm()
    pendingSource.value = BOOKING_SOURCE.manual
  } catch (e: any) {
    ElMessage.error(e?.message || tr('保存失败'))
  } finally {
    saving.value = false
  }
}

function edit(b: TripBooking) {
  if (b.user_id !== uid) return
  editorOpen.value = true
  form.status = b.status
  form.voucher_url = b.voucher_url
  form.id = b.id
  form.type = b.type
  form.title = b.title
  form.start_time = b.start_time
  form.end_time = b.end_time
  form.location = b.location
  form.amount = b.amount
  form.currency = b.currency
  pendingSource.value = b.source
  Object.keys(detail).forEach((k) => delete detail[k])
  Object.entries(b.detail || {}).forEach(([k, v]) => (detail[k] = String(v ?? '')))
}

async function remove(id: number) {
  try {
    await store.removeBooking(id, props.proposalId)
    ElMessage.success(tr('已删除'))
  } catch (e: any) {
    ElMessage.error(e?.message || tr('删除失败'))
  }
}

/** 机票 → 来回信息：把起飞/落地同步到我的到达/离开 */
async function syncMemberInfo() {
  if (!uid) return
  try {
    if (!form.end_time) return ElMessage.warning(tr('请先填写并保存抵达时间'))
    const existing = (await agentStore.loadMemberInfos(props.proposalId)).find(m => m.user_id === uid)
    await agentStore.saveMyMemberInfo({
      proposal_id: props.proposalId,
      arrival_time: form.end_time,
      arrival_method: 'flight',
      arrival_place: detail.arr_airport || form.location,
      departure_time: existing?.departure_time || '',
      departure_method: existing?.departure_method || 'other',
      departure_place: existing?.departure_place || '',
      interests: existing?.interests || [],
      notes: existing?.notes || '',
    })
    emit('updated')
    ElMessage.success(tr('已同步到我的来回信息'))
  } catch (e: any) {
    ElMessage.error(e?.message || tr('同步失败（可能尚未填写来回信息表）'))
  }
}

onMounted(load)
</script>

<style scoped>
.ledger-booking {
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
.tools {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 12px;
}
.search-alert {
  margin-bottom: 12px;
}
.search-md {
  max-height: 360px;
  overflow: auto;
  margin: 6px 0 10px;
  padding-right: 6px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--tt-ink-soft, #364662);
}
.search-md :deep(h1), .search-md :deep(h2) { font-size: 14px; margin: 12px 0 4px; color: var(--tt-ink, #16284b); }
.search-md :deep(h3), .search-md :deep(h4) { font-size: 13.5px; margin: 10px 0 2px; color: var(--tt-ink, #16284b); }
.search-md :deep(p) { margin: 4px 0; }
.search-md :deep(ul), .search-md :deep(ol) { margin: 2px 0 6px; padding-left: 18px; }
.search-md :deep(li) { margin: 2px 0; }
.search-md :deep(a) { color: var(--tt-primary, #16284b); text-decoration: underline; text-underline-offset: 2px; }
.search-md :deep(table) { border-collapse: collapse; margin: 6px 0; font-size: 12px; display: block; overflow-x: auto; }
.search-md :deep(th), .search-md :deep(td) { border: 1px solid var(--tt-border, #dfdfd8); padding: 4px 8px; text-align: left; }
.search-md :deep(hr) { border: 0; border-top: 1px solid var(--tt-border, #dfdfd8); margin: 10px 0; }
.grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin-bottom: 12px;
}
.grid.detail {
  background: var(--tt-surface-hover, #f2f0ee);
  border-radius: 10px;
  padding: 10px;
}
.row {
  display: flex;
  gap: 8px;
}
.actions {
  display: flex;
  gap: 10px;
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
.item-src {
  font-size: 11px;
  border-radius: 9999px;
  padding: 2px 8px;
  background: var(--tt-surface-hover, #f2f0ee);
  color: var(--tt-text-secondary, #717171);
}
.item-src.ai {
  background: var(--tt-primary-soft, rgba(255, 56, 92, 0.08));
  color: var(--tt-primary, var(--tt-primary));
}
.item-src.ctrip {
  background: var(--tt-info-bg, #ebf5ff);
  color: var(--tt-info, #0066c0);
}
.item-sub {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--tt-text-muted, #b0b0b0);
  margin-top: 2px;
}
@media (max-width: 768px) {
  .grid {
    grid-template-columns: 1fr;
  }
}
.ledger-toolbar{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;margin-bottom:6px}.ledger-toolbar>span{font-size:13px;color:var(--tt-text-secondary)}.booking-review{font-size:13px;color:var(--tt-warning);line-height:1.7;padding:12px;background:var(--tt-surface-soft);border-radius:8px;margin-bottom:16px}.booking-status-field{display:flex;gap:12px;align-items:center;margin:16px 0;font-size:13px}.booking-status-field .el-select{max-width:240px}.booking-state{font-size:12px;color:var(--tt-text-secondary);white-space:nowrap}.tool{max-width:100%}.actions,.item-main,.item-sub{flex-wrap:wrap;gap:8px}.grid>*{min-width:0}.item-sub{color:var(--tt-text-secondary);line-height:1.7}.row .el-input-number{min-width:0;flex:1}.row .el-select{flex-shrink:0}.item-title{overflow-wrap:anywhere}
.card{border-radius:10px;padding:22px}.card-title{font-size:15px;font-weight:650;margin-bottom:20px}.ledger-toolbar>span{font-size:12px}.item{padding:17px 0}.item-title{font-size:13px;font-weight:600}.item-src{border-radius:4px;font-size:10px}.item-sub{font-size:11px;line-height:1.9}.grid{gap:13px}.booking-review{font-size:12px}
@media(max-width:760px){.card{padding:19px}.ledger-toolbar>span{font-size:11px}}
</style>

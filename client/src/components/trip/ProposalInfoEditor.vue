<script setup lang="ts">
import { useTripRuntime } from './tripRuntime'
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { t } from '@/i18n'
import type { TravelProposal } from '@/stores/group'
import ActionButton from '@/components/common/ActionButton.vue'
import { proposalInfoFromInput, proposalInfoSnapshot, ProposalInfo, ProposalInfoInput } from '@/travel/proposalInfo'

const props = defineProps<{ modelValue: boolean; proposal: TravelProposal | null }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; saved: [proposal: TravelProposal] }>()
const runtime = useTripRuntime(), auth = runtime.auth, group = runtime.group
const form = ref<ProposalInfoInput>({ destination: '', estimatedCost: '0', note: '' })
const before = ref<ProposalInfo>({ destination: '', estimated_cost: 0, note: '' })
const saving = ref(false), error = ref(''), editorUid = ref('')
const candidate = computed(() => { try { return { info: proposalInfoFromInput(form.value), error: '' } } catch (cause) { return { info: null, error: cause instanceof Error ? cause.message : 'proposal_info_invalid' } } })
const changed = computed(() => !!candidate.value.info && JSON.stringify(candidate.value.info) !== JSON.stringify(before.value))
function message(code: string) {
  if (code.includes('proposal_destination_invalid')) return t('目的地名称不能为空，最多 100 个字。', 'Enter a destination name of up to 100 characters.')
  if (code.includes('proposal_note_invalid')) return t('备注最多 300 个字。', 'Keep the notes within 300 characters.')
  if (code.includes('proposal_cost_invalid')) return t('请输入有效的人民币预算，最多两位小数。', 'Enter a valid CNY estimate with up to two decimal places.')
  if (code.includes('proposal_info_changed')) return t('信息已被其他人更新。请保留草稿，关闭后重新打开核对。', 'Someone updated this information. Keep a copy of your draft, then close and reopen to review the latest version.')
  if (code.includes('proposal_info_forbidden')) return t('仅旅行发起人或群组创建人可以修改，请确认登录状态与权限。', 'Only the trip initiator or group owner can edit. Check your sign-in and access.')
  return t('保存尚未确认，请检查网络后重新打开核对。', 'The save could not be confirmed. Check your connection, then reopen to review.')
}
watch(() => [props.modelValue, props.proposal?.id, auth.uid] as const, (value, previous) => {
  if (previous && value[2] !== previous[2]) { emit('update:modelValue', false); return }
  if (!props.modelValue || !props.proposal) return
  editorUid.value = auth.uid; before.value = proposalInfoSnapshot(props.proposal)
  form.value = { destination: before.value.destination, note: before.value.note, estimatedCost: String(before.value.estimated_cost) }; error.value = ''
}, { immediate: true })
async function save() {
  if (saving.value || !props.proposal || !candidate.value.info || !changed.value) return false
  const uid = auth.uid, id = props.proposal.id
  if (!uid || uid !== editorUid.value) { error.value = 'proposal_info_forbidden'; return false }
  saving.value = true; error.value = ''
  try {
    const saved = await group.updateProposalInfo(id, { ...before.value }, { ...form.value })
    if (auth.uid === uid && props.proposal?.id === id) {
      emit('saved', saved); emit('update:modelValue', false)
      ElMessage.success(t('旅行信息已更新。', 'Trip information updated.'))
    }
    return true
  } catch (cause) { if (auth.uid === uid) error.value = cause instanceof Error ? cause.message : String((cause as { message?: string })?.message || cause); return false }
  finally { saving.value = false }
}
</script>
<template>
  <el-dialog :model-value="modelValue" :title="t('修改目的地与旅行信息', 'Edit destination & trip information')" width="min(540px, 94vw)" :close-on-click-modal="!saving" :close-on-press-escape="!saving" :show-close="!saving" @update:model-value="emit('update:modelValue', $event)">
    <form class="proposal-info-form" @submit.prevent="save">
      <p class="proposal-info-hint">{{ t('旅行发起人和群组创建人均可修改以下信息。', 'The trip initiator and group owner can edit these details.') }}</p>
      <p v-if="proposal" class="proposal-info-range">{{ proposal.start_date }} — {{ proposal.end_date }}</p>
      <fieldset :disabled="saving"><label>{{ t('目的地名称', 'Destination name') }}<input v-model="form.destination" maxlength="100" required /></label><label>{{ t('预计费用（人民币 / 人）', 'Estimated cost (CNY / person)') }}<input v-model="form.estimatedCost" inputmode="decimal" required /></label><label>{{ t('旅行说明与备注', 'Trip information & notes') }}<textarea v-model="form.note" maxlength="300" rows="4" /></label></fieldset>
      <p v-if="error || candidate.error" class="proposal-info-error" role="alert">{{ message(error || candidate.error) }}</p>
    </form>
    <template #footer><ActionButton :disabled="saving" @click="emit('update:modelValue', false)">{{ t('取消', 'Cancel') }}</ActionButton><ActionButton variant="primary" :disabled="saving || !changed || !candidate.info" :action="save">{{ t('保存修改', 'Save changes') }}</ActionButton></template>
  </el-dialog>
</template>
<style scoped>
.proposal-info-form{color:var(--tt-ink,#16284B)}.proposal-info-hint,.proposal-info-range{font-size:12px;line-height:1.8;color:var(--tt-muted,#627084);margin:0 0 15px}.proposal-info-range{font-weight:600}.proposal-info-form fieldset{margin:0;padding:0;border:0;display:grid;gap:18px}.proposal-info-form label{display:grid;gap:8px;font-size:12px;font-weight:600}.proposal-info-form input,.proposal-info-form textarea{width:100%;box-sizing:border-box;border:1px solid var(--tt-border,#DDDED6);border-radius:5px;padding:11px 12px;background:var(--tt-surface,#FFFDF8);color:var(--tt-ink,#16284B);font:400 14px/1.6 var(--tt-font-sans,sans-serif)}.proposal-info-form textarea{resize:vertical}.proposal-info-form :is(input,textarea):focus-visible{outline:2px solid var(--tt-accent,#C79235);outline-offset:2px}.proposal-info-error{font-size:12px;line-height:1.8;color:#9D3F36;margin:15px 0 0}
</style>

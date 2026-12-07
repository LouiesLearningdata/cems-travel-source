<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { t } from '@/i18n'

type Outcome = 'idle' | 'success' | 'error'
const props = withDefaults(defineProps<{
  type?: 'button' | 'submit' | 'reset'
  variant?: 'primary' | 'secondary' | 'danger' | 'ink'
  disabled?: boolean
  loading?: boolean
  status?: Outcome
  /** A parent supplies this only from an accepted request or its actual failure. */
  settledStatus?: Outcome
  busyLabel?: string
  successLabel?: string
  errorLabel?: string
  action?: () => unknown | Promise<unknown>
}>(), { type: 'button', variant: 'secondary', disabled: false, loading: false, status: 'idle', settledStatus: 'idle' })
const emit = defineEmits<{ click: [event: MouseEvent]; settled: [status: 'success' | 'error'] }>()
const pending = ref(false), activated = ref(false), externalPending = ref(false), latch = ref(false), outcome = ref<Outcome>('idle')
let activationTimer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(activationTimer))
const blocked = computed(() => props.disabled || props.loading || pending.value)
const working = computed(() => pending.value || (props.loading && externalPending.value))
const state = computed(() => working.value ? 'loading' : props.status !== 'idle' ? props.status : outcome.value)
const progressLabel = computed(() => props.busyLabel || t('正在处理…', 'Working…'))
const resultLabel = computed(() => state.value === 'success' ? props.successLabel || t('操作已完成', 'Action completed') : state.value === 'error' ? props.errorLabel || t('操作未完成，请重试', 'Action failed. Try again.') : undefined)
watch(() => props.loading, (value, previous) => {
  if (value && activated.value) externalPending.value = true
  if (!value && previous && externalPending.value) {
    externalPending.value = false
    outcome.value = props.settledStatus
    activated.value = false
    if (outcome.value !== 'idle') emit('settled', outcome.value)
  }
}, { flush: 'post' })
async function click(event?: MouseEvent) {
  if (blocked.value || latch.value) { event?.preventDefault(); event?.stopImmediatePropagation(); return }
  activated.value = true; outcome.value = 'idle'; latch.value = true
  void nextTick(() => { latch.value = false })
  // The browser's native form submission can run after Vue's render microtask.
  clearTimeout(activationTimer)
  activationTimer = setTimeout(() => { if (!props.loading && !pending.value) activated.value = false }, 0)
  if (!props.action) { emit('click', event as MouseEvent); return }
  event?.preventDefault()
  pending.value = true
  try {
    const result = await props.action()
    outcome.value = result === false ? 'error' : 'success'
    emit('settled', outcome.value)
  } catch { outcome.value = 'error'; emit('settled', 'error') }
  finally { pending.value = false }
}
</script>
<template>
  <button class="action-button" :class="`is-${state}`" :type="type" :disabled="blocked" :data-variant="variant" :data-state="state" :aria-busy="working ? 'true' : 'false'" :aria-invalid="state==='error' ? 'true' : undefined" :aria-description="working ? progressLabel : resultLabel" @click="click">
    <span class="action-button__signal" aria-hidden="true">
      <svg v-if="state==='loading'" class="action-button__spinner" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="2" stroke-dasharray="32 12" /></svg>
      <svg v-else-if="state==='success'" viewBox="0 0 20 20" fill="none"><path d="m4 10 4 4 8-9" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>
      <svg v-else-if="state==='error'" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.8" /><path d="M10 6v5m0 3h.01" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
    </span>
    <span class="action-button__content"><span class="action-button__original"><slot /></span><span class="action-button__progress" aria-hidden="true" :data-busy-label="progressLabel" /></span>
  </button>
</template>

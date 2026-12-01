import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import type { RecommendPayload, RecommendStreamHandlers, RegionRecommendation } from '../utils/agentApi'

type Generate = (payload: RecommendPayload, handlers: RecommendStreamHandlers, signal?: AbortSignal) => Promise<void>

/** A recommendation belongs to the exact inputs that produced it, even when requests finish out of order. */
export function useRegionRecommendation(options: {
  input: Readonly<Ref<RecommendPayload>>
  enabled: Readonly<Ref<boolean>>
  recommendation: Ref<RegionRecommendation | null>
  generate: Generate
  save: () => void
}) {
  const running = ref(false)
  const progress = ref('')
  const elapsed = ref(0)
  const error = ref('')
  const inputKey = computed(() => JSON.stringify(options.input.value))
  let attemptedKey = ''
  let active: { key: string; controller: AbortController; timer: ReturnType<typeof setInterval> } | null = null

  function cancel() {
    if (!active) return
    active.controller.abort()
    clearInterval(active.timer)
    active = null
    running.value = false
    progress.value = ''
    elapsed.value = 0
  }

  async function run() {
    if (!options.enabled.value) return
    const key = inputKey.value
    if (active?.key === key) return
    cancel()
    attemptedKey = key
    running.value = true
    error.value = ''
    elapsed.value = 0
    progress.value = '正在为这次旅行准备推荐…'
    const request = {
      key,
      controller: new AbortController(),
      timer: setInterval(() => { elapsed.value += 1 }, 1000),
    }
    active = request
    const isCurrent = () => active === request && inputKey.value === key && !request.controller.signal.aborted
    let result: RegionRecommendation | null = null
    let failure = ''
    try {
      await options.generate(options.input.value, {
        onProgress: (_stage, message) => { if (isCurrent()) progress.value = message },
        onThinking: () => { if (isCurrent()) progress.value = '正在整理适合你们的旅行体验…' },
        onDone: value => { if (isCurrent()) result = value },
        onError: message => { if (isCurrent()) failure = message },
      }, request.controller.signal)
      if (!isCurrent()) return
      if (failure) throw new Error(failure)
      if (!result) throw new Error('推荐服务未返回结果，请重试')
      options.recommendation.value = Object.assign({}, result, { input_key: key })
      options.save()
    } catch (cause) {
      if (isCurrent()) error.value = cause instanceof Error ? cause.message : '推荐生成失败，请重试'
    } finally {
      if (active === request) {
        clearInterval(request.timer)
        active = null
        running.value = false
        progress.value = ''
        elapsed.value = 0
      }
    }
  }

  watch([inputKey, options.enabled], ([key, enabled]) => {
    if (active && active.key !== key) cancel()
    if (!enabled || attemptedKey === key || options.recommendation.value?.input_key === key) return
    void run()
  }, { immediate: true })
  onScopeDispose(cancel)

  return { running, progress, elapsed, error, run }
}

import { onUnmounted, ref, watch } from 'vue'
import { locale } from '@/i18n'
import { teamError } from './service'

/** Invalidates both reads and writes when the account or route changes. */
export function useScopedTask(key: () => string, formatError: (cause: unknown) => string = teamError) {
  const busy = ref(false), error = ref(''), notice = ref('')
  let generation = 0, controller: AbortController | null = null
  function invalidate() { generation++; controller?.abort(); controller = null; busy.value = false; error.value = ''; notice.value = '' }
  watch(key, invalidate, { flush: 'sync' })
  // Transient messages belong to the previous language; a language change does not cancel work.
  watch(locale, () => { error.value = ''; notice.value = '' }, { flush: 'sync' })
  onUnmounted(invalidate)
  async function run<T>(task: (signal: AbortSignal) => Promise<T>, accept: (value: T) => void): Promise<boolean> {
    if (busy.value) return false
    const ownGeneration = ++generation, ownKey = key(), operation = new AbortController()
    controller = operation; busy.value = true; error.value = ''; notice.value = ''
    const current = () => generation === ownGeneration && key() === ownKey && !operation.signal.aborted
    try { const value = await task(operation.signal); if (!current()) return false; accept(value); return true }
    catch (cause) { if (current()) error.value = formatError(cause); return false }
    finally { if (current()) { busy.value = false; controller = null } }
  }
  return { busy, error, notice, run, invalidate }
}

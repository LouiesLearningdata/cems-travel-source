import { onBeforeUnmount, ref } from 'vue'
import { locale, t } from '@/i18n'
import { api } from '@/travel/service'
import { createVoiceSession, type SpeechSession, type VoicePhase } from '@/utils/voiceSession'

let activeCancel: (() => void) | undefined
export function cancelActiveVoiceInput() { activeCancel?.() }

export interface VoiceInputOptions {
  lang?: string
  onResult: (text: string, isFinal: boolean) => void
  onStart?: () => void
  onEnd?: () => void
  onError?: (message: string) => void
  onState?: (phase: VoicePhase) => void
}
export function useVoiceInput(options: VoiceInputOptions) {
  const supported = ref(typeof window !== 'undefined' && typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && 'AudioContext' in window && 'AudioWorkletNode' in window)
  const listening = ref(false), processing = ref(false), error = ref('')
  const session = createVoiceSession({
    ...options,
    get lang() { return options.lang || locale.value },
    onState: phase => {
      listening.value = phase === 'listening'; processing.value = phase === 'connecting' || phase === 'finalizing'
      if (phase === 'idle' && activeCancel === cancel) activeCancel = undefined
      options.onState?.(phase)
    },
    onError: message => { error.value = message; options.onError?.(message) },
  }, {
    requestSession: (lang, signal) => api<SpeechSession>('/speech/session', { lang }, { signal, timeoutMs:15000 }),
    createContext: () => new AudioContext(),
    acquireMicrophone: () => navigator.mediaDevices.getUserMedia({ audio:{ channelCount:1, echoCancellation:true, noiseSuppression:true }, video:false }),
    createSocket: url => new WebSocket(url),
    createWorklet: context => new AudioWorkletNode(context, 'cems-pcm'),
    workletUrl: typeof window === 'undefined' ? '' : new URL('speech-pcm.js', new URL(import.meta.env.BASE_URL, window.location.origin)).href,
  })
  async function start() {
    error.value = ''
    if (!supported.value) { error.value = t('此浏览器无法采集语音，请继续键入文字','This browser cannot capture audio. Please keep typing'); options.onError?.(error.value); return }
    if (activeCancel && activeCancel !== cancel) activeCancel()
    activeCancel = cancel
    await session.start()
  }
  function cancel() { session.cancel() }
  function toggle() { if (listening.value) session.stop(); else if (processing.value) session.cancel(); else void start() }
  onBeforeUnmount(session.dispose)
  return { supported, listening, processing, error, start, stop:session.stop, cancel, toggle }
}

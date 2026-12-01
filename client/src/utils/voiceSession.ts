/** Tencent streaming ASR. Audio goes to the short-lived signed socket and is never persisted. */
export interface SpeechSession { url: string; maxSeconds: number; expiresAt?: number }
export type VoicePhase = 'idle' | 'connecting' | 'listening' | 'finalizing'
export interface VoiceSessionOptions {
  lang?: string
  onState: (phase: VoicePhase) => void
  onStart?: () => void
  onResult: (text: string, isFinal: boolean) => void
  onEnd?: () => void
  onError?: (message: string) => void
}
export interface VoicePlatform {
  requestSession: (lang: string, signal: AbortSignal) => Promise<SpeechSession>
  createContext: () => AudioContext
  acquireMicrophone: () => Promise<MediaStream>
  createSocket: (url: string) => WebSocket
  createWorklet: (context: AudioContext) => AudioWorkletNode
  workletUrl: string
}
interface AsrResult { index: number; slice_type: number; voice_text_str: string }
interface AsrMessage { code: number; final?: number; results?: AsrResult[]; fullText?: string }
interface Run {
  phase: Exclude<VoicePhase, 'idle'>
  controller: AbortController
  context: AudioContext | null
  stream: MediaStream | null
  socket: WebSocket | null
  node: AudioWorkletNode | null
  source: MediaStreamAudioSourceNode | null
  timers: Set<ReturnType<typeof setTimeout>>
  rejectHandshake?: (error: Error) => void
  recordingTimer?: ReturnType<typeof setTimeout>
  flushTimer?: ReturnType<typeof setTimeout>
  chunks: Map<number, string>
  stable: Set<number>
  lastText: string
  ended: boolean
  endSent: boolean
}
const aborted = () => Object.assign(new Error('Voice session cancelled'), { name: 'AbortError' })
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function parseSentence(value: unknown): AsrResult {
  if (!record(value) || !Number.isSafeInteger(value.sentence_id) || Number(value.sentence_id) < 0 || (value.sentence_type !== 0 && value.sentence_type !== 1) || typeof value.sentence !== 'string' || value.sentence.length > 12000) throw new Error('Invalid ASR sentence')
  return { index:Number(value.sentence_id), slice_type:value.sentence_type === 1 ? 2 : 1, voice_text_str:value.sentence }
}
function parseMessage(value: unknown): AsrMessage {
  const row: unknown = typeof value === 'string' ? JSON.parse(value) : null
  if (!record(row) || !Number.isSafeInteger(row.code)) throw new Error('Invalid ASR message')
  const message: AsrMessage = { code: Number(row.code) }
  if ('final' in row && row.final === 1) message.final = 1
  if (message.code !== 0) return message
  // V2 uses sentence IDs and stable/interim states; a list can repeat earlier sentences.
  if (row.sentences != null) {
    if (!record(row.sentences)) throw new Error('Invalid ASR sentences')
    const sentences = row.sentences
    if ('voice_text_str' in sentences) {
      if (typeof sentences.voice_text_str !== 'string' || sentences.voice_text_str.length > 16000) throw new Error('Invalid ASR text')
      message.fullText = sentences.voice_text_str
    }
    if ('sentence_list' in sentences) {
      if (!Array.isArray(sentences.sentence_list) || sentences.sentence_list.length > 512) throw new Error('Invalid ASR sentence list')
      message.results = sentences.sentence_list.map(parseSentence)
    } else if ('sentence' in sentences) message.results = [parseSentence(sentences)]
    else if (message.fullText === undefined) throw new Error('Missing ASR sentences')
  } else if (row.result != null) {
    const result = row.result
    if (!record(result) || !Number.isSafeInteger(result.index) || Number(result.index) < 0 || ![0, 1, 2].includes(Number(result.slice_type)) || typeof result.voice_text_str !== 'string' || result.voice_text_str.length > 12000) throw new Error('Invalid ASR result')
    message.results = [{ index:Number(result.index), slice_type:Number(result.slice_type), voice_text_str:result.voice_text_str }]
  }
  return message
}
function inputError(error: unknown): string {
  const name = error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') return '麦克风未获允许，请允许麦克风后重试，或继续键入文字'
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return '未找到可用麦克风，请连接麦克风或继续键入文字'
  if (name === 'NotReadableError' || name === 'TrackStartError') return '麦克风暂时无法使用，请检查是否被其他应用占用'
  if (name === 'SecurityError') return '语音输入需要安全连接，请使用 HTTPS 或继续键入文字'
  return '语音暂时不可用，请重试或继续键入文字'
}

export function createVoiceSession(options: VoiceSessionOptions, platform: VoicePlatform) {
  let current: Run | undefined
  let disposed = false
  const active = (run: Run) => current === run && !run.ended
  function timer(run: Run, callback: () => void, duration: number) {
    const handle = setTimeout(() => { run.timers.delete(handle); if (active(run)) callback() }, duration)
    run.timers.add(handle)
    return handle
  }
  function clear(run: Run, handle?: ReturnType<typeof setTimeout>) {
    if (handle !== undefined) { clearTimeout(handle); run.timers.delete(handle) }
  }
  function releaseMedia(run: Run) {
    run.source?.disconnect(); run.source = null
    if (run.node) { run.node.port.onmessage = null; run.node.disconnect(); run.node = null }
    run.stream?.getTracks().forEach(track => track.stop()); run.stream = null
    const context = run.context; run.context = null
    if (context) void context.close().catch(() => undefined)
  }
  function finish(run: Run) {
    if (run.ended) return
    run.ended = true; run.controller.abort()
    for (const handle of run.timers) clearTimeout(handle)
    run.timers.clear()
    run.rejectHandshake?.(aborted()); run.rejectHandshake = undefined
    releaseMedia(run)
    if (run.socket) {
      const socket = run.socket; run.socket = null
      socket.onopen = null; socket.onmessage = null; socket.onclose = null; socket.onerror = null
      if (socket.readyState < 2) socket.close()
    }
    if (current === run) { current = undefined; options.onState('idle'); options.onEnd?.() }
  }
  function fail(run: Run, message: string) {
    if (!active(run)) return
    options.onError?.(message); finish(run)
  }
  function setPhase(run: Run, phase: Run['phase']) { run.phase = phase; options.onState(phase) }
  function receive(run: Run, event: MessageEvent) {
    if (!active(run)) return
    let message: AsrMessage
    try { message = parseMessage(event.data) }
    catch { fail(run, '语音服务返回了无法读取的结果，请重试或键入文字'); return }
    if (message.code !== 0) {
      // Never echo signed URLs or provider credential diagnostics into the page.
      const hint = message.code === 4004
        ? '腾讯语音额度校验未通过（4004），不一定是资源包用完；可能与接入地区或额度关联有关，请稍后重试或键入文字'
        : message.code === 4006
          ? '语音连接数已达上限（4006），请结束其他语音连接后重试，或继续键入文字'
          : `语音识别未完成（错误码 ${message.code}），请重试或键入文字`
      fail(run, hint); return
    }
    for (const result of message.results || []) {
      // Late interim packets must not replace an already finalised sentence.
      if (!run.stable.has(result.index)) {
        run.chunks.set(result.index, result.voice_text_str)
        if (result.slice_type === 2) run.stable.add(result.index)
      }
    }
    // Prefer sentence updates; the complete text is a snapshot, never an append-only delta.
    const text = message.fullText !== undefined && (message.final === 1 || !message.results?.length)
      ? message.fullText
      : message.results?.length ? [...run.chunks].sort(([a], [b]) => a - b).map(([, value]) => value).join('') : run.lastText
    if (text.length > 16000) { fail(run, '这次语音较长，请分段输入'); return }
    if (text !== run.lastText) { run.lastText = text; options.onResult(text, false) }
    if (message.final === 1) {
      const text = run.lastText.trim()
      if (text) options.onResult(text, true)
      else options.onError?.('未识别到文字，请重试或继续键入')
      finish(run)
    }
  }
  function sendEnd(run: Run) {
    if (!active(run) || run.endSent) return
    clear(run, run.flushTimer); run.endSent = true
    if (run.socket?.readyState !== 1) { fail(run, '语音连接已中断，已识别的文字仍可编辑'); return }
    try { run.socket.send(JSON.stringify({ type:'end' })) }
    catch { fail(run, '语音连接已中断，已识别的文字仍可编辑'); return }
    if (!active(run)) return
    releaseMedia(run)
    timer(run, () => fail(run, '语音结束后未取得最终文字，请重试或继续键入'), 12000)
  }
  async function start() {
    if (current || disposed) return
    const run: Run = { phase:'connecting', controller:new AbortController(), context:null, stream:null, socket:null, node:null, source:null, timers:new Set(), chunks:new Map(), stable:new Set(), lastText:'', ended:false, endSent:false }
    current = run; options.onState('connecting')
    let requestingSession = false
    const setupTimer = timer(run, () => fail(run, '等待麦克风授权或语音连接超时，请允许麦克风后重试，也可继续键入'), 30000)
    try {
      // This runs from the click, before awaiting HTTP, to satisfy browser audio activation.
      const context = platform.createContext(); run.context = context
      await context.resume()
      if (!active(run)) return
      requestingSession = true
      const session = await platform.requestSession(options.lang || 'zh-CN', run.controller.signal)
      requestingSession = false
      if (!active(run)) return
      const url = new URL(session.url)
      if (url.protocol !== 'wss:' || url.hostname !== 'asr.cloud.tencent.com' || !url.pathname.startsWith('/asr/v2/')) throw new Error('Invalid speech endpoint')
      const stream = await platform.acquireMicrophone()
      if (!active(run)) { stream.getTracks().forEach(track => track.stop()); return }
      run.stream = stream
      await context.audioWorklet.addModule(platform.workletUrl)
      if (!active(run)) return
      const socket = platform.createSocket(session.url); run.socket = socket; socket.binaryType = 'arraybuffer'
      await new Promise<void>((resolve, reject) => {
        let ready = false
        run.rejectHandshake = reject
        const handshakeTimer = timer(run, () => fail(run, '语音连接超时，请重试或继续键入'), 10000)
        socket.onerror = () => fail(run, '语音连接失败，请重试或继续键入')
        socket.onclose = () => fail(run, '语音连接已中断，已识别的文字仍可编辑')
        socket.onmessage = event => {
          if (!active(run)) return
          if (!ready) {
            let message: AsrMessage
            try { message = parseMessage(event.data) }
            catch { fail(run, '语音服务返回了无法读取的结果，请重试或键入文字'); return }
            if (message.code !== 0) { receive(run, event); return }
            ready = true; clear(run, handshakeTimer); run.rejectHandshake = undefined; resolve()
          }
          receive(run, event)
        }
      })
      if (!active(run)) return
      const node = platform.createWorklet(context); run.node = node
      const source = context.createMediaStreamSource(stream); run.source = source
      node.port.onmessage = event => {
        if (!active(run) || run.endSent) return
        const data: unknown = event.data
        if (!data || typeof data !== 'object') return
        if (run.socket?.readyState !== 1) { fail(run, '语音连接已中断，已识别的文字仍可编辑'); return }
        if (run.socket.bufferedAmount > 256000) { fail(run, '网络较慢，语音上传已停止，请重试或继续键入'); return }
        if ('buffer' in data && data.buffer instanceof ArrayBuffer && data.buffer.byteLength) {
          try { run.socket.send(data.buffer) }
          catch { fail(run, '语音上传失败，已识别的文字仍可编辑'); return }
        }
        if ('flush' in data && data.flush === true && run.phase === 'finalizing') sendEnd(run)
      }
      source.connect(node); node.connect(context.destination)
      clear(run, setupTimer); setPhase(run, 'listening'); options.onStart?.()
      const seconds = Number.isFinite(session.maxSeconds) ? Math.max(1, Math.min(session.maxSeconds, 60)) : 60
      run.recordingTimer = timer(run, stop, seconds * 1000)
    } catch (error) {
      if (!active(run)) return
      const safeSessionMessage = requestingSession && error instanceof Error && error.message.length <= 300 && !/https?:|wss?:|secret|signature|token|authorization/i.test(error.message) ? error.message : undefined
      fail(run, safeSessionMessage || inputError(error))
    }
  }
  function stop() {
    const run = current
    if (!run) return
    if (run.phase === 'connecting') { finish(run); return }
    if (run.phase === 'finalizing') return
    setPhase(run, 'finalizing'); clear(run, run.recordingTimer)
    run.flushTimer = timer(run, () => fail(run, '语音采集未能结束，请重试或继续键入'), 2000)
    run.node?.port.postMessage('flush')
  }
  function cancel() { if (current) finish(current) }
  function dispose() { disposed = true; cancel() }
  return { start, stop, cancel, dispose }
}

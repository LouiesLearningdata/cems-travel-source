import type { SpeechSession } from './voiceSession'

export interface SpeechConnectionReport {
  ok: boolean; code: number | null; message: string; engine: string; voiceId: string; checkedAt: string
}
export interface SpeechConnectionPlatform {
  requestSession(signal: AbortSignal): Promise<SpeechSession>
  createSocket(url: string): WebSocket
}
/** Checks the actual browser-to-ASR handshake. Never opens a microphone or sends audio. */
export async function checkSpeechConnection(platform: SpeechConnectionPlatform, signal: AbortSignal): Promise<SpeechConnectionReport> {
  signal.throwIfAborted()
  let session: SpeechSession
  try { session = await platform.requestSession(signal) }
  catch { signal.throwIfAborted(); throw new Error('未取得语音连接配置，请确认登录和网络后重试') }
  signal.throwIfAborted()
  let url: URL
  try { url = new URL(session.url) }
  catch { throw new Error('语音连接配置无效，请重新检测') }
  if (url.protocol !== 'wss:' || url.hostname !== 'asr.cloud.tencent.com' || !/^\/asr\/v2\/\d+$/.test(url.pathname)
    || session.expiresAt !== undefined && (!Number.isFinite(session.expiresAt) || session.expiresAt <= Date.now())) throw new Error('语音连接配置无效，请重新检测')
  const engine = url.searchParams.get('engine_model_type') || '', voiceId = url.searchParams.get('voice_id') || ''
  return new Promise((resolve, reject) => {
    let socket: WebSocket, finished = false
    const cleanup = () => {
      clearTimeout(timer); signal.removeEventListener('abort', abort)
      if (!socket) return
      socket.onmessage = null; socket.onclose = null; socket.onerror = null
      if (socket.readyState < 2) socket.close()
    }
    const fail = (error: Error) => { if (finished) return; finished = true; cleanup(); reject(error) }
    const abort = () => fail(new DOMException('检测已取消', 'AbortError'))
    const timer = setTimeout(() => fail(new Error('腾讯语音连接超时，请检查网络后重试')), 12000)
    signal.addEventListener('abort', abort, { once:true })
    try { socket = platform.createSocket(session.url) }
    catch { fail(new Error('无法建立语音连接，请检查网络后重试')); return }
    if (signal.aborted) { abort(); return }
    socket.onerror = () => fail(new Error('无法连接腾讯语音服务，请检查网络后重试'))
    socket.onclose = () => fail(new Error('腾讯语音连接在确认前已断开，请重试'))
    socket.onmessage = event => {
      if (finished) return
      let row: unknown
      try { row = JSON.parse(event.data) } catch { fail(new Error('语音服务返回了无法读取的结果')); return }
      if (!row || typeof row !== 'object' || !('code' in row) || !Number.isSafeInteger(row.code)) { fail(new Error('语音服务返回了无法读取的结果')); return }
      const code = Number(row.code)
      const message = code === 0 ? '腾讯语音连接正常。麦克风授权和实际转写仍需单独测试。'
        : code === 4004 ? '腾讯语音额度校验未通过（4004），不一定是资源包用完；请核对接入地区与资源包关联。'
        : code === 4006 ? '腾讯语音连接数已达上限（4006），请结束其他语音连接后重试。'
        : `腾讯未接受语音连接（${code}），请稍后重试。`
      finished = true
      // No audio is uploaded; close the short diagnostic session immediately.
      cleanup()
      resolve({ ok:code === 0, code, message, engine, voiceId, checkedAt:new Date().toISOString() })
    }
  })
}

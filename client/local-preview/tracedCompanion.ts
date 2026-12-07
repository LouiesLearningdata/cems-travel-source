import { runCompanionTurn as runTurn } from '../src/utils/travelCompanion'
import { sessionHeaders } from '../src/utils/sessionHeaders'

/** Selected only by the Vite development preview. Each run has its own ordered writer. */
export const runCompanionTurn: typeof runTurn = async (payload, trip, dependencies, signal) => {
  const origin = String(import.meta.env.VITE_LOCAL_PREVIEW_DATA_URL)
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) return runTurn(payload, trip, dependencies, signal)
  const traceId = crypto.randomUUID()
  const headers = sessionHeaders()
  let pending = Promise.resolve()
  function record(event: string, details: unknown) {
    const at = new Date().toISOString()
    const body = JSON.stringify({ traceId, at, event, details })
    pending = pending.then(async () => {
      const response = await fetch(origin + '/local-companion-trace', {
        method: 'POST', headers: { ...await headers, 'Content-Type': 'application/json' },
        body, signal: AbortSignal.timeout(3000),
      })
      if (!response.ok) throw Error(String(response.status))
    }).catch(() => { console.warn('Local companion trace could not be recorded', traceId) })
  }
  record('question', { tripId: trip.id, message: payload.message })
  try {
    const answer = await runTurn(payload, trip, {
      ...dependencies,
      execute: async (call, toolSignal) => {
        record('tool.start', call)
        try {
          const result = await dependencies.execute(call, toolSignal)
          record('tool.result', { id:call.id, tool:call.tool, ok:result.ok, data:result.data, error:result.error })
          return result
        } catch (error) {
          record('tool.error', { id:call.id, tool:call.tool, error:String(error) })
          throw error
        }
      },
    }, signal)
    record('reply', { reply:answer.reply })
    return answer
  } catch (error) {
    record(signal.aborted ? 'cancelled' : 'error', { error:String(error) })
    throw error
  }
}

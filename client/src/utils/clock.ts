import { isLoopbackHost } from '../../../server/shared/localTest'

/**
 * The app's notion of "now". Production always uses the real clock.
 * Local preview only (Vite dev + VITE_LOCAL_PREVIEW + loopback host): `?now=2026-10-09T22:15` in the
 * route query replays a past moment of a saved trip, e.g. to record a walkthrough. The offset is kept
 * for the browser tab so the replayed time keeps running while you navigate; `?now=off` clears it.
 */
const key = 'cems:replay-clock'
const replayAllowed = () => !!import.meta.env?.DEV && import.meta.env?.VITE_LOCAL_PREVIEW === 'true' && typeof location !== 'undefined' && isLoopbackHost(location.hostname)

function requested(): string | null {
  const hash = location.hash.split('?')[1] || ''
  return new URLSearchParams(hash).get('now') || new URLSearchParams(location.search).get('now')
}

export function appNow(): Date {
  if (!replayAllowed()) return new Date()
  try {
    const wanted = requested()
    if (wanted === 'off') sessionStorage.removeItem(key)
    else if (wanted && Number.isFinite(Date.parse(wanted))) sessionStorage.setItem(key, String(Date.parse(wanted) - Date.now()))
    const offset = Number(sessionStorage.getItem(key))
    return Number.isFinite(offset) && offset !== 0 ? new Date(Date.now() + offset) : new Date()
  } catch { return new Date() }
}

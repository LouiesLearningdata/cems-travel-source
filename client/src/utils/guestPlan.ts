import type { Outline } from './agentApi'

/** Read-only access to guest drafts saved by the retired guest planner; new drafts are no longer created. */
export interface GuestPlan {
  version: 1
  id: string
  destinations: string[]
  startDate: string
  endDate: string
  pace: string
  goals: string
  notes: Record<string, string>
  outline: Outline | null
  jobId: string | null
  updatedAt: string
}
const PREFIX = 'wondertravel:guest-plan:v1:'
function loadGuestPlan(id: string): GuestPlan | null {
  try {
    const p = JSON.parse(localStorage.getItem(PREFIX + id) || 'null')
    if (!p || p.version !== 1 || p.id !== id || !Array.isArray(p.destinations) || !p.destinations.every((x: unknown) => typeof x === 'string') || typeof p.startDate !== 'string' || typeof p.endDate !== 'string' || typeof p.goals !== 'string' || typeof p.pace !== 'string' || !p.notes || typeof p.notes !== 'object') return null
    return p
  } catch { return null }
}
export function listGuestPlans(): GuestPlan[] {
  try {
    return Object.keys(localStorage).filter(k => k.startsWith(PREFIX)).map(k => loadGuestPlan(k.slice(PREFIX.length))).filter((p): p is GuestPlan => !!p).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))
  } catch { return [] }
}

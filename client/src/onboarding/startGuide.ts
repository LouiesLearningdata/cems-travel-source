import { reactive, watch } from 'vue'
import { useAuthStore } from '@/stores/auth'

/** Page tips that explain a feature the first time the user lands on it. */
export type GuideTip = 'map' | 'groups' | 'trip' | `page:${string}`
interface GuideState {
  /** Checklist hidden from the home page (can be reopened from the account menu). */
  dismissed: boolean
  collapsed: boolean
  tips: Partial<Record<GuideTip, boolean>>
  /** The user confirmed they connected an external agent (not detectable outside local preview). */
  agent: boolean
  /** First trip mode: from onboarding until the first itinerary is saved, only the core screens are shown. */
  firstRun: boolean
  /** After the first itinerary is saved: offer timetable and group on the trip until the user says Later. */
  fitOffer: boolean
}
const blank = (): GuideState => ({ dismissed: false, collapsed: true, tips: {}, agent: false, firstRun: false, fitOffer: false })
const state = reactive<{ uid: string; value: GuideState }>({ uid: '', value: blank() })
const key = (uid: string) => 'cems:start-guide:' + uid

function read(uid: string) {
  state.uid = uid
  state.value = blank()
  if (!uid) return
  try {
    const saved = JSON.parse(localStorage.getItem(key(uid)) || 'null') as Partial<GuideState> | null
    if (saved) state.value = { ...blank(), ...saved, tips: { ...saved.tips } }
  } catch { /* The guide still works for this visit when storage is unavailable. */ }
}
function persist() {
  if (!state.uid) return
  try { localStorage.setItem(key(state.uid), JSON.stringify(state.value)) } catch { /* Keep in memory only. */ }
}

let bound = false
/** Per-user getting-started state shared by the home checklist and the page tips. */
export function useStartGuide() {
  const auth = useAuthStore()
  if (!bound) {
    bound = true
    watch(() => auth.uid, uid => read(uid || ''), { immediate: true })
  }
  return {
    state,
    tipSeen: (tip: GuideTip) => Boolean(state.value.tips[tip]),
    markTip(tip: GuideTip) { state.value.tips[tip] = true; persist() },
    setAgent(value: boolean) { state.value.agent = value; persist() },
    setFirstRun(value: boolean) { if (state.value.firstRun !== value) { state.value.firstRun = value; persist() } },
    setFitOffer(value: boolean) { if (state.value.fitOffer !== value) { state.value.fitOffer = value; persist() } },
    setCollapsed(value: boolean) { state.value.collapsed = value; persist() },
    setDismissed(value: boolean) { state.value.dismissed = value; if (!value) state.value.collapsed = false; persist() },
  }
}

export const skillRepoUrl = 'https://github.com/LouiesLearningdata/cems-travel-mcp'
export const skillZipUrl = skillRepoUrl + '/raw/refs/heads/main/downloads/cems-travel-skill.zip'

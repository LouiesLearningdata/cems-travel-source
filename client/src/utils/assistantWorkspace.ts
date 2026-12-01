import { clone, destinationInfo, type TripData, type TripRecord } from '../../../server/shared/travel'
import { tripTabs, workspaceTabs, type PageContext } from '../../../server/shared/assistant'
import { shallowRef } from 'vue'

interface WorkspaceSnapshot { uid: string; saved: TripRecord; draft: TripData; dirty: boolean }
const currentPage = shallowRef<(() => WorkspaceSnapshot | undefined)>()
export const assistantTripSaved = shallowRef<{ uid: string; trip: TripRecord }>()
export function publishAssistantTrip(uid: string, trip: TripRecord) { assistantTripSaved.value = { uid, trip: clone(trip) } }
/** A read never saves the form. The loaded account and trip must still match. */
export function registerAssistantWorkspace(read: () => WorkspaceSnapshot | undefined): () => void {
  currentPage.value = read
  return () => { if (currentPage.value === read) currentPage.value = undefined }
}
export function assistantWorkspace(id: string, uid: string): WorkspaceSnapshot | undefined {
  const snapshot = currentPage.value?.()
  return snapshot?.uid === uid && snapshot.saved.id === id ? snapshot : undefined
}
export function workspaceSummary(row: TripRecord) {
  const data = row.data
  return {
    id: row.id, version: row.version, title: data.title, destination: destinationInfo[data.destination].name,
    startDate: data.startDate, endDate: data.endDate, travelerCount: data.travelerCount,
    memberCountConfirmed: data.memberCountConfirmed, pace: data.pace, budget: data.budget, currency: data.currency,
    interests: data.interests, needs: data.needs, departure: data.departure, lodgingMode: data.lodgingMode,
    stays: clone(data.stays), selected: clone(data.selected), notes: data.notes,
    itineraryCount: data.itinerary.length, candidateCount: data.candidate?.length ?? 0,
  }
}
/** Translate old assistant navigation intents into the current workspace's actual tabs. */
export function assistantSection(context: PageContext, args: Record<string, unknown>): { tab: string; plannerStep?: string } {
  const tab = String(args.tab)
  if (context.tripId) {
    const aliases: Record<string, string> = { itinerary:'plan', booking:'stays', expense:'expenses', team:'members', memory:'memories' }
    const step = typeof args.step === 'string' ? args.step : ''
    const target = step ? ({ basic:'overview', style:'overview', region:'places', guide:'places', meet:'overview', lodging:'stays', gen:'plan' } as Record<string, string>)[step] : aliases[tab] || tab
    if (!workspaceTabs.some(value => value === target)) throw new Error('不支持的旅行页面位置')
    return { tab:target }
  }
  if (!context.proposalId || !tripTabs.some(value => value === tab)) throw new Error('请先打开支持的旅行页面')
  return { tab, ...(typeof args.step === 'string' ? { plannerStep:args.step } : {}) }
}

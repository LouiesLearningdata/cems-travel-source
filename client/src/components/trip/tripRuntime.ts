import { inject, type InjectionKey } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { useGroupStore } from '@/stores/group'
import { useAgentStore } from '@/stores/agent'
import { useTripStore } from '@/stores/trip'
import * as api from '@/utils/agentApi'

// The production workspace and presentation use identical components. Only their
// data access is selected here; presentation actions never fall through to CloudBase.
export interface TripRuntime {
  mode: 'production' | 'presentation'
  initialPlannerStep?: number
  auth: Pick<ReturnType<typeof useAuthStore>, 'uid'>
  group: Pick<ReturnType<typeof useGroupStore>, 'proposals' | 'members' | 'loadMembers' | 'loadProposalContext' | 'itinerary' | 'addItineraryItem' | 'removeItineraryItem' | 'updateItineraryItem' | 'updateItineraryOrder' | 'backfillItineraryCoords' | 'updateShareLink' | 'canEditProposalInfo' | 'updateProposalInfo' | 'confirmProposal' | 'generateProposalInviteCode' | 'clearProposalInviteCode'>
  agent: Pick<ReturnType<typeof useAgentStore>, 'assistantRevision' | 'loadMemberInfos' | 'saveMyMemberInfo' | 'loadPlanInput' | 'savePlanInput' | 'loadOutline' | 'saveOutline' | 'applyOutlineToItinerary' | 'setOutlineStatus'>
  trip: Pick<ReturnType<typeof useTripStore>, 'bookings' | 'expenses' | 'summary' | 'timeline' | 'loadBookings' | 'saveBooking' | 'removeBooking' | 'loadExpenses' | 'addExpense' | 'removeExpense' | 'loadTimeline'>
  api: Pick<typeof api, 'askStyle' | 'recommendRegionStream' | 'parseGuide' | 'parseBookingVoucher' | 'startOutlineJob' | 'getOutlineJob' | 'findLatestOutlineJob' | 'cancelOutlineJob' | 'adjustOutline' | 'searchBooking'>
}
export const tripRuntimeKey: InjectionKey<TripRuntime> = Symbol('cems-trip-runtime')
export function useTripRuntime(): TripRuntime {
  const provided=inject(tripRuntimeKey, undefined)
  if(provided)return provided
  return { mode:'production',auth:useAuthStore(),group:useGroupStore(),agent:useAgentStore(),trip:useTripStore(),api }
}

import { db } from '@/utils/cloudbase'
import { listTrips } from './service'
import type { TravelProposal, TravelResponse, TravelItineraryItem } from '@/stores/group'
import { destinationInfo, type TripRecord } from '../../../server/shared/travel'

export interface OverviewGroup {
  id: number
  group_name: string
  owner_id: string
  memberCount: number | null
}
export interface OverviewTrip {
  key: string
  id: string | number
  source: 'workspace' | 'proposal'
  groupId: number | null
  title: string
  startDate: string
  endDate: string
  timeZone?: string
  itemCount: number | null
  travelerCount?: number
  status: string
  participation: 'organizer' | 'accepted' | 'pending' | 'declined' | 'member' | 'unknown'
  cover: string
  coverCandidates?: string[]
  href: string
  coordinationHref: string
}
export interface TravelOverview {
  groups: OverviewGroup[]
  trips: OverviewTrip[]
  errors: string[]
}
type GroupRow = Omit<OverviewGroup, 'memberCount'>
type Membership = { group_id: number; user_id: string }

// Each source keeps its own identity and opens its existing editing workspace.
// Listing proposals must never create copies, accept invitations or sync calendars.
export async function loadTravelOverview(uid: string): Promise<TravelOverview> {
  if (!uid) throw new Error('Please sign in to load your trips.')
  const errors: string[] = []
  async function rows<T>(label: string, query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
    try {
      const result = await query
      if (result.error) throw result.error
      return (result.data || []) as T[]
    } catch {
      errors.push(label)
      return []
    }
  }
  const [workspaces, membership, owned, responses] = await Promise.all([
    listTrips().catch(() => { errors.push('workspaces'); return [] as TripRecord[] }),
    rows<Membership>('groups', db.from('group_member').select('group_id,user_id').eq('user_id', uid)),
    rows<TravelProposal>('personal-plans', db.from('travel_proposal').select('*').eq('proposer_id', uid)),
    rows<TravelResponse>('responses', db.from('travel_response').select('*').eq('user_id', uid)),
  ])
  const groupIds = [...new Set(membership.map(row => row.group_id))]
  const invitationIds = [...new Set(responses.map(row => row.proposal_id))]
  const [groupRows, groupMembers, grouped, invited] = await Promise.all([
    groupIds.length ? rows<GroupRow>('groups', db.from('group_info').select('id,group_name,owner_id').in('id', groupIds)) : [],
    groupIds.length ? rows<Membership>('members', db.from('group_member').select('group_id,user_id').in('group_id', groupIds)) : [],
    groupIds.length ? rows<TravelProposal>('group-plans', db.from('travel_proposal').select('*').in('group_id', groupIds)) : [],
    invitationIds.length ? rows<TravelProposal>('invited-plans', db.from('travel_proposal').select('*').in('id', invitationIds)) : [],
  ])
  const proposals = [...new Map([...owned, ...grouped, ...invited].map(row => [row.id, row])).values()]
  const itinerary = proposals.length ? await rows<Pick<TravelItineraryItem, 'proposal_id' | 'content' | 'category'>>('itinerary', db.from('travel_itinerary').select('proposal_id,content,category,itinerary_date,sort_order').in('proposal_id', proposals.map(row => row.id)).order('itinerary_date', { ascending: true }).order('sort_order', { ascending: true })) : []
  const groups = groupRows.map(group => ({ ...group, memberCount: errors.includes('members') ? null : new Set(groupMembers.filter(row => row.group_id === group.id).map(row => row.user_id)).size }))
  const trips = [
    ...workspaces.map(trip => ({
      key: `workspace:${trip.id}`, id: trip.id, source: 'workspace' as const, groupId: trip.group_id,
      title: trip.data.title, startDate: trip.data.startDate, endDate: trip.data.endDate, timeZone: trip.data.timeZone,
      itemCount: trip.data.itinerary.length, travelerCount: trip.data.travelerCount, status: 'planning',
      participation: trip.owner_id === uid ? 'organizer' as const : 'member' as const,
      cover: trip.data.destination === 'custom' ? '/brand/europe-placeholder.svg' : `/brand/${trip.data.destination}.jpg`,
      coverCandidates: [...trip.data.itinerary.map(item => item.name).slice(0, 4), trip.data.customDestination?.city || destinationInfo[trip.data.destination].name],
      href: `/travel/${trip.id}`, coordinationHref: `/travel/${trip.id}/coordinate`,
    })),
    ...proposals.map(proposal => {
      const response = responses.find(row => row.proposal_id === proposal.id)?.response
      const path = proposal.group_id == null ? `/trip/${proposal.id}` : `/group/${proposal.group_id}/trip/${proposal.id}`
      return {
        key: `proposal:${proposal.id}`, id: proposal.id, source: 'proposal' as const, groupId: proposal.group_id,
        title: proposal.destination, startDate: proposal.start_date.slice(0, 10), endDate: proposal.end_date.slice(0, 10),
        itemCount: errors.includes('itinerary') ? null : itinerary.filter(row => row.proposal_id === proposal.id).length, status: proposal.status,
        participation: proposal.proposer_id === uid ? 'organizer' as const : errors.includes('responses') ? 'unknown' as const : response === 'accepted' ? 'accepted' as const : response === 'rejected' ? 'declined' as const : 'pending' as const,
        cover: '/brand/europe-placeholder.svg', href: `${path}?tab=plan`, coordinationHref: `${path}?tab=plan`,
        coverCandidates: [...itinerary.filter(row => row.proposal_id === proposal.id && row.category === 'attraction').map(row => row.content).slice(0, 4), proposal.destination],
      }
    }),
  ]
  return { groups, trips, errors: [...new Set(errors)] }
}

export function tripStage(trip: OverviewTrip, now = new Date()): 'upcoming' | 'during' | 'past' | 'cancelled' {
  if (['cancelled', 'canceled'].includes(trip.status)) return 'cancelled'
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: trip.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value || ''
  const today = `${part('year')}-${part('month')}-${part('day')}`
  return today < trip.startDate ? 'upcoming' : today > trip.endDate ? 'past' : 'during'
}

import {parseTripResearchArgs,type TripResearchArgs,type TripResearch} from '../../../server/shared/tripResearch'
import {parseDayTourArgs,type DayTourArgs,type DayTourResearch} from '../../../server/shared/dayTours'
import { api } from '@/travel/service'
import { parseTravelSearchArgs, type TravelSearchArgs, type TravelSearchResult } from '../../../server/shared/travelSearch'

/** Only explicit public query fields reach Tencent; never forward page, trip or user context. */
export function searchTravel(value: TravelSearchArgs, signal?: AbortSignal): Promise<TravelSearchResult> {
  return api('/search', parseTravelSearchArgs(value), { signal, timeoutMs:90000 })
}

export function searchDayTours(value:DayTourArgs,signal?:AbortSignal):Promise<DayTourResearch>{return api('/day-tours',parseDayTourArgs(value),{signal,timeoutMs:75000})}

export function researchTrip(value:TripResearchArgs,signal?:AbortSignal):Promise<TripResearch>{return api('/research-plan',parseTripResearchArgs(value),{signal,timeoutMs:100000})}

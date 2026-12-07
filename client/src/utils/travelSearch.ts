import {parsePartnerSearch} from '../../../server/shared/partnerSearch'
import {parseDidaSearch} from '../../../server/shared/didaSearch'
import {localPreview} from '@/onboarding/service'
import {sessionHeaders} from './sessionHeaders'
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

/** Dida flight and hotel search (search only) goes through the backend; Booking.com and Trainline stay in the local preview. */
export async function searchLocalSupplier(tool: 'search_dida' | 'search_partner', args: unknown, signal?: AbortSignal): Promise<unknown> {
  if (tool === 'search_dida') {
    const base = String(import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
    if (!base) throw new Error('旅行服务未配置，请联系管理员')
    const timeout = AbortSignal.timeout(50000)
    const response = await fetch(base + '/api/dida/search', {
      method:'POST', headers:{...await sessionHeaders(),'Content-Type':'application/json'},
      body:JSON.stringify(parseDidaSearch(args)), signal:signal ? AbortSignal.any([signal,timeout]) : timeout,
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(typeof data.message === 'string' ? data.message : 'Dida 查询暂时无法完成')
    return data
  }
  const base = String(import.meta.env.VITE_LOCAL_PREVIEW_DATA_URL || '')
  if (!localPreview || !/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) {
    throw new Error('Booking.com 与 Trainline 查询目前仅在本地预览开放')
  }
  const headers = await sessionHeaders()
  const timeout = AbortSignal.timeout(43000)
  const response = await fetch(base + '/partners/search', {
    method:'POST', headers:{...headers,'Content-Type':'application/json'},
    body:JSON.stringify(parsePartnerSearch(args)), signal:signal ? AbortSignal.any([signal,timeout]) : timeout,
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.message || '供应商搜索暂不可用')
  return data
}

import { locale, t } from '@/i18n'
import { auth, db, storage } from '@/utils/cloudbase'
import { sessionHeaders } from '@/utils/sessionHeaders'
import type { TransportTicket } from '../../../server/shared/transportTickets'
import { validateTrip, type TripData, type TripRecord, type Contribution, type ContributionData, type Journal, type Expense, type WeatherReview } from '../../../server/shared/travel'
export interface Identity { uid: string; google: boolean; verified?: boolean; emailVerified?: boolean; reviewer: boolean; test?: boolean; testExpiresAt?: string | null }
export interface WeatherJob { id: string; node: string; due_at: string; status: string; attempts: number; error: string; date_version: string }
export interface Member { uid: string; role: 'editor' | 'viewer' }
export interface CompanionMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  tickets?: TransportTicket[]
}

function readableTicket(value: unknown): value is TransportTicket {
  if(!value||typeof value!=='object')return false
  const ticket=value as Record<string,unknown>
  return ['outbound','return'].includes(String(ticket.direction))&&['train','flight','bus','car','ferry'].includes(String(ticket.mode))&&
    typeof ticket.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(ticket.date)&&Number.isFinite(Date.parse(ticket.date))&&
    typeof ticket.from==='string'&&typeof ticket.to==='string'&&Array.isArray(ticket.service)&&ticket.service.every(line=>typeof line==='string')&&
    typeof ticket.lookupUrl==='string'&&ticket.lookupUrl.startsWith('https://')&&
    (!ticket.source||typeof ticket.sourceUrl==='string'&&ticket.sourceUrl.startsWith('https://'))&&
    (ticket.fare===null||typeof ticket.fare==='object'&&Boolean(ticket.fare)&&
      /^[A-Z]{3}$/.test(String((ticket.fare as {currency:unknown}).currency))&&
      typeof (ticket.fare as {amount:unknown}).amount==='number')
}

export async function listCompanionHistory(tripId:string,uid:string,before?:number) {
  let query=db.from('cems_companion_message').select('position,message_id,role,content,tickets').eq('trip_id',tripId).eq('owner_id',uid)
  if(before!==undefined)query=query.lt('position',before)
  const {data,error}=await query.order('position',{ascending:false}).limit(61)
  fail(error)
  const rows=(data??[]) as {position:number;message_id:string;role:CompanionMessage['role'];content:string;tickets:unknown}[]
  const page=rows.slice(0,60)
  return {
    entries:page.reverse().map(({message_id,role,content,tickets}):CompanionMessage=>({
      id:message_id,role,content,...(Array.isArray(tickets)?{tickets:tickets.filter(readableTicket)}:{}),
    })),
    before:rows.length>60?Number(page[0].position):undefined,
  }
}
export async function appendCompanionHistory(tripId:string,uid:string,entries:CompanionMessage[]) {
  if(entries.length)await rpc<number>('cems_append_companion_message',{p_trip_id:tripId,p_owner_id:uid,p_messages:entries})
}
export interface RouteShare { id: string; author_id: string; active: boolean; created_at: string; data: { title: string; destination: string; author: string; days: number; itinerary: { name: string; day: number; durationMinutes: number; source: { name: string; url: string } }[]; note: string } }
function fail(error: unknown) { if (error) { const message = error instanceof Error ? error.message : String((error as { message?: string }).message || error); throw new Error(/VERSION_CONFLICT|40001/.test(message) ? '其他人已更新旅行。请重新载入后再保存，当前编辑不会覆盖云端。' : message) } }
export async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> { const { data, error } = await db.rpc(name, args); fail(error); return data as T }
/** Permanently delete a trip. Only its creator may do this; the database enforces it. */
export async function deleteTrip(trip: { source: 'workspace'|'proposal'; id: string|number }): Promise<void> {
  if (trip.source === 'workspace') { await rpc<boolean>('cems_delete_trip', { p_id: trip.id }); return }
  const { data, error } = await db.from('travel_proposal').delete().eq('id', trip.id).select('id'); fail(error)
  if (!data?.length) throw new Error('只有旅行创建者可以删除这次旅行')
}
export async function getIdentity(): Promise<Identity> { return rpc<Identity>('cems_identity') }
export async function listTrips(): Promise<TripRecord[]> { const { data, error } = await db.from('cems_trip').select('*').order('updated_at', { ascending: false }); fail(error); return data || [] }
export async function getTrip(id: string): Promise<TripRecord> { const { data, error } = await db.from('cems_trip').select('*').eq('id', id).single(); fail(error); if (!data) throw new Error('没有找到这段旅行，或你没有查看权限'); return data }
export async function saveTrip(data: TripData, record?: TripRecord | null, groupId?: number | null): Promise<TripRecord> { validateTrip(data); return rpc<TripRecord>('cems_save_trip', { p_id: record?.id || null, p_version: record?.version || 0, p_data: data, p_group_id: groupId || null }) }
export async function members(tripId: string): Promise<Member[]> { const { data, error } = await db.from('cems_trip_member').select('uid,role').eq('trip_id', tripId); fail(error); return data || [] }
export async function canEditTrip(id: string): Promise<boolean> { return rpc('cems_trip_access', { p_id: id, p_edit: true }) }
export async function listWeather(id: string): Promise<WeatherReview[]> { const { data, error } = await db.from('cems_weather_review').select('data').eq('trip_id', id).order('created_at', { ascending: true }); fail(error); return (data || []).map((row: { data: WeatherReview }) => row.data) }
export async function weatherJobs(id: string): Promise<WeatherJob[]> { const { data, error } = await db.from('cems_weather_job').select('*').eq('trip_id', id).order('due_at'); fail(error); return data || [] }
export async function api<T>(path: string, body?: unknown, options: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<T> {
  options.signal?.throwIfAborted()
  const { data, error } = await auth.getSession(); fail(error); if (!data?.session) throw new Error('请先登录')
  const headers = await sessionHeaders()
  const base = (import.meta.env.VITE_API_URL as string || '').replace(/\/$/, '')
  if (!base) throw new Error('旅行服务未配置，请联系管理员')
  const controller = new AbortController()
  const abort = () => controller.abort(options.signal?.reason)
  options.signal?.addEventListener('abort', abort, { once:true })
  if (options.signal?.aborted) abort()
  const timer = setTimeout(() => controller.abort(new DOMException('请求超时，请重试', 'TimeoutError')), options.timeoutMs ?? 150000)
  try {
    const result = await fetch(base + '/api/travel' + path, { method: body === undefined ? 'GET' : 'POST', headers: { ...headers, 'Content-Type': 'application/json', 'Accept-Language':locale.value }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal:controller.signal })
    const value: unknown = await result.json()
    if (!result.ok) {
      const problem = value && typeof value === 'object' && 'error' in value ? value.error : undefined
      throw new Error(t(problem && typeof problem === 'object' && 'message' in problem && typeof problem.message === 'string' ? problem.message : (locale.value === 'zh-CN' ? `请求暂未完成 (${result.status})` : `Request did not complete (${result.status})`)))
    }
    controller.signal.throwIfAborted()
    return value as T
  } finally { clearTimeout(timer); options.signal?.removeEventListener('abort', abort) }
}
export async function listContributions(): Promise<Contribution[]> { const { data, error } = await db.from('cems_contribution').select('*').order('updated_at', { ascending: false }); fail(error); return data || [] }
export async function submitPlace(data: ContributionData, previous: Contribution | null, submit = true): Promise<Contribution> { return rpc('cems_submit_place', { p_id: previous?.id || null, p_version: previous?.version || 0, p_data: data, p_submit: submit }) }
export async function publishedPlaces(): Promise<{ id: string; version: number; data: ContributionData; published_at: string }[]> { const { data, error } = await db.from('cems_place_release').select('id,version,data,published_at').eq('active', true); fail(error); return data || [] }
export async function expenses(tripId: string): Promise<{ id: string; author_id: string; data: Expense }[]> { const { data, error } = await db.from('cems_expense').select('id,author_id,data').eq('trip_id', tripId).order('created_at'); fail(error); return data || [] }
export async function addExpense(tripId: string, expense: Expense) { const { error } = await db.from('cems_expense').insert({ id: expense.id, trip_id: tripId, data: expense }); fail(error) }
export async function journals(tripId: string): Promise<Journal[]> { const { data, error } = await db.from('cems_journal').select('*').eq('trip_id', tripId).order('date', { ascending: false }); fail(error); return data || [] }
export async function saveJournal(journal: Omit<Journal, 'author_id' | 'id'> & { id?: string }) { const { error } = await db.from('cems_journal').upsert(journal); fail(error) }
export async function deleteJournal(id: string) { const { error } = await db.from('cems_journal').delete().eq('id', id); fail(error) }
export async function uploadPhoto(uid: string, tripId: string, file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) throw new Error('请选择 10MB 以内的 JPG、PNG 或 WebP 照片')
  const path = `${uid}/${tripId}/${crypto.randomUUID()}.${file.type.split('/')[1]}`
  const { error } = await storage.from('cems-private').upload(path, file, { contentType: file.type }); fail(error); return path
}
export async function photoUrl(path: string): Promise<string> { const { data, error } = await storage.from('cems-private').createSignedUrl(path, 300); fail(error); if (!data?.fullSignedURL) throw new Error('暂未取得照片访问链接'); return data.fullSignedURL }
export async function removePhotos(paths: string[]) { if (!paths.length) return; const { error } = await storage.from('cems-private').remove(paths); fail(error) }
export async function shares(): Promise<RouteShare[]> { const { data, error } = await db.from('cems_route_share').select('*').eq('active', true).order('created_at', { ascending: false }); fail(error); return data || [] }
export async function createShare(tripId: string, data: unknown): Promise<string> { const { data: row, error } = await db.from('cems_route_share').insert({ trip_id: tripId, data }).select('id').single(); fail(error); return row.id }
export async function withdrawShare(id: string) { const { error } = await db.from('cems_route_share').update({ active: false }).eq('id', id); fail(error) }

/** Live-searched stop intro and replacement photo, produced by the travel agent from public search results. */
export interface StopGuide {
  intro: { zh: string; en: string } | null
  sources: { title: string; url: string }[]
  photo: { url: string; credit: string; creditUrl: string; kind: 'wikipedia' | 'commons' | 'unsplash' | 'pexels' | 'google' } | null
  checkedAt: string
  status: 'ready' | 'partial' | 'unavailable'
}
export type GuidePhoto = NonNullable<StopGuide['photo']>
export function stopGuides(tripId: string, stopIds: string[], signal?: AbortSignal) {
  return api<{ guides: Record<string, StopGuide> }>('/trips/' + tripId + '/stop-guides', { stopIds }, { signal, timeoutMs: 120000 })
}
export function placePhotos(tripId: string, placeIds: string[], signal?: AbortSignal) {
  return api<{ photos: Record<string, GuidePhoto | null> }>('/trips/' + tripId + '/place-photos', { placeIds }, { signal, timeoutMs: 60000 })
}
/** Server-relative photo URLs (Google photo proxy) are served by the travel API host. */
export function guidePhotoUrl(photo: GuidePhoto): string {
  if (/^https:\/\//.test(photo.url)) return photo.url
  return (import.meta.env.VITE_API_URL as string || '').replace(/\/$/, '') + photo.url
}

/** Day briefing from the travel agent (server/src/travel/dayBrief.ts). */
export type GearOption = 'phone' | 'camera' | 'pocket' | 'action' | 'drone' | 'tripod' | 'none'
export interface DayBrief {
  date: string; checkedAt: string
  weather: { source: 'forecast' | 'climate' | 'unavailable'; note: string; tempMin: number | null; tempMax: number | null; feelsMin: number | null; feelsMax: number | null; rain: number | null; rainChance: number | null; wind: number | null; uv: number | null; sunrise: string | null; sunset: string | null; code: number | null; wetHours: string[]; sourceUrl: string }
  summary: string
  route: { verdict: 'good' | 'adjust'; reason: string; suggestions: { stopId: string | null; text: string }[]; ask: string }
  tips: { stopId: string; text: string; links: { title: string; url: string }[] }[]
  outfit: { item: string; why: string }[]
  gear: { item: string; why: string }[]
  photo: { stopId: string | null; text: string }[]
  gearQuestion: boolean
}
/** `path` is '/trips/<id>/day-brief' (travel page) or '/proposals/<id>/day-brief' (trip workbench). */
export function dayBrief(path: string, date: string, gear: GearOption[] | null, locale: 'zh-CN' | 'en-US', signal?: AbortSignal) {
  return api<{ brief: DayBrief }>(path, { date, gear, locale }, { signal, timeoutMs: 120000 })
}
export interface StopIntro { intro: { zh: string; en: string } | null; sources: { title: string; url: string }[]; status: 'ready' | 'partial' | 'unavailable' }
export function proposalStopGuides(proposalId: number | string, itemIds: number[], signal?: AbortSignal) {
  return api<{ guides: Record<string, StopIntro> }>('/proposals/' + proposalId + '/stop-guides', { itemIds }, { signal, timeoutMs: 120000 })
}

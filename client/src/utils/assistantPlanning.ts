import { catalogFor } from '../../../server/shared/catalog'
import { applyCandidate, clone, datesBetween, newTrip, validateItinerary, validateTrip, type TripData, type TripRecord, type PlanItem } from '../../../server/shared/travel'
import { missingPlanningFields, parsePlanningDraft, parsePlanningIntent, type PlanningDraft, type PlanningIntent, type PlanningChoice } from '../../../server/shared/assistantPlanning'
import type { PageContext } from '../../../server/shared/assistant'
import { findDestination } from '../data/cems-destinations'

export interface PlanningSession { id: string; draft: PlanningDraft; attempted?: boolean; createdTripId?: string; collectingSchedule?: boolean }
export interface PlanningPorts {
  uid: string; check(): void; persist(): void;
  get(id: string): Promise<TripRecord>; list(): Promise<TripRecord[]>;
  save(data: TripData, previous?: TripRecord | null): Promise<TripRecord>;
  canEdit(id: string): Promise<boolean>;
  generate(id: string, schedule?: PlanningChoice[]): Promise<{ items: PlanItem[]; reason: string; warnings: string[]; baseVersion: number }>;
  created(trip: TripRecord): Promise<void>; saved(trip: TripRecord): void;
}
export function freshPlanningSession(destination?: PlanningDraft['destination']): PlanningSession {
  return { id: crypto.randomUUID(), draft: destination ? { destination } : {} }
}
export function planningStorageKey(uid: string, context: string) { return 'cems-planning:' + uid + ':' + context }
export function planningTrip(draft: PlanningDraft, before?: TripData): TripData {
  const clean = parsePlanningDraft(draft)
  if (!before) {
    const missing = missingPlanningFields(clean)
    if (missing.length) throw new Error('还需要告诉我：' + missing.join('、'))
  }
  if (before && clean.destination && clean.destination !== before.destination) throw new Error('已有旅行不能直接更换目的地，请新建另一趟旅行')
  const trip = before ? clone(before) : newTrip(clean.destination!, clean.startDate!, clean.endDate!)
  if(clean.customDestination){trip.customDestination=clone(clean.customDestination);trip.timeZone=clean.customDestination.timeZone;if(!clean.title)trip.title=clean.customDestination.city}
  const scalar = ['title','startDate','endDate','travelerCount','pace','budget','currency','interests','needs','departure'] as const
  for (const field of scalar) if (clean[field] !== undefined) Object.assign(trip, { [field]: clean[field] })
  if (clean.scheduleDetails) trip.scheduleDetails={...trip.scheduleDetails,...clean.scheduleDetails}
  if (clean.travelerCount !== undefined) trip.memberCountConfirmed = true
  // Regions remain explicit planning constraints, including after a later chat turn.
  if (clean.regions !== undefined) trip.needs = [clean.needs ?? trip.needs.replace(/\n?重点地区：[^\n]*/g, ''), clean.regions.length ? '重点地区：' + clean.regions.join('、') : ''].filter(Boolean).join('\n').slice(0,3000)
  const pool = catalogFor(trip.destination)
  if ([...(clean.placeIds || []), ...(clean.mustPlaceIds || [])].some(id => !pool.some(p => p.id === id) && !/^google:[A-Za-z0-9_-]{5,250}$/.test(id))) throw new Error('所选地点不在当前目的地资料库，请重新选择已核实的地点')
  if (clean.placeIds) {
    const preserved = Object.fromEntries(Object.entries(trip.selected).filter(([, value]) => value === 'must' || value === 'skip'))
    trip.selected = { ...Object.fromEntries(clean.placeIds.map(id => [id, 'want' as const])), ...preserved }
  }
  for (const id of clean.mustPlaceIds || []) trip.selected[id] = 'must'
  if (!Object.values(trip.selected).some(v => v === 'want' || v === 'must')) {
    const regions = clean.regions?.length ? clean.regions : findDestination(trip.destination)?.coverage || []
    const seasonal = pool.filter(p => p.seasons.includes(Number(trip.startDate.slice(5,7))))
    const regional = seasonal.filter(p => regions.some(region => [p.base,p.region,p.name].some(value => value.includes(region))))
    const available = regions.length ? regional : seasonal
    const count = datesBetween(trip.startDate,trip.endDate).length * (trip.pace === 'relaxed' ? 2 : trip.pace === 'active' ? 4 : 3)
    for (const place of available.slice(0,count)) if (trip.selected[place.id] !== 'skip') trip.selected[place.id] = 'want'
  }
  trip.candidate = null; trip.candidateReason = ''
  validateTrip(trip)
  validateItinerary(trip, trip.itinerary)
  return trip
}
/** Uses the same real user session, RLS and versioned save as the workbench. */
export async function runPlanningIntent(raw: PlanningIntent, context: PageContext, session: PlanningSession, ports: PlanningPorts): Promise<TripRecord | undefined> {
  ports.check()
  const intent = parsePlanningIntent(raw, context)
  if(intent.schedule && intent.patch.placeIds===undefined)intent.patch.placeIds=[...new Set(intent.schedule.map(item=>item.placeId))]
  if (intent.kind === 'collect') {
    session.draft = parsePlanningDraft({ ...session.draft, ...intent.patch }); ports.persist(); return
  }
  let trip: TripRecord
  if (intent.kind === 'create') {
    session.draft = parsePlanningDraft({ ...session.draft, ...intent.patch }); ports.persist()
    const data = planningTrip(session.draft)
    // Retain a stable receipt so a retry after a slow/uncertain save cannot create again.
    const existing = session.createdTripId ? await ports.get(session.createdTripId)
      : (await ports.list()).find(row => row.owner_id === ports.uid && row.data.assistantCreationId === session.id)
    ports.check()
    if (existing) {
      if (existing.owner_id !== ports.uid) throw new Error('创建记录与当前账号不匹配')
      trip = existing
    }
    else {
      if (session.attempted) throw new Error('上次创建结果尚未确认，请先在“我的旅行”核对。为避免重复，不会再次创建。')
      session.attempted = true; ports.persist()
      trip = await ports.save({ ...data, assistantCreationId: session.id }, null)
    }
    session.createdTripId = trip.id; ports.persist()
    ports.check()
    await ports.created(trip)
  } else {
    trip = await ports.get(intent.tripId!); ports.check()
    if (trip.version !== intent.baseVersion) throw new Error('旅行已更新，请重新读取后再设计；没有覆盖最新内容')
    if (!await ports.canEdit(trip.id)) throw new Error('你只有查看权限，不能修改这趟旅行')
    ports.check()
    const data = planningTrip(intent.patch, trip.data)
    trip = await ports.save(data, trip); ports.check(); ports.saved(trip)
  }
  ports.check()
  try {
    if (trip.data.candidate?.length) return trip
    const plan = await ports.generate(trip.id,intent.schedule); ports.check()
    if (plan.baseVersion !== trip.version) throw new Error('生成期间旅行已更新，请重新设计')
    if (!plan.items.length) throw new Error('当前条件下还没有可编排的地点，请告诉我希望去的地区或景点')
    validateItinerary(trip.data, plan.items)
    const next = await ports.save({ ...clone(trip.data), candidate: plan.items, candidateReason: [plan.reason,...plan.warnings].join('\n') }, trip)
    ports.check(); ports.saved(next); return next
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new Error((intent.kind === 'create' ? '旅行已创建' : '旅行条件已保存') + '；后续编排未确认完成，请核对候选安排后继续：' + (error instanceof Error ? error.message : '请重试'))
  }
}
export async function savePlanningCandidate(id: string, version: number, ports: PlanningPorts): Promise<TripRecord> {
  ports.check()
  const trip = await ports.get(id); ports.check()
  if (trip.version !== version) throw new Error('候选方案已更新，请重新读取核对后确认')
  if (!await ports.canEdit(id)) throw new Error('你只有查看权限，不能确认行程')
  ports.check()
  const next = await ports.save(applyCandidate(trip.data), trip)
  ports.check(); ports.saved(next); return next
}

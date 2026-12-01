import { api, rpc, saveTrip } from '@/travel/service'
import { loadTravelOverview, type TravelOverview, type OverviewGroup } from '@/travel/overview'
import { locale, t } from '@/i18n'
import { newTrip, type DestinationId, type TripRecord } from '../../../server/shared/travel'
import type { AvailabilityResult, CoordinationCommand, CoordinationContext, DiscoveryCommand, DiscoveryContext, Questionnaire, VisitEvidence } from '../../../server/shared/coordination'

export type TeamGroup = OverviewGroup
export type TeamHome = TravelOverview

export async function home(uid: string): Promise<TeamHome> {
  return loadTravelOverview(uid)
}

export interface NewTeamTrip {
  title: string; destination: DestinationId; start: string; end: string; groupId: number | null;
  city: string; country: string; timeZone: string; latitude: number | null; longitude: number | null;
}
export async function createCoordinatedTrip(input: NewTeamTrip, signal?: AbortSignal): Promise<TripRecord> {
  signal?.throwIfAborted()
  const data = newTrip(input.destination, input.start, input.end)
  data.title = input.title
  data.timeZone = input.timeZone
  if (input.destination === 'custom') data.customDestination = { city: input.city, country: input.country, timeZone: input.timeZone, latitude: input.latitude, longitude: input.longitude }
  const trip = await saveTrip(data, null, input.groupId)
  signal?.throwIfAborted()
  // Keep the saved trip recoverable if the separate enable command fails.
  try { await command(trip.id, 0, 'enable', {}) }
  catch (cause) { throw Object.assign(new Error(t('旅行已建立，协调设置尚未完成。请在下方旅行中打开并启用协调。', 'The trip was created. Open it below to finish enabling coordination.')), { cause, tripId: trip.id }) }
  return trip
}
export function context(tripId: string): Promise<CoordinationContext | null> { return rpc('cems_coordination_context', { p_trip_id: tripId }) }
export function command(tripId: string, version: number, action: CoordinationCommand, payload: Record<string, unknown>): Promise<CoordinationContext> {
  return rpc('cems_coordination_command', { p_trip_id: tripId, p_version: version, p_command: action, p_payload: payload })
}
export function availability(tripId: string, optionId: string): Promise<AvailabilityResult[]> { return rpc('cems_coordination_availability', { p_trip_id: tripId, p_option_id: optionId }) }
export function discovery(): Promise<DiscoveryContext> { return rpc('cems_discovery_context') }
export function discoveryCommand(action: DiscoveryCommand, payload: Record<string, unknown>): Promise<DiscoveryContext> { return rpc('cems_discovery_command', { p_command: action, p_payload: payload }) }
export function requestReport(tripId: string, version: number, signal: AbortSignal): Promise<unknown> { return api(`/trips/${tripId}/coordination/report`, { version, locale: locale.value }, { signal }) }
export function requestPlan(tripId: string, version: number, signal: AbortSignal): Promise<unknown> { return api(`/trips/${tripId}/coordination/plan`, { version, locale: locale.value }, { signal }) }
export interface TravelHistory {
  questionnaire: Questionnaire | null;
  history: VisitEvidence[];
  planned: { tripId: string; title: string; endDate: string; places: string[] }[];
}
export function loadTravelHistory(signal: AbortSignal): Promise<TravelHistory> { return api('/coordination/history', undefined, { signal }) }

export function teamError(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : String(cause)
  if (/VERSION_CONFLICT|40001|其他人已更新/.test(message)) return t('其他成员已更新内容。请重新载入，核对后再提交；本次输入仍保留。', 'Another member updated this trip. Reload and review before submitting again; your input is preserved.')
  if (/PGRST202|does not exist|Could not find the function|schema cache/.test(message)) return t('团队协调服务尚未就绪。请联系维护者完成数据库更新后重试。', 'Team coordination is not ready yet. Ask the maintainer to complete the database update, then retry.')
  const validationMessages: Record<string,[string,string]> = {
    INVALID_QUESTIONNAIRE: ['请核对问卷的预算、币种、开始结束时间与填写长度。','Check the questionnaire’s budget, currency, daily hours and input length.'],
    INVALID_AVAILABILITY: ['请填写有效且结束晚于开始的空闲时间，并核对时区。','Enter a valid availability window ending after it starts, and check the time zone.'],
    INVALID_HISTORY: ['请核对旅行证据的城市、地点、过去日期与填写长度。','Check the city, place, past date and input length in your travel evidence.'],
    INVALID_WISH: ['请核对点位、国家代码和有效的优先级。','Check the place, country code and a valid priority rank.'],
    INVALID_OPTION: ['请核对方案的日期、时区、每日时间、地点与预算。','Check the option’s dates, time zone, daily hours, stops and budget.'],
    INVALID_DISCOVERY_WINDOW: ['请核对展示姓名、欧洲城市、将来的见面时间与有效时区。','Check your display name, European city, future meeting window and valid time zone.'],
    COLLECTION_CLOSED: ['本轮点位已锁定。请队长重新开放协商后再调整。','This round’s choices are locked. Ask the captain to reopen the discussion before changing them.'],
    CONFIRMED_PARTICIPANT_REQUIRED: ['只有本人明确确认同行后才能投票。','Confirm your participation before voting.'],
    JOIN_APPROVAL_REQUIRED: ['这次旅行已经出发，请先申请加入并等待队长审批。','This trip has departed. Send a join request and wait for the captain’s approval.'],
    TRIP_COMPLETED: ['这次旅行已经结束，当前操作不可用。','This trip is completed; this action is no longer available.'],
    DEPARTURE_NOT_READY: ['出发前需要至少两人（含队长）确认、方案决议和有效正式行程。','Departure needs two confirmed travelers including the captain, a decided option and a valid official itinerary.'],
    FORMAL_PLAN_REQUIRED: ['请先核对当前已选方案，生成并确认正式行程。','Review the selected option, then generate and confirm its official itinerary.'],
  }
  for (const [code, copy] of Object.entries(validationMessages)) if (message.includes(code)) return t(copy[0],copy[1])
  const messages: [RegExp, string, string][] = [
    [/deadline|DEADLINE|截止/, '请检查投票截止时间；截止后不能再投票。', 'Check the voting deadline. Voting closes at the deadline.'],
    [/captain|Captain|owner|队长|发起人/, '这项操作需要旅行队长完成。', 'The trip captain must complete this action.'],
    [/constraint|CONSTRAINT|约束|budget|BUDGET/, '方案仍有未满足的个人硬约束，请先调整方案。', 'The option still conflicts with a personal hard constraint. Update the option first.'],
    [/confirm|participant|同行|人数/, '请先由至少两位同行者明确确认，并核对所需信息。', 'At least two travelers must explicitly confirm. Check the required inputs first.'],
    [/permission|Forbidden|Access|42501|权限|membership/, '你当前没有执行此操作的权限。', 'You do not have permission to perform this action.'],
    [/expired|invalidated|overlap|过期|失效/, '这个时间交集已经变化，请刷新后重新选择。', 'This meeting opportunity has changed. Refresh and choose a current window.'],
    [/network|fetch|timeout|超时|网络/i, '连接暂未完成，请重试。保存结果不明时请先刷新核对。', 'The connection did not complete. Retry; if a save may have completed, refresh to check first.'],
  ]
  const found = messages.find(([pattern]) => pattern.test(message))
  if (found) return t(found[1], found[2])
  if (/[\u3400-\u9fff]/u.test(message)) return locale.value === 'en-US' ? t('操作未完成。请检查输入并重新载入后重试。', 'The action did not complete. Check your input, reload and retry.') : message
  return message || t('操作未完成，请重试。', 'The action did not complete. Please retry.')
}

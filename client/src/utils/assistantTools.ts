import {parseTripResearchArgs} from '../../../server/shared/tripResearch'
import {parseKnowledgeArgs,queryKnowledge} from '../../../server/shared/knowledgeQuery'
import {locale as knowledgeLocale} from '@/i18n'
import {parseDayTourArgs} from '../../../server/shared/dayTours'
import { db } from './cloudbase'
import {assistantSemester} from './assistantSemester'
import {getSemester} from '@/semester/service'
import {rankSemesterWishes} from '../../../server/shared/semesterPlaces'
import { plannerChoiceGuide } from './plannerChoices'
import { searchPeerRoutes } from '@/stories/service'
import { parsePeerRouteArgs } from '../../../server/shared/routeStories'
import { researchTrip,searchTravel,searchDayTours,searchLocalSupplier } from './travelSearch'
import { searchPlaceLibrary, searchDestinationGuides, toLibraryView, libraryCoverage } from './placeLibrary'
import { useAuthStore } from '@/stores/auth'
import { useGroupStore } from '@/stores/group'
import { useAgentStore } from '@/stores/agent'
import { useScheduleStore } from '@/stores/schedule'
import { italyAreas, isItaly } from '@/data/planner-routes'
import { readJourneyNotes, replaceJourneyFreeNotes, journeyGenerationNotes } from './plannerFlow'
import { assistantPage } from './assistantBridge'
import { planItineraryEdit, rowPatch, insertRow, type ItineraryPlan, type ItineraryRow } from './itineraryEdit'
import { normalizeStay, locateAddress, stayLocated } from './lodging'
import { api,getTrip, listTrips } from '@/travel/service'
import { clone, destinationInfo, type Place } from '../../../server/shared/travel'
import { assistantWorkspace, workspaceSummary } from './assistantWorkspace'
import { catalogFor } from '../../../server/shared/catalog'
import { missingPlanningFields, parsePlanningOptionsArgs } from '../../../server/shared/assistantPlanning'
import { record, mergePlanPatch, validateAction, validateTool, type AssistantAction, type PageContext, type ToolCall } from '../../../server/shared/assistant'
export type { AssistantAction, PageContext, ToolCall, ToolResult, AssistantResult } from '../../../server/shared/assistant'
type Row = Record<string, unknown>
export interface ChangeReview {
  action: AssistantAction; uid: string; before: Row | null; after: Row; draft: string
  changes: { label: string; before: string; after: string }[]
  state: 'pending' | 'saving' | 'applied' | 'dismissed' | 'error'; error?: string
}
const labels: Record<string,string> = { goals:'旅行目标', areas:'重点地区', customArea:'补充地区', constraints:'旅行约束', memberCount:'出行人数', arrival_time:'到达时间', arrival_place:'到达地点', arrival_method:'到达方式', departure_time:'离开时间', departure_place:'离开地点', departure_method:'离开方式', interests:'我的兴趣', notes:'我的备注', content:'行程名称', itinerary_date:'行程日期', address:'住宿地址', name:'住宿名称', check_in:'入住日期', check_out:'退房日期' }
const valueText = (v: unknown) => Array.isArray(v) ? v.join('、') || '未填写' : v === undefined || v === null || v === '' ? '未填写' : String(v)
function guard(context: PageContext) {
  if (!useAuthStore().uid) throw new Error('请先登录')
  if (!context.proposalId) throw new Error('请先打开一趟旅行，我才能读取或修改它')
  return context.proposalId
}
async function proposal(context: PageContext): Promise<Row> {
  const id = guard(context)
  const { data, error } = await db.from('travel_proposal').select('id,group_id,destination,start_date,end_date,status').eq('id', id).single()
  if (error || !data) throw new Error('当前旅行不可访问，请确认你仍在这趟旅行中')
  if (context.groupId && Number(data.group_id) !== context.groupId) throw new Error('当前旅行与群组不匹配')
  return data as Row
}
export async function readAssistantTool(call: ToolCall, context: PageContext, signal?: AbortSignal): Promise<unknown> {
  validateTool(call)
  if (call.tool === 'search_peer_routes') {
    if (!useAuthStore().uid) throw new Error('请先登录')
    const args=parsePeerRouteArgs(call.args)
    return searchPeerRoutes(args.query,args.country)
  }
  if (call.tool === 'get_planning_options') {
    const trip = context.tripId ? await getTrip(context.tripId) : undefined
    const args=parsePlanningOptionsArgs(call.args)
    const destination=trip?.data.destination ?? args.destination ?? context.planningDraft?.destination ?? context.destinationId
    const customDestination=trip?.data.customDestination ?? args.customDestination ?? context.planningDraft?.customDestination
    const catalog=destination ? catalogFor(destination) : []
    let places=catalog
    if(destination && (destination==='custom' || args.query)){
      const result=trip
        ? await api<{places:Place[]}>('/trips/'+trip.id+'/discover',{query:args.query??''},{signal})
        : await api<{places:Place[]}>('/planning/options',{destination,...(destination==='custom'?{customDestination}:{}),query:args.query},{signal})
      places=[...catalog,...result.places]
    }
    return {
      destination, customDestination,missing:trip?[]:missingPlanningFields({...context.planningDraft,...(destination?{destination}:{}),...(customDestination?{customDestination}:{})}),
      places:places.map(p => ({ id:p.id, name:p.name,localName:p.localName,region:p.region,base:p.base, tags:p.tags, indoor:p.indoor, seasons:p.seasons, durationMinutes:p.durationMinutes,source:p.source })),
      note:'使用这里提供的地点 ID 编排；用时是预留，开放和交通仍需核对。日期和目的地明确即可生成日程草案。',
    }
  }
  if(call.tool==='get_current_trip' && context.semesterId) {
    const uid=useAuthStore().uid
    if(!uid)throw new Error('请先登录')
    const page=assistantSemester(uid)
    if(!page||page.id!==context.semesterId)throw new Error('学期页面已变化，请重新读取')
    const saved=page.saved?await getSemester(context.semesterId):null
    if(useAuthStore().uid!==uid||assistantSemester(uid)?.id!==context.semesterId)throw new Error('账号或学期已变化')
    const project=(data:typeof page.draft)=>({title:data.title,schoolName:data.schoolName,city:data.city,countryCode:data.countryCode,timeZone:data.timeZone,startDate:data.startDate,endDate:data.endDate,budget:data.budgetMinor===null?null:data.budgetMinor/100,reserve:data.reserveMinor/100,reserveIncludedInBudget:true,availableTravelBudget:data.budgetMinor===null?null:Math.max(0,data.budgetMinor-data.reserveMinor)/100,currency:data.currency,pace:data.pace,transport:data.transport,room:data.room,nightTravel:data.nightTravel,interests:data.interests,calendarCoverage:data.calendarCoverage,protectedPeriods:data.protectedPeriods.map(p=>({kind:p.kind,startDate:p.startDate,endDate:p.endDate})),wishes:rankSemesterWishes(data.wishes).map(w=>({id:w.id,destination:w.destination,experience:w.experience,priority:w.priority,rank:w.rank??w.topRank,estimate:w.estimateMinor===null?null:w.estimateMinor/100,...(w.location?{location:{name:w.location.name,latitude:w.location.latitude,longitude:w.location.longitude}}:{})}))})
    return {mode:'semester',...(page.onboarding?{onboarding:page.onboarding}:{}),semesterId:context.semesterId,version:saved?.version??0,saved:saved?project(saved.data):null,page_form_values:project(page.draft),unsaved:page.dirty,selectedWishId:context.wishId,readOnly:true,note:'以城市为出发基地，结合已确认预算、顺序和交换期间推荐。budget是整个学期的总预算且已包含reserve备用金；可分配旅行金额以availableTravelBudget为准，禁止把budget和reserve相加。城市estimate是从这份可用余额中分配的意向额度，不是额外资金或实时报价。学校只作地图位置，不推断课表。每轮只补问必要的一项信息。旅行日期未知时可先推荐季节和当地特点。只推荐时不能创建或修改旅行。用户明确要求生成网页日程后，沿用已有条件，只补问缺的具体日期或目的地；支持自选城市，不能局限于预置三个目的地。历史同学路线按旅行月份引用，实际天气仅使用预报范围内资料。'}
  }
  if (call.tool === 'get_current_trip' && !context.tripId && !context.proposalId) {
    return { trip:null, planningDraft:context.planningDraft || {}, destination:context.destinationId, missing:missingPlanningFields(context.planningDraft || {}), canCreate:true, note:'还没有建立云端旅行。请在聊天中收集缺项，随后直接创建并设计，不必让用户先填表。' }
  }
  if(call.tool==='query_knowledge')return queryKnowledge(parseKnowledgeArgs(call.args),knowledgeLocale.value==='en-US'?'en':'zh')
  if(call.tool==='research_trip_plan')return researchTrip(parseTripResearchArgs(call.args),signal)
  if(call.tool==='search_day_tours')return searchDayTours(parseDayTourArgs(call.args),signal)
  if (call.tool === 'search_dida' || call.tool === 'search_partner') {
    return searchLocalSupplier(call.tool, call.args, signal)
  }
  if (call.tool === 'search_travel_info') {
    return searchTravel({ query:String(call.args.query || ''), ...(typeof call.args.site === 'string' ? { site:call.args.site } : {}), ...(typeof call.args.freshness === 'string' ? { freshness:call.args.freshness } : {}) }, signal)
  }
  if (call.tool === 'search_library') {
    const query = String(call.args.query || ''), region = typeof call.args.region === 'string' ? call.args.region : ''
    const places = searchPlaceLibrary(query, region).map(toLibraryView)
    const guides = searchDestinationGuides(query, region)
    return { places, guides, coverage: libraryCoverage, note: '平台资料库：平台编辑研究候选，不是同学实测分享；引用时带官方来源与核实时间（source.checkedAt）。空结果表示资料库未覆盖该目的地或信息，可转 search_travel_info。' }
  }
  if (call.tool === 'get_my_trips') {
    if (!useAuthStore().uid) throw new Error('请先登录')
    if (context.tripId || !context.proposalId) {
      return { trips:(await listTrips()).map(row => ({ id:row.id, title:row.data.title, destination:destinationInfo[row.data.destination].name, startDate:row.data.startDate, endDate:row.data.endDate })), note:'本人可访问的旅行，仅作跨旅行上下文；不包含旅行成员、费用或私人日记。' }
    }
    const store = useGroupStore()
    await store.loadHomeData()
    if (store.loadError) throw new Error(store.loadError)
    return { trips: store.proposals.map(p => ({ id: p.id, destination: p.destination, start_date: p.start_date, end_date: p.end_date, status: p.status, group_id: p.group_id })), note: '本人发起或已接受的全部旅行；仅用于跨旅行上下文（如避免重复地点或景观），不得据此猜测他人信息。' }
  }
  if (call.tool === 'get_my_groups') {
    const store = useGroupStore(); await store.loadMyGroups()
    if (store.loadError) throw new Error(store.loadError)
    return store.myGroups.map(group => ({ groupId: group.id, name: group.group_name }))
  }
  if (call.tool === 'get_my_schedule') {
    const store = useScheduleStore(); await store.load()
    if (store.loadError) throw new Error(store.loadError)
    return store.items.slice(-120).map(item => ({ date: item.schedule_date, activity: item.activity_name, remark: item.remark }))
  }
  if (context.tripId) {
    if (!useAuthStore().uid) throw new Error('请先登录')
    const current = await getTrip(context.tripId)
    if (call.tool === 'get_itinerary') return { tripId:current.id, version:current.version, items:clone(current.data.itinerary), note:'云端已保存的正式行程；不包含待确认候选方案或尚未保存的页面编辑。' }
    if (call.tool !== 'get_current_trip') throw new Error('页面切换应由页面操作器执行')
    const page = assistantWorkspace(current.id, useAuthStore().uid)
    return {
      trip:workspaceSummary(current),
      candidate:current.data.candidate ? { pending:true, count:current.data.candidate.length, reason:current.data.candidateReason } : null,
      page_form_values:page ? { ...workspaceSummary({ ...page.saved, data:page.draft }), unsaved:page.dirty, basedOnVersion:page.saved.version } : null,
      note:'旅行、正式行程与候选方案来自不同状态。页面值可能尚未保存；候选方案未应用。可通过对话规划保存偏好和生成候选，正式行程需确认。',
    }
  }
  const current = await proposal(context), id = Number(current.id)
  if (call.tool === 'get_itinerary') {
    const { data, error } = await db.from('travel_itinerary').select('id,itinerary_date,category,content,sort_order,detail').eq('proposal_id', id).order('itinerary_date').order('sort_order').limit(300)
    if (error) throw error
    const rows = (data || []) as ItineraryRow[]
    const { data: owner } = await db.from('travel_proposal').select('proposer_id').eq('id', id).single()
    return {
      trip_dates: { start_date: current.start_date, end_date: current.end_date },
      can_change_trip_dates: owner?.proposer_id === useAuthStore().uid,
      items: rows.map(row => ({ itemId: row.id, date: row.itinerary_date, category: row.category, name: row.content, position: 0, duration: typeof row.detail?.visit_duration === 'string' ? row.detail.visit_duration : '', tips: typeof row.detail?.tips === 'string' ? row.detail.tips : '' }))
        .map((item, index, list) => ({ ...item, position: list.slice(0, index + 1).filter(other => other.date === item.date).length })),
      note: '正式行程条目，按日期和当天顺序排列；position 是当天第几项。不包含尚未应用的 AI 大纲。修改请用 edit_itinerary 一次性提出。',
    }
  }
  if (call.tool !== 'get_current_trip') throw new Error('页面切换应由页面操作器执行')
  const agent = useAgentStore()
  await assistantPage(id)?.settle()
  const [plan, infos, outline] = await Promise.all([agent.loadPlanInput(id), agent.loadMemberInfos(id), agent.loadOutline(id)])
  const mine = infos.find(info => info.user_id === useAuthStore().uid)
  const page = assistantPage(id), draft = record(page?.draft())
  const savedCount = record(record(plan?.style).planner).memberCount
  return {
    trip: current,
    plan: plan ? { goals:plan.goals, style:plan.style, selected_pois:plan.selected_pois, lodging:Array.isArray(plan.lodging) ? plan.lodging.map(normalizeStay).map((stay, i) => ({ number:i + 1, address:stay.address, name:stay.name, check_in:stay.check_in, check_out:stay.check_out, notes:stay.notes, located:stayLocated(stay) })) : [], imported_guide_present:Boolean(plan.guide), member_count_mode:typeof savedCount === 'number' ? 'manual_override' : 'follow_participants', effective_member_count:typeof savedCount === 'number' ? savedCount : draft.participantCount } : null,
    my_meeting_info: mine ? { arrival_time:mine.arrival_time, arrival_method:mine.arrival_method, arrival_place:mine.arrival_place, departure_time:mine.departure_time, departure_method:mine.departure_method, departure_place:mine.departure_place, interests:mine.interests, notes:journeyGenerationNotes(mine.notes) } : null,
    saved_outline: outline ? { version:outline.version, status:outline.status, title:outline.outline.title, days:outline.outline.days.map(day => ({ date:day.date, theme:day.theme, places:day.places.map(place => place.name) })) } : null,
    page_form_values: page ? { note:'当前表单值可能包含未保存编辑；不能把所有值视为未保存。自动人数为空代表跟随参与人数，并非未确认。', goals:draft.goals, areas:draft.areas, customArea:draft.customArea, constraints:draft.constraints, memberCount:draft.memberCount, myInfo:draft.myInfo } : null,
    planning_field_guide:plannerChoiceGuide,
    available_areas: isItaly(String(current.destination || '')) ? italyAreas.map(area => area.name) : [],
  }
}
function tableFor(action: AssistantAction) { return action.type === 'update_plan' || action.type === 'update_lodging' ? 'trip_plan_input' : action.type === 'update_my_info' ? 'trip_member_info' : 'travel_itinerary' }
/** Snapshot an itinerary batch edit is reviewed against; compared again right before saving. */
async function readItinerarySnapshot(proposalId: number): Promise<Row> {
  const [{ data: trip, error: tripError }, { data: items, error }] = await Promise.all([
    db.from('travel_proposal').select('id,start_date,end_date,proposer_id').eq('id', proposalId).single(),
    db.from('travel_itinerary').select('id,itinerary_date,category,content,sort_order,detail').eq('proposal_id', proposalId).order('id').limit(500),
  ])
  if (tripError || !trip) throw new Error('当前旅行不可访问，请确认你仍在这趟旅行中')
  if (error) throw error
  // Only the fields a traveller sees in the review take part in the conflict check; photos and
  // introductions filled in by background lookups must not make the review stale.
  const visible = (detail: unknown) => { const d = record(detail), out: Row = {}; for (const key of ['visit_duration', 'tips']) if (typeof d[key] === 'string' && d[key]) out[key] = d[key]; return out }
  return { trip, items: ((items || []) as Row[]).map((row: Row) => ({ id: Number(row.id), itinerary_date: String(row.itinerary_date).slice(0, 10), category: row.category, content: row.content, sort_order: Number(row.sort_order), detail: visible(row.detail) })) }
}
async function readSource(action: AssistantAction): Promise<Row | null> {
  if (action.type === 'edit_itinerary') return readItinerarySnapshot(action.proposalId)
  let query = db.from(tableFor(action)).select('*').eq('proposal_id', action.proposalId)
  if (action.type === 'update_my_info') query = query.eq('user_id', useAuthStore().uid)
  if (action.type === 'update_itinerary') query = query.eq('id', action.itemId)
  const { data, error } = await query.limit(1)
  if (error) throw error
  return data?.[0] as Row || null
}
export async function prepareAssistantChange(value: AssistantAction, context: PageContext): Promise<ChangeReview> {
  const action = validateAction(value, guard(context)), current = await proposal(context)
  const page = assistantPage(action.proposalId)
  await page?.settle()
  const before = await readSource(action)
  if (action.type === 'edit_itinerary') {
    const trip = record(before?.trip), items = (before?.items ?? []) as ItineraryRow[]
    const plan = planItineraryEdit(items, { start_date: String(trip.start_date).slice(0, 10), end_date: String(trip.end_date).slice(0, 10) }, action.patch)
    if (plan.datesChanged && trip.proposer_id !== useAuthStore().uid) throw new Error('只有旅行发起人可以修改旅行日期；可以请发起人调整日期后再安排这些天')
    return { action, uid: useAuthStore().uid, before, after: { plan }, draft: JSON.stringify(page?.draft() ?? null), state: 'pending', changes: plan.lines }
  }
  if (action.type === 'update_itinerary' && !before) throw new Error('没有找到正式行程条目；请先在规划中应用大纲')
  if (action.type === 'update_plan' && action.patch.areas?.some(area => !italyAreas.some(item => item.name === area))) throw new Error('请使用已有地区选项；其他地点填写在补充地区')
  if (action.type === 'update_plan' && action.patch.areas?.length && !isItaly(String(current.destination || ''))) throw new Error('这趟旅行请使用补充地区填写具体地点')
  if (action.type === 'update_itinerary' && action.patch.itinerary_date && (action.patch.itinerary_date < String(current.start_date) || action.patch.itinerary_date > String(current.end_date))) throw new Error('行程日期必须在本次旅行日期内')
  const defaults: Row = action.type === 'update_my_info' ? { arrival_time:'', arrival_method:'other', arrival_place:'', departure_time:'', departure_method:'other', departure_place:'', interests:[], notes:'' } : { goals:'', guide:null }
  const source = before || defaults
  const after = action.type === 'update_plan' ? mergePlanPatch(source, { ...action.patch }) : { ...source, ...action.patch }
  if (action.type === 'update_my_info' && action.patch.notes !== undefined) after.notes = replaceJourneyFreeNotes(String(source.notes || ''), action.patch.notes)
  if (action.type === 'update_my_info' && after.arrival_time && after.departure_time && String(after.arrival_time) > String(after.departure_time)) throw new Error('离开时间不能早于到达时间')
  const planBefore = record(record(source.style).planner)
  if (action.type === 'update_lodging') {
    // Add or change one stay; a new or changed address is located before the review is shown.
    const stays = Array.isArray(source.lodging) ? source.lodging.map(normalizeStay) : []
    const { index, ...fields } = action.patch
    if (index !== undefined && !stays[index - 1]) throw new Error('没有找到这段住宿，请重新读取住宿列表')
    const old = index !== undefined ? stays[index - 1]! : normalizeStay({})
    const stay = { ...old, ...fields }
    if (fields.address !== undefined && fields.address.trim() !== old.address.trim()) { stay.lat = null; stay.lon = null; const point = await locateAddress(stay.address).catch(() => null); if (point) { stay.lat = point.lat; stay.lon = point.lon } }
    if (stay.check_in && stay.check_out && stay.check_out < stay.check_in) throw new Error('退房日期不能早于入住日期')
    const list = index !== undefined ? stays.map((item, i) => i === index - 1 ? stay : item) : [...stays, stay]
    const changes = Object.entries(fields).map(([key, value]) => ({ label:labels[key] || key, before:valueText(record(old)[key]), after:valueText(value) })).filter(change => change.before !== change.after)
    if (fields.address !== undefined) changes.push({ label:'地图定位', before:stayLocated(old) ? '已定位' : '未定位', after:stayLocated(stay) ? '已定位，用作每天的起点和终点' : '没找到，规划时只按文字地址' })
    return { action, uid: useAuthStore().uid, before, after:{ ...source, lodging:list }, draft: JSON.stringify(page?.draft() ?? null), state:'pending', changes }
  }
  return { action, uid: useAuthStore().uid, before, after, draft: JSON.stringify(page?.draft() ?? null), state:'pending', changes:Object.entries(action.patch).map(([key,value]) => ({ label:labels[key] || key, before:valueText(action.type === 'update_plan' && key !== 'goals' ? planBefore[key] : key === 'notes' && action.type === 'update_my_info' ? readJourneyNotes(String(source.notes || '')).notes : source[key]), after:valueText(value) })).filter(change => change.before !== change.after) }
}
/** Optimistic comparison is also put into the UPDATE predicate, so a stale review cannot overwrite another editor. */
export async function applyAssistantChange(review: ChangeReview, context: PageContext, signal: AbortSignal): Promise<void> {
  if (review.state !== 'pending') throw new Error('该变更已处理，请重新提出修改')
  const action = validateAction(review.action, guard(context))
  if (review.uid !== useAuthStore().uid) throw new Error('账号已变化，请重新提出修改')
  await assistantPage(action.proposalId)?.settle()
  if (JSON.stringify(assistantPage(action.proposalId)?.draft() ?? null) !== review.draft || JSON.stringify(await readSource(action)) !== JSON.stringify(review.before)) throw new Error('信息已发生变化，请重新读取并生成变更，避免覆盖新内容')
  if (signal.aborted || review.uid !== useAuthStore().uid) throw new DOMException('已停止', 'AbortError')
  review.state = 'saving'
  if (action.type === 'edit_itinerary') {
    await saveItineraryPlan(action.proposalId, review.after.plan as ItineraryPlan)
    review.state = 'applied'
    if (review.uid === useAuthStore().uid) useAgentStore().assistantRevision = { proposalId: action.proposalId, at: Date.now() }
    return
  }
  const stamp = new Date().toISOString()
  const patch: Row = action.type === 'update_plan' ? {
    ...(action.patch.goals !== undefined ? { goals:review.after.goals } : {}),
    ...(Object.keys(action.patch).some(key => key !== 'goals') ? { style:review.after.style } : {}), updated_by:review.uid, update_time:stamp,
  } : action.type === 'update_lodging' ? { lodging:review.after.lodging, updated_by:review.uid, update_time:stamp
  } : action.type === 'update_my_info' ? { ...action.patch, ...(action.patch.notes !== undefined ? { notes:review.after.notes } : {}), update_time:stamp } : { ...action.patch }
  if (action.type === 'update_itinerary' && action.patch.content !== undefined && action.patch.content !== review.before?.content) {
    // A changed place name invalidates old geocoding and images; do not show an old point as the new place.
    const detail = { ...record(review.before?.detail) }
    for (const key of ['lat','lon','image_url','description','visit_duration','tips','address','search_query','transport_to_next','day_transport']) delete detail[key]
    patch.detail = detail
  }
  let result: { data: unknown; error: unknown }
  if (review.before) {
    let query = db.from(tableFor(action)).update(patch).eq('proposal_id', action.proposalId).eq('id', review.before.id)
    if (action.type === 'update_my_info') query = query.eq('user_id', review.uid)
    // These tables have no trigger that advances update_time on every writer: compare all relevant source columns too.
    for (const key of action.type === 'update_itinerary' ? ['content','itinerary_date','sort_order'] : action.type === 'update_my_info' ? ['arrival_time','arrival_method','arrival_place','departure_time','departure_method','departure_place','notes'] : ['goals','update_time']) query = query.eq(key, review.before[key])
    if (action.type === 'update_my_info') query = query.eq('interests', JSON.stringify(review.before.interests))
    if (action.type === 'update_plan') query = review.before.style ? query.eq('style', JSON.stringify(review.before.style)) : query.is('style', null)
    if (action.type === 'update_lodging') query = review.before.lodging == null ? query.is('lodging', null) : query.eq('lodging', JSON.stringify(review.before.lodging))
    if (action.type === 'update_itinerary' && 'detail' in patch) query = review.before.detail == null ? query.is('detail', null) : query.eq('detail', JSON.stringify(review.before.detail))
    result = await query.select('*')
  } else result = await db.from(tableFor(action)).insert({ ...review.after, ...patch, proposal_id:action.proposalId, ...(action.type === 'update_my_info' ? { user_id:review.uid } : {}) }).select('*')
  if (result.error) throw new Error('保存未完成，请重新读取后核对；你的登录权限可能已变化')
  if (!Array.isArray(result.data) || !result.data.length) throw new Error('信息已被更新或没有修改权限，请重新读取后核对')
  review.state = 'applied'
  if (review.uid === useAuthStore().uid) {
    assistantPage(action.proposalId)?.sync(action, { ...review.after, ...patch, ...record(result.data[0]) })
    useAgentStore().assistantRevision = { proposalId:action.proposalId, at:Date.now() }
  }
}

/**
 * Writes a reviewed batch. Each existing row is updated only while it still has the values shown in
 * the review. Steps run one by one, so a failure part-way is reported as possibly partial.
 */
async function saveItineraryPlan(proposalId: number, plan: ItineraryPlan): Promise<void> {
  let wrote = false
  const fail = (message: string) => new Error(wrote ? '部分修改已保存，其余未完成：' + message + '。请刷新行程后核对。' : message)
  try {
    if (plan.datesChanged) {
      const { data, error } = await db.from('travel_proposal').update({ start_date: plan.dates.start_date, end_date: plan.dates.end_date }).eq('id', proposalId).select('id')
      if (error || !data?.length) throw fail('旅行日期未能保存，只有旅行发起人可以修改日期')
      wrote = true
    }
    for (const row of plan.deletes) {
      const { data, error } = await db.from('travel_itinerary').delete().eq('proposal_id', proposalId).eq('id', row.id).eq('content', row.content).select('id')
      if (error || !data?.length) throw fail(`「${row.content}」未能删除，可能已被旅伴修改`)
      wrote = true
    }
    for (const { before, after, fields } of plan.updates) {
      const { data: live, error: readError } = await db.from('travel_itinerary').select('detail').eq('proposal_id', proposalId).eq('id', before.id).limit(1)
      if (readError || !live?.length) throw fail(`「${before.content}」已不存在，可能已被旅伴删除`)
      const patch = rowPatch({ ...before, detail: record(live[0].detail) }, after, fields)
      const { data, error } = await db.from('travel_itinerary').update(patch).eq('proposal_id', proposalId).eq('id', before.id).eq('content', before.content).eq('itinerary_date', before.itinerary_date).eq('sort_order', before.sort_order).select('id')
      if (error || !data?.length) throw fail(`「${before.content}」未能保存，可能已被旅伴修改`)
      wrote = true
    }
    if (plan.inserts.length) {
      const { data, error } = await db.from('travel_itinerary').insert(plan.inserts.map(stop => insertRow(proposalId, stop))).select('id')
      if (error || (data?.length ?? 0) !== plan.inserts.length) throw fail('新增的条目未能全部保存')
      wrote = true
    }
  } finally {
    if (wrote) {
      const group = useGroupStore()
      await group.loadProposalContext(proposalId).catch(() => undefined)
    }
  }
}

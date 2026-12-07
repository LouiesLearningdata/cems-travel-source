import { clone, datesBetween, destinationInfo, kmBetween, validScheduleDetails, validateItinerary, type Currency, type DestinationId, type Place, type PlanItem, type TripData } from './travel.js';

export interface PlanningDraft {
  customDestination?:TripData['customDestination']; destination?: DestinationId; title?: string; startDate?: string; endDate?: string;
  travelerCount?: number; pace?: 'relaxed' | 'balanced' | 'active'; budget?: number | null;
  currency?: Currency; interests?: string[]; needs?: string; departure?: string;
  scheduleDetails?: TripData['scheduleDetails'];
  regions?: string[]; placeIds?: string[]; mustPlaceIds?: string[];
}
export interface PlanningIntent {
  kind: 'collect' | 'create' | 'design'; patch: PlanningDraft;
  tripId?: string; baseVersion?: number;
  schedule?: PlanningChoice[];
}
export interface PlanningChoice { placeId: string; date: string; start?: string }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('规划信息格式不正确');
  return value as Record<string, unknown>;
}
export function parsePlanningDraft(value: unknown): PlanningDraft {
  const row = object(value);
  const checks: Record<string, (value: unknown) => boolean> = {
    customDestination: v => {try {const c=object(v);if(Object.keys(c).sort().join()!==['city','country','timeZone','latitude','longitude'].sort().join()||typeof c.city!=='string'||!c.city.trim()||c.city.length>160||typeof c.country!=='string'||!/^[A-Z]{2}$/.test(c.country)||typeof c.timeZone!=='string')return false;new Intl.DateTimeFormat('en',{timeZone:c.timeZone});return(c.latitude===null&&c.longitude===null)||(typeof c.latitude==='number'&&Number.isFinite(c.latitude)&&Math.abs(c.latitude)<=90&&typeof c.longitude==='number'&&Number.isFinite(c.longitude)&&Math.abs(c.longitude)<=180)}catch{return false}},
    destination: v => typeof v === 'string' && Object.hasOwn(destinationInfo, v),
    title: v => typeof v === 'string' && v.trim().length > 0 && v.length <= 120,
    startDate: v => date(v), endDate: v => date(v),
    travelerCount: v => Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 100,
    pace: v => ['relaxed', 'balanced', 'active'].includes(String(v)),
    budget: v => v === null || typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100000000,
    currency: v => ['CHF', 'EUR', 'CNY', 'GBP', 'USD'].includes(String(v)),
    interests: v => strings(v, 20, 80), regions: v => strings(v, 12, 80),
    placeIds: v => strings(v, 100, 100), mustPlaceIds: v => strings(v, 100, 100),
    needs: v => typeof v === 'string' && v.length <= 3000,
    departure: v => typeof v === 'string' && v.length <= 200,
    scheduleDetails: validScheduleDetails,
  };
  if (Object.entries(row).some(([key, v]) => !checks[key]?.(v))) throw new Error('规划字段或内容不符合要求');
  if (row.startDate && row.endDate) datesBetween(String(row.startDate), String(row.endDate));
  return Object.fromEntries(Object.entries(row).map(([key, v]) => [key, Array.isArray(v) ? [...v] : v])) as PlanningDraft;
}
function strings(value: unknown, count: number, length: number): boolean {
  return Array.isArray(value) && value.length <= count && value.every(v => typeof v === 'string' && v.trim().length > 0 && v.length <= length);
}
function date(value: unknown): boolean { try { return typeof value === 'string' && datesBetween(value, value).length === 1; } catch { return false; } }
export function missingPlanningFields(draft: PlanningDraft): string[] {
  return [(!draft.destination || draft.destination==='custom'&&!draft.customDestination) && '目的地', !draft.startDate && '出发日期', !draft.endDate && '结束日期'].filter((v): v is string => !!v);
}
export function wantsOnlyRecommendations(message: string): boolean {
  return /(?:只|仅)(?:想)?(?:了解|看看|推荐|给建议)|(?:暂时|先|请)?不(?:要|用)(?:创建(?:旅行)?|写入网页|保存(?:草案|旅行))|\b(?:only|just)\s+(?:recommend|suggest|describe)\b|\b(?:don[’']t|do not)\s+(?:create|save)\s+(?:a |the |any )?(?:trip|draft)\b/i.test(message)
}
export function asksForTripSchedule(message: string): boolean {
  if (wantsOnlyRecommendations(message)) return false
  return /(?:生成|设计|做成|排出|安排|整理成|给我|制作|转成|写入|建立|创建)[^。！？\n]{0,38}(?:日程|行程|每日安排|旅行计划|旅行方案)|(?:帮我)?规划(?:一趟|一次|这趟|这个行程)|(?:这版|刚才的方案)[^。！？\n]{0,16}(?:保存到网页|做成日程)|\b(?:daily itinerary|daily schedule|day.by.day plan|(?:build|create|draft|plan|make|put|turn|generate|schedule)[^.!?\n]{0,65}(?:itinerary|daily schedule|trip plan|\ba trip\b))\b/i.test(message)
}

export function parsePlanningOptionsArgs(value: unknown) {
  const row=object(value)
  if (Object.keys(row).some(key=>!['destination','customDestination','query','locale'].includes(key)) ||
    row.query!==undefined&&(typeof row.query!=='string'||!row.query.trim()||row.query.length>100)) throw new Error('请填写有效的公开地点关键词')
  const planning=parsePlanningDraft({
    ...(row.destination!==undefined?{destination:row.destination}:{}),
    ...(row.customDestination!==undefined?{customDestination:row.customDestination}:{}),
  })
  if (planning.customDestination && planning.destination!=='custom') throw new Error('自选城市必须使用城市规划')
  return {destination:planning.destination,customDestination:planning.customDestination,query:typeof row.query==='string'?row.query.trim():undefined,locale:row.locale==='en-US'?'en-US':row.locale==='zh-CN'?'zh-CN':undefined}
}
export function parsePlanningIntent(value: unknown, scope: { tripId?: string; proposalId?: number }): PlanningIntent {
  const row = object(value);
  if (Object.keys(row).some(key => !['kind', 'patch', 'tripId', 'baseVersion', 'schedule'].includes(key))) throw new Error('不支持的规划操作');
  const patch = parsePlanningDraft(row.patch ?? {});
  if (scope.proposalId) throw new Error('请在新版旅行中使用对话规划');
  if (row.kind === 'design') {
    if (!scope.tripId || row.tripId !== scope.tripId || !Number.isSafeInteger(row.baseVersion) || Number(row.baseVersion) < 1) throw new Error('规划只能应用到当前已读取的旅行版本');
  } else if (!['collect', 'create'].includes(String(row.kind)) || scope.tripId || row.tripId !== undefined || row.baseVersion !== undefined) throw new Error('创建规划只能用于尚未绑定旅行的对话');
  if (row.kind === 'collect' && row.schedule !== undefined) throw new Error('条件尚未齐备时不执行编排');
  return { kind: row.kind as PlanningIntent['kind'], patch, ...(row.schedule !== undefined ? {schedule:parsePlanningSchedule(row.schedule)} : {}), ...(row.kind === 'design' ? { tripId: String(row.tripId), baseVersion: Number(row.baseVersion) } : {}) };
}
export function parsePlanningSchedule(value: unknown): PlanningChoice[] {
  if (!Array.isArray(value) || !value.length || value.length > 150) throw new Error('每日安排数量不正确');
  return value.map(item => {
    const row = object(item);
    if (Object.keys(row).some(k => !['placeId','date','start'].includes(k)) || typeof row.placeId !== 'string' || !row.placeId.trim() || row.placeId.length > 100 || !date(row.date)
      || row.start !== undefined && (typeof row.start !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.start))) throw new Error('每日安排只能包含地点、真实日期和可选时间');
    return {placeId:row.placeId,date:String(row.date),...(row.start !== undefined ? {start:String(row.start)} : {})};
  });
}
/** Model choices never supply coordinates, source facts, durations or lock state. */
export function proposeConversationPlan(trip: TripData, pool: Place[], value: unknown, now: string): {items:PlanItem[];warnings:string[]} {
  const choices = parsePlanningSchedule(value), dates = datesBetween(trip.startDate,trip.endDate);
  const items = clone(trip.itinerary.filter(item=>item.locked)), seen = new Set<string>();
  for (const choice of choices) {
    const place = pool.find(p=>p.id===choice.placeId);
    if (!place || !['want','must'].includes(trip.selected[place.id]) || !dates.includes(choice.date)) throw new Error('每日安排引用了未选择的地点或旅行范围外的日期');
    if (seen.has(place.id)) throw new Error('同一地点不能在候选中重复安排'); seen.add(place.id);
    const locked = items.find(item=>item.placeId===place.id);
    if (locked) {if(locked.date!==choice.date || choice.start && locked.start!==choice.start)throw new Error('不能移动已锁定的安排');continue;}
    if (place.seasons.length && !place.seasons.includes(Number(choice.date.slice(5,7)))) throw new Error(place.name+'不适合当前资料标注的季节，请换一个地点');
    const stay = trip.stays.find(s=>s.confirmed && s.checkIn<=choice.date && s.checkOut>choice.date);
    if (stay?.latitude != null && stay.longitude != null && place.latitude != null && place.longitude != null && kmBetween({latitude:stay.latitude,longitude:stay.longitude},{latitude:place.latitude,longitude:place.longitude})>110) throw new Error('安排距离已订住宿过远，请围绕住宿重新设计');
    const daily = items.filter(item=>item.date===choice.date), last = [...daily].sort((a,b)=>a.start.localeCompare(b.start)).at(-1);
    const cursor = last ? Number(last.start.slice(0,2))*60+Number(last.start.slice(3))+last.durationMinutes+45 : 9*60;
    const start = choice.start || String(Math.floor(cursor/60)).padStart(2,'0')+':'+String(cursor%60).padStart(2,'0');
    items.push({id:'plan-'+place.id+'-'+choice.date,placeId:place.id,name:place.name,date:choice.date,start,durationMinutes:place.durationMinutes,latitude:place.latitude,longitude:place.longitude,locked:false,note:'',reason:'按对话中的日期与偏好安排；'+place.durationBasis,source:clone(place.source),transport:{mode:'待核实',minutes:null,basis:'交通运营、时刻及票价待核实；编排缓冲不是实际交通用时',checkedAt:now}});
  }
  validateItinerary(trip,items);
  const missing = pool.filter(place=>trip.selected[place.id]==='must'&&!items.some(item=>item.placeId===place.id));
  return {items:items.sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start)),warnings:[...(pool.some(p=>choices.some(c=>c.placeId===p.id)&&!p.seasons.length)?['部分已选地点的季节与开放情况尚待核实，当前安排只是规划预留。']:[]),...(missing.length?['以下必去地点尚未排入：'+missing.map(p=>p.name).join('、')]:[]),'地点与用时来自平台资料；具体交通、开放、预约与天气仍需核实。']};
}

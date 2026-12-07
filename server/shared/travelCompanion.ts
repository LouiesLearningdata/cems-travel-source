import {parseDayTourArgs,tourPlatform,type DayTourArgs,type DayTourCandidate} from './dayTours.js';
import { clone, datesBetween, validateItinerary, type PlanItem, type Source, type TripRecord } from './travel.js';
import { parseTravelSearchArgs, type TravelSearchArgs } from './travelSearch.js';
import { parsePeerRouteArgs } from './routeStories.js';
import { parseKnowledgeArgs, type KnowledgeArgs } from './knowledgeQuery.js';
import { parsePartnerSearch, type PartnerSearch } from './partnerSearch.js';
import { parseDidaSearch, type DidaSearch } from './didaSearch.js';
import { parseTravellerContext, type TravellerContext } from './travellerContext.js';

export interface CompanionLocation { latitude: number; longitude: number }
export type CompanionToolCall =
  | { id: string; tool: 'search_partner'; args: PartnerSearch }
  | { id: string; tool: 'search_dida'; args: DidaSearch }
  | { id:string;tool:'search_day_tours';args:DayTourArgs }
  | { id: string; tool: 'resolve_destination'; args: { query: string } }
  | { id: string; tool: 'get_weather'; args: { date?: string } }
  | { id: string; tool: 'search_peer_routes'; args: { query:string;country?:string } }
  | { id: string; tool: 'search_travel_info'; args: TravelSearchArgs }
  | { id: string; tool: 'query_knowledge'; args: KnowledgeArgs };
export type CompanionObservation = CompanionToolCall & { ok: boolean; data?: unknown; error?: string };
export interface CompanionPayload {
  locale?: 'zh-CN' | 'en-US';
  message: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  location?: CompanionLocation | null;
  observations: CompanionObservation[];
  traveller?: TravellerContext;
}
export interface CompanionDestination extends CompanionLocation { id: string; name: string; address?: string; sourceUrl?: string }
export interface CompanionAdjustment { items: PlanItem[]; reason: string; baseVersion: number; warnings: string[] }
export interface CompanionResult { reply: string; tool_calls: CompanionToolCall[]; adjustment: CompanionAdjustment | null }
export class CompanionValidationError extends Error {}
function fail(message = '旅行中助手返回内容不符合要求'): never { throw new CompanionValidationError(message); }
function row(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail();
  return value as Record<string, unknown>;
}
function fields(value: Record<string, unknown>, allowed: string[]) { if (Object.keys(value).some(key => !allowed.includes(key))) fail(); }
function text(value: unknown, max: number, empty = false): string {
  if (typeof value !== 'string' || value.length > max || (!empty && !value.trim())) return fail();
  return value;
}
function list(value: unknown, max: number): unknown[] { if (!Array.isArray(value) || value.length > max) return fail(); return value; }
function number(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) return fail();
  return value;
}
function date(value: unknown): string { const result = text(value, 10); datesBetween(result, result); return result; }
function time(value: unknown): string { const result = text(value, 5); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(result)) fail(); return result; }
function sourceUrl(value: unknown): string {
  const result = text(value, 1500, true);
  if (result && !/^https?:\/\//i.test(result)) fail();
  return result;
}
export function parseCompanionLocation(value: unknown): CompanionLocation {
  const data = row(value); fields(data, ['latitude', 'longitude']);
  return { latitude:number(data.latitude, -90, 90), longitude:number(data.longitude, -180, 180) };
}
export function parseCompanionToolCall(value: unknown): CompanionToolCall {
  const data = row(value), args = row(data.args); fields(data, ['id', 'tool', 'args']);
  const id = text(data.id, 80);
  if (!/^[\w-]+$/.test(id)) fail();
  if (data.tool === 'resolve_destination') { fields(args, ['query']); return { id, tool:data.tool, args:{ query:text(args.query, 200) } }; }
  if (data.tool === 'get_weather') { fields(args, ['date']); return { id, tool:data.tool, args:args.date === undefined ? {} : { date:date(args.date) } }; }
  if (data.tool === 'search_travel_info') return { id, tool:data.tool, args:parseTravelSearchArgs(args) };
  if (data.tool === 'search_partner') {
    return { id, tool:data.tool, args:parsePartnerSearch(args) };
  }
  if (data.tool === 'search_dida') return { id, tool:data.tool, args:parseDidaSearch(args) };
  if (data.tool === 'search_day_tours') return {id,tool:data.tool,args:parseDayTourArgs(args)};
  if (data.tool === 'search_peer_routes') return { id, tool:data.tool, args:parsePeerRouteArgs(args) };
  if (data.tool === 'query_knowledge') return { id, tool:data.tool, args:parseKnowledgeArgs(args) };
  return fail('助手请求了不支持的工具');
}
export function parseCompanionPayload(value: unknown): CompanionPayload {
  const data = row(value); fields(data, ['message', 'history', 'location', 'observations', 'locale', 'traveller']);
  if (data.locale !== undefined && data.locale !== 'zh-CN' && data.locale !== 'en-US') fail('Unsupported response language');
  if (JSON.stringify(data).length > 80000) fail('请求内容过长');
  const history = list(data.history ?? [], 8).map((value): CompanionPayload['history'][number] => {
    const item = row(value); fields(item, ['role', 'content']);
    if (item.role !== 'user' && item.role !== 'assistant') return fail();
    return { role:item.role, content:text(item.content, 8000, true) };
  });
  const observations = list(data.observations ?? [], 32).map(value => {
    const item = row(value); fields(item, ['id', 'tool', 'args', 'ok', 'data', 'error']);
    if (typeof item.ok !== 'boolean') return fail();
    const call = parseCompanionToolCall({ id:item.id, tool:item.tool, args:item.args });
    return { ...call, ok:item.ok, ...(item.data !== undefined ? { data:item.data } : {}), ...(item.error !== undefined ? { error:text(item.error, 500, true) } : {}) };
  });
  if (new Set(observations.map(item => item.id)).size !== observations.length) fail('工具结果编号重复');
  const traveller = parseTravellerContext(data.traveller);
  return { message:text(data.message, 4000), history, observations, ...(traveller ? { traveller } : {}), ...(data.locale === undefined ? {} : { locale:data.locale as 'zh-CN' | 'en-US' }), ...(data.location === null ? { location:null } : data.location === undefined ? {} : { location:parseCompanionLocation(data.location) }) };
}
export function parseCompanionDestination(value: unknown): CompanionDestination {
  const data = row(value); fields(data, ['id', 'name', 'latitude', 'longitude', 'address', 'sourceUrl']);
  return { id:text(data.id, 250), name:text(data.name, 200), latitude:number(data.latitude, -90, 90), longitude:number(data.longitude, -180, 180), ...(data.address === undefined ? {} : { address:text(data.address, 500, true) }), ...(data.sourceUrl === undefined ? {} : { sourceUrl:sourceUrl(data.sourceUrl) }) };
}
/** Only a user-selected real search result can ground a newly proposed stop. */
function selectedDestinations(observations: CompanionObservation[]): Map<string, CompanionDestination> {
  const selected = new Map<string, CompanionDestination>();
  for (const item of observations) {
    if (!item.ok || item.tool !== 'resolve_destination' || !item.data) continue;
    const data = row(item.data);
    if (typeof data.selectedId !== 'string' || !Array.isArray(data.candidates)) continue;
    const match = data.candidates.find(candidate => row(candidate).id === data.selectedId);
    if (match) { const target = parseCompanionDestination(match); selected.set(target.id, target); }
  }
  return selected;
}
export function buildCompanionAdjustment(value: unknown, trip: TripRecord, observations: CompanionObservation[], now = new Date().toISOString()): CompanionAdjustment | null {
  if (value === undefined || value === null) return null;
  const changes = row(value); fields(changes, ['reason', 'removeIds', 'moves', 'additions', 'tourAdditions']);
  const reason = text(changes.reason, 2000), existing = new Map(trip.data.itinerary.map(item => [item.id, item]));
  const removeIds = list(changes.removeIds ?? [], 30).map(value => text(value, 250));
  const moves = list(changes.moves ?? [], 30).map(value => {
    const item = row(value); fields(item, ['id', 'date', 'start', 'durationMinutes']);
    const durationMinutes = item.durationMinutes === undefined ? undefined : number(item.durationMinutes, 1, 720);
    if (durationMinutes !== undefined && !Number.isInteger(durationMinutes)) fail();
    return { id:text(item.id, 250), date:date(item.date), start:time(item.start), ...(durationMinutes === undefined ? {} : { durationMinutes }) };
  });
  const ids = [...removeIds, ...moves.map(item => item.id)];
  if (new Set(ids).size !== ids.length || ids.some(id => !existing.has(id))) fail('调整只能针对当前旅行的已有项目');
  const selected = selectedDestinations(observations);
  const additions = list(changes.additions ?? [], 3).map((value, index): PlanItem => {
    const item = row(value); fields(item, ['targetId', 'date', 'start', 'durationMinutes', 'reason']);
    const target = selected.get(text(item.targetId, 250));
    if (!target) return fail('新增地点需要先查询并由你确认');
    const durationMinutes = number(item.durationMinutes, 1, 720);
    if (!Number.isInteger(durationMinutes)) fail();
    return { id:`companion-${trip.version}-${index}-${target.id}`.slice(0, 250), placeId:target.id, name:target.name, date:date(item.date), start:time(item.start), durationMinutes, latitude:target.latitude, longitude:target.longitude, locked:false, note:'', reason:text(item.reason, 500), source:{ name:'已确认的地图地点', url:target.sourceUrl || '', checkedAt:now, kind:'provider' }, transport:{ mode:'待选择', minutes:null, basis:'请在 Google 中选择交通方式并核对路线与营业情况', checkedAt:now } };
  });
  const tourCandidates=new Map<string,DayTourCandidate>();
  for(const observation of observations){if(observation.tool!=='search_day_tours'||!observation.ok||!observation.data)continue;const data=row(observation.data);if(data.kind!=='day_tours'||!Array.isArray(data.candidates))continue;for(const value of data.candidates){const c=row(value);if(c.reviewed===true&&typeof c.id==='string'&&typeof c.url==='string'&&tourPlatform(c.url)&&typeof c.title==='string'&&typeof c.durationMinutes==='number'&&Number.isInteger(c.durationMinutes)&&c.durationMinutes>0&&c.durationMinutes<=1080&&typeof c.durationEvidence==='string'&&c.durationEvidence.trim())tourCandidates.set(c.id,value as DayTourCandidate);}}
  const tourAdditions=list(changes.tourAdditions??[],3).map((value,index):PlanItem=>{
    const item=row(value);fields(item,['tourId','date','start','reason']);const tour=tourCandidates.get(text(item.tourId,250));if(!tour)return fail('一日游需先检索到真实产品及明确全程时长');
    return{id:`tour-${trip.version}-${index}-${tour.id}`,placeId:null,name:tour.title.slice(0,200),date:date(item.date),start:time(item.start),durationMinutes:tour.durationMinutes!,latitude:null,longitude:null,locked:false,note:`待核实日期库存、集合地点、实际出发时刻与接驳。来源摘要时长：${tour.durationEvidence}。此处为整团时间块，内部站点不单独调整。`,reason:text(item.reason,500),source:{name:tour.platform,url:tour.url,kind:'provider',checkedAt:tour.fetchedAt},transport:{mode:tour.transportEvidence?'产品摘要提及交通':'接送待核实',minutes:null,basis:tour.transportEvidence||'未取得包含交通的依据；不可视为已含接送',checkedAt:tour.fetchedAt}};
  });
  if(new Set(tourAdditions.map(item=>item.source.url)).size!==tourAdditions.length)fail('同一一日游不能在本次建议中重复添加');
  if (!ids.length && !additions.length && !tourAdditions.length) fail('没有需要应用的行程变化');
  const candidate = clone(trip.data.itinerary).filter(item => !removeIds.includes(item.id)).map(item => {
    const move = moves.find(change => change.id === item.id);
    return move ? { ...item, date:move.date, start:move.start, ...(move.durationMinutes === undefined ? {} : { durationMinutes:move.durationMinutes }) } : item;
  }).concat(additions,tourAdditions);
  validateItinerary(trip.data, candidate);
  for(const tour of tourAdditions){const [hour,minute]=tour.start.split(':').map(Number),start=hour!*60+minute!,end=start+tour.durationMinutes;if(start<30||end>1410)fail('一日游前后需要保留集合与接驳缓冲');for(const other of candidate){if(other.id===tour.id||other.date!==tour.date)continue;const [h,m]=other.start.split(':').map(Number),otherStart=h!*60+m!;if(otherStart<end+30&&otherStart+other.durationMinutes>start-30)fail('一日游与其他项目之间至少预留30分钟；实际接驳仍需核实');}}

  return { items:candidate, reason, baseVersion:trip.version, warnings:['这是一份待确认的调整；交通、营业状态和新增地点停留时间仍需核对。',...(tourAdditions.length?['一日游前后至少留30分钟规划缓冲；实际集合时间、接驳用时及日期库存仍需在平台核实，保存不代表已预订。']:[])] };
}
function parseSource(value: unknown): Source {
  const item = row(value); fields(item, ['name', 'url', 'checkedAt', 'kind']);
  const kind = item.kind;
  if (kind !== 'official' && kind !== 'editorial' && kind !== 'cems' && kind !== 'provider' && kind !== 'traveler') return fail();
  return { name:text(item.name, 500, true), url:sourceUrl(item.url), checkedAt:text(item.checkedAt, 100, true), kind };
}
function parsePlanItem(value: unknown): PlanItem {
  const item = row(value), transport = row(item.transport);
  fields(item, ['id', 'placeId', 'name', 'date', 'start', 'durationMinutes', 'latitude', 'longitude', 'locked', 'note', 'reason', 'source', 'transport']);
  fields(transport, ['mode', 'minutes', 'basis', 'checkedAt']);
  if (typeof item.locked !== 'boolean') fail();
  return { id:text(item.id, 250), placeId:item.placeId === null ? null : text(item.placeId, 250), name:text(item.name, 200), date:date(item.date), start:time(item.start), durationMinutes:number(item.durationMinutes, 1, 1440), latitude:item.latitude === null ? null : number(item.latitude, -90, 90), longitude:item.longitude === null ? null : number(item.longitude, -180, 180), locked:item.locked, note:text(item.note, 10000, true), reason:text(item.reason, 5000, true), source:parseSource(item.source), transport:{ mode:text(transport.mode, 200, true), minutes:transport.minutes === null ? null : number(transport.minutes, 0, 100000), basis:text(transport.basis, 5000, true), checkedAt:text(transport.checkedAt, 100, true) } };
}
export function parseCompanionResult(value: unknown, trip?: TripRecord): CompanionResult {
  const data = row(value); fields(data, ['reply', 'tool_calls', 'adjustment']);
  const reply = text(data.reply, 8000, true), tool_calls = list(data.tool_calls ?? [], 2).map(parseCompanionToolCall);
  if (new Set(tool_calls.map(item => item.id)).size !== tool_calls.length) fail();
  let adjustment: CompanionAdjustment | null = null;
  if (data.adjustment !== null && data.adjustment !== undefined) {
    const item = row(data.adjustment); fields(item, ['items', 'reason', 'baseVersion', 'warnings']);
    const baseVersion = number(item.baseVersion, 1, Number.MAX_SAFE_INTEGER);
    if (!Number.isInteger(baseVersion)) fail();
    adjustment = { items:list(item.items, 300).map(parsePlanItem), reason:text(item.reason, 2000), baseVersion, warnings:list(item.warnings, 12).map(value => text(value, 500)) };
    if (trip) { if (baseVersion !== trip.version) fail('旅行已更新，请重新提出调整'); validateItinerary(trip.data, adjustment.items); }
  }
  if ((!reply.trim() && !tool_calls.length && !adjustment) || (tool_calls.length && adjustment)) fail();
  return { reply, tool_calls, adjustment };
}

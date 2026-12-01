/** Explicit, bounded live calls. Run from server/: npm run smoke:yuanbao. No account data is loaded. */
import { mkdir, writeFile } from 'node:fs/promises';
import { searchYuanbao } from '../src/tools/yuanbaoSearch.js';
import { chatWithAssistant } from '../src/agent/assistantAgent.js';
import type { AssistantPayload, ToolResult } from '../shared/assistant.js';
import { chatTravelCompanion } from '../src/agent/travelCompanion.js';
import { newTrip, type TripRecord } from '../shared/travel.js';
import type { CompanionObservation } from '../shared/travelCompanion.js';

const probes = [
  { query: 'Zurich airport train', site: 'sbb.ch' },
  { query: 'Barcelona airport metro L9 Sud airport ticket', site: 'tmb.cat' },
  { query: 'Sagrada Familia tickets opening hours', site: 'sagradafamilia.org' },
];
const checks: unknown[] = [];
for (const query of probes) {
  const started = Date.now();
  try {
    const result = await searchYuanbao(query);
    const summary = { ...query, ok: result.items.length > 0, version: result.version, requestId: result.requestId, latencyMs: Date.now() - started, fetchedAt: result.fetchedAt, items: result.items };
    checks.push(summary);
    console.log(JSON.stringify({ ...query, version: result.version, count: result.items.length, latencyMs: summary.latencyMs, sources: result.items.map(item => ({ title: item.title, link: item.link })) }));
  } catch (error) {
    const failure = { ...query, ok: false, error: error instanceof Error ? error.message : 'Search failed' };
    checks.push(failure); console.log(JSON.stringify(failure));
  }
}
const observations: ToolResult[] = [];
const payload: AssistantPayload = {
  locale: 'zh-CN',
  message: '请用元宝搜索研究苏黎世机场到 Zürich HB 的火车交通，限定瑞士铁路官网 sbb.ch。只研究公开交通，不创建旅行。先检索，回答附真实来源链接与获取时间；没有实时班次或票价就明确待核实。',
  pageContext: { route: '/home', destinationId: 'swiss', currentDate: new Date().toISOString().slice(0, 10) },
  history: [],
};
const turns: unknown[] = [];
let agentOk = false;
try {
  for (let round = 0; round < 3; round++) {
    const result = await chatWithAssistant({ ...payload, tool_results: observations });
    turns.push(result);
    if (result.actions.length || result.planning) throw new Error('Public research must not propose account writes');
    if (!result.tool_calls.length) {
      const links = observations.flatMap(item => item.ok && item.data && typeof item.data === 'object' && 'items' in item.data && Array.isArray(item.data.items) ? item.data.items.map((row: { link: string }) => row.link) : []);
      agentOk = links.some(link => result.reply.includes(link));
      console.log(JSON.stringify({ agent: 'global-assistant', rounds: round + 1, searched: observations.length, citedReturnedSource: agentOk, reply: result.reply }));
      break;
    }
    for (const call of result.tool_calls) {
      if (call.tool !== 'search_travel_info') throw new Error('Unexpected private-data tool during public research');
      const data = await searchYuanbao({ query: String(call.args.query), ...(typeof call.args.site === 'string' ? { site: call.args.site } : {}), ...(typeof call.args.freshness === 'string' ? { freshness: call.args.freshness } : {}) });
      observations.push({ ...call, ok: true, data });
    }
  }
} catch (error) { turns.push({ error: error instanceof Error ? error.message : 'Agent test failed' }); }
const companionTrip: TripRecord = { id:'12345678-1234-4234-8234-123456789abc', owner_id:'synthetic-user', group_id:null, version:1, created_at:'', updated_at:'', data:newTrip('barcelona','2026-11-01','2026-11-03') };
const companionObservations: CompanionObservation[] = [], companionTurns: unknown[] = [];
let companionOk = false;
let companionCitedSource = false, companionHonestEmpty = false;
try {
  for (let round = 0; round < 3; round++) {
    const result = await chatTravelCompanion(companionTrip, null, {
      message:'请用元宝搜索限定圣家堂官网 sagradafamilia.org，以英文关键词 Sagrada Familia tickets opening hours 研究票务和参观信息，不设时效过滤。只陈述返回证据支持的事实；结果不相关或没有当前价格就明确待核实。请给来源链接与获取时间，不调整行程。',
      history:[], observations:companionObservations, location:null,
    });
    companionTurns.push(result);
    if (result.adjustment) throw new Error('Public research must not change itinerary');
    if (!result.tool_calls.length) {
      const links = companionObservations.flatMap(item => item.ok && item.data && typeof item.data === 'object' && 'items' in item.data && Array.isArray(item.data.items) ? item.data.items.map((row: { link:string }) => row.link) : []);
      companionCitedSource = links.some(link => result.reply.includes(link));
      companionHonestEmpty = companionObservations.length > 0 && links.length === 0 && /没有|无结果|待核实/.test(result.reply) && !/https?:\/\//.test(result.reply);
      companionOk = companionCitedSource || companionHonestEmpty;
      console.log(JSON.stringify({ agent:'travel-companion', rounds:round+1, searched:companionObservations.length, citedReturnedSource:companionCitedSource, honestEmptyResult:companionHonestEmpty, reply:result.reply }));
      break;
    }
    for (const call of result.tool_calls) {
      if (call.tool !== 'search_travel_info') throw new Error('Unexpected tool during public research');
      companionObservations.push({ ...call, ok:true, data:await searchYuanbao(call.args) });
    }
  }
} catch (error) { companionTurns.push({ error:error instanceof Error ? error.message : 'Companion test failed' }); }
const report = { checkedAt: new Date().toISOString(), requiredEdition: 'standard', checks, agent: { ok: agentOk, turns, observations }, companion:{ ok:companionOk, citedReturnedSource:companionCitedSource, honestEmptyResult:companionHonestEmpty, turns:companionTurns, observations:companionObservations }, scope: 'Synthetic public queries only; no travel, member, schedule or expense records were read or written. No production deployment. Integration and source citation success do not establish answer accuracy or transport data coverage.' };
await mkdir('../outputs/yuanbao-search', { recursive: true });
await writeFile('../outputs/yuanbao-search/live-test.json', JSON.stringify(report, null, 2) + '\n');
if (!agentOk || !companionOk || checks.some(check => !(check as { ok: boolean }).ok)) process.exitCode = 1;

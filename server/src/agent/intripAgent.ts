import {DAY_TOUR_PROMPT} from './dayTourPrompt.js';
import {retainDayTourSources} from './dayTourSources.js';
/**
 * 旅行中 Agent（LLM × Google Maps）。
 *
 * 工具执行架构：与 `assistantAgent.ts` 完全一致的安全模型——
 * **服务端不直接调 Google**（云托管容器访问不到 Google，见 geo.mjs 头注释），
 * 而是「服务端决定要查什么 → 前端在边缘（Netlify Function）执行 → 结果回传 → LLM 再推理」。
 * 协议：`tool_calls` → 前端执行 → `tool_results` 重发 → 循环，由共享任务控制器管理。
 *
 * 两条铁律（历史教训）：
 *   1. LLM **不在周边列表的关键路径上**——列表由 Places 直出；这里只负责「你说想去哪」的理解与决策。
 *   2. LLM 失败必须**显式报错**，不许静默返回兜底文案（/api/itinerary/ask-style 的坑已踩过一次）。
 */
import { z } from 'zod';
import type { Context } from '@earendil-works/pi-ai';
import { runMainAgent } from './mainAgent.js';
import { extractJson } from '../utils/http.js';
import { inTripActionSchema, type InTripPlanStop, type InTripPlanContext, type InTripAction } from '../../shared/intripPlan.js';
import { hideInternalIds } from './replyCleanup.js';

/** 前端可执行的地图工具（全部只读） */
export const INTRIP_TOOLS: Record<string, { description: string; args: string; returns: string }> = {
  search_day_tours:{description:'通过 DeepSeek 研究子 Agent 搜索 GetYourGuide / Klook 一日游并查询公开目的地天气；返回原始产品来源，不能直接预订',args:'{"departure":"出发城市","destination":"景点","startDate":"可选YYYY-MM-DD","endDate":"可选YYYY-MM-DD"}',returns:'真实产品候选、全程时长、交通摘要、日期天气、待核实事项'},
  maps_search_place: {
    description: '按名称在 Google 地图搜索一个地点并返回候选（坐标/评分/营业状态/地址）。用于核实未在当天行程中定位的地点',
    args: '{"text": "地点名称"}',
    returns: '候选地点数组：[{placeId,name,lat,lon,address,rating,openNow}]',
  },
  maps_nearby: {
    description: '搜索当前位置附近的某类地点（景点/餐厅/博物馆等）',
    args: '{"kind":"top_sights|museum|food|nightlife|shopping|nature|transport|hotel|essential","radius":1000,"openNow":false}',
    returns: '附近地点数组',
  },
  maps_place_details: {
    description: '查询某个地点的营业时间全文、官网、电话',
    args: '{"placeId":"..."}',
    returns: '{name,openingHoursText[],websiteUri,phone}',
  },
  maps_directions: {
    description: '计算从当前位置到目标地点的多种前往方式（步行/公共交通/打车），返回时长、距离与费用估算。用户问「怎么去」「远不远」「还要多久」时调用',
    args: '{"to":{"lat":48.86,"lon":2.33,"name":"卢浮宫"}}',
    returns: '[ {id,label,distanceMeters,durationSeconds,costText,lines[],summary} ]',
  },
};

const ToolCallSchema = z.object({
  tool: z.string(),
  args: z.record(z.string(), z.unknown()).default({}),
});

const ResponseSchema = z.object({
  reply: z.string().default(''),
  tool_calls: z.array(ToolCallSchema).default([]),
  actions: z.array(inTripActionSchema).default([]),
});

export interface InTripContext {
  destination: string
  date: string
  dayIndex: number
  /** 当前位置（可能没有——未授权定位时为空） */
  here?: { lat: number; lon: number } | null
  /** 今天的行程（含坐标与已到达状态） */
  todayPlan: InTripPlanStop[]
  plan?: InTripPlanContext
  /** 已完成的站数与总站数 */
  progress: { done: number; total: number }
  /** 已加载的目的地所在城市名（用于打车费估算） */
  city?: string
}

export interface InTripChatResult {
  reply: string
  tool_calls: { tool: string; args: Record<string, unknown> }[]
  actions: InTripAction[]
}

export function listInTripTools(): { name: string; description: string; args: string; returns: string }[] {
  return Object.entries(INTRIP_TOOLS).map(([name, t]) => ({ name, ...t }));
}

function toolsToText(): string {
  return Object.entries(INTRIP_TOOLS)
    .map(([name, t]) => `- ${name}: ${t.description}｜参数: ${t.args}｜返回: ${t.returns}`)
    .join('\n');
}

const SYSTEM_PROMPT = `你是 CEMS Travel 的「旅行中」随行助手，用户此刻正在旅途中，用手机边走边问你。
目的地与今天的行程会在用户消息里给出，不要假设你知道他在哪。

【你能用的地图工具】（只能调用下面这些，禁止编造工具名）
${'{tools}'}

【你会收到的事实】
- 用户当前位置坐标（仅当请求依赖当前位置但缺少坐标时，提示地图上的「手动选点」）
- 所选日期、设备当地时间、行程日期范围，以及当天正式站点按顺序排列的 ID、类别、预计停留时间和到访状态。

【工作规则】
1. 用户提到想去某个地方（「我想去XX」「XX怎么走」「附近有没有XX」），**如果当天行程没有该地点的已知坐标，必须先用 maps_search_place 拿到真实坐标**，不要用你记忆里的坐标。
2. 用户需要前往方案、且有有效的起终点坐标时，用 maps_directions 比较出行方式，明确推荐一种并简述理由（快 / 便宜 / 顺路 / 天气）。
3. 用户问营业时间、电话、官网时用 maps_place_details。
4. 需要一次性调多个工具时可以在同一轮里给出多个 tool_calls（最多 2 个），但要有依赖关系时必须等上一轮结果。
5. 没有坐标就**不要猜路线的时长和距离**——先请求定位或地图搜索。
6. 如果用户描述的目标你搜不到，如实说明并让他换个说法或缩小范围，不要虚构一个地点。
7. 用户要求因实际进度、时间或临时变化调整行程时，用当地时间、未完成站点、已有停留时间和已查证的交通/营业信息提出具体调整。必要时问最短的澄清问题。保留已到达或跳过的历史；用户明确纠正进度时才允许改回待去。
8. 只在上下文允许修改且用户要求改动时给变更动作。用当天列表里的实际数字 ID，不能把列表序号当 ID。改期只能移到本次旅行中当天或之后的另一天。新增或替换地点必须先查地图，动作使用查询返回的准确 name 和坐标，不能把一日游产品或营销内容当地图地点。用简短文字说明每项调整和原因。变更由用户逐项确认后保存，不得声称已保存。只在不再调用工具时输出变更动作。

【输出格式】只输出一个 JSON，不要输出其他内容：
{
  "reply": "用用户最新消息的语言简短回复，适合手机阅读",
  "tool_calls": [{"tool": "工具名", "args": {...}}],
  "actions": [
    {"type": "focus_place", "lat": 48.86, "lon": 2.33, "name": "卢浮宫"},
    {"type": "suggest_next_step", "name": "卢浮宫", "lat": 48.86, "lon": 2.33, "optionId": "walk|transit|car"},
    {"type": "add_to_today", "name": "圣礼拜堂", "lat": 48.85, "lon": 2.34, "placeId": "..."},
    {"type": "replace_stop", "itemId": 123, "name": "圣礼拜堂", "lat": 48.85, "lon": 2.34, "placeId": "..."},
    {"type": "move_stop", "itemId": 124, "date": "2026-11-23"},
    {"type": "make_next", "itemId": 125},
    {"type": "set_visit_status", "itemId": 126, "status": "visited|skipped|pending"}
  ]
}
- 用户表达了明确目的地且你已确认坐标时，一定要给 focus_place。
- 用户确实想变更下一站且目标已在今天的待去清单，给 make_next；只问怎么走时给 suggest_next_step。新增站点用 add_to_today（加在当天末尾），替换现有未完成站点用 replace_stop，跳过、到达或恢复用 set_visit_status。不要为同一站同时输出互相冲突的动作。
- tool_calls 为空表示你已经可以直接回答了。`;

function buildSystemPrompt(): string {
  return SYSTEM_PROMPT.replace('{tools}', toolsToText())+DAY_TOUR_PROMPT+'\n本入口旅行与当天日期已在输入上下文提供，不调用get_current_trip等未声明工具。一日游编排先在reply给出建议日期/时段与缓冲，不把产品标题当地图点自动加入今天，不能声称已保存。';
}

function contextToText(ctx: InTripContext): string {
  const here = ctx.here ? `${ctx.here.lat.toFixed(5)}, ${ctx.here.lon.toFixed(5)}` : '未知（用户尚未授权定位）';
  const plan = ctx.todayPlan.length
    ? ctx.todayPlan
        .map((p, i) => `${i + 1}. ID=${p.id} | ${p.name} | ${p.status ?? (p.visited ? 'visited' : 'pending')}${p.category ? ` | ${p.category}` : ''}${p.duration ? ` | 预计停留 ${p.duration}` : ''}${p.lat != null && p.lon != null ? ` [${p.lat}, ${p.lon}]` : ''}`)
        .join('\n')
    : '（今天还没有安排）';
  return [
    `目的地：${ctx.destination}${ctx.city ? `（${ctx.city}）` : ''}`,
    `所选行程是第 ${ctx.dayIndex} 天（${ctx.date}），进度 ${ctx.progress.done}/${ctx.progress.total} 站已处理`,
    ctx.plan ? `旅行日期：${ctx.plan.startDate} 至 ${ctx.plan.endDate}；设备当地时间：${ctx.plan.localTime ?? '未知'}；允许修改：${ctx.plan.editable ? '是' : '否'}` : '允许修改：否',
    `当前位置：${here}`,
    '',
    '【今天的行程】',
    plan,
  ].join('\n');
}

function toolResultsToText(results: ToolResultInput[]): string {
  if (!results.length) return '';
  const blocks = results.map((r) => {
    const label = `工具 ${r.tool}（参数：${JSON.stringify(r.args ?? {})}）`;
    if (!r.ok) return `${label} 执行失败：${r.error ?? '未知错误'}`;
    // 结果可能很大（20 个 POI），截断以免挤爆上下文
    const json = JSON.stringify(r.data ?? null),limit=r.tool==='search_day_tours'?16000:4000;
    return `${label} 返回：${json.length > limit ? `${json.slice(0, limit)}…（已截断）` : json}`;
  });
  return `\n\n【工具返回结果（真实数据，请据此回答，不要编造）】\n${blocks.join('\n')}`;
}

export interface ToolResultInput {
  tool: string
  args?: Record<string, unknown>
  ok: boolean
  data?: unknown
  error?: string
}

/**
 * 一轮对话。返回 `tool_calls` 时前端需要执行后重发（携带 tool_results）。
 * @throws LLM 调用失败时直接抛出——调用方转换成显式错误，不做兜底文案
 */
export async function chatInTrip(
  message: string,
  ctx: InTripContext,
  history: { role: 'user' | 'assistant'; content: string }[],
  toolResults?: ToolResultInput[]
): Promise<InTripChatResult> {
  const historyText = history.length
    ? `\n\n【对话历史】\n${history.map((h) => `${h.role === 'user' ? '用户' : '助手'}：${h.content}`).join('\n')}`
    : '';

  const context: Context = {
    systemPrompt: buildSystemPrompt(),
    messages: [
      {
        role: 'user',
        content: `${contextToText(ctx)}${historyText}${toolResultsToText(toolResults ?? [])}\n\n【用户消息】\n${message}`,
        timestamp: Date.now(),
      },
    ],
  };

  const signal = AbortSignal.timeout(90000);
  const delegationBudget = { remaining: 3 };
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= 1; attempt++) {
    try {
      const { text } = await runMainAgent(context, { signal, delegationBudget });
      const parsed = ResponseSchema.parse(extractJson(text));
      // 工具名白名单：过滤幻觉出来的工具（沿用 assistantAgent 的做法）
      const tool_calls = parsed.tool_calls
        .filter((tc) => Object.hasOwn(INTRIP_TOOLS, tc.tool))
        .slice(0, 2)
        .map((tc) => ({ tool: tc.tool, args: tc.args }));

      let reply = parsed.reply.trim();
      // 纯工具调用轮：给一句过渡语，避免移动端出现空白气泡
      if (tool_calls.length && !reply) reply = '我看一下地图…';

      if(!tool_calls.length)reply=retainDayTourSources(hideInternalIds(reply),toolResults??[],undefined,12000);
      return { reply, tool_calls, actions: tool_calls.length ? [] : parsed.actions.slice(0, 8).filter(action => ctx.plan?.editable || action.type === 'focus_place' || action.type === 'suggest_next_step') };
    } catch (error) {
      if (signal.aborted) throw error;
      lastError = error;
      console.warn('[intrip] LLM 解析失败：', (error as Error).message);
    }
  }
  throw new Error(`旅行中助手未能生成有效回复：${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

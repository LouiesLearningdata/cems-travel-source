import {researchTripPlan} from './tripResearch.js'
import {isYuanbaoConfigured} from '../tools/yuanbaoSearch.js'
import type {TripResearch} from '../../shared/tripResearch.js'
import {datesBetween} from '../../shared/travel.js'
/**
 * 行程大纲 Agent（C5/C7）：
 *   generateOutline —— 天气预取注入 + LLM 行程推理 + 图片确定性后填充（域名白名单）
 *   adjustOutline   —— 对话微调：输入当前大纲 + 指令，输出修订版完整大纲
 */
import { z } from 'zod';
import type { Context } from '@earendil-works/pi-ai';
import { complete, streamComplete } from '../llm.js';
import { getWeather, type WeatherResult } from '../tools/weather.js';
import { searchImages, isAllowedImageUrl } from '../tools/images.js';
import { searchGeo } from '../tools/geocoding.js';
import { buildMountainKbContext } from '../tools/mountainKb.js';
import { ApiError, extractJson } from '../utils/http.js';
import { isAbortError, throwIfAborted } from '../utils/abort.js';
import { config } from '../config.js';

/* ---------------- 大纲 Schema（前端渲染契约） ---------------- */

export const OutlinePlaceSchema = z.object({
  name: z.string().min(1),
  /** 英文检索名（供 Wikimedia 图片检索，LLM 输出） */
  search_query: z.string().default(''),
  description: z.string().default(''),
  visit_duration: z.string().default(''),
  tips: z.string().default(''),
  image_url: z.string().nullable().default(null),
  /** WGS84 坐标（用于地图链接与行程地图）；不确定时为 null */
  lat: z.number().nullable().default(null),
  lon: z.number().nullable().default(null),
  address: z.string().default(''),
  /**
   * 关联的瑞士山区徒步路线 id（来自 swiss-mountains 知识库）。
   * 命中知识库中的路线时填写，前端据此渲染山区路线子卡与「查看官方天气」；否则为 null。
   */
  mountain_trail_id: z.string().nullable().default(null),
});
/** 地点之间的当地交通方式（当日出行方案的一段） */
export const TransportSegmentSchema = z.object({
  /** 起点地点名（与当日 places 中的 name 一致） */
  from: z.string().default(''),
  /** 终点地点名（与当日 places 中的 name 一致） */
  to: z.string().default(''),
  /** 当地交通工具：步行/地铁/有轨电车/公交/轮渡/缆车/出租车/包车… */
  mode: z.string().default(''),
  /** 线路或编号（如 M2 / T1 / 轮渡 / 索道） */
  line: z.string().default(''),
  duration: z.string().default(''),
  fare: z.string().default(''),
  tip: z.string().default(''),
});
export type TransportSegment = z.infer<typeof TransportSegmentSchema>;

/** 当日当地交通出行方案 */
export const DayTransportSchema = z.object({
  /** 当日所在城市 */
  city: z.string().default(''),
  /** 一句话总览（今天怎么走最顺） */
  summary: z.string().default(''),
  /** 当日会用到的当地交通方式 */
  modes: z.array(z.string()).default([]),
  segments: z.array(TransportSegmentSchema).default([]),
});
export type DayTransport = z.infer<typeof DayTransportSchema>;

/** 城市当地交通概览（该城市有哪些交通工具可用） */
export const CityTransportSchema = z.object({
  city: z.string().default(''),
  modes: z
    .array(
      z.object({
        name: z.string().default(''),
        detail: z.string().default(''),
        fare: z.string().default(''),
      })
    )
    .default([]),
  /** 交通卡/通票建议 */
  pass: z.string().default(''),
  /** 常用购票/导航 App */
  apps: z.array(z.string()).default([]),
});
export type CityTransport = z.infer<typeof CityTransportSchema>;

export const OutlineDaySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  theme: z.string().default(''),
  weather: z
    .object({
      summary: z.string().default('暂无天气信息'),
      source: z.enum(['forecast', 'climate', 'unavailable']).default('unavailable'),
    })
    .default({ summary: '暂无天气信息', source: 'unavailable' as const }),
  /** 当日当地交通出行方案（可选；缺失时前端不渲染该区块） */
  transport: DayTransportSchema.optional(),
  places: z.array(OutlinePlaceSchema).default([]),
  notes: z.string().default(''),
});
export const OutlineSchema = z.object({
  title: z.string().default(''),
  destination: z.string().default(''),
  summary: z.string().default(''),
  /** 各城市当地交通出行方案（有哪些交通工具、怎么买票）；可选，兼容旧数据 */
  city_transport: z.array(CityTransportSchema).optional(),
  days: z.array(OutlineDaySchema).min(1),
  meeting_plan: z
    .object({
      summary: z.string().default(''),
      members: z
        .array(
          z.object({
            name: z.string(),
            arrival: z.string().default(''),
            departure: z.string().default(''),
            interests: z.array(z.string()).default([]),
          })
        )
        .default([]),
      route_hint: z.string().default(''),
    })
    .default({ summary: '', members: [], route_hint: '' }),
  generated_at: z.string().default(() => new Date().toISOString()),
  model: z.string().default(''),
});
export type Outline = z.infer<typeof OutlineSchema>&{research?:TripResearch};

/* ---------------- 输入 ---------------- */

export interface MemberInfoInput {
  name: string;
  arrival_time: string;
  arrival_method: string;
  arrival_place: string;
  departure_time: string;
  departure_method: string;
  departure_place: string;
  interests: string[];
  notes: string;
}

/** 旅行风格（单选；由前端 StylePicker 传入） */
export interface GenerateStyleInput {
  key: string;
  label: string;
  desc: string;
  /** 每日地点数（由风格派生） */
  dailyPoiCount?: number;
}

/** 住宿信息（一段入住 = 一条；members 为空表示全体成员） */
export interface LodgingStayInput {
  /** 酒店/民宿名称 */
  name: string;
  /** 位置（城市 / 区域 / 地址，越具体越利于编排） */
  address: string;
  /** 入住日期 YYYY-MM-DD（可含时间） */
  check_in: string;
  /** 退房日期 YYYY-MM-DD（可含时间） */
  check_out: string;
  /** 入住成员名（空 = 全体成员） */
  members: string[];
  /** 备注（含早/接送等） */
  notes: string;
  /** 地址定位后的坐标（WGS84）；没有定位时为空 */
  lat?: number | null;
  lon?: number | null;
}

export interface GenerateOutlineInput {
  destination: string;
  startDate: string;
  endDate: string;
  goals: string;
  /** 攻略解析结果（可能为 null） */
  guide: unknown;
  /** 全员汇合信息（可能只有部分成员提交） */
  members: MemberInfoInput[];
  /** 旅行风格（可空，缺省走经典均衡） */
  style?: GenerateStyleInput;
  /** 用户勾选的必含地点（可空） */
  selectedPois?: string[];
  /** 住宿安排（可空；多段住宿按入住/退房日期切换） */
  lodging?: LodgingStayInput[] | null;
}

/* ---------------- 天气预取 ---------------- */

function weatherToText(w: WeatherResult): string {
  if (w.source === 'unavailable' || w.days.length === 0) {
    return `「${w.place}」天气暂不可用（${w.note}），请在生成时给每天一个通用的天气提示占位。`;
  }
  const lines = w.days.map(
    (d) => `  ${d.date}: 天气码=${d.weatherCode ?? '?'} 最高=${d.tempMax ?? '?'}°C 最低=${d.tempMin ?? '?'}°C 降水=${d.precipitation ?? '?'}mm`
  );
  const tag = w.source === 'climate' ? '【气候参考·非实时预报】' : '【逐日预报】';
  return `${tag} ${w.place} (lat ${w.latitude}, lon ${w.longitude})\n${lines.join('\n')}`;
}

/* ---------------- 生成 ---------------- */

const METHOD_LABELS: Record<string, string> = {
  flight: '飞机',
  train: '火车',
  bus: '大巴',
  car: '自驾',
  other: '其他',
};

function membersToText(members: MemberInfoInput[]): string {
  if (members.length === 0) return '（暂无成员提交汇合信息，请在 meeting_plan.summary 中说明信息不全，并给出通用建议）';
  return members
    .map((m) => {
      const arr = m.arrival_time ? `${m.arrival_time}（${METHOD_LABELS[m.arrival_method] ?? m.arrival_method}${m.arrival_place ? `，${m.arrival_place}` : ''}）` : '未填写';
      const dep = m.departure_time ? `${m.departure_time}（${METHOD_LABELS[m.departure_method] ?? m.departure_method}${m.departure_place ? `，${m.departure_place}` : ''}）` : '未填写';
      const wants = m.interests.length ? m.interests.join('、') : '未填写';
      return `- ${m.name}: 到达 ${arr}；离开 ${dep}；想玩: ${wants}${m.notes ? `；备注: ${m.notes}` : ''}`;
    })
    .join('\n');
}

/** 攻略 → 可读文本（避免直接截断 JSON 造成半个结构污染 prompt） */
function guideToText(guide: unknown): string {
  if (!guide || typeof guide !== 'object') return '';
  const g = guide as Record<string, any>;
  const lines: string[] = [];
  if (g.title) lines.push(`攻略标题：${g.title}`);
  const items = (v: unknown) => (Array.isArray(v) ? v : []);
  const spots = items(g.spots).map((s: any) => (typeof s === 'string' ? s : s?.name));
  const foods = items(g.foods).map((f: any) => (typeof f === 'string' ? f : f?.name));
  if (spots.length) lines.push(`景点：${spots.filter(Boolean).join('、')}`);
  if (foods.length) lines.push(`美食：${foods.filter(Boolean).join('、')}`);
  const hints = items(g.route_hints);
  if (hints.length) lines.push(`路线建议：${hints.join('；')}`);
  const tips = items(g.tips);
  if (tips.length) lines.push(`注意事项：${tips.join('；')}`);
  if (g.notes) lines.push(`补充：${String(g.notes)}`);
  const text = lines.join('\n');
  if (text) return text.slice(0, 6_000);
  // 结构未知时退回 JSON（同样受长度保护）
  return JSON.stringify(g).slice(0, 6_000);
}

/** 住宿 → 可读文本（供 Agent 结合住宿位置安排每日出发/返回与跨城切换） */
function lodgingToText(lodging?: LodgingStayInput[] | null): string {
  const stays = (lodging || []).filter((s) => s && (s.name || s.address));
  if (!stays.length) return '';
  return stays
    .map((s) => {
      const who = s.members.length ? s.members.join('、') : '全体成员';
      const range =
        s.check_in || s.check_out ? `${s.check_in || '?'} 入住 ～ ${s.check_out || '?'} 退房` : '日期未填';
      const loc = [s.name, s.address].filter(Boolean).join('（') + (s.name && s.address ? '）' : '');
      const point = Number.isFinite(s.lat) && Number.isFinite(s.lon) ? `；坐标 ${Number(s.lat).toFixed(5)},${Number(s.lon).toFixed(5)}` : '';
      return `- ${loc || '未命名住宿'}：${range}；入住人: ${who}${point}${s.notes ? `；备注: ${s.notes}` : ''}`;
    })
    .join('\n');
}

/** 记录本次生成实际拿到的输入，便于排查「Agent 没读到信息」类问题 */
function logInputSummary(input: GenerateOutlineInput, guideText: string): void {
  console.log('[itinerary] 生成输入摘要', {
    destination: input.destination,
    range: `${input.startDate}~${input.endDate}`,
    goalsLength: input.goals?.trim().length ?? 0,
    guideChars: guideText.length,
    memberCount: input.members.length,
    lodgingCount: (input.lodging || []).length,
    members: input.members.map((m) => ({
      name: m.name,
      arrival: m.arrival_time || '未填写',
      departure: m.departure_time || '未填写',
      interests: m.interests.length,
    })),
  });
}

function buildGeneratePrompt(input: GenerateOutlineInput, weatherText: string, mountainText = '',research?:TripResearch|null): string {
  const guideText = guideToText(input.guide);
  logInputSummary(input, guideText);
  const styleLine = input.style
    ? `【旅行风格】${input.style.label}（${input.style.desc}）；每日安排约 ${input.style.dailyPoiCount ?? '2-4'} 个地点`
    : '';
  const poisLine =
    input.selectedPois && input.selectedPois.length
      ? `【必须包含的地点（用户勾选，优先级最高）】${input.selectedPois.join('、')}`
      : '';
  const lodgingText = lodgingToText(input.lodging);
  const lodgingLine = lodgingText
    ? `【住宿安排（每晚的落脚点，行程编排必须以此为基准）】
${lodgingText}
住宿地址就是这几天每天的出发点和返回点：按离住宿的远近排当天顺序，第一站的交通从住宿地址出发写，最后一站写怎么回到住宿地址；换住宿的那天写清楚从旧地址到新地址的衔接。只写了地址、没有酒店名时，就用这个地址称呼它，不要改写成酒店。`
    : '';
  const mountainLine = mountainText
    ? `【瑞士山区徒步候选·官方数据（目的地涉及瑞士时优先从这里挑山区路线）】
${mountainText}`
    : '';
  return `请为以下旅行设计一份每日行程大纲。

【目的地】${input.destination}
【日期】${input.startDate} 至 ${input.endDate}
【公开研究依据】${research?JSON.stringify(research):'未取得可核对的交通或票价资料。'}
研究依据里有 punctuality（准点率知识）时：同一段路能选火车就不选大巴（例外见 rule）；换乘至少按 transferMinutes 预留，抵达日第一项活动、返程前最后一项活动、固定开始时间的团或缆车末班之前按 criticalMinutes 预留；level=low 的路段在 summary 里提醒一句并说明为什么多留时间。研究依据里有 seasonal（地区×季节知识）时：kind=avoid 必须在 summary 开头提醒并给出替代安排（例如缆车停运就改排城市、湖景），不要把受影响的缆车或景点排进行程；caution 要在相关日期提醒 action；best 可写进推荐理由。研究依据里有 ticketApps（已核实的法国/德国购票App目录）时，优先使用它：在 summary 里用一两句话写明在哪个App买哪段票、目录给出的省钱方式和能否直接刷银行卡（tap 字段），以及出发前注册要准备什么；pitfall 非空时必须提一句。只复述目录内容。没有 ticketApps 而有 transitApps（当地公共交通App）时，在 summary 里用一句话提醒出发前下载哪个App、用来做什么，以及来源写明的省钱方式；不要写来源没说的票价或优惠。
仅安排景点、接驳和酒店；餐饮只提示区域与特色，不安排餐厅或用餐时间。交通班次、频率、线路和价格必须有上述资料支持，缺项写“待核实”，不能按常识补成确切数值。参观用时和排程预留标明估算。优先一条适合用户预算的主路线；参考一日团的设计不等于推荐报团。
【团队目标与偏好】${input.goals || '未填写，请合理安排经典路线'}
${styleLine}
${poisLine}
【天气信息】
${weatherText}
【成员汇合信息】
${membersToText(input.members)}
${lodgingLine}
${mountainLine}
【参考攻略（用户上传解析所得，优先采纳其中的景点/美食）】
${guideText || '（无攻略，请基于常识设计）'}

只输出一个 JSON 对象（不要输出任何其他文字），结构如下：
{
  "title": "行程标题",
  "destination": "${input.destination}",
  "summary": "整体行程一句话总结",
  "city_transport": [
    {
      "city": "行程涉及的城市名",
      "modes": [
        {"name": "当地交通工具名（如 地铁 / 有轨电车 / 公交 / 轮渡 / 缆车 / 共享单车 / 出租车 / 包车）", "detail": "覆盖范围、运营时间、班次、是否覆盖本行程的景点", "fare": "单程票价或计费方式"}
      ],
      "pass": "交通卡/通票建议（如 Istanbulkart、Paris Visite、Roma Pass）",
      "apps": ["当地常用的购票/导航 App 或网站"]
    }
  ],
  "days": [
    {
      "date": "YYYY-MM-DD（必须逐天覆盖 ${input.startDate} 至 ${input.endDate}）",
      "theme": "当日主题",
      "weather": {"summary": "一句话天气与穿衣/装备建议", "source": "forecast 或 climate（与上面天气信息的标注一致）"},
      "transport": {
        "city": "当日所在城市",
        "summary": "当日当地交通总览（怎么走最顺、是否建议买一日票）",
        "modes": ["当日会用到的当地交通工具（与上面 city_transport 中的名称一致）"],
        "segments": [
          {"from": "上一个地点名（与当日 places 中的 name 完全一致）", "to": "下一个地点名（同上）", "mode": "地铁/步行/有轨电车/公交/轮渡/缆车/出租车/包车", "line": "线路或编号，如 M2 / T1 / 轮渡 / 索道（没有则留空）", "duration": "约X分钟", "fare": "票价或交通卡扣费说明", "tip": "换乘/购票/末班车等提示"}
        ]
      },
      "places": [
        {"name": "地点名", "search_query": "该地点的英文名（用于图片检索，如 Sagrada Familia）", "description": "2-3 句介绍", "visit_duration": "建议游玩时长", "tips": "实用提示（预约/闭馆日等）", "image_url": null, "lat": 纬度或null, "lon": 经度或null, "address": "地址或空", "mountain_trail_id": "命中【瑞士山区徒步候选】时填该条目的 trail_id，否则 null"}
      ],
      "notes": "当日注意事项"
    }
  ],
  "meeting_plan": {
    "summary": "汇合方案总结（谁先到、在哪汇合、何时分散/解散）",
    "members": [{"name": "成员名", "arrival": "到达信息", "departure": "离开信息", "interests": ["想玩项"]}],
    "route_hint": "整体路线编排逻辑（如 D1 市区 → D2 近郊 → 末日机场附近）"
  }
}
硬性要求：
1. image_url 一律填 null（图片由系统自动补充，不要编造任何 URL）
2. lat/lon 为 WGS84 坐标：世界知名景点/地标/机场请填准确坐标（地图需要它才能打点），不确定时填 null（系统会做地理编码兜底），绝不编造；address 可留空
3. days 必须完整覆盖起止日期；每日 places 数量按【旅行风格】节奏（未指定风格时 2-4 个）
4. 【必须包含的地点】必须全部安排进对应行程
5. 成员到达晚的，首日行程不要安排其无法参加的集体项目；离开早的成员，末日行程考虑其离开时间
6. 优先使用参考攻略中有依据的景点；餐饮仅在notes提示区域与特色，不安排餐厅或用餐时间节点
7. 【当地交通出行方案·最重要】必须按行程涉及的城市分别设计当地交通：
   - city_transport 覆盖行程中出现的每一个城市（含中转城市），只写该城市**真实存在**的公共交通工具，绝不编造不存在的线路或通票；
   - 城市里没有轨道交通（如卡帕多奇亚、小镇）时，明确写出「无地铁/公交班次少，建议包车或出租车」，并给出包车/机场接驳的实用说明；
   - 每日 transport.segments 必须按当日 places 的先后顺序**逐段**给出（from/to 使用 places 中的地点名），每段说明用什么当地交通工具、哪条线路、耗时多久、花多少钱、怎么买票；
   - 距离近（<1 公里）的相邻地点用「步行」，并写明步行约几分钟；
   - transport.summary 要给出当天整体交通策略（如「全程 T1 有轨电车串联，建议买 Istanbulkart 一日票」）
8. 若提供【住宿安排】：每晚以所住城市/区域为圆心安排当日地点，避免与住宿位置来回折返；多段住宿按入住/退房日期切换当晚所在城市，换城当天的跨城交通写进当日 transport，并在当日 notes 注明当晚住宿；末日按成员离开时间顺路安排，不绕远
9. 若提供【瑞士山区徒步候选】：目的地涉及瑞士时，每天至少考虑安排 1 条其中的山区徒步路线（按体力偏好选 T1/T2/T3，注意缆车运营季节与末班下行时间），并把该条目的 trail_id 原样填进对应 place 的 mountain_trail_id；同一条路线不要重复安排，天气不佳的日子改排山谷或城镇项目`;
}

async function outlineResearch(input:GenerateOutlineInput,signal?:AbortSignal):Promise<TripResearch|null>{
 if(!isYuanbaoConfigured())return null
 try{const days=datesBetween(input.startDate,input.endDate);return await researchTripPlan({departure:input.destination,destination:input.destination,...(input.selectedPois?.length?{places:input.selectedPois.slice(0,12)}:{}),...(days.length<=14?{startDate:input.startDate,endDate:input.endDate}:{months:[...new Set(days.map(day=>Number(day.slice(5,7))))]})},signal)}catch{signal?.throwIfAborted();return null}
}
function attachOutlineResearch(outline:Outline,research:TripResearch|null):void{
 if(research)outline.research=research
 const evidence=(research?.facts||[]).map(f=>f.quote).join(' ').toLocaleLowerCase()
 for(const day of outline.days)for(const segment of day.transport?.segments||[]){
  if(/\d/.test(segment.fare)&&!evidence.includes(segment.fare.toLocaleLowerCase()))segment.fare='待核实'
  if(/\d/.test(segment.duration)&&!evidence.includes(segment.duration.toLocaleLowerCase())&&!/估算|预留|estimate|allow/i.test(segment.duration))segment.duration='规划预留约 '+segment.duration+'（非已核实班次用时）'
  if(/\d/.test(segment.line)&&!evidence.includes(segment.line.toLocaleLowerCase()))segment.line='待核实线路'
 }
}

/** 生成大纲：天气预取 → LLM → 图片后填充 → 校验 */
export async function generateOutline(input: GenerateOutlineInput): Promise<Outline> {
  const [weather, mountain,research] = await Promise.all([
    getWeather(input.destination, input.startDate, input.endDate),
    buildMountainKbContext(input.destination, input.startDate, input.endDate, input.goals),
    outlineResearch(input),
  ]);
  if (mountain.matched) {
    console.log(`[itinerary] 命中瑞士山区知识库：${mountain.trails.length} 条候选路线`);
  }
  const context: Context = {
    systemPrompt:
      '你是资深旅行规划师，擅长结合天气、攻略与多人到达/离开时间设计合理行程。你只输出 JSON，不输出其他内容。',
    messages: [
      { role: 'user', content: buildGeneratePrompt(input, weatherToText(weather), mountain.text,research), timestamp: Date.now() },
    ],
  };

  let outline: Outline | null = null;
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= 1; attempt++) {
    try {
      const { text } = await complete(context);
      outline = OutlineSchema.parse(extractJson(text));
      break;
    } catch (error) {
      lastError = error;
    }
  }
  if (!outline) {
    throw new ApiError(
      502,
      'llm_bad_response',
      `行程大纲生成失败: ${lastError instanceof Error ? lastError.message : String(lastError)}`
    );
  }
  attachOutlineResearch(outline,research)
  return finalizeOutline(outline, input, weather);
}

/**
 * 流式生成大纲：逐段外发阶段进度，最终产出完整大纲。
 * 事件：thinking（思考片段，仅 SSE 直连场景使用）/ progress（阶段进度）/ done / error / cancelled
 *
 * @param options.signal 外部取消信号（后台任务取消时触发）
 */
export async function* generateOutlineStream(
  input: GenerateOutlineInput,
  options?: { signal?: AbortSignal }
): AsyncGenerator<{
  event: 'thinking' | 'progress' | 'done' | 'error' | 'cancelled';
  data: unknown;
}> {
  const signal = options?.signal;
  try {
    yield { event: 'progress', data: { stage: 'weather', message: `正在获取 ${input.destination} 的天气…` } };
    const weather = await getWeather(input.destination, input.startDate, input.endDate);
    const weatherNote =
      weather.source === 'forecast'
        ? `已获取逐日天气预报（${weather.days.length} 天）`
        : weather.source === 'climate'
          ? `日期较远，已获取气候参考数据（${weather.days.length} 天）`
          : '天气服务暂不可用，将按常识规划';
    yield { event: 'progress', data: { stage: 'weather_done', message: weatherNote } };

    yield{event:'progress',data:{stage:'research',message:'正在核对景点、交通、费用与住宿区域…'}}
    const research=await outlineResearch(input,signal)
    const mountain = await buildMountainKbContext(
      input.destination,
      input.startDate,
      input.endDate,
      input.goals
    );
    if (mountain.matched) {
      yield {
        event: 'progress',
        data: {
          stage: 'mountain_kb',
          message: `已载入 ${mountain.trails.length} 条瑞士山区徒步候选`,
        },
      } as any;
    }

    const context: Context = {
      systemPrompt:
        '你是资深旅行规划师，擅长结合天气、攻略与多人到达/离开时间设计合理行程。你只输出 JSON，不输出其他内容。',
      messages: [
        { role: 'user', content: buildGeneratePrompt(input, weatherToText(weather), mountain.text,research), timestamp: Date.now() },
      ],
    };

    yield {
      event: 'progress',
      data: {
        stage: 'planning',
        message: 'AI 正在综合天气、攻略与汇合信息逐日设计行程（含各城市当地交通），耗时较长，请耐心等待…',
      },
    };

    let fullText = '';
    for await (const evt of streamComplete(context, { signal })) {
      if (evt.type === 'thinking_delta') {
        yield { event: 'thinking', data: { delta: evt.delta } };
      } else if (evt.type === 'done') {
        fullText = evt.text;
      }
    }

    throwIfAborted(signal);

    // JSON 解析（失败带错误重试一次，重试不流式思考，直接静默）
    let outline: Outline | null = null;
    let lastError: unknown = null;
    try {
      outline = OutlineSchema.parse(extractJson(fullText));
    } catch (error) {
      lastError = error;
      yield { event: 'progress', data: { stage: 'retry', message: '输出格式需修正，正在重新整理…' } };
      try {
        const { text } = await complete(
          {
            ...context,
            messages: [
              ...context.messages,
              {
                role: 'user',
                content: `你上次的输出不是合法 JSON（错误：${String(lastError).slice(0, 200)}）。请重新输出完整的合法 JSON，不要有任何其他文字。`,
                timestamp: Date.now(),
              },
            ],
          },
          { signal }
        );
        outline = OutlineSchema.parse(extractJson(text));
      } catch (retryError) {
        lastError = retryError;
      }
    }
    if (!outline) {
      throwIfAborted(signal);
      throw new ApiError(
        502,
        'llm_bad_response',
        `行程大纲生成失败: ${lastError instanceof Error ? lastError.message : String(lastError)}`
      );
    }

    yield { event: 'progress', data: { stage: 'images', message: '正在为各景点检索真实图片…' } };

    // 天气兜底 + 元信息（与非流式版本一致）
    if (weather.source !== 'unavailable' && weather.days.length > 0) {
      outline.days = outline.days.map((day) => {
        const w = weather.days.find((d) => d.date === day.date);
        return w ? { ...day, weather: { ...day.weather, source: weather.source } } : day;
      });
    }
    outline.destination = outline.destination || input.destination;
    outline.model = config.llm.model;
    outline.generated_at = new Date().toISOString();

    // 图片确定性后填充（带进度）
    const totalPlaces = outline.days.reduce((n, d) => n + d.places.length, 0);
    let donePlaces = 0;
    const urlCache = new Map<string, string | null>();
    for (const day of outline.days) {
      for (const place of day.places) {
        throwIfAborted(signal);
        const keys = [place.search_query, place.name].filter((k, i, arr) => k && arr.indexOf(k) === i);
        let imageUrl: string | null = null;
        for (const key of keys) {
          if (!urlCache.has(key)) {
            const result = await searchImages(key);
            urlCache.set(key, result.images[0] ?? null);
          }
          const cached: string | null = urlCache.get(key) ?? null;
          if (cached) {
            imageUrl = cached;
            break;
          }
        }
        place.image_url = sanitizeImageUrl(imageUrl);
        donePlaces++;
        yield {
          event: 'progress',
          data: { stage: 'images_progress', message: `图片检索中 ${donePlaces}/${totalPlaces}…` },
        };
      }
    }

    sanitizeOutlineCoords(outline);

    // 坐标补全（LLM 未给出坐标时走地理编码；保证地点能真实落到地图上）
    const geoPending = collectMissingCoords(outline, input.destination);
    if (geoPending.length) {
      yield {
        event: 'progress',
        data: { stage: 'geo', message: `正在补全 ${geoPending.length} 个地点的地图坐标…` },
      };
      let geoDone = 0;
      for (const target of geoPending) {
        throwIfAborted(signal);
        await resolvePlaceCoord(target);
        geoDone++;
        if (geoDone % 3 === 0 || geoDone === geoPending.length) {
          yield {
            event: 'progress',
            data: { stage: 'geo_progress', message: `坐标补全 ${geoDone}/${geoPending.length}…` },
          };
        }
      }
      sanitizeOutlineCoords(outline);
    }

    attachOutlineResearch(outline,research)
    yield { event: 'done', data: outline };
  } catch (error) {
    // 主动取消 / 超时中断：单独上报，前端不按「失败」处理
    if (signal?.aborted || isAbortError(error)) {
      yield { event: 'cancelled', data: { message: '已取消生成' } };
      return;
    }
    yield {
      event: 'error',
      data: { message: error instanceof Error ? error.message : String(error) },
    };
  }
}

/** 大纲收尾（天气兜底 + 元信息 + 图片填充），非流式版本使用 */
async function finalizeOutline(outline: Outline, input: GenerateOutlineInput, weather: WeatherResult): Promise<Outline> {
  if (weather.source !== 'unavailable' && weather.days.length > 0) {
    outline.days = outline.days.map((day) => {
      const w = weather.days.find((d) => d.date === day.date);
      return w ? { ...day, weather: { ...day.weather, source: weather.source } } : day;
    });
  }
  outline.destination = outline.destination || input.destination;
  outline.model = config.llm.model;
  outline.generated_at = new Date().toISOString();
  const filled = await fillImages(outline);
  sanitizeOutlineCoords(filled);
  // 坐标补全：LLM 未给出的地点走地理编码，保证能落到地图上
  for (const target of collectMissingCoords(filled, input.destination)) {
    await resolvePlaceCoord(target);
  }
  return sanitizeOutlineCoords(filled);
}

/** 为每个 place 填充 Wikimedia 真实图片；冷门无图则置 null */
async function fillImages(outline: Outline): Promise<Outline> {
  const urlCache = new Map<string, string | null>();
  for (const day of outline.days) {
    for (const place of day.places) {
      // 优先英文检索名（Commons 英文命中率远高于中文），失败回退中文名
      const keys = [place.search_query, place.name].filter((k, i, arr) => k && arr.indexOf(k) === i);
      let imageUrl: string | null = null;
      for (const key of keys) {
        if (!urlCache.has(key)) {
          const result = await searchImages(key);
          urlCache.set(key, result.images[0] ?? null);
        }
        const cached: string | null = urlCache.get(key) ?? null;
        if (cached) {
          imageUrl = cached;
          break;
        }
      }
      place.image_url = sanitizeImageUrl(imageUrl);
    }
  }
  return outline;
}

/** 域名白名单校验：非 Wikimedia 官方 CDN 一律置 null（防 LLM/历史数据编造） */
export function sanitizeImageUrl(url: string | null | undefined): string | null {
  return isAllowedImageUrl(url) ? (url as string) : null;
}

/** 坐标范围校验：非法坐标置 null（防 LLM 编造越界坐标） */
export function sanitizeOutlineCoords(outline: Outline): Outline {
  const ok = (v: number | null, min: number, max: number): number | null =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;
  outline.days = outline.days.map((day) => ({
    ...day,
    places: day.places.map((p) => ({ ...p, lat: ok(p.lat, -90, 90), lon: ok(p.lon, -180, 180) })),
  }));
  return outline;
}

/* ---------------- 坐标补全（地图打点的前置保障） ---------------- */

/** 单次生成最多外呼地理编码的次数（Nominatim 公共服需限速，避免拖垮生成） */
const GEO_LOOKUP_MAX = 24;
/** 相邻两次地理编码请求的最小间隔（毫秒），遵守 Nominatim 使用条款 */
const GEO_LOOKUP_GAP_MS = 200;

interface GeoPendingTarget {
  place: Outline['days'][number]['places'][number];
  /** 兜底检索用的城市名（提高同名地点的命中率） */
  city: string;
  /** 已尝试过的检索词（跨地点去重，避免重复外呼） */
  tried: Set<string>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 收集「LLM 未给出坐标」的地点（最多 GEO_LOOKUP_MAX 个），
 * 同名地点共用一次检索结果，避免对同一地名反复外呼。
 */
export function collectMissingCoords(outline: Outline, fallbackCity: string): GeoPendingTarget[] {
  const seen = new Set<string>();
  const targets: GeoPendingTarget[] = [];
  for (const day of outline.days) {
    const city = day.transport?.city || fallbackCity;
    for (const place of day.places) {
      if (typeof place.lat === 'number' && typeof place.lon === 'number') continue;
      const key = (place.search_query || place.name).trim().toLowerCase();
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      targets.push({ place, city, tried: new Set() });
      if (targets.length >= GEO_LOOKUP_MAX) return targets;
    }
  }
  return targets;
}

/** 为一个地点补齐坐标（依次尝试英文名 / 城市限定 / 中文名），失败静默跳过 */
async function resolvePlaceCoord(target: GeoPendingTarget): Promise<void> {
  const { place, city } = target;
  const queries = [place.search_query, city ? `${place.name}, ${city}` : '', place.name]
    .map((q) => q.trim())
    .filter((q, i, arr) => q && arr.indexOf(q) === i && !target.tried.has(q));
  for (const q of queries) {
    target.tried.add(q);
    try {
      const items = await searchGeo(q, 1);
      const hit = items[0];
      if (hit) {
        place.lat = hit.lat;
        place.lon = hit.lon;
        if (!place.address) place.address = hit.address;
        return;
      }
    } catch (error) {
      // 单个地点失败不影响整体生成（前端会降级为「地名搜索」链接）
      console.warn('[itinerary] 坐标补全失败:', q, (error as Error).message);
    } finally {
      await sleep(GEO_LOOKUP_GAP_MS);
    }
  }
}

/* ---------------- 对话微调（T6） ---------------- */

export interface AdjustOutlineInput {
  outline: Outline;
  instruction: string;
  /** 最近几轮微调指令（可空） */
  history: string[];
}

export interface AdjustResult {
  reply: string;
  /** 修订后的完整大纲；无法执行时为 null */
  outline: Outline | null;
}

const ADJUST_SYSTEM = `你是行程微调助手。用户会给出当前行程大纲（JSON）和一条修改指令。大纲包含 city_transport（各城市当地交通方式）与 days[].transport（当日当地交通出行方案：modes + segments）。
若指令可以执行：只输出修订后的【完整】大纲 JSON（保留未提及部分不变，image_url 保持原值不变），不要输出其他内容。
修订时必须保持数据自洽：
- 增删/调整某个地点后，同步更新该天 transport.segments（from/to 与 places 的 name 一致、逐段衔接），不要留下指向已删除地点的路段；
- 若涉及更换城市，同步更新 city_transport；
- 涉及交通方式的指令（如「改成坐地铁」「这天太赶，改打车」）只改对应 transport 字段；
- lat/lon 保留原有坐标；新增的知名景点/地标请填准确 WGS84 坐标，不确定填 null，绝不编造。
若指令无法执行（与行程无关、超出旅行规划范围、自相矛盾）：只输出 {"reply": "无法执行的原因说明"}。`;

export async function adjustOutline(input: AdjustOutlineInput): Promise<AdjustResult> {
  const historyText =
    input.history.length > 0 ? `【历史微调指令（已完成）】\n${input.history.slice(-5).join('\n')}\n` : '';
  const context: Context = {
    systemPrompt: ADJUST_SYSTEM,
    messages: [
      {
        role: 'user',
        content: `${historyText}【当前大纲】\n${JSON.stringify(input.outline)}\n\n【本次修改指令】\n${input.instruction}`,
        timestamp: Date.now(),
      },
    ],
  };

  const { text } = await complete(context);
  const trimmed = text.trim();

  // 无法执行：模型返回 {"reply": "..."}
  try {
    const json = extractJson(trimmed) as { reply?: string; days?: unknown[] };
    if (json.reply && !Array.isArray(json.days)) {
      return { reply: String(json.reply), outline: null };
    }
  } catch {
    // 继续按大纲解析
  }

  try {
    const revised = OutlineSchema.parse(extractJson(trimmed));
    // 图片 URL 再次过白名单（指令可能引入了编造 URL）
    revised.days = revised.days.map((day) => ({
      ...day,
      places: day.places.map((p) => ({ ...p, image_url: sanitizeImageUrl(p.image_url) })),
    }));
    // 新加入的地点可能没有坐标：补全以保证地图打点完整
    for (const target of collectMissingCoords(revised, revised.destination)) {
      await resolvePlaceCoord(target);
    }
    sanitizeOutlineCoords(revised);
    return {
      reply: '已按指令更新行程大纲',
      outline: revised,
    };
  } catch (error) {
    throw new ApiError(502, 'llm_bad_response', `微调结果解析失败: ${error instanceof Error ? error.message : String(error)}`);
  }
}

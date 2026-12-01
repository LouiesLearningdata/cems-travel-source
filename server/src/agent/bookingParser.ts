/**
 * 机票/酒店凭证解析（C-台账）：
 * 截图通道：vision 转写 → 快模型结构化；文本通道：快模型直接结构化。
 * 输出统一 Booking 结构（detail 为类型专属字段）。
 * 识别失败返回 success=false + fallback_hint（由前端引导手动录入）。
 */
import { z } from 'zod';
import type { Context } from '@earendil-works/pi-ai';
import { completeFast } from '../llm.js';
import { extractJson } from '../utils/http.js';
import { visionTranscribe, isVisionConfigured } from '../tools/vision.js';

export const BOOKING_TYPES = ['flight', 'hotel', 'train', 'bus', 'car', 'other'] as const;
export type BookingType = (typeof BOOKING_TYPES)[number];

/**
 * 机票凭证的视觉转写目标。
 * 注意：截图里的时刻通常不带日期，日期只出现在「单程 9月24日 苏黎世 - 伊斯坦布尔」这类航线行里，
 * 因此必须把航线行作为独立条目要求转写，否则下游拿不到日期（只能得到「18:50」这种半个时间）。
 */
const FLIGHT_VOUCHER_OBJECTIVE = `这是一张机票订单/航班行程单的截图（可能来自携程、飞猪或航司 App）。请逐项完整转写图中文字，按下面清单输出（存在则写，缺失留空，禁止编造、禁止总结）：
1. 航线/行程行（最重要，日期只出现在这一行）：如「单程 9月24日 苏黎世 - 伊斯坦布尔」，必须原样转写
2. 航空公司、航班号
3. 出发机场（含三字码）、到达机场（含三字码）
4. 出发时刻（如 18:50）、到达时刻（如 22:50），原样转写
5. 舱位/座位号、飞行时长、机型
6. 订单号、票号、预订编号（PNR）
7. 乘客姓名
8. 金额与币种（如「总计 ¥1596」）
注意：图中时刻常常不带日期，日期在第 1 项航线行里，两者都要写出来，既不要漏掉日期，也不要把它们混写成一项。直接输出字段列表。`;

/** 酒店凭证的视觉转写目标 */
const HOTEL_VOUCHER_OBJECTIVE = `这是一张酒店预订凭证的截图。请逐项完整转写图中文字，按下面清单输出（存在则写，缺失留空，禁止编造、禁止总结）：
1. 酒店名称
2. 入住日期、退房日期（如「9月24日 - 9月26日 共2晚」，原样转写，不要漏掉日期）
3. 房型、房间数、入住人数
4. 地址
5. 预订编号/订单号
6. 金额与币种（如「总计 ¥1596」）
直接输出字段列表。`;

const GenericBookingSchema = z.object({
  type: z.enum(BOOKING_TYPES).default('other'),
  title: z.string().default(''),
  start_time: z.string().default(''),
  end_time: z.string().default(''),
  location: z.string().default(''),
  amount: z.number().nullable().default(null),
  currency: z.string().default('CNY'),
  detail: z.record(z.any()).default({}),
});
export type ParsedBooking = z.infer<typeof GenericBookingSchema>;

export interface BookingParseOk {
  success: true;
  booking: ParsedBooking;
}
export interface BookingParseFail {
  success: false;
  reason: 'unsupported' | 'unrecognized' | 'timeout' | 'bad_request';
  fallback_hint: string;
}
export type BookingParseResult = BookingParseOk | BookingParseFail;

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 本地日期 YYYY-MM-DD（供模型推断年份用） */
function todayString(now = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

/**
 * 年份推断：凭证普遍只写「9月24日」。以今天为基准，若该月日已过去超过 30 天，
 * 视为明年的行程（旅行规划的日期几乎都在未来）。
 */
function inferYear(month: number, day: number, now: Date): number {
  const candidate = new Date(now.getFullYear(), month - 1, day).getTime();
  return candidate < now.getTime() - 30 * 86_400_000 ? now.getFullYear() + 1 : now.getFullYear();
}

/** 从任意文本中寻找日期，返回 YYYY-MM-DD（找不到返回 null） */
function findDate(raw: string, now: Date): string | null {
  if (!raw) return null;
  const full = raw.match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
  if (full) return `${full[1]}-${pad2(Number(full[2]))}-${pad2(Number(full[3]))}`;
  const cn = raw.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (cn) {
    const m = Number(cn[1]);
    const d = Number(cn[2]);
    return `${inferYear(m, d, now)}-${pad2(m)}-${pad2(d)}`;
  }
  const short = raw.match(/(?<!\d)(\d{1,2})[-/.](\d{1,2})(?!\d)/);
  if (short) {
    const m = Number(short[1]);
    const d = Number(short[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return `${inferYear(m, d, now)}-${pad2(m)}-${pad2(d)}`;
  }
  return null;
}

/** 时刻抽取：返回 HH:mm（找不到返回 null） */
function findClock(raw: string): string | null {
  const m = raw.match(/(?<!\d)(\d{1,2}):(\d{2})(?!\d)/);
  if (!m) return null;
  return `${pad2(Number(m[1]))}:${m[2]}`;
}

/**
 * 补全日期时间：凭证里往往只有「18:50」，日期在航线行（如「单程 9月24日」）。
 * - 日期 + 时刻 → "YYYY-MM-DD HH:mm"
 * - 只有日期 → "YYYY-MM-DD"（酒店）
 * - 只有时刻且找不到日期 → 原样返回时刻，交由人工补全
 */
function completeDateTime(value: string, hintDate: string | null, now: Date): string {
  const v = (value || '').trim();
  const date = findDate(v, now) ?? hintDate;
  const clock = findClock(v);
  if (date && clock) return `${date} ${clock}`;
  if (date) return date;
  return v;
}

/** 日期 +1 天（跨天到达） */
function addDay(dateTime: string): string {
  const m = dateTime.match(/^(\d{4})-(\d{2})-(\d{2})(.*)$/);
  if (!m) return dateTime;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}${m[4]}`;
}

function extractPrompt(type: 'flight' | 'hotel', content: string): string {
  const flightJson = `{
  "type": "flight",
  "title": "乘客 · 航班号 出发地→目的地",
  "start_time": "YYYY-MM-DD HH:mm",
  "end_time": "YYYY-MM-DD HH:mm",
  "location": "到达机场（含三字码）",
  "amount": 金额或null,
  "currency": "CNY/EUR/...",
  "detail": {"airline":"","flight_no":"","dep_airport":"","arr_airport":"","dep_time":"YYYY-MM-DD HH:mm","arr_time":"YYYY-MM-DD HH:mm","seat":"","ticket_no":"票号","passenger":"","booking_ref":"订单号/预订编号","date_hint":"航线行里的日期，如 9月24日"}
}`;
  const hotelJson = `{
  "type": "hotel",
  "title": "酒店名 · 房型",
  "start_time": "YYYY-MM-DD",
  "end_time": "YYYY-MM-DD",
  "location": "酒店地址",
  "amount": 金额或null,
  "currency": "CNY/EUR/...",
  "detail": {"hotel_name":"","check_in":"YYYY-MM-DD","check_out":"YYYY-MM-DD","room_type":"","guests":"","address":"","booking_ref":"","date_hint":"凭证里的日期原文"}
}`;
  return `请从下面的${type === 'flight' ? '机票' : '酒店'}凭证内容中提取结构化信息，只输出一个 JSON 对象（不要其他文字）：
${type === 'flight' ? flightJson : hotelJson}

【今天的日期】${todayString()}

【凭证内容】
${content}

【要求】
1. 必须从上面的「凭证内容」中读取真实值填入对应字段，不要留空（除非内容中确实没有该项）；
2. 缺失字段留空字符串或 null，禁止编造；
3. amount 为数字（无币种时 currency 填 CNY）；currency 用三位大写币种代码（如 CNY/EUR/GBP）；
4. amount 取「总计/合计/总价」后面的数字（可能带 ¥/€/£/$ 符号，符号换算成币种代码）；
5. 时间必须输出完整「YYYY-MM-DD HH:mm」：日期来自凭证的航线行（如「单程 9月24日 苏黎世 - 伊斯坦布尔」）或入住/退房日期；
6. 凭证常只给月日（如 9月24日）：按【今天的日期】推断年份；若该月日已过去超过一个月，则用明年；
7. 若凭证里确实只有时刻没有日期，把日期原文（如 "9月24日"）填进 detail.date_hint；
8. 到达时刻早于出发时刻时视为次日到达，arr_time / end_time 的日期要加一天；
9. 订单号填 booking_ref，票号才填 ticket_no，不要把订单号当票号；
10. 只输出 JSON，不要任何解释。`;
}

/** 清洗：去空串、丢弃空 detail 字段、补齐币种，避免"空壳 booking"被当成成功 */
function normalizeBooking(b: ParsedBooking, type: 'flight' | 'hotel'): ParsedBooking {
  const detail: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(b.detail || {})) {
    const s = typeof v === 'string' ? v.trim() : v;
    if (s !== '' && s !== null && s !== undefined) detail[k] = s;
  }
  const validTypes = ['flight', 'hotel', 'train', 'bus', 'car', 'other'];
  return {
    type: (validTypes.includes(b.type) ? b.type : type) as ParsedBooking['type'],
    title: (b.title || '').trim(),
    start_time: (b.start_time || '').trim(),
    end_time: (b.end_time || '').trim(),
    location: (b.location || '').trim(),
    amount: typeof b.amount === 'number' && Number.isFinite(b.amount) ? b.amount : null,
    currency: (b.currency || '').trim().toUpperCase() || 'CNY',
    detail,
  };
}

/** 金额兜底：结构化模型漏掉「总计 ¥1596」时，从转写原文里再捞一次 */
const AMOUNT_RE = /(?:总计|合计|总价|总额|应付|实付|订单金额|金额)\s*[:：]?\s*(¥|￥|€|£|\$|EUR|CNY|GBP|USD)?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i;
const CURRENCY_BY_SYMBOL: Record<string, string> = {
  '¥': 'CNY', '￥': 'CNY', '€': 'EUR', '£': 'GBP', '$': 'USD',
};

/**
 * 确定性补全（不依赖模型自觉）：
 * 1. 把「18:50」补成「2026-09-24 18:50」——日期取自 detail.date_hint 或转写原文的航线行；
 * 2. 到达早于出发视为次日到达（+1 天）；
 * 3. 机票 location 为空时兜底为到达机场（汇合时刻表依赖 location，不能为空）；
 * 4. amount 为空时从「总计 ¥1596」兜底，并同步币种。
 */
function enrichBooking(b: ParsedBooking, type: 'flight' | 'hotel', sourceText: string): ParsedBooking {
  const now = new Date();
  const detail: Record<string, unknown> = { ...b.detail };
  const hintDate =
    findDate(String(detail.date_hint ?? ''), now) ??
    findDate(`${b.start_time} ${b.end_time}`, now) ??
    findDate(sourceText, now);
  delete detail.date_hint;

  if (type === 'flight') {
    const depAirport = String(detail.dep_airport ?? '').trim();
    const arrAirport = String(detail.arr_airport ?? '').trim();
    let dep = completeDateTime(String(detail.dep_time || b.start_time || ''), hintDate, now);
    let arr = completeDateTime(String(detail.arr_time || b.end_time || ''), hintDate, now);
    const full = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;
    if (full.test(dep) && full.test(arr) && arr <= dep) arr = addDay(arr);
    if (dep) {
      b.start_time = dep;
      detail.dep_time = dep;
    }
    if (arr) {
      b.end_time = arr;
      detail.arr_time = arr;
    }
    if (!b.location) b.location = arrAirport || depAirport;
    if (!b.title) {
      const route = [depAirport, arrAirport].filter(Boolean).join('→');
      b.title = [detail.passenger, detail.flight_no, route].filter(Boolean).join(' ').trim();
    }
  } else {
    b.start_time = findDate(String(detail.check_in || b.start_time || ''), now) ?? b.start_time;
    b.end_time = findDate(String(detail.check_out || b.end_time || ''), now) ?? b.end_time;
    if (b.start_time) detail.check_in = b.start_time;
    if (b.end_time) detail.check_out = b.end_time;
    if (!b.title) b.title = [detail.hotel_name, detail.room_type].filter(Boolean).join(' · ').trim();
  }

  if (b.amount === null) {
    const m = sourceText.match(AMOUNT_RE);
    const num = m ? Number(m[2].replace(/,/g, '')) : NaN;
    if (Number.isFinite(num)) {
      b.amount = num;
      const symbol = (m?.[1] ?? '').toUpperCase();
      b.currency = CURRENCY_BY_SYMBOL[symbol] ?? (symbol || b.currency);
    }
  }
  return { ...b, detail };
}

/** 是否提取到有效信息（否则视为识别失败，交人工填写） */
function isMeaningful(b: ParsedBooking): boolean {
  return Boolean(
    b.title || b.location || b.start_time || b.end_time || Object.keys(b.detail || {}).length
  );
}

async function structure(type: 'flight' | 'hotel', content: string): Promise<BookingParseResult> {
  const context: Context = {
    systemPrompt: '你是预订凭证结构化助手。严格从用户给出的凭证内容中提取字段，只输出 JSON，不输出其他内容。',
    messages: [{ role: 'user', content: extractPrompt(type, content), timestamp: Date.now() }],
  };
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= 1; attempt++) {
    try {
      const { text } = await completeFast(context);
      const booking = enrichBooking(
        normalizeBooking(GenericBookingSchema.parse(extractJson(text)), type),
        type,
        content
      );
      if (!isMeaningful(booking)) {
        lastError = new Error('模型未从凭证内容中提取到有效字段');
        continue;
      }
      return { success: true, booking };
    } catch (error) {
      lastError = error;
    }
  }
  console.warn('[bookingParser] 结构化失败:', (lastError as Error)?.message);
  return {
    success: false,
    reason: 'unrecognized',
    fallback_hint: '未能从此凭证中识别出有效信息，请检查图片清晰度或手动填写',
  };
}

/** 截图通道：vision 转写 → 快模型结构化 */
export async function parseBookingScreenshots(
  type: 'flight' | 'hotel',
  screenshots: { base64: string; mimeType: string }[]
): Promise<BookingParseResult> {
  if (!screenshots.length) {
    return { success: false, reason: 'bad_request', fallback_hint: '请先上传凭证截图' };
  }
  if (!isVisionConfigured()) {
    return { success: false, reason: 'unsupported', fallback_hint: '视觉模型未配置，请手动填写预订信息' };
  }
  const objective = type === 'flight' ? FLIGHT_VOUCHER_OBJECTIVE : HOTEL_VOUCHER_OBJECTIVE;
  const transcripts: string[] = [];
  for (let i = 0; i < screenshots.length; i++) {
    const shot = screenshots[i];
    const vision = await visionTranscribe(shot.base64, shot.mimeType, objective);
    if (!vision.available) {
      return { success: false, reason: 'unrecognized', fallback_hint: `第 ${i + 1} 张截图识别失败（${vision.error}），请手动填写` };
    }
    transcripts.push(vision.text);
  }
  try {
    return await structure(type, `【以下来自用户上传的 ${transcripts.length} 张凭证截图转写】\n${transcripts.join('\n\n---\n\n')}`);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const isTimeout = /timeout|abort/i.test(msg);
    return {
      success: false,
      reason: isTimeout ? 'timeout' : 'unrecognized',
      fallback_hint: isTimeout ? '识别超时，请重试或手动填写' : '截图内容无法解析，请手动填写',
    };
  }
}

/** 文本通道：快模型直接结构化 */
export async function parseBookingText(type: 'flight' | 'hotel', text: string): Promise<BookingParseResult> {
  const trimmed = text.trim();
  if (trimmed.length < 6) {
    return { success: false, reason: 'bad_request', fallback_hint: '内容太短，请粘贴更完整的预订信息' };
  }
  return structure(type, trimmed.slice(0, 6_000));
}

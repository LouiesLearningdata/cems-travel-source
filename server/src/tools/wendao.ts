/**
 * 携程问道（机票/酒店真实查询）客户端。
 * 仅后端代理：token 取自环境变量，绝不下发前端。
 * 接口：POST https://externalcallback.ctrip.com/skills/api/crew/workbuddy/searchInfo
 *   body: { inputs: { token, query } }  →  { result: <Markdown> }
 */
import { config } from '../config.js';
import { combineSignals } from '../utils/abort.js';

export function isWendaoConfigured(): boolean {
  return Boolean(config.wendao.apiKey);
}

/** A short service notice ("系统繁忙，请稍后重试", "please try again later") rather than travel content. */
export function isBusyReply(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length < 80 && /系统繁忙|服务繁忙|请稍后(?:再)?(?:重试|尝试)|稍后再试|(?:service|system) (?:is )?busy|try again later/i.test(trimmed);
}
/** The per-key quota notice, e.g. {"error": "Per-token minute limit exceeded (5)."} or "Per-token daily limit exceeded (30).". Retrying cannot succeed. */
export function isRateLimitReply(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length < 160 && /limit exceeded|rate limit|too many requests|请求过于频繁|频率限制|超出.*(?:限制|配额)/i.test(trimmed);
}

/**
 * The key allows 5 requests a minute and 30 a day, shared by every user of the site.
 * Requests are spaced 12.5 s apart in one queue; after a daily-limit reply nothing is sent until 00:00 China time.
 */
const SPACING_MS = 12_500;
let nextSlot = 0, exhaustedUntil = 0;
function chinaMidnight(): number {
  const offset = 8 * 3600_000, now = Date.now();
  return Math.floor((now + offset) / 86_400_000 + 1) * 86_400_000 - offset;
}
export function wendaoExhausted(): boolean { return Date.now() < exhaustedUntil; }
async function pace(signal: AbortSignal): Promise<void> {
  const slot = Math.max(Date.now(), nextSlot);
  nextSlot = slot + SPACING_MS;
  const wait = slot - Date.now();
  if (wait <= 0) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, wait);
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason) }, { once: true });
  });
}

/** Retries after a busy notice, a connection error or a 5xx, before the caller falls back to search. Quota (rate-limit) replies are not retried. */
export const WENDAO_MAX_RETRIES = 5;
class WendaoError extends Error { constructor(message: string, readonly retryable: boolean) { super(message); } }

async function attemptWendao(query: string, signal: AbortSignal): Promise<string> {
  if (wendaoExhausted()) throw new WendaoError('携程问道今日查询次数已用完（每个 key 每天 30 次）', false);
  await pace(signal);
  let res: Response;
  try {
    res = await fetch(config.wendao.apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inputs: { token: config.wendao.apiKey, query } }),
      signal,
      redirect: 'error',
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new WendaoError('携程问道连接失败', true);
  }
  if (res.status === 429) { nextSlot = Math.max(nextSlot, Date.now() + 60_000); throw new WendaoError('携程问道请求次数已达每分钟上限', false); }
  if (!res.ok) throw new WendaoError(`携程问道返回 ${res.status}`, res.status >= 500);
  const data = (await res.json().catch(() => null)) as { result?: string | { content?: string }; error?: unknown } | null;
  if (!data) throw new WendaoError('携程问道返回格式不正确', true);
  if (data.error) throw new WendaoError('携程问道查询未完成，请稍后重试', true);
  const result = data.result;
  const text = String(typeof result === 'string' ? result : (result?.content ?? ''));
  if (!text.trim()) throw new WendaoError('携程问道返回为空', true);
  // Wendao answers HTTP 200 with a short notice such as "系统繁忙，请稍后重试" when a vertical (e.g. flights) is down.
  if (isRateLimitReply(text)) {
    if (/daily|每日|今日/i.test(text)) { exhaustedUntil = chinaMidnight(); throw new WendaoError('携程问道今日查询次数已用完（每个 key 每天 30 次）', false); }
    nextSlot = Math.max(nextSlot, Date.now() + 60_000);
    throw new WendaoError('携程问道请求次数已达每分钟上限', false);
  }
  if (isBusyReply(text)) throw new WendaoError('携程问道暂时繁忙，本次未查到结果', true);
  if (text.includes(config.wendao.apiKey)) throw new WendaoError('携程问道返回内容不符合要求，请重试', false);
  return text;
}

/**
 * 调用携程问道，返回 result 字段（Markdown 正文）。
 * 繁忙/连接失败/5xx 时最多重试 WENDAO_MAX_RETRIES 次（间隔递增），仍失败才抛错，由调用方降级为搜索或地图结果。
 * 每分钟次数上限（每个 key 5 次）的提示不重试，直接降级：同一分钟内重试只会继续被拒并占用额度。
 * 所有重试共用调用方给的 timeoutMs 总预算，不会让页面等得更久。
 */
export async function queryWendao(query: string, options: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<string> {
  options.signal?.throwIfAborted();
  if (!isWendaoConfigured()) {
    throw new Error('携程问道未配置（缺少 WENDAO_API_KEY）');
  }
  const budget = combineSignals(options.signal, AbortSignal.timeout(Math.min(options.timeoutMs ?? config.wendao.timeoutMs, 60000)))!;
  let last: Error = new Error('携程问道查询未完成'), tries = 0;
  for (let attempt = 0; attempt <= WENDAO_MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      if (budget.aborted) break;
      // 0.6s, 1.2s, 1.8s … between attempts; stop early once the shared budget runs out.
      const wait = 600 * attempt;
      const stopped = await new Promise<boolean>(resolve => {
        const timer = setTimeout(() => resolve(false), wait);
        budget.addEventListener('abort', () => { clearTimeout(timer); resolve(true) }, { once: true });
      });
      if (stopped) break;
    }
    try {
      tries++;
      return await attemptWendao(query, budget);
    } catch (error) {
      if (options.signal?.aborted) throw error;
      if (budget.aborted) { last = new Error('携程问道查询超时'); break; }
      last = error instanceof Error ? error : new Error(String(error));
      if (!(error instanceof WendaoError) || !error.retryable) break;
    }
  }
  options.signal?.throwIfAborted();
  throw new Error(tries > 1 ? `${last.message}（已尝试 ${tries} 次，改用其他来源）` : last.message);
}

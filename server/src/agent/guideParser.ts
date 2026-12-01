/**
 * 攻略解析（C3）：链接 / 截图 / 文字 三通道 → 结构化攻略大纲。
 * T1 冒烟结论：hy4-preview 无视觉能力 → 截图通道返回明确降级引导（粘贴文字）。
 */
import { z } from 'zod';
import type { Context } from '@earendil-works/pi-ai';
import { completeFast } from '../llm.js';
import { ApiError, extractJson } from '../utils/http.js';
import { fetchSafe, UnsafeUrlError } from '../utils/fetchSafe.js';
import { visionTranscribe, isVisionConfigured, GUIDE_SCREENSHOT_OBJECTIVE } from '../tools/vision.js';

export const GuideItemSchema = z.object({
  name: z.string().min(1),
  reason: z.string().default(''),
});
export const ParsedGuideSchema = z.object({
  title: z.string().default(''),
  spots: z.array(GuideItemSchema).default([]),
  foods: z.array(GuideItemSchema).default([]),
  route_hints: z.array(z.string()).default([]),
  tips: z.array(z.string()).default([]),
  notes: z.string().default(''),
});
export type ParsedGuide = z.infer<typeof ParsedGuideSchema>;

export interface GuideParseOk {
  success: true;
  guide: ParsedGuide;
}
export interface GuideParseFail {
  success: false;
  reason: 'anti_crawl' | 'timeout' | 'unrecognized' | 'unsupported' | 'bad_url';
  fallback_hint: string;
}
export type GuideParseResult = GuideParseOk | GuideParseFail;

const SYSTEM_PROMPT = `你是旅行攻略解析助手。从用户提供的攻略内容中提取结构化信息，只输出一个 JSON 对象（不要输出任何其他文字）：
{
  "title": "攻略标题",
  "spots": [{"name": "景点名", "reason": "推荐理由一句话"}],
  "foods": [{"name": "美食/店铺名", "reason": "推荐理由一句话"}],
  "route_hints": ["路线提示，如 D1 市区、D2 海岸线"],
  "tips": ["实用提示，如需预约、避开周一闭馆"],
  "notes": "其他补充说明"
}
要求：只提取内容中真实出现的信息，不要编造；没有的项给空数组/空字符串。`;

/**
 * 抽取任务走非推理快模型（秒级返回）。
 * 历史坑：主模型 hy4-preview 的思考链会吃满 max_tokens 导致 content 为空，
 * 解析只能靠重试碰运气，用户表现为「一直转」。
 */
async function parseByText(content: string): Promise<ParsedGuide> {
  const context: Context = {
    systemPrompt: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: `攻略内容：\n${content}`, timestamp: Date.now() }],
  };
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= 1; attempt++) {
    const t0 = Date.now();
    try {
      const { text } = await completeFast(context);
      const json = extractJson(text);
      const guide = ParsedGuideSchema.parse(json);
      console.log(
        `[guide] 解析完成 耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s ` +
          `spots=${guide.spots.length} foods=${guide.foods.length}`
      );
      return guide;
    } catch (error) {
      lastError = error;
      console.warn(`[guide] 第 ${attempt + 1} 次解析失败 耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s`, error);
    }
  }
  throw lastError instanceof Error ? new ApiError(502, 'llm_bad_response', `解析失败: ${lastError.message}`) : lastError;
}

/** 从 HTML 中抽取标题与正文文本（轻量实现，够 LLM 用即可） */
function htmlToText(html: string): string {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? '';
  const desc =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)?.[1]?.trim() ?? '';
  let body = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
  if (body.length > 8_000) body = body.slice(0, 8_000);
  return `标题：${title}\n摘要：${desc}\n正文：${body}`;
}

/** 链接通道：安全抓取 → LLM 解析。预期反爬失败为主路径，失败时返回降级引导。 */
export async function parseGuideLink(url: string): Promise<GuideParseResult> {
  try {
    const res = await fetchSafe(url);
    if (res.status !== 200) {
      return fail('anti_crawl', `链接返回状态 ${res.status}（可能被反爬拦截），请截图上传或直接粘贴文字`);
    }
    const text = htmlToText(res.body);
    if (text.replace(/\s/g, '').length < 50) {
      return fail('anti_crawl', '页面内容为空或需登录/JS 渲染（可能被反爬拦截），请截图上传或直接粘贴文字');
    }
    const guide = await parseByText(text);
    return { success: true, guide };
  } catch (error) {
    if (error instanceof UnsafeUrlError) {
      return fail('bad_url', `链接不安全或不可访问：${error.message}`);
    }
    if (error instanceof ApiError) {
      return fail('unrecognized', '内容解析失败，请检查链接或直接粘贴文字');
    }
    const msg = error instanceof Error ? error.message : String(error);
    const isTimeout = /timeout|abort/i.test(msg);
    return fail(isTimeout ? 'timeout' : 'anti_crawl', isTimeout ? '链接访问超时，请直接粘贴文字' : '链接无法访问（可能被反爬拦截），请截图上传或直接粘贴文字');
  }
}

/**
 * 截图通道（视觉桥接，参考 pi-vision-bridge 架构）：
 * GLM-4V-Flash 按 objective 转写截图内容 → 复用文字通道 LLM 解析为结构化攻略。
 * 视觉模型未配置/失败时返回明确降级引导。
 */
export async function parseGuideScreenshots(
  screenshots: { base64: string; mimeType: string }[]
): Promise<GuideParseResult> {
  if (!screenshots.length) {
    return fail('unrecognized', '请先上传截图');
  }
  if (!isVisionConfigured()) {
    return fail('unsupported', '视觉模型未配置，请复制攻略文字粘贴到文本框提交');
  }

  // 逐张转写（缓存命中时秒回）；任一张失败则整体降级提示
  const transcripts: string[] = [];
  for (let i = 0; i < screenshots.length; i++) {
    const shot = screenshots[i];
    const vision = await visionTranscribe(shot.base64, shot.mimeType, GUIDE_SCREENSHOT_OBJECTIVE);
    if (!vision.available) {
      return fail('unrecognized', `第 ${i + 1} 张截图识别失败（${vision.error}），请直接粘贴攻略文字`);
    }
    if (/图中无攻略内容/.test(vision.text)) {
      return fail('unrecognized', `第 ${i + 1} 张截图中未识别到攻略内容，请确认截图或改用文字粘贴`);
    }
    transcripts.push(vision.text);
  }

  try {
    const guide = await parseByText(`【以下内容来自用户上传的 ${transcripts.length} 张攻略截图转写】\n${transcripts.join('\n\n---\n\n')}`);
    return { success: true, guide };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const isTimeout = /timeout|abort/i.test(msg);
    return fail(isTimeout ? 'timeout' : 'unrecognized', isTimeout ? '解析超时，请减少截图数量后重试' : '截图内容无法解析为有效攻略，请改用文字粘贴');
  }
}

/** 文字通道：直接 LLM 解析。 */
export async function parseGuideText(text: string): Promise<GuideParseResult> {
  const trimmed = text.trim();
  if (trimmed.length < 20) {
    return fail('unrecognized', '内容太短，请粘贴更完整的攻略文字');
  }
  try {
    const guide = await parseByText(trimmed.slice(0, 12_000));
    return { success: true, guide };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const isTimeout = /timeout|abort/i.test(msg);
    return fail(isTimeout ? 'timeout' : 'unrecognized', isTimeout ? '解析超时，请精简内容后重试' : '内容无法解析为有效攻略，请调整格式后重试');
  }
}

function fail(reason: GuideParseFail['reason'], hint: string): GuideParseFail {
  return { success: false, reason, fallback_hint: hint };
}

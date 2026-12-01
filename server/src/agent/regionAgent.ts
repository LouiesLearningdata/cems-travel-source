/**
 * 地区旅行信息推荐（C-地区推荐）：
 * 结合目的地 + 出行日期 + 旅行风格 + 知识库上下文（节庆/最佳月份/提醒），
 * 流式生成结构化推荐（必去景点/美食/活动/季节/节庆/注意事项）。
 * 复用 PI 架构 streamComplete（主模型，推理型）。
 */
import { z } from 'zod';
import type { Context } from '@earendil-works/pi-ai';
import { completeFast, streamComplete } from '../llm.js';
import { extractJson } from '../utils/http.js';
import { buildKbContext } from '../tools/travelKb.js';

export const RecommendedPoiSchema = z.object({
  name: z.string().min(1),
  reason: z.string().default(''),
  category: z.string().default(''),
  lat: z.number().nullable().default(null),
  lon: z.number().nullable().default(null),
  image_url: z.string().nullable().default(null),
  visit_duration: z.string().default(''),
});
export const RegionRecommendationSchema = z.object({
  destination: z.string().default(''),
  best_season: z.string().default(''),
  climate_tip: z.string().default(''),
  festivals: z
    .array(z.object({ name: z.string(), month: z.string().default(''), note: z.string().default('') }))
    .default([]),
  warnings: z.array(z.string()).default([]),
  spots: z.array(RecommendedPoiSchema).default([]),
  foods: z.array(RecommendedPoiSchema).default([]),
  activities: z.array(RecommendedPoiSchema).default([]),
});
export type RegionRecommendation = z.infer<typeof RegionRecommendationSchema>;

export interface RecommendInput {
  destination: string;
  startDate: string;
  endDate: string;
  goals: string;
  /** 已选旅行风格（单选，可空） */
  styleLabel?: string;
  styleDesc?: string;
  /** 期望的每日地点数（由风格派生，可空） */
  dailyPoiCount?: number;
  memberCount?: number;
}

export type RecommendEvent =
  | { event: 'progress'; data: { stage: string; message: string } }
  | { event: 'thinking'; data: { delta: string } }
  | { event: 'done'; data: RegionRecommendation }
  | { event: 'error'; data: { message: string } };

function buildPrompt(input: RecommendInput, kbContext: string): string {
  const styleLine = input.styleLabel
    ? `【旅行风格】${input.styleLabel}（${input.styleDesc || ''}）`
    : '【旅行风格】未指定（按经典均衡安排）';
  const poiLine = input.dailyPoiCount ? `【节奏要求】每日安排约 ${input.dailyPoiCount} 个地点` : '';
  return `请为以下旅行推荐地区信息。

【目的地】${input.destination}
【日期】${input.startDate} 至 ${input.endDate}
【团队目标与偏好】${input.goals || '未填写'}
${styleLine}
${poiLine}
【知识库上下文（节庆/最佳季节/提醒，优先采信）】
${kbContext || '（无知识库上下文，请基于常识推荐）'}

只输出一个 JSON 对象（不要其他文字），结构：
{
  "destination": "${input.destination}",
  "best_season": "最佳出行季节说明",
  "climate_tip": "天气/穿衣提醒",
  "festivals": [{"name": "节庆名", "month": "月份", "note": "说明"}],
  "warnings": ["出行提醒（签证/安全/货币等）"],
  "spots": [{"name": "景点名", "reason": "推荐理由", "category": "类别", "lat": 纬度或null, "lon": 经度或null, "image_url": null, "visit_duration": "建议时长"}],
  "foods": [{"name": "美食名", "reason": "推荐理由", "category": "美食", "lat": null, "lon": null, "image_url": null, "visit_duration": ""}],
  "activities": [{"name": "活动/体验名", "reason": "推荐理由", "category": "体验", "lat": null, "lon": null, "image_url": null, "visit_duration": ""}]
}
硬性要求：
1. 严格按所选旅行风格控制推荐数量与类型（如特种兵给足 6-8 个景点、家庭旅行偏亲子少步行）；
2. image_url 一律填 null（图片由系统补充）；
3. 坐标不确定时填 null，不要编造；
4. spots/foods/activities 各至少 1 项。`;
}

/** 流式进度上报节流间隔：太密会刷爆 SSE，太疏前端又像卡死 */
const PROGRESS_THROTTLE_MS = 800;

/** 流式生成地区推荐（SSE：progress/thinking/done/error） */
export async function* recommendRegionStream(input: RecommendInput): AsyncGenerator<RecommendEvent> {
  try {
    yield { event: 'progress', data: { stage: 'kb', message: '正在读取目的地知识库…' } };
    const kbContext = await buildKbContext(input.destination);
    yield { event: 'progress', data: { stage: 'planning', message: '正在按你的旅行风格生成推荐（思考中）…' } };

    const context: Context = {
      systemPrompt:
        '你是资深旅行推荐官。根据目的地、日期、旅行风格与知识库上下文，推荐景点/美食/活动/季节/节庆/注意事项。' +
        '只输出 JSON，不要输出其他文字。坐标不确定时填 null。',
      messages: [{ role: 'user', content: buildPrompt(input, kbContext), timestamp: Date.now() }],
    };

    let fullText = '';
    let thinkingChars = 0;
    let textChars = 0;
    let lastTick = 0;
    // 思考增量按节流窗口聚合后再下发：逐条转发会产生数千个小事件（实测 5700+ 条 / 240KB），
    // 而前端只需要「已思考多少字」，聚合后事件数降到与 progress 同量级。
    let pendingThinking = '';
    // 走快模型（非推理）：本任务是轻量结构化抽取，主推理模型白等几十秒思考链且易吃满 token
    for await (const evt of streamComplete(context, { fast: true })) {
      if (evt.type === 'thinking_delta') {
        thinkingChars += evt.delta.length;
        pendingThinking += evt.delta;
        const now = Date.now();
        if (now - lastTick >= PROGRESS_THROTTLE_MS) {
          lastTick = now;
          yield { event: 'thinking', data: { delta: pendingThinking } };
          pendingThinking = '';
          yield {
            event: 'progress',
            data: { stage: 'thinking', message: `AI 正在思考…（已思考 ${thinkingChars} 字）` },
          };
        }
      } else if (evt.type === 'text_delta') {
        // 正文增量：即使模型不产生思考链，也要让前端看到「正在输出」而不是静止
        textChars += evt.delta.length;
        const now = Date.now();
        if (now - lastTick >= PROGRESS_THROTTLE_MS) {
          lastTick = now;
          yield {
            event: 'progress',
            data: { stage: 'writing', message: `正在输出推荐…（已生成 ${textChars} 字）` },
          };
        }
      } else if (evt.type === 'done') {
        fullText = evt.text;
      }
    }
    // 收尾：补发最后一个节流窗口内未下发的思考增量
    if (pendingThinking) {
      yield { event: 'thinking', data: { delta: pendingThinking } };
    }

    let rec: RegionRecommendation | null = null;
    let lastError: unknown = null;
    try {
      rec = RegionRecommendationSchema.parse(extractJson(fullText));
    } catch (error) {
      lastError = error;
      // 一次性重试：同样走快模型（秒级返回），并把超时压到 30s，
      // 避免「主模型慢 → JSON 非法 → 再等一轮主模型」的耗时翻倍
      try {
        const { text } = await completeFast(
          {
            ...context,
            messages: [
              ...context.messages,
              {
                role: 'user',
                content: '你上次输出不是合法 JSON。请重新输出完整合法的 JSON，不要任何其他文字。',
                timestamp: Date.now(),
              },
            ],
          },
          { timeoutMs: 30_000 }
        );
        rec = RegionRecommendationSchema.parse(extractJson(text));
      } catch (retryError) {
        lastError = retryError;
      }
    }
    if (!rec) {
      throw new Error(`推荐生成失败: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
    }
    rec.destination = rec.destination || input.destination;
    yield { event: 'done', data: rec };
  } catch (error) {
    yield { event: 'error', data: { message: error instanceof Error ? error.message : String(error) } };
  }
}

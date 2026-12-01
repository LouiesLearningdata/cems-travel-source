/**
 * 视觉桥接（参考 pi-vision-bridge 架构）：
 * 主模型 hy4-preview 为纯文本，视觉请求由独立的 GLM-4V-Flash（OpenAI 兼容）承接。
 *
 * 设计要点（源自 pi-vision-bridge 实践）：
 *   - objective 驱动：主流程先明确"要从图里看什么"，而非通用图片描述
 *   - temperature 0.1：转写任务要稳定，不要创造性
 *   - 单轮独立请求：不携带主会话历史，只传 objective + 图片
 *   - 内容寻址缓存：同一图片（SHA-256）+ 同一 objective 不重复调用
 */

import { createHash } from 'node:crypto';
import { config } from '../config.js';

const CACHE_TTL_MS = 60 * 60 * 1000;

export interface VisionResult {
  /** 转写/识别出的文字内容 */
  text: string;
  /** 视觉模型是否可用（key 未配置时 false，调用方走降级） */
  available: boolean;
  error?: string;
}

const cache = new Map<string, { value: VisionResult; expireAt: number }>();

export function isVisionConfigured(): boolean {
  return Boolean(config.vision.apiKey);
}

/**
 * 视觉转写：把图片中与 objective 相关的内容转为结构化文字（供纯文本主模型消费）。
 * 失败不抛异常，返回 available=false / error 供调用方降级。
 */
export async function visionTranscribe(
  imageBase64: string,
  mimeType: string,
  objective: string
): Promise<VisionResult> {
  if (!isVisionConfigured()) {
    return { text: '', available: false, error: '视觉模型未配置（缺少 VISION_API_KEY）' };
  }

  // 内容寻址缓存：图片哈希 + objective 哈希
  const imgHash = createHash('sha256').update(imageBase64).digest('hex').slice(0, 32);
  const objHash = createHash('sha256').update(objective).digest('hex').slice(0, 16);
  const cacheKey = `${imgHash}:${objHash}`;
  const hit = cache.get(cacheKey);
  if (hit && hit.expireAt > Date.now()) return hit.value;

  let result: VisionResult;
  try {
    const res = await fetch(`${config.vision.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.vision.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: config.vision.model,
        temperature: 0.1,
        // 转写任务不需要思考链：关闭 thinking（LKEAP 支持 thinking.type='disabled'）。
        // 否则思考型模型（deepseek/deepseek-flash）会先产出上千 token 思考，
        // 截图一复杂就把 max_tokens 吃满，正文为空 → 表现为「视觉模型返回为空」。
        thinking: { type: 'disabled' },
        // 关闭思考后 4096 全部留给正文，足够转写任意长截图
        max_tokens: 4096,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: objective },
              {
                type: 'image_url',
                image_url: { url: `data:${mimeType};base64,${imageBase64}` },
              },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(config.vision.timeoutMs),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      result = {
        text: '',
        available: false,
        error: `视觉模型返回 ${res.status}: ${errText.slice(0, 120)}`,
      };
    } else {
      const data = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const text = data.choices?.[0]?.message?.content?.trim() ?? '';
      if (!text) {
        result = { text: '', available: false, error: '视觉模型返回为空' };
      } else if (/我无法|看不到|无法查看|不能识别.*图/i.test(text)) {
        result = { text: '', available: false, error: '视觉模型未能识别图片内容' };
      } else {
        result = { text, available: true };
      }
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const isTimeout = /timeout|abort/i.test(msg);
    result = { text: '', available: false, error: isTimeout ? '视觉模型请求超时' : `视觉模型请求失败: ${msg}` };
  }

  cache.set(cacheKey, { value: result, expireAt: Date.now() + CACHE_TTL_MS });
  return result;
}

/** 攻略截图的固定 objective：完整转写攻略内容（转写而非概括，保真给主模型解析） */
export const GUIDE_SCREENSHOT_OBJECTIVE = `这是一张旅行攻略的截图（可能来自小红书/携程等）。请把图中与旅行攻略相关的内容完整转写为纯文字，包括：
1. 攻略标题（如有）
2. 提到的所有景点名及其推荐理由/提示
3. 所有美食/店铺名及推荐内容
4. 路线安排（如 Day1/Day2 行程）
5. 实用提示（预约、闭馆、交通等）
要求：只转写图中真实存在的内容，不要编造或补充图中没有的信息；保持原文表述；直接输出转写结果，不要加"这张图片显示"之类的前缀。如果图中没有旅行攻略相关内容，输出"图中无攻略内容"。`;

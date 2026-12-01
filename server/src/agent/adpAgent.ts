/**
 * ADP 智能体「旅游大师」对话客户端。
 *
 * 协议来源：腾讯云官方开源项目 ADP-Chat-Client（server/vendor/tcadp/tcadp.py）。
 *   请求：POST https://wss.lke.cloud.tencent.com/adp/v2/chat
 *         { ConversationId, AppKey, Contents:[{Type:'text',Text}], Incremental, EnableMultiIntent, VisitorId, Stream }
 *   响应：SSE。文本增量事件为 `text.delta`（字段 Text），会话/消息生命周期事件有
 *         request_ack / response.created / message.added / content.added / response.completed 等。
 *
 * 两个关键点：
 * 1. 该 SSE 端点仅凭 AppKey 鉴权，不需要腾讯云 SecretId/SecretKey 做 TC3 签名；
 * 2. 多轮上下文由 ADP 侧按 ConversationId 维护，因此调用方必须持久化并复用同一个 ConversationId。
 *
 * 超时策略：整体超时（timeoutMs）与空闲超时（idleTimeoutMs）双保险。
 * 触发超时时若已经拿到部分文本，就把已生成的部分返回（宁可回答不完整，也不要让用户空等）。
 */
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { ApiError } from '../utils/http.js';

export interface AdpChatOptions {
  /** 本轮要发送的内容（页面上下文 + 本地数据 + 用户问题 已由上层拼好） */
  message: string;
  /** 会话 ID：复用可实现多轮上下文；不传则新建 */
  conversationId?: string;
  /** 访客标识：用于 ADP 侧区分用户（这里传本站 uid） */
  visitorId?: string;
}

export interface AdpChatResult {
  reply: string;
  conversationId: string;
  /** 超时/中断导致回答被截断时为 true */
  truncated: boolean;
}

/** 只取需要的 reader 能力，避免 Node / DOM 两种 ReadableStream 类型打架 */
interface ChunkReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
}

/** 从一帧 SSE 里取出 data: 行并解析为 JSON（失败返回 null） */
function parseFrameData(frame: string): Record<string, any> | null {
  const dataLine = frame
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.startsWith('data:'));
  if (!dataLine) return null;
  const raw = dataLine.slice('data:'.length).trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, any>;
  } catch {
    return null;
  }
}

/**
 * 与 ADP 智能体对话。
 * @param onDelta 文本增量回调（用于服务端 SSE 透传到前端逐字渲染）
 */
export async function chatWithAdpAgent(
  options: AdpChatOptions,
  onDelta?: (delta: string) => void
): Promise<AdpChatResult> {
  if (!config.adp.appKey) {
    throw new ApiError(503, 'adp_not_configured', '旅游大师未配置（服务端缺少 ADP_APP_KEY）');
  }

  const conversationId = options.conversationId?.trim() || randomUUID();
  const payload = {
    ConversationId: conversationId,
    AppKey: config.adp.appKey,
    Contents: [{ Type: 'text', Text: options.message }],
    Incremental: true,
    EnableMultiIntent: true,
    VisitorId: options.visitorId?.trim() || 'anonymous',
    Stream: 'enable',
  };

  const controller = new AbortController();
  let lastChunkAt = Date.now();
  const idleTimer = setInterval(() => {
    if (Date.now() - lastChunkAt > config.adp.idleTimeoutMs) controller.abort();
  }, 5_000);
  const totalTimer = setTimeout(() => controller.abort(), config.adp.timeoutMs);

  let reply = '';
  let completed = false;
  let aborted = false;

  try {
    const res = await fetch(config.adp.chatUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok || !res.body) {
      const detail = await res.text().catch(() => '');
      throw new ApiError(502, 'adp_bad_response', `旅游大师服务返回 ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`);
    }

    const reader = (res.body as unknown as { getReader(): ChunkReader }).getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (!completed) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        lastChunkAt = Date.now();
        buffer += decoder.decode(value, { stream: true });
      }
      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        const data = parseFrameData(frame);
        if (!data) continue;
        const type = String(data.Type ?? '');

        if (type === 'text.delta') {
          const delta = typeof data.Text === 'string' ? data.Text : '';
          if (delta) {
            reply += delta;
            onDelta?.(delta);
          }
          continue;
        }
        // 上游显式报错
        const errorPayload = (data.Error ?? data.Response?.Error) as { Message?: string; Code?: string } | undefined;
        if (errorPayload || type === 'error') {
          throw new ApiError(502, 'adp_agent_error', errorPayload?.Message || '旅游大师返回错误');
        }
        // 结束事件：不同版本事件名不统一，统一按后缀判断
        if (type === 'response.completed' || type === 'message.completed' || type === 'response.done') {
          completed = true;
        }
      }
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const isAbort = error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
    if (!isAbort) {
      throw new ApiError(502, 'adp_unavailable', `旅游大师服务不可用: ${(error as Error).message}`);
    }
    aborted = true;
    // 超时且一点内容都没有：明确失败；有内容则走下面的截断返回
    if (!reply) {
      throw new ApiError(504, 'adp_timeout', '旅游大师响应超时，请稍后再试');
    }
  } finally {
    clearInterval(idleTimer);
    clearTimeout(totalTimer);
  }

  return { reply: reply.trim(), conversationId, truncated: aborted };
}

import type { Response } from 'express';
import { LlmError } from '../llm.js';

/** 统一错误响应结构（前端 agentApi.ts 按此解析） */
export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
  }
}

export function sendError(res: Response, error: unknown): void {
  if (error instanceof LlmError) {
    res.status(error.code === 'llm_timeout' ? 504 : 502).json({ error: { code:error.code, message:error.message } });
    return;
  }
  if (error instanceof ApiError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  const message = error instanceof Error ? error.message : String(error);
  console.error('[agent-server] 未预期错误:', message);
  res.status(500).json({ error: { code: 'internal_error', message: '服务内部错误' } });
}

/** 从 LLM 文本输出中提取第一个 JSON 对象（容忍 ```json 围栏与前后噪声） */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new ApiError(502, 'llm_bad_response', '模型未返回有效 JSON');
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

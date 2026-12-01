import {
  createModels,
  createProvider,
  envApiKeyAuth,
  type Context,
  type Model,
  type Models,
} from '@earendil-works/pi-ai';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import { config } from './config.js';
import { combineSignals, isAbortError } from './utils/abort.js';
import { localizedModelContext } from './utils/requestLocale.js';

/**
 * LKEAP provider（OpenAI 兼容协议）。
 * 说明：LKEAP 网关对部分 OpenAI 高级字段支持未知，统一关掉非必要能力（store/developer role/
 * reasoning_effort/stream usage），以最大兼容性直连 chat/completions。
 */
function buildLkeapModel(id: string, reasoning: boolean): Model<'openai-completions'> {
  return {
    id,
    name: `LKEAP ${id}`,
    api: 'openai-completions',
    provider: 'lkeap',
    baseUrl: config.llm.baseUrl,
    // 主调度保留推理预算；子任务使用较小输出预算。
    reasoning,
    input: ['text', 'image'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128_000,
    // 推理模型的思考链与正式答案共享 max_tokens：给足额度，避免 thinking 吃光后 content 为空
    maxTokens: reasoning ? 16_384 : 8_192,
    compat: {
      supportsStore: false,
      supportsDeveloperRole: false,
      supportsReasoningEffort: false,
      supportsUsageInStreaming: false,
      supportsStrictMode: false,
      maxTokensField: 'max_tokens',
      // DeepSeek 风格：请求 thinking 参数、响应 reasoning_content
      thinkingFormat: 'deepseek',
    },
  };
}

function buildModels(): Models {
  const modelDefs: Model<'openai-completions'>[] = [buildLkeapModel(config.llm.model, true)];
  // 快模型（非推理型）与主模型不同时才单独注册
  if (config.llm.fastModel && config.llm.fastModel !== config.llm.model) {
    modelDefs.push(buildLkeapModel(config.llm.fastModel, false));
  }
  if (config.llm.subagentModel && !modelDefs.some(model => model.id === config.llm.subagentModel)) {
    modelDefs.push(buildLkeapModel(config.llm.subagentModel, false));
  }
  const provider = createProvider({
    id: 'lkeap',
    name: 'LKEAP',
    baseUrl: config.llm.baseUrl,
    auth: { apiKey: envApiKeyAuth('LKEAP API key', ['LKEAP_API_KEY']) },
    models: modelDefs,
    api: openAICompletionsApi(),
  });
  const models = createModels();
  models.setProvider(provider);
  return models;
}

let modelsInstance: Models | null = null;

function getModels(): Models {
  if (!modelsInstance) {
    modelsInstance = buildModels();
  }
  return modelsInstance;
}

export function getLkeapModel(): Model<'openai-completions'> {
  const model = getModels().getModel('lkeap', config.llm.model);
  if (!model) {
    throw new Error(`LKEAP 模型未注册: ${config.llm.model}`);
  }
  return model as Model<'openai-completions'>;
}

export interface CompleteResult {
  /** 文本内容（拼接所有 text 块） */
  text: string;
  /** 原始 assistant 消息（含 toolCall 块，供 Agent 循环使用） */
  raw: Awaited<ReturnType<Models['complete']>>;
}

/**
 * 统一 LLM 调用出口（超时 / 重试 / 结构化错误）。
 * 所有业务代码（Agent、攻略解析、助手）必须经由本函数调用 LLM，
 * 禁止在路由层散落裸调用。
 */
/** 是否配置了独立的快模型（非推理型） */
export function isFastModelConfigured(): boolean {
  return Boolean(config.llm.fastModel) && config.llm.fastModel !== config.llm.model;
}

function getFastModel(): Model<'openai-completions'> {
  const model = getModels().getModel('lkeap', config.llm.fastModel);
  if (!model) {
    throw new Error(`LKEAP 快模型未注册: ${config.llm.fastModel}`);
  }
  return model as Model<'openai-completions'>;
}

export async function complete(
  context: Context,
  options?: { timeoutMs?: number; signal?: AbortSignal }
): Promise<CompleteResult> {
  return completeWith(
    getLkeapModel(),
    context,
    options?.timeoutMs ?? config.llm.timeoutMs,
    options?.signal
  );
}

/**
 * 轻量任务专用（攻略解析等）：走非推理快模型，秒级返回。
 * 未配置快模型时自动退回主模型（行为与 complete 一致）。
 */
export async function completeFast(
  context: Context,
  options?: { timeoutMs?: number; signal?: AbortSignal }
): Promise<CompleteResult> {
  if (!isFastModelConfigured()) return complete(context, options);
  return completeWith(getFastModel(), context, options?.timeoutMs ?? config.llm.fastTimeoutMs, options?.signal);
}

/** A specialist cannot change provider, credentials, tools or account permissions. */
export async function completeSubagent(
  context: Context,
  options?: { timeoutMs?: number; signal?: AbortSignal }
): Promise<CompleteResult> {
  const model = getModels().getModel('lkeap', config.llm.subagentModel);
  if (!model) throw new LlmError('llm_unavailable', '子 Agent 模型尚未配置');
  return completeWith(model as Model<'openai-completions'>, context, options?.timeoutMs ?? config.llm.fastTimeoutMs, options?.signal);
}

/** Safe diagnostics: model IDs only; never return credentials or environment snapshots. */
export function agentModelRouting() {
  return { provider: 'lkeap', main: config.llm.model, subagent: config.llm.subagentModel, fast: config.llm.fastModel, sharedProvider: true };
}

async function completeWith(
  model: Model<'openai-completions'>,
  context: Context,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<CompleteResult> {
  let lastError: unknown = null;
  // The timeout covers the whole operation, including retries.
  const requestSignal = combineSignals(AbortSignal.timeout(timeoutMs), signal)!;

  for (let attempt = 0; attempt <= config.llm.maxRetries; attempt++) {
    try {
      throwIfRequestAborted(requestSignal);
      const result = await getModels().complete(model, localizedModelContext(context), {
        signal: requestSignal,
        // Model metadata alone does not set the low-level Pi request budget.
        maxTokens: model.maxTokens,
      });
      validateCompletion(result, requestSignal);
      const text = result.content
        .filter((block): block is Extract<typeof block, { type: 'text' }> => block.type === 'text')
        .map((block) => block.text)
        .join('');
      return { text, raw: result };
    } catch (error) {
      throwIfRequestAborted(requestSignal);
      lastError = error;
      // Cancellation, deadlines and truncation must retain their classifications.
      if (isAbortError(error) || (error instanceof LlmError && error.code !== 'llm_unavailable')) throw error;
    }
  }

  if (lastError instanceof LlmError) throw lastError;
  throw new LlmError('llm_unavailable', '模型服务暂不可用');
}

/** 结构化 API 错误（供路由层转换为统一错误响应） */
export class LlmError extends Error {
  constructor(
    public code: 'llm_timeout' | 'llm_unavailable' | 'llm_bad_response',
    message: string
  ) {
    super(message);
  }
}

function throwIfRequestAborted(signal: AbortSignal): void {
  if (!signal.aborted) return;
  if (signal.reason instanceof Error && signal.reason.name === 'TimeoutError') {
    throw new LlmError('llm_timeout', '模型请求超时，请稍后重试');
  }
  throw Object.assign(new Error('模型请求已取消'), { name: 'AbortError' });
}

function validateCompletion(result: CompleteResult['raw'], signal: AbortSignal): void {
  throwIfRequestAborted(signal);
  if (result.stopReason === 'aborted') {
    throw Object.assign(new Error('模型请求已中断'), { name: 'AbortError' });
  }
  if (result.stopReason === 'error') {
    throw new LlmError('llm_unavailable', '模型服务未完成请求');
  }
  if (result.stopReason === 'length') {
    throw new LlmError('llm_bad_response', '模型输出达到长度限制，回复不完整');
  }
}

/**
 * 流式 LLM 调用：yield 事件（thinking_delta / text_delta / done）。
 * 用于大纲生成等长耗时场景，前端实时展示推理过程。
 * options.fast=true 时走非推理快模型：地区推荐这类「轻量结构化抽取 + 流式」任务
 * 用主推理模型会白等几十秒思考链，且思考易吃满 max_tokens 导致正文为空。
 */
export type LlmStreamEvent =
  | { type: 'thinking_delta'; delta: string }
  | { type: 'text_delta'; delta: string }
  | { type: 'done'; text: string };

export async function* streamComplete(
  context: Context,
  options?: { timeoutMs?: number; signal?: AbortSignal; fast?: boolean }
): AsyncGenerator<LlmStreamEvent> {
  const useFast = Boolean(options?.fast) && isFastModelConfigured();
  const timeoutMs =
    options?.timeoutMs ?? (useFast ? config.llm.fastTimeoutMs : config.llm.timeoutMs);
  const model = useFast ? getFastModel() : getLkeapModel();
  const consumer = new AbortController();
  const requestSignal = combineSignals(AbortSignal.timeout(timeoutMs), options?.signal, consumer.signal)!;
  throwIfRequestAborted(requestSignal);

  try {
    const stream = getModels().stream(model, localizedModelContext(context), {
      signal: requestSignal,
      maxTokens: model.maxTokens,
    });
    let fullText = '';
    for await (const event of stream) {
      throwIfRequestAborted(requestSignal);
      if (event.type === 'error') {
        // Pi reports failure as an event; iteration itself does not reject.
        validateCompletion(event.error, requestSignal);
      } else if (event.type === 'done') {
        validateCompletion(event.message, requestSignal);
        yield { type: 'done', text: fullText };
        return;
      } else if (event.type === 'thinking_delta') {
        yield { type: 'thinking_delta', delta: event.delta };
      } else if (event.type === 'text_delta') {
        fullText += event.delta;
        yield { type: 'text_delta', delta: event.delta };
      }
    }
    throwIfRequestAborted(requestSignal);
    throw new LlmError('llm_unavailable', '模型响应意外中断');
  } finally {
    // Closing the consumer must also stop the in-flight provider request.
    consumer.abort();
  }
}

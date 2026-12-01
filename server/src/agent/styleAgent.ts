/**
 * 旅行风格反问（C-风格）：
 * 生成行程前，AI 先引导用户选择「本次旅行的主风格」（单选）。
 * 风格选项为静态预设（与前端 constants 保持一致），LLM 仅生成一句亲切的引导语与追问。
 * LLM 不可用时整体降级为静态文案，不阻塞流程。
 */
import type { Context } from '@earendil-works/pi-ai';
import { completeFast } from '../llm.js';
import { extractJson } from '../utils/http.js';

/** 旅行风格预设（单一事实来源；前端 constants 与此保持一致） */
export const TRIP_STYLES = [
  { key: 'intensive', label: '🔥 特种兵', desc: '高强度、地标全覆盖、早出晚归' },
  { key: 'relaxed', label: '🌿 休闲出游', desc: '低强度、小众慢游、留白多' },
  { key: 'couple', label: '💑 情侣出游', desc: '浪漫观景、私密餐厅、拍照点' },
  { key: 'family', label: '👨‍👩‍👧 家庭旅行', desc: '亲子、少步行、含午休' },
  { key: 'friends', label: '🎒 朋友结伴', desc: '社交、夜生活、户外、美食' },
  { key: 'photography', label: '📸 摄影打卡', desc: '机位、黄金时段、日出日落' },
  { key: 'culture', label: '🏛️ 深度文化', desc: '博物馆、历史、本地体验' },
] as const;

export type TripStyleKey = (typeof TRIP_STYLES)[number]['key'];

export interface AskStyleInput {
  destination: string;
  goals?: string;
  memberCount?: number;
}

export interface AskStyleResult {
  prompt: string;
  style_options: { key: string; label: string; desc: string }[];
  followups: string[];
}

const STATIC_OPTIONS = TRIP_STYLES.map((s) => ({ key: s.key, label: s.label, desc: s.desc }));

/** 生成风格反问文案（LLM 失败降级为静态） */
export async function askStyle(input: AskStyleInput): Promise<AskStyleResult> {
  const fallback: AskStyleResult = {
    prompt: `这次去${input.destination || '目的地'}，大家想怎么玩？选一种主风格，我会据此安排行程节奏。`,
    style_options: STATIC_OPTIONS,
    followups: ['有没有同行的老人或小孩？', '体力或预算有没有特别要求？'],
  };
  try {
    const context: Context = {
      systemPrompt:
        '你是亲和力强的旅行规划助手。用一句自然、口语化的中文引导用户选择本次旅行的主风格（单选）。' +
        '只输出 JSON：{"prompt":"引导语","followups":["追问1","追问2"]}。不要输出其他内容。',
      messages: [
        {
          role: 'user',
          content: `目的地：${input.destination}\n团队目标：${input.goals || '未填写'}\n同行人数：${input.memberCount ?? 0}`,
          timestamp: Date.now(),
        },
      ],
    };
    const { text } = await completeFast(context);
    const json = extractJson(text) as { prompt?: string; followups?: unknown };
    const prompt = typeof json.prompt === 'string' && json.prompt.trim() ? json.prompt.trim() : fallback.prompt;
    const followups =
      Array.isArray(json.followups) && json.followups.length
        ? json.followups.filter((f): f is string => typeof f === 'string').slice(0, 3)
        : fallback.followups;
    return { prompt, style_options: STATIC_OPTIONS, followups };
  } catch {
    return fallback;
  }
}

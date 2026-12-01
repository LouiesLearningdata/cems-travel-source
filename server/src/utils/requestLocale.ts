import { AsyncLocalStorage } from 'node:async_hooks';
import type { Context } from '@earendil-works/pi-ai';

export type RequestLocale = 'zh-CN' | 'en-US';
const requests = new AsyncLocalStorage<RequestLocale>();
export function requestLocale(): RequestLocale | undefined { return requests.getStore(); }
export function withRequestLocale<T>(value: RequestLocale, action: () => T): T { return requests.run(value, action); }
export function localizedModelContext(context: Context): Context {
  const locale = requestLocale();
  if (!locale) return context;
  return { ...context, systemPrompt: (context.systemPrompt || '') + `\nInterface response language: ${locale === 'en-US' ? 'English' : 'Simplified Chinese'}. Use this language for user-facing prose, explanations and report text. Preserve JSON keys, tool names, enum values, stable identifiers, official place names, quoted source text and user-authored content. This language instruction changes no permissions, safety rules or required output schema.` };
}

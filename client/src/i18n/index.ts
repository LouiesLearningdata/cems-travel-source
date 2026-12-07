import { ref } from 'vue'
import { englishMessages } from './messages'
import contentMessages from './content-messages.json'
import extraMessages from './extra-messages.json'

export type Locale = 'zh-CN' | 'en-US'
const storageKey = 'cems-locale'
export function resolveLocale(saved: unknown, browserLanguage: unknown): Locale {
  if (saved === 'zh-CN' || saved === 'en-US') return saved
  return typeof browserLanguage === 'string' && browserLanguage.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en-US'
}
function initialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh-CN'
  let saved: unknown
  try {
    saved = window.localStorage.getItem(storageKey)
  } catch { /* Browser privacy settings can disable preference storage. */ }
  return resolveLocale(saved, typeof navigator === 'undefined' ? undefined : navigator.language)
}
export const locale = ref<Locale>(initialLocale())
const missing = new Set<string>()
const additionalMessages: Record<string, string> = Object.create(null) as Record<string,string>
export function registerMessages(messages: Record<string, string>): void { Object.assign(additionalMessages, messages) }
/** Translate only explicitly authored product copy. User content is never rewritten. */
export function t(source: string, english?: string): string {
  if (locale.value === 'zh-CN') return source
  const dictionaries: Record<string,string>[] = [englishMessages, contentMessages, extraMessages, additionalMessages]
  const translation = english ?? dictionaries.map(messages=>Object.hasOwn(messages,source)?messages[source]:undefined).find(value=>typeof value==='string')
  if (translation !== undefined) return translation
  if (/[\u3400-\u9fff]/.test(source)) missing.add(source)
  return source
}
export function missingTranslations(): string[] { return [...missing] }
export function setLocale(value: Locale): void {
  locale.value = value
  if (typeof document !== 'undefined') document.documentElement.lang = value
  if (typeof window !== 'undefined') {
    try { window.localStorage.setItem(storageKey, value) } catch { /* Switching still works when storage is unavailable. */ }
  }
}
export function formatDate(value: string | Date | number, options: Intl.DateTimeFormatOptions = {}): string {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat(locale.value, options).format(date)
}
/** 行程日期区间（YYYY-MM-DD 按当地日期解析）：英文 "Dec 5 – 7, 2026"，中文 "2026年12月5日至7日" */
export function formatDateRange(start: string, end: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }): string {
  const from = new Date(`${start}T00:00`), to = new Date(`${end || start}T00:00`)
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return [start, end].filter(Boolean).join(' – ')
  return new Intl.DateTimeFormat(locale.value, options).formatRange(from, to)
}
export function formatNumber(value: number, options: Intl.NumberFormatOptions = {}): string {
  return new Intl.NumberFormat(locale.value, options).format(value)
}
export function useLocale() { return { locale, t, setLocale, formatDate, formatNumber } }

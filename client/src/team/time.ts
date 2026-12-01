import { locale } from '@/i18n'

export function browserTimeZone(): string { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Rome' }
/** datetime-local inputs are explicitly labelled as device-local times. */
export function localInput(instant: string): string {
  if (!instant) return ''
  const date = new Date(instant)
  if (!Number.isFinite(date.getTime())) return ''
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}T${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}`
}
export function instant(input: string): string {
  if (!input || !Number.isFinite(new Date(input).getTime())) throw new Error('Invalid date or time')
  return new Date(input).toISOString()
}
export function displayTime(value: string, timeZone = browserTimeZone()): string {
  if (!value || !Number.isFinite(Date.parse(value))) return '—'
  try { return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(value)) }
  catch { return value }
}
export function lines(value: string): string[] { return value.split(/[,，\n]/u).map(item => item.trim()).filter(Boolean) }

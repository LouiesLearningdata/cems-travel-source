import type { Outline } from './agentApi'
import { selectedBookingBrief, type BookingResearch } from './bookingResearch'

export interface TravelConsultation {
  messages: { role: 'user' | 'assistant'; content: string }[]
  summary: string
  summaryFor: string
}

export interface GuestPlan {
  bookingResearch?: BookingResearch
  consultation?: TravelConsultation
  confirmedBrief?: string
  version: 1
  id: string
  destinations: string[]
  startDate: string
  endDate: string
  pace: string
  goals: string
  notes: Record<string, string>
  outline: Outline | null
  jobId: string | null
  jobConfig?: string
  outlineConfig?: string
  updatedAt: string
}
const PREFIX = 'wondertravel:guest-plan:v1:'
export function normalizeDestinations(values: string[]): string[] {
  return [...new Set(values.map(v => v.trim()).filter(Boolean))].slice(0, 12)
}
export function planDates(start: string, end: string): string[] {
  const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s
  if (!valid(start) || !valid(end)) return []
  const count = (Date.parse(end) - Date.parse(start)) / 86400000 + 1
  if (count < 1 || count > 60) return []
  return Array.from({ length: count }, (_, i) => new Date(Date.parse(start) + i * 86400000).toISOString().slice(0, 10))
}
export function saveGuestPlan(plan: GuestPlan): void {
  localStorage.setItem(PREFIX + plan.id, JSON.stringify({ ...plan, startDate: plan.startDate || '', endDate: plan.endDate || '', updatedAt: new Date().toISOString() }))
}
export function loadGuestPlan(id: string): GuestPlan | null {
  try {
    const p = JSON.parse(localStorage.getItem(PREFIX + id) || 'null')
    if (!p || p.version !== 1 || p.id !== id || !Array.isArray(p.destinations) || !p.destinations.every((x: unknown) => typeof x === 'string') || typeof p.startDate !== 'string' || typeof p.endDate !== 'string' || typeof p.goals !== 'string' || typeof p.pace !== 'string' || !p.notes || typeof p.notes !== 'object') return null
    if (p.consultation && (!Array.isArray(p.consultation.messages) || !p.consultation.messages.every((m: {role?: string; content?: unknown} | null) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string') || typeof p.consultation.summary !== 'string' || typeof p.consultation.summaryFor !== 'string')) delete p.consultation
    return p
  } catch { return null }
}
export function removeGuestPlan(id: string): void { localStorage.removeItem(PREFIX + id) }
export function preferenceConfig(plan: GuestPlan): string { return JSON.stringify({目的地:plan.destinations,出发日期:plan.startDate || '待确认',返回日期:plan.endDate || '待确认',节奏:plan.pace,补充偏好:plan.goals,已收藏的机票酒店参考:selectedBookingBrief(plan.bookingResearch)}) }
export function planConfig(plan: GuestPlan): string { return JSON.stringify([plan.destinations, plan.startDate, plan.endDate, plan.pace, plan.goals, plan.confirmedBrief || '', selectedBookingBrief(plan.bookingResearch)]) }
export function listGuestPlans(): GuestPlan[] {
  try {
    return Object.keys(localStorage).filter(k => k.startsWith(PREFIX)).map(k => loadGuestPlan(k.slice(PREFIX.length))).filter((p): p is GuestPlan => !!p).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))
  } catch { return [] }
}
export function createGuestPlan(destinations: string[]): GuestPlan {
  const plan: GuestPlan = { version: 1, id: crypto.randomUUID(), destinations: normalizeDestinations(destinations), startDate: '', endDate: '', pace: '舒适', goals: '', notes: {}, outline: null, jobId: null, updatedAt: '' }
  if (!plan.destinations.length) throw new Error('请选择至少一个国家或地区')
  saveGuestPlan(plan)
  return plan
}

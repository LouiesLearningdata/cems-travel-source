import { Router, type NextFunction, type Request, type Response } from 'express'
import { z } from 'zod'
import { parseOnboarding } from '../../shared/onboarding.js'
import type { SemesterRecord } from '../../shared/semester.js'
import { identity, pg, TravelError } from '../travel/gateway.js'
import { interpretOnboarding, publicPlaces, recommendOnboarding } from './agent.js'
import { planTeachingCase } from './caseAgent.js'
import { getExchangeIdeas, ideasRequest, semesterIdeaRecord } from './exchange-ideas/index.js'
import type { UserRpc } from './exchange-ideas/availability.js'
import { lookupExchangeLocation } from './exchange-ideas/places.js'
import { onboardingStore } from './store.js'

/** First-run onboarding for signed-in users (live site and local preview). */
export const onboardingRouter = Router()

const userRpc = (token: string): UserRpc => <T>(name: string, args: Record<string, unknown> = {}) =>
  pg<T>('/rpc/' + name, token, { method: 'POST', body: JSON.stringify(args) })
async function session(req: Request) {
  const { token, user } = await identity(req)
  limit(user.uid)
  const rpc = userRpc(token)
  return { user, rpc, store: onboardingStore(rpc) }
}
// Onboarding calls the model on free text and searches places; keep one account from flooding it.
const counts = new Map<string, { start: number; count: number }>()
function limit(uid: string) {
  const now = Date.now(), current = counts.get(uid)
  if (!current || now - current.start > 60000) { counts.set(uid, { start: now, count: 1 }); return }
  if (++current.count > 60) throw new TravelError(429, '请求较频繁，请稍后再试')
  if (counts.size > 2000) for (const [key, v] of counts) if (now - v.start > 60000) counts.delete(key)
}
const run = (fn: (req: Request, res: Response, signal: AbortSignal) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => {
  const controller = new AbortController(), close = () => controller.abort()
  res.once('close', close)
  fn(req, res, controller.signal).then(value => { if (!res.headersSent && !res.destroyed) res.json(value) }, next).finally(() => res.off('close', close))
}
const month = z.string().regex(/^(?:\d{4}-(?:0[1-9]|1[0-2]))?$/)

onboardingRouter.get('/', run(async req => (await session(req)).store.load()))
onboardingRouter.post('/save', run(async req => {
  const b = z.object({ profile: z.unknown(), step: z.number().int().min(0).max(4), version: z.number().int().min(0), confirm: z.boolean() }).strict().parse(req.body)
  return (await session(req)).store.save(b.profile, b.step, b.version, b.confirm)
}))
onboardingRouter.post('/profile-semester', run(async req => {
  const b = z.object({
    id: z.string().uuid(), version: z.number().int().nonnegative(), calendarVersion: z.number().int().nonnegative(),
    submit: z.boolean(), data: z.unknown(), onboardingVersion: z.number().int().nonnegative(), homeSchool: z.string().trim().max(160).optional(),
    months: z.object({ start: month, end: month }).strict().optional(),
  }).strict().parse(req.body)
  return (await session(req)).store.saveProfileSemester({ ...b, data: b.data })
}))
onboardingRouter.get('/community', run(async req => (await session(req)).store.community()))
onboardingRouter.post('/community', run(async req => {
  const b = z.object({ action: z.enum(['join', 'create']), version: z.number().int().min(0) }).strict().parse(req.body)
  return (await session(req)).store.decideCommunity(b.action, b.version)
}))
onboardingRouter.post('/finish', run(async req => {
  const b = z.object({ version: z.number().int().min(1) }).strict().parse(req.body)
  return (await session(req)).store.finish(b.version)
}))
onboardingRouter.post('/interpret', run(async (req, _res, signal) => {
  const b = z.object({ text: z.string().trim().min(1).max(4000), step: z.number().int().min(0).max(4), profile: z.unknown(),
    choices: z.array(z.object({ id: z.string().max(80), label: z.string().max(160) }).strict()).max(12) }).strict().parse(req.body)
  await session(req)
  return interpretOnboarding(b.text, b.step, parseOnboarding(b.profile), b.choices, signal)
}))
onboardingRouter.post('/recommend', run(async (req, _res, signal) => {
  await session(req)
  const profile = parseOnboarding(req.body?.profile)
  return { items: await recommendOnboarding(profile, signal, req.body?.locale === 'en-US' ? 'en-US' : 'zh-CN') }
}))
onboardingRouter.post('/exchange-ideas', run(async (req, res, signal) => {
  const request = ideasRequest.parse(req.body)
  const { user, rpc, store } = await session(req)
  const record = await store.load()
  const semester = request.semesterId ? await rpc<SemesterRecord | null>('cems_semester_context', { p_id: request.semesterId }) : null
  if (request.semesterId && semester?.ownerId !== user.uid) { res.status(404).json({ message: '没有找到这份学期资料' }); return }
  return getExchangeIdeas(rpc, semester ? semesterIdeaRecord(semester, record) : record, request, signal, new Date(), semester)
}))
onboardingRouter.post('/exchange-location', run(async req => {
  const { city, country } = z.object({ city: z.string().trim().min(1).max(120), country: z.string().regex(/^[A-Z]{2}$/) }).strict().parse(req.body)
  await session(req)
  return lookupExchangeLocation(city, country, AbortSignal.timeout(12000))
}))
onboardingRouter.post('/case-plan', run(async (req, _res, signal) => { await session(req); return planTeachingCase(req.body, signal) }))
onboardingRouter.post('/place', run(async req => {
  const b = z.object({ query: z.string().trim().min(1).max(200) }).strict().parse(req.body)
  await session(req)
  return { items: await publicPlaces(b.query) }
}))

onboardingRouter.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) return
  if (error instanceof z.ZodError) { res.status(400).json({ message: '请求信息不完整或格式不正确' }); return }
  const message = error instanceof Error ? error.message : ''
  if (/VERSION_CONFLICT/.test(message)) { res.status(409).json({ message: '资料已在别处更新，请刷新后再试' }); return }
  if (error instanceof TravelError) { res.status(error.status).json({ message: error.message }); return }
  // Validation messages from the shared profile checks are written for the user.
  res.status(400).json({ message: message || '暂时无法保存，请稍后重试' })
})

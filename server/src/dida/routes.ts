import { timingSafeEqual } from 'node:crypto'
import { Router, type NextFunction, type Request, type Response } from 'express'
import { parseDidaSearch } from '../../shared/didaSearch.js'
import { config } from '../config.js'
import { identity, pg, TravelError } from '../travel/gateway.js'
import { combineSignals } from '../utils/abort.js'
import {
  DidaAuthorizationRequired, DidaSearchBusy, didaDatabaseStore, didaFileStore, didaResources, finishDidaAuthorization,
  startDidaAuthorization, type DidaKind, type DidaStore,
} from './oauth.js'
import { DidaSearchInputError, searchDida } from './search.js'

/**
 * Dida flight and hotel search for signed-in users (search only; booking, payment and cancellation
 * tools are never called). The agents call this through the browser's `search_dida` tool.
 */
export const didaRouter = Router()

const clientReady = () => Boolean(config.dida.clientId && config.dida.clientSecret && config.dida.redirectUri)
/** Whether this server can search Dida: the live site needs the sealing secret; local dev uses files. */
export function didaConfigured(): boolean {
  return clientReady() && (config.dida.store === 'file' ? config.localTest.enabled : Boolean(config.dida.secret))
}
function storeFor(token: string): DidaStore {
  if (config.dida.store === 'file') return didaFileStore()
  return didaDatabaseStore((name, args) => pg('/rpc/' + name, token, { method: 'POST', body: JSON.stringify(args) }), config.dida.secret)
}
/** The OAuth callback carries no user login: it saves with the publishable key, and the database function checks the secret. */
function callbackStore(): DidaStore {
  if (config.dida.store === 'file') return didaFileStore()
  const key = config.dida.publicKey
  return didaDatabaseStore((name, args) => pg('/rpc/' + name, key, { method: 'POST', body: JSON.stringify(args), headers: { apikey: key } }), config.dida.secret)
}
function isAdmin(req: Request): boolean {
  const given = Buffer.from(String(req.headers['x-dida-admin-key'] || '')), expected = Buffer.from(config.dida.secret)
  return expected.length > 0 && given.length === expected.length && timingSafeEqual(given, expected)
}

const counts = new Map<string, { start: number; count: number }>()
function limit(uid: string) {
  const now = Date.now(), current = counts.get(uid)
  if (!current || now - current.start > 60000) { counts.set(uid, { start: now, count: 1 }); return }
  if (++current.count > 10) throw new TravelError(429, '查询较频繁，请稍后再试')
  if (counts.size > 2000) for (const [key, v] of counts) if (now - v.start > 60000) counts.delete(key)
}

didaRouter.get('/status', (_req, res) => { res.json({ available: didaConfigured() }) })

didaRouter.post('/search', (req: Request, res: Response, next: NextFunction) => {
  const controller = new AbortController(), abort = () => controller.abort()
  res.once('close', abort)
  void (async () => {
    if (!didaConfigured()) throw new TravelError(503, 'Dida 查询暂未开通')
    const { token, user } = await identity(req)
    limit(user.uid)
    let query
    try { query = parseDidaSearch(req.body) } catch (error) { throw new TravelError(400, (error as Error).message) }
    try {
      const result = await searchDida(query, storeFor(token), combineSignals(controller.signal, AbortSignal.timeout(45000))!)
      if (!res.destroyed) res.json(result)
    } catch (error) {
      if (error instanceof DidaAuthorizationRequired) throw new TravelError(503, 'Dida ' + query.kind + ' 查询需要管理员重新授权')
      if (error instanceof DidaSearchInputError) throw new TravelError(400, error.message)
      if (error instanceof DidaSearchBusy) throw new TravelError(429, 'Dida 查询人数较多，请稍后再试')
      if (error instanceof TravelError) throw error
      throw new TravelError(502, 'Dida 测试环境暂未返回有效搜索结果，请稍后重试')
    }
  })().catch(next).finally(() => res.off('close', abort))
})

/**
 * Administrator only (X-Dida-Admin-Key = DIDA_TOKEN_SECRET): returns the Dida authorization page for the site-wide
 * flight or hotel session. Approving it there sends the browser to GET /oauth/callback below.
 */
didaRouter.post('/oauth/start', (req: Request, res: Response, next: NextFunction) => {
  void (async () => {
    if (!isAdmin(req)) throw new TravelError(403, '需要管理员密钥')
    if (!clientReady() || !config.dida.secret || (config.dida.store === 'database' && !config.dida.publicKey)) throw new TravelError(503, 'Dida 授权暂未配置')
    const kind = req.body?.kind as DidaKind
    if (!Object.hasOwn(didaResources, kind)) throw new TravelError(400, 'kind 只能是 flight 或 hotel')
    const url = await startDidaAuthorization(kind, callbackStore(), config.dida.secret)
    res.setHeader('Cache-Control', 'no-store')
    res.json({ url: url.href })
  })().catch(next)
})

/** Dida's registered redirect URI. Shows a short plain-text result; tokens are never shown or logged. */
didaRouter.get('/oauth/callback', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.type('text/plain; charset=utf-8')
  const code = typeof req.query.code === 'string' ? req.query.code : ''
  const state = typeof req.query.state === 'string' ? req.query.state : ''
  if (req.query.error || !code || !state || code.length > 2000 || state.length > 4000) {
    res.status(400).send('Dida 没有完成授权，请重新发起。')
    return
  }
  void finishDidaAuthorization(state, code, callbackStore(), config.dida.secret).then(
    kind => { res.send('Dida ' + (kind === 'flight' ? '航班' : '酒店') + '授权完成，网站已可以查询。可以关闭此页面。') },
    error => { res.status(error instanceof DidaAuthorizationRequired ? 400 : 502).send('Dida 授权未完成或已过期，请重新发起。') },
  )
})

didaRouter.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent || res.destroyed) return
  if (error instanceof TravelError) { res.status(error.status).json({ message: error.message }); return }
  res.status(502).json({ message: 'Dida 查询暂时无法完成' })
})

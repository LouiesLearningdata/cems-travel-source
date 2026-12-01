import cloudbase from '@cloudbase/js-sdk'
import { googleOAuthCallback } from './googleOAuth'

const ENV_ID = import.meta.env.VITE_CLOUDBASE_ENV_ID
const REGION = import.meta.env.VITE_CLOUDBASE_REGION
const ACCESS_KEY = import.meta.env.VITE_CLOUDBASE_ACCESS_KEY

export const app = cloudbase.init({
  env: ENV_ID,
  region: REGION,
  accessKey: ACCESS_KEY,
  // OAuth 回调由登录流程校验 state 后显式 verifyOAuth，避免自动处理重复兑换 code。
  auth: { detectSessionInUrl: !googleOAuthCallback },
})

/**
 * 认证请求超时时间。
 * 登录/注册等认证请求与数据库走同一个网关（*.api.tcloudbasegateway.com），
 * 网关无响应时 fetch 会一直挂到浏览器层超时（30s+），
 * 用户只能对着"Failed to fetch"干等。这里统一限时，快速失败并给出友好提示。
 */
export const AUTH_TIMEOUT_MS = 15000

function timeoutPromise<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('网络请求超时')), ms)
    p.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

// 认证（游客浏览不自动创建匿名会话）
// Proxy 包装：方法返回 Promise 时套上限时，其余属性原样透传
export const auth = new Proxy(app.auth, {
  get(obj, prop) {
    const value = Reflect.get(obj, prop)
    if (typeof value === 'function') {
      return (...args: any[]) => {
        const result = value.apply(obj, args)
        if (result && typeof (result as any).then === 'function') {
          return timeoutPromise(result as Promise<any>, AUTH_TIMEOUT_MS)
        }
        return result
      }
    }
    return value
  },
})

/**
 * 单次数据库请求超时时间。
 * CloudBase 的 rdb(PG) 网关偶发无响应，此时 fetch 不会快速失败而是一直挂起，
 * 浏览器默认要等 30s 左右，页面和登录流程会被整体拖死。
 * 这里主动限时，配合读操作重试，既不会长时间卡住，也不会因为一次抖动丢数据。
 */
export const DB_TIMEOUT_MS = 12000

const rawDb = app.rdb()

type Step = { method: string; args: any[] }

function makeTimeoutError() {
  return Object.assign(new Error('数据库请求超时'), { __dbTimeout: true })
}

function isTimeoutError(e: any) {
  return !!e && e.__dbTimeout === true
}

function withTimeout<T>(source: PromiseLike<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(makeTimeoutError()), ms)
    Promise.resolve(source).then(
      (value) => {
        clearTimeout(timer)
        resolve(value as T)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

/** 按记录的调用链，从原始客户端重新构造一次查询 */
function replay(steps: Step[]): any {
  let current: any = rawDb
  for (const step of steps) current = current[step.method](...step.args)
  return current
}

async function execute(steps: Step[]): Promise<any> {
  // 读操作超时后自动重试一次；写操作绝不重试，避免重复写入
  const isRead = steps.some((s) => s.method === 'select') && !steps.some((s) => ['insert', 'upsert', 'update', 'delete', 'rpc'].includes(s.method))
  const attempts = isRead ? 2 : 1
  let lastError: any
  for (let i = 0; i < attempts; i++) {
    try {
      return await withTimeout(Promise.resolve(replay(steps)), DB_TIMEOUT_MS)
    } catch (e) {
      lastError = e
      // 业务错误（如 RLS 拒绝）立即抛出，不重试
      if (!isTimeoutError(e)) break
    }
  }
  throw lastError
}

/** 记录链式调用的构造器，await 时才真正执行 */
function makeChain(steps: Step[]): any {
  return new Proxy(function () {} as any, {
    apply: () => undefined,
    get(_target, prop) {
      if (typeof prop === 'symbol') return undefined
      if (prop === 'then') {
        return (onFulfilled: any, onRejected: any) => execute(steps).then(onFulfilled, onRejected)
      }
      if (prop === 'catch') return (onRejected: any) => execute(steps).catch(onRejected)
      if (prop === 'finally') return (onFinally: any) => execute(steps).finally(onFinally)
      return (...args: any[]) => makeChain([...steps, { method: prop, args }])
    },
  })
}

// PostgreSQL 关系型数据库客户端（Supabase 风格）
export const db = new Proxy({} as any, {
  get(_target, prop) {
    if (typeof prop === 'symbol') return undefined
    return (...args: any[]) => makeChain([{ method: prop, args }])
  },
})

/**
 * 预热数据库网关。
 * 网关偶发无响应时，建连耗时会很长；提前在登录页发一个最轻量的查询，
 * 把这段耗时藏在用户填写表单的过程里，登录成功后即可复用已建立的连接。
 * 失败也无需处理，正式请求有超时重试兜底。
 */
export function warmupDb(): void {
  void execute([
    { method: 'from', args: ['profiles'] },
    { method: 'select', args: ['uid'] },
    { method: 'limit', args: [1] },
  ]).catch(() => undefined)
}

// 存储（Excel 上传用 pgstore 桶）
export const storage = app.storage

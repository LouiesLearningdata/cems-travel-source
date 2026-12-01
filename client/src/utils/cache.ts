/**
 * localStorage 数据缓存。
 * CloudBase 的 PG 网关偶发无响应（最长会挂满整个超时周期），
 * 把上次成功拉取的数据缓存在本地，登录/刷新后先渲染缓存再静默刷新，
 * 这样即使网关抖动，用户也能立刻看到自己的数据，而不是一片空白。
 */

// v2：日程时间模型从「12 固定时段」换成「分钟区间」，旧缓存结构不兼容，必须整体失效
const PREFIX = 'tt:v2:'
/** 缓存有效期：7 天 */
const TTL = 7 * 24 * 60 * 60 * 1000

type Envelope<T> = { at: number; v: T }

export function readCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Envelope<T>
    if (!parsed || typeof parsed !== 'object' || !('at' in parsed)) return null
    if (Date.now() - parsed.at > TTL) {
      localStorage.removeItem(PREFIX + key)
      return null
    }
    return parsed.v
  } catch {
    return null
  }
}

export function writeCache<T>(key: string, value: T): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), v: value }))
  } catch {
    // 隐私模式或容量超限时忽略
  }
}

/** 清空缓存；传 keyPrefix 只清某一类，不传则清空全部 */
export function clearCache(keyPrefix = ''): void {
  try {
    const target = PREFIX + keyPrefix
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith(target)) keys.push(k)
    }
    keys.forEach((k) => localStorage.removeItem(k))
  } catch {
    // 忽略
  }
}

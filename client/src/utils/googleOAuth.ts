const ATTEMPT_KEY = 'wondertravel:google-login'
const MAX_AGE_MS = 20 * 60 * 1000

export type GoogleLoginAttempt = { state: string; redirect: string; createdAt: number }

/** Only allow known local routes; never restore a URL supplied by the provider. */
export function safeLoginRedirect(value: unknown): string {
  if (typeof value !== 'string' || /[\\\s\u0000-\u001f]/.test(value)) return '/home'
  const path = value.split(/[?#]/)[0]
  return /^\/(?:welcome|home|semester|onboarding(?:\/(?:case|guide))?|connect\/authorize|coordination|encounters|navigate|world-map|schedule|profile|legacy|legacy-drafts|contributions|route-map(?:\/[a-f0-9-]+)?|route-review|shares(?:\/[a-f0-9-]+)?|destinations\/(?:swiss|barcelona|vienna)|travel\/(?:new|plan(?:\/[a-f0-9-]+)?|[a-f0-9-]+(?:\/(?:coordinate|share))?|join\/[a-f0-9-]+)|group\/(?:create|join|\d+)(?:\/trip\/[^/]+)?|trip\/[^/]+(?:\/live)?|plan\/[^/]+)$/.test(path)
    ? value : '/home'
}

// Capture before CloudBase starts, so its automatic callback handling cannot race
// with our explicit state validation and verifyOAuth call.
const query = new URLSearchParams(window.location.search)
export const googleOAuthCallback = query.has('code') || query.has('error') || query.has('error_description')
  ? { code: query.get('code'), state: query.get('state'), error: query.get('error') || query.get('error_description') }
  : null

export function beginGoogleLogin(redirect: string): GoogleLoginAttempt {
  const attempt = { state: `wt-google-${crypto.randomUUID()}`, redirect: safeLoginRedirect(redirect), createdAt: Date.now() }
  // Fail before leaving the site if browser storage is unavailable.
  sessionStorage.setItem(ATTEMPT_KEY, JSON.stringify(attempt))
  return attempt
}

export function readGoogleLogin(): GoogleLoginAttempt | null {
  try {
    const attempt = JSON.parse(sessionStorage.getItem(ATTEMPT_KEY) || 'null')
    if (!attempt || typeof attempt.state !== 'string' || !attempt.state.startsWith('wt-google-')
      || !Number.isFinite(attempt.createdAt) || Date.now() < attempt.createdAt
      || Date.now() - attempt.createdAt > MAX_AGE_MS) return null
    return { ...attempt, redirect: safeLoginRedirect(attempt.redirect) }
  } catch { return null }
}

export function clearGoogleLogin() {
  try {
    const attempt = JSON.parse(sessionStorage.getItem(ATTEMPT_KEY) || 'null')
    if (typeof attempt?.state === 'string' && attempt.state.startsWith('wt-google-')) sessionStorage.removeItem(attempt.state)
    sessionStorage.removeItem(ATTEMPT_KEY)
  } catch { /* Storage may be unavailable in private browsing. */ }
}

export function clearOAuthQuery() {
  const url = new URL(window.location.href)
  for (const key of ['code', 'state', 'provider', 'error', 'error_description', 'error_uri']) url.searchParams.delete(key)
  window.history.replaceState(window.history.state, '', url)
}

export function googleLoginError(error: unknown): string {
  const code = String((error as any)?.code || '')
  const message = String((error as any)?.message || error || '')
  if (/access_denied|cancel/i.test(message)) return '你已取消 Google 授权，可以重新尝试或使用邮箱登录。'
  if (/state|expired|过期|校验/i.test(message)) return '登录请求已过期或校验失败，请在当前窗口重新点击 Google 登录。'
  if (/redirect_uri|redirect.*(invalid|mismatch)|安全域名/i.test(message)) return 'Google 登录回调地址尚未配置正确，请联系网站管理员，或使用邮箱登录。'
  if (/provider|client|scope|invalid_request/i.test(`${code} ${message}`)) return 'Google 登录暂不可用，请联系网站管理员检查登录配置，或使用邮箱登录。'
  if (/timeout|超时|network|fetch/i.test(message)) return '连接 Google 登录服务失败，请检查网络后重试，或使用邮箱登录。'
  return 'Google 登录未完成，请重新尝试或使用邮箱登录。'
}

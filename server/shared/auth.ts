/** This project's registered local Google callback is http://localhost:5173/. */
export function canonicalLocalLogin(href: string, redirect: string): string | null {
  const url = new URL(href)
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.origin === 'http://localhost:5173') return null
  const target = new URL('http://localhost:5173/')
  target.hash = '/auth?redirect=' + encodeURIComponent(redirect)
  return target.href
}

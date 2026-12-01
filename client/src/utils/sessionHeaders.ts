import { auth } from './cloudbase'
import { locale, t } from '@/i18n'
/** getAuthHeader() is a deprecated no-op in SDK v3. Never send a publishable key as user identity. */
export async function sessionHeaders(): Promise<Record<string,string>> {
  const { data, error } = await auth.getSession()
  if (error || !data?.session) throw new Error(t('请先登录', 'Sign in first'))
  const token = await auth.getAccessToken()
  if (typeof token?.accessToken !== 'string' || !token.accessToken) throw new Error(t('登录状态已过期，请重新登录', 'Your session expired. Please sign in again.'))
  return { Authorization:'Bearer ' + token.accessToken, 'Accept-Language': locale.value }
}

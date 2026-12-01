import type { Request } from 'express';
import { config } from '../config.js';
import { isLoopbackHost, permitsTravelIdentity, type TravelIdentity } from '../../shared/localTest.js';

export class TravelError extends Error { constructor(public status: number, message: string) { super(message); } }
const root = () => config.localTest.enabled && config.localTest.previewDataPort>=1024 && config.localTest.previewDataPort<=65535 ? `http://127.0.0.1:${config.localTest.previewDataPort}/rest` : `https://${config.travel.envId}.api.tcloudbasegateway.com/v1/rdb/rest`;
export async function pg<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(root() + path, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=representation', ...init.headers }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) {
    const value = await res.json().catch(() => ({})) as { message?: string };
    throw new TravelError(res.status === 401 || res.status === 403 ? 401 : 502, value.message || `CloudBase 请求失败 (${res.status})`);
  }
  if (res.status === 204) return undefined as T;
  const body = await res.text(); return (body ? JSON.parse(body) : undefined) as T;
}
export interface Identity extends TravelIdentity { reviewer: boolean }
export async function identity(req: Request): Promise<{ token: string; user: Identity }> {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ') || header.length > 16000) throw new TravelError(401, '请先登录');
  const token = header.slice(7);
  const user = await pg<Identity>('/rpc/cems_identity', token, { method: 'POST', body: '{}' });
  const localRequest = isLoopbackHost(req.socket?.remoteAddress || '')
    || req.socket?.remoteAddress === '::ffff:127.0.0.1';
  let localOrigin = false;
  try { localOrigin = !req.headers.origin || isLoopbackHost(new URL(req.headers.origin).hostname); } catch { /* Invalid origins cannot use test access. */ }
  if (!user || !permitsTravelIdentity(user, { ...config.localTest, enabled: config.localTest.enabled && localRequest && localOrigin })) {
    throw new TravelError(403, user?.test ? '测试模式已关闭或已到期，请重新启动本地测试' : '此功能需要 Google 或已验证邮箱账号登录');
  }
  return { token, user };
}
export function adminKey(): string {
  if (!config.travel.serviceKey) throw new TravelError(503, '后台任务服务未配置，请稍后重试');
  return config.travel.serviceKey;
}

export interface TravelIdentity {
  uid: string;
  google: boolean;
  verified?: boolean;
  emailVerified?: boolean;
  reviewer?: boolean;
  test?: boolean;
  testExpiresAt?: string | null;
}
export interface LocalTestAccess {
  enabled: boolean;
  uid: string;
  /** An explicit list takes precedence over the legacy single account, including an empty list. */
  uids?: readonly string[];
  expiresAt: string;
}
export interface PublicLocalTestAccount { uid: string; username: string; nickname: string }
function jsonValue(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return undefined; }
}
function accountString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 256 && value.trim() === value;
}
/** Fail closed on malformed configuration and return public fields only. */
export function parseLocalTestAccounts(value: unknown): PublicLocalTestAccount[] {
  const rows = jsonValue(value);
  if (!Array.isArray(rows) || !rows.length || rows.length > 10) return [];
  const result: PublicLocalTestAccount[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return [];
    const item = row as Record<string, unknown>;
    if (!accountString(item.uid) || !accountString(item.username)
      || (item.nickname !== undefined && !accountString(item.nickname))
      || result.some(other => other.uid === item.uid || other.username === item.username)) return [];
    result.push({ uid: item.uid, username: item.username, nickname: typeof item.nickname === 'string' ? item.nickname : item.username });
  }
  return result;
}
export function parseLocalTestUids(value: unknown): string[] {
  const rows = jsonValue(value);
  return Array.isArray(rows) && rows.length <= 10 && rows.every(accountString) ? [...new Set(rows)] : [];
}
export function isLoopbackHost(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
}
export function permitsTravelIdentity(identity: TravelIdentity, local: LocalTestAccess, now = Date.now()): boolean {
  if (!identity.uid) return false;
  if (!identity.test) return identity.verified === undefined ? identity.google === true : identity.verified === true && (identity.google === true || identity.emailVerified === true);
  const allowed = local.uids === undefined ? identity.uid === local.uid : local.uids.includes(identity.uid);
  return local.enabled && !identity.reviewer && allowed
    && Date.parse(local.expiresAt) > now && Date.parse(identity.testExpiresAt || '') > now;
}

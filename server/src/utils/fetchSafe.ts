/**
 * 安全抓取用户提供的 URL（SSRF 防护）。
 * 仅允许 http/https；DNS 解析后逐地址校验非私网/环回/链路本地；
 * 手动跟随重定向（每跳重新校验）；超时与响应体大小硬上限。
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const PRIVATE_V4 = [
  { test: (a: number[]) => a[0] === 0, desc: '0.0.0.0/8' },
  { test: (a: number[]) => a[0] === 10, desc: '10.0.0.0/8' },
  { test: (a: number[]) => a[0] === 127, desc: '127.0.0.0/8' },
  { test: (a: number[]) => a[0] === 169 && a[1] === 254, desc: '169.254.0.0/16' },
  { test: (a: number[]) => a[0] === 172 && a[1] >= 16 && a[1] <= 31, desc: '172.16.0.0/12' },
  { test: (a: number[]) => a[0] === 192 && a[1] === 168, desc: '192.168.0.0/16' },
  { test: (a: number[]) => a[0] >= 224, desc: '组播/保留段' },
];

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeUrlError';
  }
}

function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const parts = ip.split('.').map(Number);
    return PRIVATE_V4.some((rule) => rule.test(parts));
  }
  const lower = ip.toLowerCase();
  return (
    lower === '::1' ||
    lower === '::' ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe80')
  );
}

/** 校验主机名解析出的所有 IP 均为公网地址 */
async function assertPublicHost(hostname: string): Promise<void> {
  if (isIP(hostname)) {
    if (isPrivateIp(hostname)) throw new UnsafeUrlError(`目标 IP 不允许访问: ${hostname}`);
    return;
  }
  let addresses: { address: string }[];
  try {
    addresses = await lookup(hostname, { all: true });
  } catch {
    throw new UnsafeUrlError(`域名解析失败: ${hostname}`);
  }
  for (const { address } of addresses) {
    if (isPrivateIp(address)) {
      throw new UnsafeUrlError(`目标解析到内网地址，已拒绝: ${hostname} -> ${address}`);
    }
  }
}

export interface SafeFetchResult {
  status: number;
  contentType: string;
  body: string;
  finalUrl: string;
}

/**
 * 安全 GET：跟随最多 3 次重定向（每跳重新校验），响应体上限 maxBytes。
 * accept：需要非 HTML 资源时覆盖默认 Accept（如日历订阅链接 text/calendar）。
 */
export async function fetchSafe(
  rawUrl: string,
  options: { timeoutMs?: number; maxBytes?: number; maxRedirects?: number; accept?: string } = {}
): Promise<SafeFetchResult> {
  const { timeoutMs = 10_000, maxBytes = 2 * 1024 * 1024, maxRedirects = 3, accept } = options;

  let url = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new UnsafeUrlError('URL 格式无效');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new UnsafeUrlError(`仅允许 http/https，收到: ${parsed.protocol}`);
    }
    await assertPublicHost(parsed.hostname);

    const res = await fetch(parsed.toString(), {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        Accept: accept ?? 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new UnsafeUrlError('重定向缺少 location');
      url = new URL(location, parsed).toString();
      continue;
    }

    const contentType = res.headers.get('content-type') ?? '';
    // 读 body 时限制大小（超限截断而非报错，正文抽取够用）
    const reader = res.body?.getReader();
    if (!reader) {
      return { status: res.status, contentType, body: '', finalUrl: parsed.toString() };
    }
    const chunks: Uint8Array[] = [];
    let received = 0;
    while (received < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
    }
    await reader.cancel().catch(() => undefined);
    const buffer = Buffer.concat(chunks).subarray(0, maxBytes);
    return { status: res.status, contentType, body: buffer.toString('utf8'), finalUrl: parsed.toString() };
  }
  throw new UnsafeUrlError('重定向次数超限');
}

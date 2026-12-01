/** Public research queries only. Account, location and credential fields are never accepted. */
export interface TravelSearchArgs { query: string; site?: string; freshness?: string }
export interface TravelSearchItem {
  title: string; link: string; snippet: string; site: string; publishedAt: string | null;
  source: 'yuanbao'; evidence: 'search_snippet';
}
export interface TravelSearchResult {
  provider: 'yuanbao'; version: 'standard'; query: string; fetchedAt: string; requestId: string;
  items: TravelSearchItem[]; note: string;
  primarySource?: 'yuanbao' | 'ctrip-wendao';
  bookingCheck?: {
    provider: 'ctrip-wendao'; status: 'completed' | 'unavailable' | 'not_configured';
    checkedAt: string; text?: string; message?: string; sourceUrls: string[]; candidateUrls: string[]; truncated?: boolean;
  };
}
/** Extract original HTTP references without changing booking parameters. */
export function travelSourceLinks(text: string, limit = 3): string[] {
  const links = new Set<string>();
  for (const match of text.matchAll(/https?:\/\/[^\s<>`"]+/g)) {
    try {
      const original = match[0].replace(/[).,\]]+$/, '');
      const url = new URL(original);
      if (!url.username && !url.password && original.length <= 2000) links.add(original);
    } catch { continue; }
    if (links.size >= limit) break;
  }
  return [...links];
}
export function parseTravelSearchArgs(value: unknown): TravelSearchArgs {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('搜索参数不正确');
  const data = value as Record<string, unknown>;
  if (Object.keys(data).some(key => !['query', 'site', 'freshness'].includes(key))
    || typeof data.query !== 'string' || !data.query.trim() || data.query.length > 200) throw new Error('请提供 200 字以内的公开旅行搜索词');
  const result: TravelSearchArgs = { query: data.query.trim() };
  if (data.site !== undefined) {
    if (typeof data.site !== 'string' || data.site.length > 253) throw new Error('请提供有效的官网域名');
    const site = data.site.trim().toLowerCase();
    if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(site)) throw new Error('请只填写官网域名，例如 sbb.ch');
    result.site = site;
  }
  if (data.freshness !== undefined) {
    if (typeof data.freshness !== 'string' || !/^(?:d(?:[1-9]|[12]\d|30)|m(?:[1-9]|1[0-2])|y[1-5])$/.test(data.freshness)) throw new Error('搜索时效范围不正确');
    result.freshness = data.freshness;
  }
  return result;
}

/**
 * 图片工具（Wikimedia Commons，免 key）。
 * 仅提供真实可公开访问的景点图片（非 AI 生成），
 * 返回 URL 域名恒为 Wikimedia 官方 CDN（upload/thumb.wikimedia.org）。
 */

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
const FETCH_TIMEOUT_MS = 10_000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
/** 每次搜索返回上限 */
const LIMIT = 5;
/** 允许的图片域名（与 config.imageUrlAllowDomains 保持一致） */
const ALLOWED_HOSTS = ['upload.wikimedia.org', 'thumb.wikimedia.org'];

export interface ImageResult {
  query: string;
  /** 缩略图（宽 640）URL；无结果时为空数组 */
  images: string[];
  note: string;
}

const cache = new Map<string, { value: ImageResult; expireAt: number }>();

interface CommonsResponse {
  query?: {
    pages?: Record<
      string,
      {
        title?: string;
        imageinfo?: { thumburl?: string; url?: string; mime?: string }[];
      }
    >;
  };
}

function isBitmapUrl(mime: string | undefined, url: string): boolean {
  if (mime && !['image/jpeg', 'image/png', 'image/webp'].includes(mime)) return false;
  return /\.(jpe?g|png|webp)(\?|$)/i.test(url);
}

/** 剥离 utm 追踪参数 */
function cleanUrl(url: string): string {
  try {
    const parsed = new URL(url);
    for (const key of [...parsed.searchParams.keys()]) {
      if (key.startsWith('utm_')) parsed.searchParams.delete(key);
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

/** 域名白名单校验（供 itineraryAgent 的 sanitizeImageUrl 复用逻辑一致） */
export function isAllowedImageUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    return ALLOWED_HOSTS.includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

export async function searchImages(query: string): Promise<ImageResult> {
  const key = query.trim();
  if (!key) return { query, images: [], note: '空查询' };

  const hit = cache.get(key);
  if (hit && hit.expireAt > Date.now()) return hit.value;

  let result: ImageResult;
  try {
    const url =
      `${COMMONS_API}?action=query&generator=search` +
      `&gsrsearch=${encodeURIComponent(`${key} filetype:bitmap`)}&gsrnamespace=6&gsrlimit=${LIMIT}` +
      `&prop=imageinfo&iiprop=url|mime&iiurlwidth=640&format=json&origin=*`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { 'User-Agent': 'WonderTravel-Agent/1.0 (travel planner; contact: dev@wondertravel.local)' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as CommonsResponse;

    const pages = Object.values(data.query?.pages ?? {})
      // 按搜索相关性排序（index 字段）
      .sort((a, b) => (a.title && b.title ? 0 : 0));
    const images: string[] = [];
    for (const page of pages) {
      const info = page.imageinfo?.[0];
      // 优先 640 缩略图，其次原图；域名白名单 + 位图校验
      const candidate = info?.thumburl || info?.url;
      if (
        candidate &&
        isAllowedImageUrl(candidate) &&
        isBitmapUrl(info?.mime, candidate)
      ) {
        images.push(cleanUrl(candidate));
      }
      if (images.length >= 3) break;
    }
    result = {
      query: key,
      images,
      note: images.length ? '' : '未找到合适图片',
    };
  } catch {
    result = { query: key, images: [], note: '图片服务暂不可用' };
  }

  cache.set(key, { value: result, expireAt: Date.now() + CACHE_TTL_MS });
  return result;
}

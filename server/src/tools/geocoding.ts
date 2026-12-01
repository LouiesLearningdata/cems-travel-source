/**
 * 地理编码（地名 / POI → 坐标）。
 *
 * 优先级：Google Places Text Search (New) → Google Geocoding → OSM Nominatim（免 key 兜底）。
 *
 * 为什么以 Places 为主：实测同一批巴塞罗那真实行程数据
 *   · 「Montserrat Monastery Barcelona」Places 直接命中修道院，Nominatim 完全无结果；
 *   · Places 返回中文名「圣家堂」+ 中文地址，POI 命中率显著优于纯地址解析；
 *   · Nominatim 对知名 POI 常返回空，偶尔还会误匹配到无关国家的同名地点。
 *
 * 进程内缓存 TTL 24h（同一地名不重复外呼）。全部服务失败时抛错，由路由统一降级。
 */
import { config } from '../config.js';
import { combineSignals } from '../utils/abort.js';

export interface GeoPlace {
  name: string;
  lat: number;
  lon: number;
  address: string;
  /** 命中的服务；前端据此决定是否需要做结果合理性校验（Google 结果可信度更高） */
  source: 'google' | 'nominatim';
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const cache = new Map<string, { value: GeoPlace[]; expireAt: number }>();

export async function searchTimeZone(lat: number, lon: number, signal?: AbortSignal): Promise<string | undefined> {
  if (!config.geocoding.googleKey) return;
  const query = new URLSearchParams({location:`${lat},${lon}`,timestamp:String(Math.floor(Date.now()/1000)),key:config.geocoding.googleKey});
  try {
    const response = await fetch('https://maps.googleapis.com/maps/api/timezone/json?'+query, {signal:combineSignals(signal,AbortSignal.timeout(4500))});
    if (!response.ok) return;
    const result = await response.json() as {status:string;timeZoneId?:string};
    if (result.status !== 'OK' || !result.timeZoneId) return;
    new Intl.DateTimeFormat('en',{timeZone:result.timeZoneId});
    return result.timeZoneId;
  } catch { signal?.throwIfAborted(); }
}

/** 地名 / POI 搜索，返回坐标候选 */
export async function searchGeo(query: string, limit = 5): Promise<GeoPlace[]> {
  const q = query.trim();
  if (!q) return [];
  const key = `${q.toLowerCase()}::${limit}`;
  const hit = cache.get(key);
  if (hit && hit.expireAt > Date.now()) return hit.value;

  let items: GeoPlace[] = [];
  if (config.geocoding.googleKey) {
    items = await searchGoogle(q, limit);
  }
  if (!items.length) {
    items = await searchNominatim(q, limit);
  }

  cache.set(key, { value: items, expireAt: Date.now() + CACHE_TTL_MS });
  return items;
}

/* ---------------- Google（主） ---------------- */

/** Places Text Search 优先，失败/无结果退 Geocoding；都不行返回空数组交给 Nominatim */
async function searchGoogle(q: string, limit: number): Promise<GeoPlace[]> {
  try {
    const places = await searchPlacesText(q, limit);
    if (places.length) return places;
  } catch (error) {
    console.warn('[geo] Places 检索失败，改用 Geocoding:', (error as Error).message);
  }
  try {
    return await searchGoogleGeocoding(q, limit);
  } catch (error) {
    console.warn('[geo] Google Geocoding 失败，回落 Nominatim:', (error as Error).message);
    return [];
  }
}

/** Places API (New) Text Search：POI 检索能力最强（需启用 Places API (New)） */
async function searchPlacesText(q: string, limit: number): Promise<GeoPlace[]> {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': config.geocoding.googleKey,
      // fieldMask 必须显式声明，否则接口返回 400
      'X-Goog-FieldMask': 'places.displayName,places.location,places.formattedAddress',
    },
    body: JSON.stringify({
      textQuery: q,
      languageCode: 'zh-CN',
      maxResultCount: Math.min(Math.max(limit, 1), 20),
    }),
    signal: AbortSignal.timeout(config.geocoding.timeoutMs),
  });
  if (!res.ok) throw new Error(`Places 返回 ${res.status}`);

  const data = (await res.json()) as {
    places?: {
      displayName?: { text?: string };
      location?: { latitude?: number; longitude?: number };
      formattedAddress?: string;
    }[];
  };
  return (data.places ?? [])
    .map((p) => ({
      name: (p.displayName?.text || '').trim() || q,
      lat: Number(p.location?.latitude),
      lon: Number(p.location?.longitude),
      address: p.formattedAddress || '',
      source: 'google' as const,
    }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
}

/** Geocoding API：地址解析便宜稳定，作为 Places 无结果时的补充 */
async function searchGoogleGeocoding(q: string, limit: number): Promise<GeoPlace[]> {
  const url =
    `https://maps.googleapis.com/maps/api/geocode/json` +
    `?address=${encodeURIComponent(q)}&language=zh-CN&key=${config.geocoding.googleKey}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(config.geocoding.timeoutMs) });
  if (!res.ok) throw new Error(`Geocoding 返回 ${res.status}`);

  const data = (await res.json()) as {
    status?: string;
    results?: {
      formatted_address?: string;
      address_components?: { long_name?: string }[];
      geometry?: { location?: { lat?: number; lng?: number } };
    }[];
  };
  // ZERO_RESULTS 属正常情况（交给 Nominatim），其余错误上抛以便降级
  if (data.status === 'ZERO_RESULTS') return [];
  if (data.status !== 'OK') throw new Error(`Geocoding status=${data.status ?? 'unknown'}`);

  return (data.results ?? [])
    .slice(0, limit)
    .map((r) => ({
      name: (r.address_components?.[0]?.long_name || r.formatted_address || q).split(',')[0].trim(),
      lat: Number(r.geometry?.location?.lat),
      lon: Number(r.geometry?.location?.lng),
      address: r.formatted_address || '',
      source: 'google' as const,
    }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
}

/* ---------------- OSM Nominatim（免 key 兜底） ---------------- */

async function searchNominatim(q: string, limit: number): Promise<GeoPlace[]> {
  const url =
    `${config.geocoding.baseUrl}?q=${encodeURIComponent(q)}` +
    `&format=jsonv2&limit=${limit}&accept-language=zh-CN,zh,en`;
  const res = await fetch(url, {
    // Nominatim 要求提供可识别的 User-Agent
    headers: { 'User-Agent': 'WonderTravelAgent/1.0 (travel planner project)' },
    signal: AbortSignal.timeout(config.geocoding.timeoutMs),
  });
  if (!res.ok) throw new Error(`地理编码服务返回 ${res.status}`);

  const data = (await res.json()) as Array<Record<string, unknown>>;
  return (data || [])
    .map((d) => ({
      name: String(d.name || d.display_name || '').split(',')[0].trim() || q,
      lat: Number(d.lat),
      lon: Number(d.lon),
      address: String(d.display_name || ''),
      source: 'nominatim' as const,
    }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
}

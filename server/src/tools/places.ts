/**
 * 周边 POI 搜索（Google Places API New）。
 *
 * 为什么要放在这里：后端 `server/` 部署在腾讯云 CloudBase 云托管（上海），容器内**访问不到 Google**，
 * 所以这条链路在线上由 Netlify Function `client/netlify/functions/places.mjs` 承载；
 * 本地开发（本机可直连 Google）由 Express 路由复用本文件，避免起 Netlify CLI。
 * 两份实现的字段名 / 归一化规则必须保持一致，改动请同步。
 *
 * 与既有 `tools/geocoding.ts` 的关系：geocoding 解决「地名 → 坐标」，本文件解决「坐标 → 周边 POI」。
 */

import { config } from '../config.js';

/** 9 类 POI：与行程条目 5 类分类的映射见 `POI_KIND_META`。外部入参用这些 key */
export type PoiKind =
  | 'top_sights'
  | 'museum'
  | 'food'
  | 'nightlife'
  | 'shopping'
  | 'nature'
  | 'transport'
  | 'hotel'
  | 'essential';

export const POI_KINDS: PoiKind[] = [
  'top_sights',
  'museum',
  'food',
  'nightlife',
  'shopping',
  'nature',
  'transport',
  'hotel',
  'essential',
];

/** kind → Google Places includedTypes。多个类型之间是 OR 关系 */
const KIND_TYPES: Record<PoiKind, string[]> = {
  top_sights: ['tourist_attraction'],
  museum: ['museum', 'art_gallery'],
  food: ['restaurant', 'cafe', 'bakery'],
  nightlife: ['bar', 'night_club'],
  shopping: ['shopping_mall', 'department_store'],
  nature: ['park', 'beach'],
  transport: ['transit_station', 'train_station', 'airport'],
  hotel: ['lodging'],
  essential: ['pharmacy', 'supermarket', 'hospital'],
};

/** 建议停留时长（分钟）：前端用于「塞进今天剩余时间」的估算，属经验值 */
const KIND_DURATION_MIN: Record<PoiKind, number> = {
  top_sights: 90,
  museum: 120,
  food: 75,
  nightlife: 90,
  shopping: 90,
  nature: 60,
  transport: 30,
  hotel: 0,
  essential: 15,
};

export interface NearbyPoi {
  placeId: string
  name: string
  lat: number
  lon: number
  kind: PoiKind
  address?: string
  rating?: number
  userRatingCount?: number
  /** 0 未标注 → 4 极贵，对应 $ - $$$$ */
  priceLevel?: number
  openNow?: boolean | null
  primaryType?: string
  googleMapsUri?: string
  /** Places Photo 的 name，取图需走 `/api/places/photo`（不能直接下发带 key 的 URL） */
  photoName?: string
  photoMapsUri?: string
  photoAttributions?: { displayName: string; uri: string }[]
  /** 建议停留时长（分钟） */
  suggestDurationMin?: number
}

export interface NearbyResult {
  items: NearbyPoi[]
  /** 'none' 表示未配置 key 或上游全部失败（前端据此提示，而不是显示空列表了事） */
  source: 'google' | 'none'
  reason?: string
}

const FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.primaryType',
  'places.location',
  'places.rating',
  'places.userRatingCount',
  'places.priceLevel',
  'places.formattedAddress',
  'places.currentOpeningHours.openNow',
  'places.googleMapsUri',
  'places.photos',
].join(',');

const DETAIL_FIELD_MASK = [
  'id',
  'displayName',
  'location',
  'formattedAddress',
  'currentOpeningHours',
  'regularOpeningHours',
  'websiteUri',
  'googleMapsUri',
  'internationalPhoneNumber',
].join(',');

/** 同一 (坐标+半径+分类) 短时间内重复搜索很常见（切换{tab}回来、微调半径），缓存省调用费 */
const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, { value: NearbyResult; expireAt: number }>();

function normalizeKind(value: unknown): PoiKind {
  return (POI_KINDS as string[]).includes(String(value)) ? (value as PoiKind) : 'top_sights';
}

/**
 * 周边搜索。
 * @param openNow 只要当前营业的——新版 searchNearby 不支持 openNow 入参，改为取回 openNow 字段后本地过滤
 */
export async function searchNearby(params: {
  lat: number
  lon: number
  radius?: number
  kind?: string
  openNow?: boolean
  limit?: number
}): Promise<NearbyResult> {
  const lat = Number(params.lat);
  const lon = Number(params.lon);
  const kind = normalizeKind(params.kind);
  const radius = Math.min(Math.max(Number(params.radius) || 1000, 100), 50_000);
  const limit = Math.min(Math.max(Number(params.limit) || 20, 1), 20);
  const openNow = Boolean(params.openNow);

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { items: [], source: 'none', reason: 'invalid_coordinate' };
  }
  if (!config.places.googleKey) {
    return { items: [], source: 'none', reason: 'not_configured' };
  }

  const key = `${lat.toFixed(4)},${lon.toFixed(4)},${radius},${kind},${limit},${openNow ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit && hit.expireAt > Date.now()) return hit.value;

  const result = await requestNearby({ lat, lon, radius, kind, limit, openNow });
  cache.set(key, { value: result, expireAt: Date.now() + CACHE_TTL_MS });
  return result;
}

async function requestNearby(args: {
  lat: number
  lon: number
  radius: number
  kind: PoiKind
  limit: number
  openNow: boolean
}): Promise<NearbyResult> {
  try {
    const res = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': config.places.googleKey,
        'X-Goog-FieldMask': FIELD_MASK,
      },
      body: JSON.stringify({
        includedTypes: KIND_TYPES[args.kind],
        maxResultCount: args.limit,
        languageCode: 'zh-CN',
        // 圆形限制：半径上限在入口处已收敛到 50km（Google 对更大半径直接报错）
        locationRestriction: {
          circle: { center: { latitude: args.lat, longitude: args.lon }, radius: Number(args.radius) },
        },
      }),
      signal: AbortSignal.timeout(config.places.timeoutMs),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Places 返回 ${res.status} ${text.slice(0, 200)}`);
    }

    const data = (await res.json()) as { places?: RawPlace[] };
    let items = (data.places ?? [])
      .map((p) => toPoi(p, args.kind))
      .filter((p): p is NearbyPoi => Boolean(p));
    if (args.openNow) items = items.filter((p) => p.openNow === true);
    return { items, source: 'google' };
  } catch (error) {
    console.error('[places] 周边搜索失败:', (error as Error).message);
    return { items: [], source: 'none', reason: 'upstream_failed' };
  }
}

interface RawPlace {
  id?: string;
  displayName?: { text?: string };
  primaryType?: string;
  location?: { latitude?: number; longitude?: number };
  rating?: number;
  userRatingCount?: number;
  priceLevel?: string;
  formattedAddress?: string;
  currentOpeningHours?: { openNow?: boolean };
  googleMapsUri?: string;
  photos?: { name?: string; googleMapsUri?: string; authorAttributions?: { displayName?: string; uri?: string }[] }[];
}

function toPoi(p: RawPlace, kind: PoiKind): NearbyPoi | null {
  const lat = Number(p.location?.latitude);
  const lon = Number(p.location?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  // priceLevel 在新版是枚举字符串：PRICE_LEVEL_INEXPENSIVE → PRICE_LEVEL_VERY_EXPENSIVE
  const priceMap: Record<string, number> = {
    PRICE_LEVEL_FREE: 0,
    PRICE_LEVEL_INEXPENSIVE: 1,
    PRICE_LEVEL_MODERATE: 2,
    PRICE_LEVEL_EXPENSIVE: 3,
    PRICE_LEVEL_VERY_EXPENSIVE: 4,
  };
  return {
    placeId: p.id || '',
    name: (p.displayName?.text || '').trim(),
    lat,
    lon,
    kind,
    address: p.formattedAddress || '',
    ...(Number.isFinite(Number(p.rating)) ? { rating: Number(p.rating) } : {}),
    ...(Number.isFinite(Number(p.userRatingCount)) ? { userRatingCount: Number(p.userRatingCount) } : {}),
    ...(p.priceLevel && priceMap[p.priceLevel] !== undefined ? { priceLevel: priceMap[p.priceLevel] } : {}),
    openNow: p.currentOpeningHours?.openNow ?? null,
    primaryType: p.primaryType || '',
    googleMapsUri: p.googleMapsUri || '',
    photoName: p.photos?.[0]?.name || '',
    photoMapsUri: p.photos?.[0]?.googleMapsUri || p.googleMapsUri || '',
    photoAttributions: (p.photos?.[0]?.authorAttributions || []).map(author => ({
      displayName: author.displayName || '',
      uri: author.uri || '',
    })),
    suggestDurationMin: KIND_DURATION_MIN[kind],
  };
}

/**
 * 文本检索地点（「我想去圣礼拜堂」→ 坐标）。
 *
 * 和 `tools/geocoding.ts` 的区别：**这里带位置偏置**（以当前坐标为中心的圆形 bias），
 * 让「莎士比亚书店」这种同城同名地点命中用户身边的那一家，而不是半个地球外的一家。
 * 另外这里会返回评分/营业状态等 POI 富信息，地理编码只给坐标。
 */
export async function searchPlace(params: {
  text: string
  lat?: number
  lon?: number
  /** 偏置半径：用户行动的合理范围，默认 20km */
  biasRadius?: number
  limit?: number
  /** Google language for names and addresses; follows the UI language. */
  language?: string
}): Promise<NearbyResult> {
  const text = String(params.text ?? '').trim();
  const limit = Math.min(Math.max(Number(params.limit) || 5, 1), 10);
  if (!text) return { items: [], source: 'none', reason: 'invalid_coordinate' };
  if (!config.places.googleKey) return { items: [], source: 'none', reason: 'not_configured' };

  // 注意：不能只判 Number.isFinite —— 缺失参数会得到 0，把偏置圆放到几内亚湾（0,0）
  const lat = Number(params.lat);
  const lon = Number(params.lon);
  const hasCenter =
    Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
  try {
    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': config.places.googleKey,
        'X-Goog-FieldMask': FIELD_MASK,
      },
      body: JSON.stringify({
        textQuery: text,
        languageCode: params.language === 'en-US' ? 'en' : 'zh-CN',
        maxResultCount: limit,
        ...(hasCenter
          ? {
              locationBias: {
                circle: {
                  center: { latitude: lat, longitude: lon },
                  radius: Number(params.biasRadius) || 20_000,
                },
              },
            }
          : {}),
      }),
      signal: AbortSignal.timeout(config.places.timeoutMs),
    });
    if (!res.ok) throw new Error(`Places 返回 ${res.status}`);
    const data = (await res.json()) as { places?: RawPlace[] };
    const items = (data.places ?? [])
      .map((p) => toPoi(p, 'top_sights'))
      .filter((p): p is NearbyPoi => Boolean(p));
    return { items, source: 'google' };
  } catch (error) {
    console.error('[places] 文本检索失败:', (error as Error).message);
    return { items: [], source: 'none', reason: 'upstream_failed' };
  }
}

/** 单个 POI 详情：营业时间全文、官网、电话。卡片展开时用 */
export async function getPlaceDetail(placeId: string): Promise<{
  detail: null | {
    placeId: string
    name: string
    openingHoursText: string[]
    websiteUri: string
    phone: string
    googleMapsUri: string
  }
  reason?: string
}> {
  const id = String(placeId || '').trim();
  if (!id) return { detail: null, reason: 'missing_place_id' };
  if (!config.places.googleKey) return { detail: null, reason: 'not_configured' };

  try {
    const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(id)}`, {
      headers: {
        'X-Goog-Api-Key': config.places.googleKey,
        'X-Goog-FieldMask': DETAIL_FIELD_MASK,
      },
      signal: AbortSignal.timeout(config.places.timeoutMs),
    });
    if (!res.ok) throw new Error(`Places 返回 ${res.status}`);
    const d = (await res.json()) as {
      displayName?: { text?: string }
      regularOpeningHours?: { weekdayDescriptions?: string[] }
      currentOpeningHours?: { weekdayDescriptions?: string[] }
      websiteUri?: string
      internationalPhoneNumber?: string
      googleMapsUri?: string
    };
    return {
      detail: {
        placeId: id,
        name: (d.displayName?.text || '').trim(),
        openingHoursText:
          d.currentOpeningHours?.weekdayDescriptions ?? d.regularOpeningHours?.weekdayDescriptions ?? [],
        websiteUri: d.websiteUri || '',
        phone: d.internationalPhoneNumber || '',
        googleMapsUri: d.googleMapsUri || '',
      },
    };
  } catch (error) {
    console.error('[places] 详情获取失败:', (error as Error).message);
    return { detail: null, reason: 'upstream_failed' };
  }
}

/**
 * 取 POI 照片。Google 的 media 端点要带 key，不能把完整 URL 下发前端，
 * 因此由服务端代理回传图片字节（同源请求，浏览器不感知 key）。
 */
export async function fetchPhoto(
  photoName: string,
  maxWidth = 400
): Promise<{ body: ArrayBuffer; contentType: string } | null> {
  const name = String(photoName || '').trim();
  if (!/^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/.test(name)) return null;
  if (!config.places.googleKey) return null;

  const url =
    `https://places.googleapis.com/v1/${name}/media` +
    `?maxWidthPx=${Math.min(Math.max(maxWidth, 64), 1600)}&key=${config.places.googleKey}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(config.places.timeoutMs) });
    if (!res.ok) throw new Error(`Photo 返回 ${res.status}`);
    return {
      body: await res.arrayBuffer(),
      contentType: res.headers.get('content-type') || 'image/jpeg',
    };
  } catch (error) {
    console.error('[places] 照片获取失败:', (error as Error).message);
    return null;
  }
}

/** 分类的展示元数据（前端 chips 复用同一套，避免两处漂移） */
export const POI_KIND_META: { key: PoiKind; label: string; emoji: string; category: string }[] = [
  { key: 'top_sights', label: '必看景点', emoji: '🏛', category: 'attraction' },
  { key: 'museum', label: '博物馆', emoji: '🖼', category: 'attraction' },
  { key: 'food', label: '餐厅美食', emoji: '🍽', category: 'food' },
  { key: 'nightlife', label: '夜生活', emoji: '🍸', category: 'food' },
  { key: 'shopping', label: '购物', emoji: '🛍', category: 'attraction' },
  { key: 'nature', label: '户外自然', emoji: '🌳', category: 'attraction' },
  { key: 'transport', label: '交通枢纽', emoji: '🚇', category: 'transport' },
  { key: 'hotel', label: '住宿', emoji: '🏨', category: 'accommodation' },
  { key: 'essential', label: '生活必需', emoji: '🏪', category: 'note' },
];

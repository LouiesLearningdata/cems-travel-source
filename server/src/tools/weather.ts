/**
 * 天气工具（Open-Meteo，免 key）。
 * 三档数据源：
 *   forecast  —— 日期距今天 ≤16 天：逐日预报
 *   climate   —— 超过 16 天：过去多年同日历日均值（标注「非实时预报」）
 *   unavailable —— 外部 API 不可达/地名不存在（不抛异常，行程生成可继续）
 */

import type { HourlyPoint, HourlyWeatherResult } from '../../shared/hourlyWeather.js';

const GEOCODE_URL ='https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
/** 单请求超时 */
const FETCH_TIMEOUT_MS = 10_000;
/** 同（地点,日期段）结果缓存 1 小时 */
const CACHE_TTL_MS = 60 * 60 * 1000;
/** 气候参考回看的年数 */
const CLIMATE_YEARS = 5;

export interface DailyWeather {
  date: string;
  weatherCode: number | null;
  tempMax: number | null;
  tempMin: number | null;
  precipitation: number | null;
}

export interface WeatherResult {
  place: string;
  latitude: number | null;
  longitude: number | null;
  source: 'forecast' | 'climate' | 'unavailable';
  days: DailyWeather[];
  /** 降级/标注说明（如「气候参考·非实时预报」） */
  note: string;
}

interface CacheEntry {
  value: WeatherResult;
  expireAt: number;
}
const cache = new Map<string, CacheEntry>();

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { 'User-Agent': 'WonderTravel-Agent/1.0 (travel planner)' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function geocode(place: string): Promise<{ latitude: number; longitude: number } | null> {
  const url = `${GEOCODE_URL}?name=${encodeURIComponent(place)}&count=1&language=zh`;
  const data = await fetchJson<{ results?: { latitude: number; longitude: number }[] }>(url);
  const first = data.results?.[0];
  return first ? { latitude: first.latitude, longitude: first.longitude } : null;
}

function eachDate(start: string, end: string): string[] {
  const days: string[] = [];
  const s = new Date(`${start}T00:00:00Z`);
  const e = new Date(`${end}T00:00:00Z`);
  for (let d = s; d <= e; d = new Date(d.getTime() + 86_400_000)) {
    days.push(d.toISOString().slice(0, 10));
  }
  return days;
}

async function fetchForecast(
  geo: { latitude: number; longitude: number },
  start: string,
  end: string
): Promise<DailyWeather[] | null> {
  const url =
    `${FORECAST_URL}?latitude=${geo.latitude}&longitude=${geo.longitude}` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum` +
    `&timezone=auto&start_date=${start}&end_date=${end}`;
  const data = await fetchJson<{
    daily?: {
      time: string[];
      weather_code: (number | null)[];
      temperature_2m_max: (number | null)[];
      temperature_2m_min: (number | null)[];
      precipitation_sum: (number | null)[];
    };
  }>(url);
  const d = data.daily;
  if (!d?.time?.length) return null;
  return d.time.map((date, i) => ({
    date,
    weatherCode: d.weather_code?.[i] ?? null,
    tempMax: d.temperature_2m_max?.[i] ?? null,
    tempMin: d.temperature_2m_min?.[i] ?? null,
    precipitation: d.precipitation_sum?.[i] ?? null,
  }));
}

/** 气候参考：并行取过去 N 年同日历日数据后求均值 */
async function fetchClimate(
  geo: { latitude: number; longitude: number },
  start: string,
  end: string
): Promise<DailyWeather[] | null> {
  const mmddStart = start.slice(5);
  const mmddEnd = end.slice(5);
  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: CLIMATE_YEARS }, (_, i) => currentYear - 1 - i);

  const responses = await Promise.allSettled(
    years.map((year) =>
      fetchJson<{
        daily?: {
          time: string[];
          weather_code: (number | null)[];
          temperature_2m_max: (number | null)[];
          temperature_2m_min: (number | null)[];
          precipitation_sum: (number | null)[];
        };
      }>(
        `${ARCHIVE_URL}?latitude=${geo.latitude}&longitude=${geo.longitude}` +
          `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum` +
          `&timezone=auto&start_date=${year}-${mmddStart}&end_date=${year}-${mmddEnd}`
      )
    )
  );

  // 按 MM-DD 聚合各年数据
  const byCalendarDay = new Map<string, { codes: number[]; max: number[]; min: number[]; rain: number[] }>();
  for (const r of responses) {
    if (r.status !== 'fulfilled') continue;
    const d = r.value.daily;
    if (!d?.time) continue;
    d.time.forEach((date, i) => {
      const key = date.slice(5);
      const bucket = byCalendarDay.get(key) ?? { codes: [], max: [], min: [], rain: [] };
      if (typeof d.weather_code?.[i] === 'number') bucket.codes.push(d.weather_code[i]!);
      if (typeof d.temperature_2m_max?.[i] === 'number') bucket.max.push(d.temperature_2m_max[i]!);
      if (typeof d.temperature_2m_min?.[i] === 'number') bucket.min.push(d.temperature_2m_min[i]!);
      if (typeof d.precipitation_sum?.[i] === 'number') bucket.rain.push(d.precipitation_sum[i]!);
      byCalendarDay.set(key, bucket);
    });
  }
  if (byCalendarDay.size === 0) return null;

  const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  const roundAvg = (arr: number[]): number | null => {
    const v = avg(arr);
    return v === null ? null : Math.round(v);
  };
  return eachDate(start, end).map((date) => {
    const b = byCalendarDay.get(date.slice(5));
    // 气候均值无逐日天气码语义，取各年出现次数最多的天气码
    const codeCounts = new Map<number, number>();
    b?.codes.forEach((c) => codeCounts.set(c, (codeCounts.get(c) ?? 0) + 1));
    const modeCode =
      codeCounts.size > 0
        ? [...codeCounts.entries()].sort((a, c) => c[1] - a[1])[0][0]
        : null;
    return {
      date,
      weatherCode: modeCode,
      tempMax: b ? roundAvg(b.max) : null,
      tempMin: b ? roundAvg(b.min) : null,
      precipitation: b?.rain.length ? Math.round(avg(b.rain)! * 10) / 10 : null,
    };
  });
}

const HISTORICAL_FORECAST_URL = 'https://historical-forecast-api.open-meteo.com/v1/forecast';
const HOURLY_VARS = 'temperature_2m,precipitation,precipitation_probability,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,visibility,wind_speed_10m,sunshine_duration';
const hourlyCache = new Map<string, { value: HourlyWeatherResult; expireAt: number }>();

function shiftDay(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
function localParts(iso: string, timeZone: string): { date: string; time: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/**
 * 单点单日逐小时天气。请求以 GMT 取数再按行程时区换算，避免上游时区缩写错误。
 * 近 16 天用实时预报；已过去的日期用 Open-Meteo 存档预报（当时发布的预报，非事后观测）。永不抛出。
 */
export async function getHourlyWeather(latitude: number, longitude: number, date: string, timeZone: string): Promise<HourlyWeatherResult> {
  const fetchedAt = new Date().toISOString();
  const empty = (note: string): HourlyWeatherResult => ({ latitude, longitude, date, timeZone, source: 'unavailable', hours: [], day: { precipitation: null, sunshineHours: null, sunset: null }, sourceUrl: '', fetchedAt, note });
  const today = new Date().toISOString().slice(0, 10);
  if (date > shiftDay(today, 15)) return empty('逐小时预报只覆盖未来 16 天');
  const archived = date < shiftDay(today, -1);
  const key = `${latitude},${longitude}|${date}|${timeZone}`;
  const hit = hourlyCache.get(key);
  if (hit && hit.expireAt > Date.now()) return hit.value;
  try {
    const url = `${archived ? HISTORICAL_FORECAST_URL : FORECAST_URL}?latitude=${latitude}&longitude=${longitude}` +
      `&hourly=${HOURLY_VARS}&daily=sunset&timezone=GMT&start_date=${shiftDay(date, -1)}&end_date=${shiftDay(date, 1)}`;
    const data = await fetchJson<{
      hourly?: Record<string, (number | null)[]> & { time: string[] };
      daily?: { time: string[]; sunset: string[] };
    }>(url);
    const h = data.hourly;
    if (!h?.time?.length) return empty('天气服务暂不可用');
    const pick = (name: string, i: number) => { const v = h[name]?.[i]; return typeof v === 'number' && Number.isFinite(v) ? v : null; };
    const hours: HourlyPoint[] = [];
    h.time.forEach((t, i) => {
      const local = localParts(`${t}:00Z`, timeZone);
      if (local.date !== date) return;
      const vis = pick('visibility', i), sun = pick('sunshine_duration', i);
      hours.push({ time: local.time, temperature: pick('temperature_2m', i), precipitation: pick('precipitation', i), precipitationProbability: pick('precipitation_probability', i),
        cloudCover: pick('cloud_cover', i), cloudLow: pick('cloud_cover_low', i), cloudMid: pick('cloud_cover_mid', i), cloudHigh: pick('cloud_cover_high', i), visibilityKm: vis === null ? null : Math.round(vis / 100) / 10, windSpeed: pick('wind_speed_10m', i), sunshineMinutes: sun === null ? null : Math.round(sun / 60) });
    });
    if (!hours.length) return empty('天气服务暂不可用');
    const rain = hours.map((x) => x.precipitation).filter((v): v is number => v !== null);
    const sun = hours.map((x) => x.sunshineMinutes).filter((v): v is number => v !== null);
    const sunsetIso = data.daily?.sunset?.map((s) => `${s}:00Z`).find((s) => localParts(s, timeZone).date === date) ?? null;
    const value: HourlyWeatherResult = {
      latitude, longitude, date, timeZone, source: archived ? 'archived_forecast' : 'forecast', hours,
      day: { precipitation: rain.length ? Math.round(rain.reduce((a, b) => a + b, 0) * 10) / 10 : null, sunshineHours: sun.length ? Math.round(sun.reduce((a, b) => a + b, 0) / 6) / 10 : null, sunset: sunsetIso ? localParts(sunsetIso, timeZone).time : null },
      sourceUrl: archived ? 'https://open-meteo.com/en/docs/historical-forecast-api' : 'https://open-meteo.com/en/docs',
      fetchedAt, note: archived ? '已过去日期使用存档预报：当时发布的预报，不是事后实测。' : '山区天气变化快，出发前再刷新一次。',
    };
    hourlyCache.set(key, { value, expireAt: Date.now() + (archived ? 24 : 1) * CACHE_TTL_MS });
    return value;
  } catch {
    return empty('天气服务暂不可用');
  }
}

/**
 * 查询（地点, 日期段）天气。永不抛出：失败返回 source=unavailable 的空结果。
 */
export async function getWeather(place: string, start: string, end: string, coordinates?: { latitude: number; longitude: number }): Promise<WeatherResult> {
  const validCoordinates = coordinates && Number.isFinite(coordinates.latitude) && Number.isFinite(coordinates.longitude) && Math.abs(coordinates.latitude) <= 90 && Math.abs(coordinates.longitude) <= 180;
  if (coordinates && !validCoordinates) return { place, latitude: null, longitude: null, source: 'unavailable', days: [], note: '地点坐标不可用' };
  const cacheKey = `${place}|${start}|${end}|${coordinates ? `${coordinates.latitude},${coordinates.longitude}` : 'geocode'}`;
  const hit = cache.get(cacheKey);
  if (hit && hit.expireAt > Date.now()) return hit.value;

  let result: WeatherResult;
  try {
    const geo = coordinates || (await geocode(place)) || null;
    if (!geo) {
      result = {
        place,
        latitude: null,
        longitude: null,
        source: 'unavailable',
        days: [],
        note: `未找到地点「${place}」，无法查询天气`,
      };
    } else {
      const today = new Date();
      const startDate = new Date(`${start}T00:00:00Z`);
      const daysAhead = (startDate.getTime() - today.getTime()) / 86_400_000;
      if (daysAhead >= -1 && daysAhead < 15) {
        const days = await fetchForecast(geo, start, end);
        result = days
          ? { place, ...geo, source: 'forecast', days, note: '' }
          : { place, ...geo, source: 'unavailable', days: [], note: '天气服务暂不可用' };
      } else {
        const days = await fetchClimate(geo, start, end);
        result = days
          ? { place, ...geo, source: 'climate', days, note: '气候参考·非实时预报（历史同期均值）' }
          : { place, ...geo, source: 'unavailable', days: [], note: '天气服务暂不可用' };
      }
    }
  } catch {
    result = { place, latitude: null, longitude: null, source: 'unavailable', days: [], note: '天气服务暂不可用' };
  }

  cache.set(cacheKey, { value: result, expireAt: Date.now() + (result.source === 'unavailable' ? 0 : CACHE_TTL_MS) });
  return result;
}

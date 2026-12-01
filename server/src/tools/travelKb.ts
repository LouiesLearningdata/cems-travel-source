/**
 * 全球旅行知识库（server 侧只读）。
 * 数据来源：`config.travelKbDir` 下的 destinations/festivals/countries.json
 * （默认指向前端静态数据目录）。用于给地区推荐注入「节庆 / 最佳月份 / 出行提醒」上下文。
 * 目录缺失或读取失败时静默降级（返回空上下文，推荐仍可由 LLM 完成）。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';

export interface TravelPlace {
  name: string;
  city: string;
  country: string;
  lat: number | null;
  lon: number | null;
  category?: string;
  tags?: string[];
  intro?: string;
  /** 最佳出行月份描述（自然语言，如「4-10 月」） */
  best?: string;
}
export interface TravelFestival {
  name: string;
  country: string;
  city: string;
  national: boolean;
  months: number[];
}
export interface TravelCountry {
  name: string;
  nameEn: string;
  lat: number;
  lon: number;
}

interface KbData {
  places: TravelPlace[];
  festivals: TravelFestival[];
  countries: TravelCountry[];
}

let cache: KbData | null = null;

async function loadJson<T>(file: string): Promise<T | null> {
  const dir = config.travelKbDir;
  if (!dir) return null;
  try {
    const raw = await readFile(path.resolve(dir, file), 'utf-8');
    return JSON.parse(raw) as T;
  } catch (error) {
    console.warn(`[travelKb] 读取 ${file} 失败（将降级）:`, (error as Error).message);
    return null;
  }
}

export async function loadTravelKb(): Promise<KbData> {
  if (cache) return cache;
  const [places, festivals, countries] = await Promise.all([
    loadJson<TravelPlace[]>('destinations.json'),
    loadJson<TravelFestival[]>('festivals.json'),
    loadJson<TravelCountry[]>('countries.json'),
  ]);
  cache = { places: places || [], festivals: festivals || [], countries: countries || [] };
  return cache;
}

function norm(s: string | undefined | null): string {
  return (s || '').toLowerCase().trim();
}

/**
 * 为某目的地构造知识库上下文文本（用于注入推荐 prompt）。
 * 匹配策略：目的地名/城市/国家命中 places，再关联同城市/国家的节庆。
 * 无匹配时返回空字符串。
 */
export async function buildKbContext(destination: string): Promise<string> {
  const kb = await loadTravelKb();
  if (!kb.places.length) return '';

  const q = norm(destination);
  if (!q) return '';

  // 目的地匹配（名称/城市/国家包含关系）
  const matched = kb.places.filter((p) => {
    const hay = `${norm(p.name)} ${norm(p.city)} ${norm(p.country)}`;
    return hay.includes(q) || (p.city && q.includes(norm(p.city)));
  });
  if (!matched.length) return '';

  const cities = new Set(matched.map((p) => p.city).filter(Boolean));
  const countries = new Set(matched.map((p) => p.country).filter(Boolean));

  const festivals = kb.festivals.filter(
    (f) => countries.has(f.country) && (f.national || cities.has(f.city))
  );

  const bestSet = new Set(matched.map((p) => p.best).filter((b): b is string => Boolean(b)));
  const tagSet = new Set<string>();
  for (const p of matched) for (const t of p.tags || []) tagSet.add(t);

  const lines: string[] = [];
  if (countries.size) lines.push(`国家/地区：${[...countries].join('、')}`);
  if (cities.size) lines.push(`城市：${[...cities].slice(0, 8).join('、')}`);
  if (bestSet.size) lines.push(`最佳出行季节：${[...bestSet].join('；')}`);
  if (tagSet.size) lines.push(`常见标签：${[...tagSet].slice(0, 20).join('、')}`);
  if (festivals.length) {
    lines.push(
      `相关节庆：${festivals
        .slice(0, 12)
        .map((f) => `${f.name}（${(f.months || []).join('/')}月${f.national ? '·全国' : ''}）`)
        .join('、')}`
    );
  }
  // 目的地简介作为补充上下文
  const intros = matched.map((p) => p.intro).filter(Boolean).slice(0, 5);
  if (intros.length) lines.push(`目的地简介：${intros.join(' | ')}`);

  return lines.join('\n');
}

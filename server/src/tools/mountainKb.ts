/**
 * 瑞士山区知识库（server 侧只读）。
 *
 * 数据来源：`config.travelKbDir` 下的 `swiss-mountains/grisons.json`，
 * 数值字段（里程/时长/爬升/难度/坐标/轨迹）全部来自格劳宾登州官方旅游局 graubuenden.ch，
 * 度假区的天气页 / 缆车页来自各缆车公司官网（采集时已验证可访问）。
 *
 * 用途：用户规划瑞士（尤其格劳宾登）行程时，把 Pizol 这类山区徒步点作为候选注入推荐 prompt，
 * 让 Agent 能把它们排进每日行程，而不是只推荐城市景点。
 *
 * 数据缺失或读取失败时静默降级（返回空上下文，行程仍可由 LLM 完成）。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';

export interface MountainTrail {
  id: string;
  resortId: string;
  resortNameZh: string;
  nameZh: string;
  nameEn: string;
  sac: string | null;
  distanceKm: number | null;
  durationHours: number | null;
  elevationGainM: number | null;
  elevationLossM: number | null;
  highestPointM: number | null;
  liftStation: string | null;
  bestMonths: number[] | null;
  highlightsZh: string[];
  note: string | null;
  lat: number | null;
  lon: number | null;
}

export interface MountainResort {
  id: string;
  nameZh: string;
  nameLocal: string;
  townZh: string;
  canton: string;
  altBaseM: number | null;
  altTopM: number | null;
  accessZh: string;
  introZh: string;
  tags: string[];
  official: { siteUrl: string | null; weatherUrl: string | null; liftsUrl: string | null };
  trails: MountainTrail[];
}

export interface MountainKbContext {
  /** 注入推荐 prompt 的上下文文本；无匹配时为空串 */
  text: string;
  /** 命中候选（供调用方做日志/调试） */
  trails: MountainTrail[];
  matched: boolean;
}

interface KbFile {
  canton?: { nameZh?: string };
  resorts?: Array<Record<string, any>>;
}

let cache: { resorts: MountainResort[] } | null = null;

/** 判定本次行程是否涉及瑞士 / 格劳宾登（含具体度假区与城镇名） */
const SWISS_HINTS = [
  '瑞士', 'switzerland', 'schweiz', 'suisse', 'svizzera',
  '格劳宾登', 'graubünden', 'graubunden', 'grisons', 'grigioni',
  '库尔', 'chur', '圣莫里茨', 'st. moritz', 'st moritz', 'stmoritz',
  '达沃斯', 'davos', '克洛斯特斯', 'klosters', '阿罗萨', 'arosa',
  '伦策海德', 'lenzerheide', '弗利姆斯', 'flims', '拉克斯', 'laax',
  '斯库奥尔', 'scuol', '蓬特雷西纳', 'pontresina', '萨姆瑙恩', 'samnaun',
  '瓦尔斯', 'vals', '萨菲恩', 'safien', '菲利苏尔', 'filisur', '贝尔金', 'berguen', 'bergün',
  '皮佐尔', 'pizol', '巴德拉加茨', 'bad ragaz', 'engadin', '恩加丁',
];

/** 体力偏好关键词：用于调整候选难度排序 */
const EASY_HINTS = ['轻松', '休闲', '家庭', '老人', '小孩', '孩子', '不累', '亲子', '新手', 'easy', 'family'];
const HARD_HINTS = ['挑战', '强度', '越野', '长线', '体力', '硬核', '登顶', 'professional', 'hard'];

async function loadKb(): Promise<{ resorts: MountainResort[] }> {
  if (cache) return cache;
  try {
    const dir = config.travelKbDir;
    if (!dir) throw new Error('未配置 TRAVEL_KB_DIR');
    const raw = await readFile(path.resolve(dir, 'swiss-mountains/grisons.json'), 'utf-8');
    const data = JSON.parse(raw) as KbFile;
    const resorts: MountainResort[] = (data.resorts || []).map((r) => ({
      id: r.id,
      nameZh: r.nameZh,
      nameLocal: r.nameLocal,
      townZh: r.townZh,
      canton: r.canton,
      altBaseM: r.altBaseM ?? null,
      altTopM: r.altTopM ?? null,
      accessZh: r.accessZh || '',
      introZh: r.introZh || '',
      tags: r.tags || [],
      official: r.official || {},
      trails: (r.trails || []).map((t: any) => ({
        id: t.id,
        resortId: r.id,
        resortNameZh: r.nameZh,
        nameZh: t.nameZh,
        nameEn: t.nameEn,
        sac: t.sac ?? null,
        distanceKm: t.distanceKm ?? null,
        durationHours: t.durationHours ?? null,
        elevationGainM: t.elevationGainM ?? null,
        elevationLossM: t.elevationLossM ?? null,
        highestPointM: t.highestPointM ?? null,
        liftStation: t.liftStation ?? null,
        bestMonths: t.bestMonths ?? null,
        highlightsZh: t.highlightsZh || [],
        note: t.note ?? null,
        lat: t.startLat ?? null,
        lon: t.startLon ?? null,
      })),
    }));
    cache = { resorts };
    return cache;
  } catch (error) {
    console.warn('[mountainKb] 读取瑞士山区知识库失败（将降级）:', (error as Error).message);
    cache = { resorts: [] };
    return cache;
  }
}

function monthsOf(startDate: string, endDate: string): number[] {
  const out = new Set<number>();
  const s = new Date(`${startDate}T00:00:00Z`);
  const e = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return [];
  for (let d = s; d <= e; d = new Date(d.getTime() + 86_400_000)) {
    out.add(d.getUTCMonth() + 1);
  }
  return [...out];
}

const SAC_ORDER: Record<string, number> = { T1: 1, T2: 2, T3: 3 };

/**
 * 构造瑞士山区徒步候选上下文（注入行程推荐 prompt）。
 * @param destination 目的地文本
 * @param startDate / endDate 用于按最佳月份过滤
 * @param goals 用户填写的目标与偏好（用于判断体力偏好）
 * @param limit 最多注入多少条
 */
export async function buildMountainKbContext(
  destination: string,
  startDate: string,
  endDate: string,
  goals = '',
  limit = 14
): Promise<MountainKbContext> {
  const { resorts } = await loadKb();
  if (!resorts.length) return { text: '', trails: [], matched: false };

  const dest = (destination || '').toLowerCase();
  const isSwiss = SWISS_HINTS.some((h) => dest.includes(h.toLowerCase()));
  if (!isSwiss) return { text: '', trails: [], matched: false };

  const months = monthsOf(startDate, endDate);
  const goal = (goals || '').toLowerCase();
  const preferEasy = EASY_HINTS.some((h) => goal.includes(h));
  const preferHard = HARD_HINTS.some((h) => goal.includes(h));

  const scored: Array<{ trail: MountainTrail; score: number }> = [];
  for (const resort of resorts) {
    for (const trail of resort.trails) {
      let score = 0;
      // 出行月份落在最佳季节内优先
      if (months.length && trail.bestMonths?.length) {
        score += trail.bestMonths.some((m) => months.includes(m)) ? 3 : 0;
      }
      // 目的地直接点名某个度假区时，该度假区优先
      if (dest.includes(resort.nameZh) || dest.includes(resort.townZh) ||
          dest.includes(resort.id.replace(/-/g, ' '))) {
        score += 5;
      }
      // 体力偏好
      const level = SAC_ORDER[trail.sac || ''] ?? 2;
      if (preferEasy) score += level === 1 ? 3 : -level;
      else if (preferHard) score += level === 3 ? 3 : 0;
      else score += level === 2 ? 1 : 0;
      scored.push({ trail, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const picked = scored.slice(0, limit).map((s) => s.trail);
  if (!picked.length) return { text: '', trails: [], matched: false };

  const byResort = new Map<string, MountainTrail[]>();
  for (const t of picked) {
    const list = byResort.get(t.resortId) || [];
    list.push(t);
    byResort.set(t.resortId, list);
  }

  const lines: string[] = ['【瑞士山区徒步候选（格劳宾登官方数据，数值来自州旅游局 graubuenden.ch）】'];
  for (const resort of resorts) {
    const trails = byResort.get(resort.id);
    if (!trails?.length) continue;
    lines.push(
      `· ${resort.nameZh}（${resort.nameLocal}）｜${resort.townZh}｜缆车 ${resort.altBaseM ?? '?'}→${resort.altTopM ?? '?'}m｜${resort.introZh}`
    );
    for (const t of trails) {
      const bits = [
        t.sac ? `${t.sac}` : null,
        t.distanceKm != null ? `${t.distanceKm}km` : null,
        t.durationHours != null ? `${t.durationHours}h` : null,
        t.elevationGainM != null ? `+${Math.round(t.elevationGainM)}m` : null,
        t.elevationLossM != null ? `-${Math.round(t.elevationLossM)}m` : null,
        t.liftStation ? `缆车 ${t.liftStation}` : null,
      ].filter(Boolean);
      lines.push(
        `  - ${t.nameZh}（${t.nameEn}）｜${bits.join('｜')}${t.highlightsZh.length ? `｜亮点：${t.highlightsZh.join('、')}` : ''}${t.note ? `｜注意：${t.note}` : ''}｜trail_id:${t.id}`
      );
    }
  }

  return { text: lines.join('\n'), trails: picked, matched: true };
}

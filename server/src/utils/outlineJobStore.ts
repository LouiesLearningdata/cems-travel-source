/**
 * 行程大纲生成「后台任务」注册表（服务端轻量持久化）。
 *
 * 背景：行程生成需逐城市设计当地交通，推理模型耗时动辄十几分钟。
 * 若前端一直挂着 SSE，用户一切页面/刷新就断，且浏览器/网关也容易掐断连接。
 * 因此改为：**服务端后台跑任务，前端只做短轮询**。
 *   - 用户可离开页面、刷新、关掉再回来，凭 jobId 继续取进度与结果；
 *   - 任务状态落盘，服务重启后仍能读到**已完成**的结果；
 *   - 重启时仍在跑的任务无法恢复，统一标记为「中断」提示用户重来。
 *
 * 存储：单个 JSON 文件（config.outlineJobs.storeFile），
 *       落盘用「临时文件 + rename」保证原子性，写操作串行化避免读改写互相覆盖。
 */
import { promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { config } from '../config.js';
import type { Outline } from '../agent/itineraryAgent.js';

export type OutlineJobStatus = 'running' | 'done' | 'error' | 'cancelled';

export interface OutlineJob {
  id: string;
  /** Trusted authenticated owner; legacy records without an owner are inaccessible. */
  ownerUid: string;
  /** 归属提案（前端据此恢复「上次那次生成」） */
  proposalId: number | null;
  status: OutlineJobStatus;
  /** 当前阶段标识（weather / planning / images / geo / done…） */
  stage: string;
  /** 当前阶段的中文说明（前端直接展示，不含模型思考过程） */
  message: string;
  /** 生成完成时的完整大纲 */
  outline: Outline | null;
  /** 失败原因 */
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

/** 内存态：进程内唯一事实来源，避免每次轮询都读盘 */
const jobs = new Map<string, OutlineJob>();

/** 写操作串行化：避免并发「读-改-写」互相覆盖 */
let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

let loadPromise: Promise<void> | null = null;

async function readAll(): Promise<OutlineJob[]> {
  try {
    const raw = await fs.readFile(config.outlineJobs.storeFile, 'utf8');
    const data = JSON.parse(raw);
    return Array.isArray(data) ? (data as OutlineJob[]) : [];
  } catch {
    // 首次运行文件不存在、或文件损坏：都按空表处理
    return [];
  }
}

async function writeAll(rows: OutlineJob[]): Promise<void> {
  await fs.mkdir(dirname(config.outlineJobs.storeFile), { recursive: true });
  const tmp = `${config.outlineJobs.storeFile}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(rows, null, 2), 'utf8');
  await fs.rename(tmp, config.outlineJobs.storeFile);
}

/** 首次访问时载入磁盘快照：进行中的任务视为「服务重启导致中断」 */
function ensureLoaded(): Promise<void> {
  if (!loadPromise) {
    loadPromise = serialize(async () => {
      const rows = await readAll();
      const now = new Date().toISOString();
      for (const row of rows) {
        if (row.status === 'running') {
          row.status = 'error';
          row.error = '服务重启导致生成中断，请重新生成';
          row.message = '生成中断';
          row.updatedAt = now;
        }
        jobs.set(row.id, row);
      }
    });
  }
  return loadPromise;
}

/** 淘汰过期与超量记录，并同步落盘 */
async function flush(): Promise<void> {
  const now = Date.now();
  const rows = [...jobs.values()].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  const kept = rows
    .filter((row) => {
      // 进行中的任务一律保留
      if (row.status === 'running') return true;
      // 天气兜底：createdAt 缺失时不淘汰
      const ts = Date.parse(row.updatedAt || row.createdAt);
      return !Number.isFinite(ts) || now - ts <= config.outlineJobs.retentionMs;
    })
    .slice(0, config.outlineJobs.maxRecords);
  jobs.clear();
  for (const row of kept) jobs.set(row.id, row);
  await writeAll(kept);
}

/**
 * 落盘节流：图片/坐标补全会高频推进阶段（每个地点一次），
 * 每次都写盘会产生大量无意义 IO，这里合并成 ~1s 一次。
 */
let flushTimer: NodeJS.Timeout | null = null;
function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void serialize(() => flush()).catch(() => undefined);
  }, 1_000);
  flushTimer.unref?.();
}

/** 新建一个「进行中」任务 */
export async function createJob(proposalId: number | null, ownerUid: string): Promise<OutlineJob> {
  if (!ownerUid.trim()) throw new Error('生成任务缺少用户归属');
  await ensureLoaded();
  const now = new Date().toISOString();
  const job: OutlineJob = {
    id: randomUUID(),
    ownerUid,
    proposalId,
    status: 'running',
    stage: 'pending',
    message: '任务已创建，正在准备…',
    outline: null,
    error: null,
    createdAt: now,
    updatedAt: now,
  };
  jobs.set(job.id, job);
  scheduleFlush();
  return { ...job };
}

export async function getJob(id: string): Promise<OutlineJob | null> {
  await ensureLoaded();
  const job = jobs.get(id);
  return job ? { ...job } : null;
}

/** User-facing lookups fail closed for other owners and historical unowned jobs. */
export async function getOwnedJob(id: string, ownerUid: string): Promise<OutlineJob | null> {
  const job = await getJob(id);
  return ownerUid && job?.ownerUid === ownerUid ? job : null;
}

/** 某提案最近一次任务（前端找不到本地 jobId 时的兜底） */
export async function latestJobForProposal(proposalId: number, ownerUid: string): Promise<OutlineJob | null> {
  await ensureLoaded();
  let found: OutlineJob | null = null;
  for (const job of jobs.values()) {
    if (!ownerUid || job.ownerUid !== ownerUid || job.proposalId !== proposalId) continue;
    if (!found || job.createdAt > found.createdAt) found = job;
  }
  return found ? { ...found } : null;
}

/** 更新任务字段（内部使用，供 runner 推进阶段） */
export async function patchJob(
  id: string,
  patch: Partial<Omit<OutlineJob, 'id' | 'createdAt' | 'ownerUid' | 'proposalId'>>
): Promise<OutlineJob | null> {
  await ensureLoaded();
  const job = jobs.get(id);
  if (!job) return null;
  Object.assign(job, patch, { updatedAt: new Date().toISOString() });
  scheduleFlush();
  return { ...job };
}

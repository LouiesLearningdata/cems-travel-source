/**
 * 日历订阅链接登记表（服务端轻量持久化）。
 *
 * 用途：用户「直接传一个链接」导入日历时，链接本身要在后台被记下来——
 * 下次打开日程页可以一键重新同步，而不必再翻找原始订阅地址。
 *
 * 存储：单个 JSON 文件（config.calendar.storeFile），落盘用「临时文件 + rename」保证原子性。
 * 说明：本服务定位为「无 DB 依赖」，登记表是附加能力——任何读写失败都不得影响导入主流程，
 *       调用方需自行 try/catch（见 routes/calendar.ts）。
 */
import { promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { config } from '../config.js';

export interface CalendarSubscription {
  id: string;
  /** 归属用户（前端 auth.uid()），用于区分不同用户的订阅列表 */
  uid: string;
  url: string;
  /** 日历名（X-WR-CALNAME，取不到时用域名兜底） */
  calendarName: string;
  /** 首次登记时间（ISO） */
  firstSeenAt: string;
  /** 最近一次抓取时间（ISO） */
  lastFetchedAt: string;
  /** 累计抓取次数 */
  fetchCount: number;
  /** 最近一次抓到的 VEVENT 条数 */
  lastEventCount: number;
}

/** 登记表容量上限，超出后按最近抓取时间淘汰，防止文件无限增长 */
const MAX_RECORDS = 200;

/** 写操作串行化：避免并发「读-改-写」互相覆盖 */
let queue: Promise<unknown> = Promise.resolve();

function serialize<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  // 队列本身吞掉异常，否则一次失败会让后续任务全部跳过
  queue = run.catch(() => undefined);
  return run;
}

async function readAll(): Promise<CalendarSubscription[]> {
  try {
    const raw = await fs.readFile(config.calendar.storeFile, 'utf8');
    const data = JSON.parse(raw);
    return Array.isArray(data) ? (data as CalendarSubscription[]) : [];
  } catch {
    // 首次运行文件不存在、或文件损坏：都按空表处理
    return [];
  }
}

async function writeAll(rows: CalendarSubscription[]): Promise<void> {
  await fs.mkdir(dirname(config.calendar.storeFile), { recursive: true });
  const tmp = `${config.calendar.storeFile}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(rows, null, 2), 'utf8');
  await fs.rename(tmp, config.calendar.storeFile);
}

/** 登记（或刷新）一条订阅：同一 uid + url 视为同一条，累加抓取次数 */
export function recordSubscription(input: {
  uid: string;
  url: string;
  calendarName: string;
  eventCount: number;
}): Promise<CalendarSubscription> {
  return serialize(async () => {
    const rows = await readAll();
    const now = new Date().toISOString();
    let record = rows.find((r) => r.uid === input.uid && r.url === input.url);
    if (record) {
      record.calendarName = input.calendarName || record.calendarName;
      record.lastFetchedAt = now;
      record.fetchCount += 1;
      record.lastEventCount = input.eventCount;
    } else {
      record = {
        id: randomUUID(),
        uid: input.uid,
        url: input.url,
        calendarName: input.calendarName,
        firstSeenAt: now,
        lastFetchedAt: now,
        fetchCount: 1,
        lastEventCount: input.eventCount,
      };
      rows.push(record);
    }
    rows.sort((a, b) => (a.lastFetchedAt < b.lastFetchedAt ? 1 : -1));
    await writeAll(rows.slice(0, MAX_RECORDS));
    return record;
  });
}

/** 某用户的订阅列表（最近抓取时间倒序）；uid 为空时返回空列表 */
export function listSubscriptions(uid: string): Promise<CalendarSubscription[]> {
  return serialize(async () => {
    if (!uid) return [];
    const rows = await readAll();
    return rows
      .filter((r) => r.uid === uid)
      .sort((a, b) => (a.lastFetchedAt < b.lastFetchedAt ? 1 : -1));
  });
}

/** 删除订阅；返回是否确实删掉了一条 */
export function deleteSubscription(uid: string, id: string): Promise<boolean> {
  return serialize(async () => {
    const rows = await readAll();
    const kept = rows.filter((r) => !(r.uid === uid && r.id === id));
    if (kept.length === rows.length) return false;
    await writeAll(kept);
    return true;
  });
}

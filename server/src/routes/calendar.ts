import { Router } from 'express';
import { config } from '../config.js';
import { ApiError, sendError } from '../utils/http.js';
import { fetchSafe, UnsafeUrlError } from '../utils/fetchSafe.js';
import {
  deleteSubscription,
  listSubscriptions,
  recordSubscription,
} from '../utils/calendarStore.js';

export const calendarRouter = Router();

const MAX_URL_LENGTH = 2000;

/** 取日历名（X-WR-CALNAME / NAME），取不到用链接域名兜底 */
function detectCalendarName(ics: string, fallback: string): string {
  const matched = /^(?:X-WR-CALNAME|NAME)[^:]*:(.+)$/im.exec(ics);
  const name = matched?.[1]?.trim();
  return (name || fallback).slice(0, 100);
}

/** 粗略统计 VEVENT 条数（精确解析在前端，这里只用于订阅登记展示） */
function countEvents(ics: string): number {
  return (ics.match(/^BEGIN:VEVENT/gim) ?? []).length;
}

function normalizeUid(value: unknown): string {
  return String(value ?? '').trim().slice(0, 128);
}

/**
 * POST /api/calendar/fetch-url
 * body: { url: string, uid?: string }
 *
 * 服务端代理抓取用户提供的日历订阅链接（浏览器直连第三方 .ics 会被 CORS 拦截），
 * 校验是合法日历后把原文回传前端解析；同时把该链接登记进订阅表（"自动在后台记录下来"）。
 * 登记失败不影响导入主流程。
 */
calendarRouter.post('/fetch-url', async (req, res) => {
  const rawUrl = String(req.body?.url ?? '').trim();
  const uid = normalizeUid(req.body?.uid);

  if (!rawUrl) {
    res.status(400).json({ error: { code: 'bad_request', message: '请填写日历订阅链接' } });
    return;
  }
  if (rawUrl.length > MAX_URL_LENGTH) {
    res.status(400).json({ error: { code: 'bad_request', message: '链接过长' } });
    return;
  }
  if (!/^https?:\/\//i.test(rawUrl)) {
    res.status(400).json({ error: { code: 'bad_request', message: '链接需以 http:// 或 https:// 开头' } });
    return;
  }

  try {
    const fetched = await fetchSafe(rawUrl, {
      timeoutMs: config.calendar.timeoutMs,
      maxBytes: config.calendar.maxBytes,
      accept: 'text/calendar,text/plain,*/*;q=0.8',
    });

    if (fetched.status < 200 || fetched.status >= 300) {
      throw new ApiError(
        502,
        'upstream_error',
        `日历链接返回 HTTP ${fetched.status}，请确认链接是否有效`
      );
    }

    const ics = fetched.body;
    if (!/BEGIN:VCALENDAR/i.test(ics)) {
      throw new ApiError(
        422,
        'not_calendar',
        '该链接不是日历(.ics)文件：缺少 BEGIN:VCALENDAR。请确认是「订阅/导出日历」的地址，而不是课程或日历网页'
      );
    }

    const eventCount = countEvents(ics);
    // 空日历（如订阅链接已失效，部分服务端仍返回 200 + 空 VCALENDAR）：直接拒绝，也不登记
    if (eventCount === 0) {
      throw new ApiError(
        422,
        'empty_calendar',
        '该链接返回的日历没有任何事件（订阅可能已失效或尚未发布），请确认订阅地址'
      );
    }
    const host = (() => {
      try {
        return new URL(fetched.finalUrl).hostname;
      } catch {
        return '日历订阅';
      }
    })();
    const calendarName = detectCalendarName(ics, host);

    // 后台登记订阅链接；失败只记日志，不阻断导入
    let subscription = null;
    if (uid) {
      try {
        subscription = await recordSubscription({
          uid,
          url: fetched.finalUrl,
          calendarName,
          eventCount,
        });
      } catch (e) {
        console.error('[calendar] 订阅登记失败:', e instanceof Error ? e.message : e);
      }
    }

    res.json({
      url: fetched.finalUrl,
      calendarName,
      eventCount,
      ics,
      subscription,
    });
  } catch (error) {
    if (error instanceof UnsafeUrlError) {
      res.status(400).json({ error: { code: 'unsafe_url', message: error.message } });
      return;
    }
    if (error instanceof ApiError) {
      sendError(res, error);
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    console.error('[calendar] 抓取日历失败:', message);
    res.status(502).json({
      error: {
        code: 'fetch_failed',
        message: `日历链接抓取失败：${message}（请确认链接可公开访问）`,
      },
    });
  }
});

/** GET /api/calendar/subscriptions?uid=xxx —— 已登记（可一键重新同步）的订阅链接 */
calendarRouter.get('/subscriptions', async (req, res) => {
  const uid = normalizeUid(req.query.uid);
  if (!uid) {
    res.status(400).json({ error: { code: 'bad_request', message: '缺少 uid' } });
    return;
  }
  try {
    res.json({ items: await listSubscriptions(uid) });
  } catch (error) {
    sendError(res, error);
  }
});

/** DELETE /api/calendar/subscriptions/:id?uid=xxx —— 移除订阅登记 */
calendarRouter.delete('/subscriptions/:id', async (req, res) => {
  const uid = normalizeUid(req.query.uid);
  const id = String(req.params.id ?? '').trim();
  if (!uid || !id) {
    res.status(400).json({ error: { code: 'bad_request', message: '缺少 uid 或 id' } });
    return;
  }
  try {
    const removed = await deleteSubscription(uid, id);
    if (!removed) {
      res.status(404).json({ error: { code: 'not_found', message: '订阅不存在' } });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    sendError(res, error);
  }
});

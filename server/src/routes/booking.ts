import { Router } from 'express';
import { z } from 'zod';
import { parseBookingScreenshots, parseBookingText } from '../agent/bookingParser.js';
import { queryWendao, isWendaoConfigured } from '../tools/wendao.js';
import { sendError } from '../utils/http.js';

export const bookingRouter = Router();

const ParseBodySchema = z.object({
  type: z.enum(['flight', 'hotel']),
  source_type: z.enum(['screenshot', 'text']),
  screenshots: z
    .array(
      z.object({
        base64: z.string().min(1),
        mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
      })
    )
    .max(4)
    .optional(),
  text: z.string().optional(),
});

/**
 * POST /api/booking/parse-voucher
 * 机票/酒店凭证解析（截图或文本）；失败返回 success=false + fallback_hint（不抛 500）。
 */
bookingRouter.post('/parse-voucher', async (req, res) => {
  try {
    const body = ParseBodySchema.parse(req.body ?? {});
    let result;
    if (body.source_type === 'screenshot') {
      if (!body.screenshots?.length) {
        res.status(400).json({ error: { code: 'bad_request', message: 'screenshot 通道必须提供 screenshots' } });
        return;
      }
      result = await parseBookingScreenshots(body.type, body.screenshots);
    } else {
      if (!body.text) {
        res.status(400).json({ error: { code: 'bad_request', message: 'text 通道必须提供 text' } });
        return;
      }
      result = await parseBookingText(body.type, body.text);
    }
    res.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ error: { code: 'bad_request', message: '请求体格式错误' } });
      return;
    }
    sendError(res, error);
  }
});

const SearchBodySchema = z.object({
  kind: z.enum(['flight', 'hotel']).default('flight'),
  query: z.string().min(2),
});

/**
 * POST /api/booking/search
 * 携程问道真实机票/酒店查询（后端代理，token 不下发前端）。
 * 结果仅作参考展示（用户确认后入库）；未配置/失败时降级为 available=false，不报错。
 */
bookingRouter.post('/search', async (req, res) => {
  let body;
  try {
    body = SearchBodySchema.parse(req.body ?? {});
  } catch (error) {
    res.status(400).json({ error: { code: 'bad_request', message: '请求体格式错误（query 至少 2 字）' } });
    return;
  }
  if (!isWendaoConfigured()) {
    res.json({ available: false, markdown: '', message: '携程问道未配置（缺少 WENDAO_API_KEY）' });
    return;
  }
  try {
    const markdown = await queryWendao(body.query);
    res.json({ available: true, markdown, message: '' });
  } catch (error) {
    // 降级：不打断前端流程，返回提示由用户手动录入
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[booking] 携程问道查询失败:', message);
    res.json({ available: false, markdown: '', message });
  }
});

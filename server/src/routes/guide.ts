import { Router } from 'express';
import { z } from 'zod';
import { parseGuideLink, parseGuideScreenshots, parseGuideText } from '../agent/guideParser.js';
import { sendError } from '../utils/http.js';

export const guideRouter = Router();

const BodySchema = z.object({
  source_type: z.enum(['link', 'screenshot', 'text']),
  /** source_type=link 时必填 */
  url: z.string().optional(),
  /** source_type=text 时必填 */
  text: z.string().optional(),
  /** source_type=screenshot 时必填：[{ base64, mimeType }]（不带 data: 前缀） */
  screenshots: z
    .array(
      z.object({
        base64: z.string().min(1),
        mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
      })
    )
    .max(4)
    .optional(),
});

/**
 * POST /api/guide/parse
 * 三通道统一入口；解析失败返回 success=false + fallback_hint（不抛 500）。
 */
guideRouter.post('/parse', async (req, res) => {
  try {
    const body = BodySchema.parse(req.body ?? {});
    let result;
    if (body.source_type === 'link') {
      if (!body.url) {
        res.status(400).json({ error: { code: 'bad_request', message: 'link 通道必须提供 url' } });
        return;
      }
      result = await parseGuideLink(body.url);
    } else if (body.source_type === 'screenshot') {
      if (!body.screenshots?.length) {
        res.status(400).json({ error: { code: 'bad_request', message: 'screenshot 通道必须提供 screenshots' } });
        return;
      }
      result = await parseGuideScreenshots(body.screenshots);
    } else {
      if (!body.text) {
        res.status(400).json({ error: { code: 'bad_request', message: 'text 通道必须提供 text' } });
        return;
      }
      result = await parseGuideText(body.text);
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

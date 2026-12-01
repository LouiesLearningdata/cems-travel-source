import { Router } from 'express';
import { getWeather } from '../tools/weather.js';
import { sendError } from '../utils/http.js';

export const weatherRouter = Router();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/weather?place=巴塞罗那&start=2026-10-01&end=2026-10-05
 * 返回三档：forecast（≤16 天）/ climate（气候参考）/ unavailable（降级，不抛 500）
 */
weatherRouter.get('/', (req, res) => {
  const place = String(req.query.place ?? '').trim();
  const start = String(req.query.start ?? '');
  const end = String(req.query.end ?? '');
  if (!place || !DATE_RE.test(start) || !DATE_RE.test(end)) {
    res.status(400).json({ error: { code: 'bad_request', message: '参数缺失或格式错误（需要 place/start/end，日期格式 YYYY-MM-DD）' } });
    return;
  }
  getWeather(place, start, end)
    .then((result) => res.json(result))
    .catch((error) => sendError(res, error));
});

import { Router } from 'express';
import { searchGeo } from '../tools/geocoding.js';

export const geoRouter = Router();

/**
 * GET /api/geo/search?q=&limit=
 * 地名 → 坐标（供手工添加地点、坐标补全）。地理编码失败时返回空列表（前端降级为地名搜索链接）。
 */
geoRouter.get('/search', async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  const limit = Math.min(Number(req.query.limit ?? 5) || 5, 10);
  if (!q) {
    res.json({ items: [] });
    return;
  }
  try {
    const items = await searchGeo(q, limit);
    res.json({ items });
  } catch (error) {
    console.warn('[geo] 地理编码失败:', (error as Error).message);
    res.json({ items: [] });
  }
});

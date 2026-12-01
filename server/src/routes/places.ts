import { Router } from 'express';
import { fetchPhoto, getPlaceDetail, searchNearby, searchPlace } from '../tools/places.js';

export const placesRouter = Router();

/**
 * GET /api/places?action=nearby&lat=&lon=&radius=&kind=&openNow=&limit=
 * GET /api/places?action=search&text=&lat=&lon=&biasRadius=&limit=   （文本检索 + 位置偏置）
 * GET /api/places?action=details&placeId=
 * GET /api/places?action=photo&name=places/...&w=400
 *
 * 为什么用单端点 + action：线上走 Netlify rewrite（`/api/places` → functions/places），
 * 各版本的 query 合并行为不完全一致，把动词放在 query 里可以避免 path/query 形态打架。
 * 本地由本路由承载，两端返回的字段名必须一致（见 tools/places.ts 头注释）。
 *
 * 契约要点：无论成功失败都返回 200 + 结构化结果，
 * 未配置 key（`not_configured`）与上游失败（`upstream_failed`）由前端显式提示，
 * 不静默兜底——历史教训见 /api/itinerary/ask-style 的故障排查记录。
 */
placesRouter.get('/', async (req, res) => {
  const q = req.query;
  const action = String(q.action ?? 'nearby');
  res.setHeader('Cache-Control', 'no-store');

  try {
    if (action === 'details') {
      res.json(await getPlaceDetail(String(q.placeId ?? '')));
      return;
    }
    if (action === 'photo') {
      const photo = await fetchPhoto(String(q.name ?? ''), Number(q.w) || 400);
      if (!photo) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', photo.contentType);
      res.setHeader('Cache-Control', 'no-store');
      res.end(Buffer.from(photo.body));
      return;
    }
    if (action === 'search') {
      res.json(
        await searchPlace({
          text: String(q.text ?? ''),
          lat: Number(q.lat),
          lon: Number(q.lon),
          biasRadius: Number(q.biasRadius) || 20_000,
          limit: Number(q.limit) || 5,
        })
      );
      return;
    }
    if (action === 'nearby') {
      res.json(
        await searchNearby({
          lat: Number(q.lat),
          lon: Number(q.lon),
          radius: Number(q.radius) || 1000,
          kind: String(q.kind ?? 'top_sights'),
          // '1' / 'true' 都算开启；新版 API 没有 openNow 入参，命中后由服务端用返回字段过滤
          openNow: String(q.openNow ?? '') === '1' || String(q.openNow ?? '') === 'true',
          limit: Number(q.limit) || 20,
        })
      );
      return;
    }
    res.json({ items: [], source: 'none', reason: 'unknown_action' });
  } catch (error) {
    console.error('[places] 接口异常:', (error as Error).message);
    res.json({ items: [], source: 'none', reason: 'upstream_failed' });
  }
});

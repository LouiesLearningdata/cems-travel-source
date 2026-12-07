import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { agentModelRouting } from './llm.js';
import { withRequestLocale } from './utils/requestLocale.js';

const app = express();

// CORS 白名单（配置见 .env）；本地开发放行 localhost/127.0.0.1 任意端口，生产域名走白名单
const LOCAL_DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
app.use(
  cors({
    origin(origin, callback) {
      // 允许同源/无 origin（如 curl、健康检查）
      if (!origin || config.allowedOrigins.includes(origin) || LOCAL_DEV_ORIGIN.test(origin)) {
        callback(null, true);
      } else {
        callback(new Error(`CORS 拒绝: ${origin}`));
      }
    },
  })
);

// JSON 大 body（攻略截图 base64 上传），上限 10MB
app.use(express.json({ limit: '10mb' }));
app.use((req, _res, next) => {
  const language = req.headers['accept-language'];
  if (typeof language !== 'string' || !/^(?:en|zh)(?:[-,;]|$)/i.test(language)) { next(); return; }
  withRequestLocale(language.toLowerCase().startsWith('en') ? 'en-US' : 'zh-CN', next);
});

app.get('/health', async (_req, res) => {
  const probe = async (url: string): Promise<string> => {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
      return `ok:${r.status}`;
    } catch (e) {
      const err = e as Error;
      // Network errors can contain request URLs. Never reflect a URL carrying a provider key.
      return `error:${['TimeoutError', 'AbortError'].includes(err.name) ? err.name : 'unavailable'}`;
    }
  };

  // 出网诊断：云托管容器访问境外 API（Open-Meteo）是否可达
  const outbound = await probe('https://geocoding-api.open-meteo.com/v1/search?name=Paris&count=1');
  // 地理编码诊断：后端坐标补全依赖它，部署后可据此确认 Google 是否可达 / 是否已配置
  const googleGeo = config.geocoding.googleKey
    ? await probe(
        `https://maps.googleapis.com/maps/api/geocode/json?address=Paris&key=${config.geocoding.googleKey}`
      )
    : 'unconfigured';

  res.json({
    status: 'ok',
    service: 'wondertravel-agent-server',
    version: '1.0.0',
    release: '2026-12-07-dida-callback',
    llmConfigured: Boolean(config.llm.apiKey),
    assistant: { engine: 'pi', protocol: 1, reviewBeforeWrite: true, conversationPlanning: true, models: agentModelRouting(), specialists: ['research', 'decision', 'transport', 'weather', 'tickets', 'stays', 'day_tours'] },
    routeStories: { protocol: 1, photosPerStop: 3, costs: 'daily_category_ranges', peerEvidence: 'caller_revalidated' },
    voice: { configured: Boolean(config.travel.asrAppId && config.travel.asrSecretId && config.travel.asrSecretKey), engineZh: config.travel.asrEngineZh, engineEn: config.travel.asrEngineEn },
    outbound,
    geocoding: {
      provider: config.geocoding.googleKey ? 'google' : 'nominatim',
      google: googleGeo,
    },
  });
});

// 业务路由
import { weatherRouter } from './routes/weather.js';
import { guideRouter } from './routes/guide.js';
import { itineraryRouter } from './routes/itinerary.js';
import { assistantRouter } from './routes/assistant.js';
import { bookingRouter } from './routes/booking.js';
import { geoRouter } from './routes/geo.js';
import { placesRouter } from './routes/places.js';
import { intripRouter } from './routes/intrip.js';
import { calendarRouter } from './routes/calendar.js';
import { travelRouter, startTravelWorker } from './travel/routes.js';
import { onboardingRouter } from './onboarding/routes.js';
import { didaRouter } from './dida/routes.js';

app.use('/api/weather', weatherRouter);
app.use('/api/guide', guideRouter);
app.use('/api/itinerary', itineraryRouter);
app.use('/api/assistant', assistantRouter);
app.use('/api/booking', bookingRouter);
app.use('/api/geo', geoRouter);
app.use('/api/places', placesRouter);
app.use('/api/intrip', intripRouter);
app.use('/api/calendar', calendarRouter);
app.use('/api/travel', travelRouter);
app.use('/api/onboarding', onboardingRouter);
app.use('/api/dida', didaRouter);
startTravelWorker();

app.listen(config.port, config.localTest.enabled ? '127.0.0.1' : '0.0.0.0', () => {
  console.log(`[agent-server] listening on :${config.port}`);
});

import 'dotenv/config';
import { parseLocalTestUids } from '../shared/localTest.js';

/** 环境变量集中读取（唯一出口，禁止业务代码直接读 process.env） */
function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`缺少必需的环境变量: ${name}`);
  }
  return value;
}

function optional(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

export const config = {
  port: Number(optional('PORT', '8787')),
  localTest: {
    previewDataPort: process.env.NODE_ENV !== 'production' && /^\d{4,5}$/.test(optional('LOCAL_PREVIEW_DATA_PORT','')) ? Number(optional('LOCAL_PREVIEW_DATA_PORT','0')) : 0,
    enabled: process.env.NODE_ENV !== 'production' && optional('LOCAL_TEST_MODE', '') === 'true',
    uid: optional('LOCAL_TEST_UID', ''),
    uids: process.env.LOCAL_TEST_UIDS === undefined ? undefined : parseLocalTestUids(process.env.LOCAL_TEST_UIDS),
    expiresAt: optional('LOCAL_TEST_EXPIRES_AT', ''),
  },
  travel: {
    envId: optional('CLOUDBASE_ENV_ID', 'testing-traveling-d0d6rjcec95778'),
    serviceKey: optional('CEMS_SERVICE_KEY', ''),
    asrAppId: optional('TENCENT_ASR_APP_ID', ''),
    asrSecretId: optional('TENCENT_ASR_SECRET_ID', ''),
    asrSecretKey: optional('TENCENT_ASR_SECRET_KEY', ''),
    asrEngineZh: optional('TENCENT_ASR_ENGINE_ZH', '16k_zh_en_2.0'),
    asrEngineEn: optional('TENCENT_ASR_ENGINE_EN', '16k_zh_en_2.0'),
    officialWeatherFile: optional('CEMS_OFFICIAL_WEATHER_FILE', 'data/official-weather.json'),
  },
  allowedOrigins: optional(
    'ALLOWED_ORIGINS',
    'http://localhost:5173,http://localhost:4173'
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  llm: {
    apiKey: optional('LKEAP_API_KEY', ''),
    baseUrl: optional('LKEAP_BASE_URL', 'https://api.lkeap.cloud.tencent.com/plan/v3'),
    /** 主调度模型：用户交互、工具选择、派单及最终审核。 */
    model: optional('LKEAP_MODEL', 'hy4'),
    /**
     * LLM 调用超时（毫秒）——行程生成会逐城市设计当地交通（segments/city_transport），
     * 输出体量大、耗时不可控，实测可达十几分钟。这里只做「兜底不挂死」，
     * 用户侧不再有等待上限（生成在服务端后台跑，可离开页面再回来取结果）。
     */
    timeoutMs: 1_800_000,
    /** 既有解析、抽取模块使用快模型；不承担主助手调度。 */
    fastModel: optional('LKEAP_FAST_MODEL', 'deepseek-v4.1-flash-1017'),
    /** 子 Agent 与主模型共用 baseUrl/apiKey，不静默退回主模型。 */
    subagentModel: optional('LKEAP_SUBAGENT_MODEL', 'deepseek-v4.1-flash-1017'),
    /** 快模型超时（毫秒）——轻量任务不应让用户等 5 分钟 */
    fastTimeoutMs: 90_000,
    /** LLM 失败重试次数（0 表示不重试） */
    maxRetries: 1,
  },
  vision: {
    /** 视觉模型（OpenAI 兼容协议）：主模型 hy4-preview 无视觉能力的桥接（参考 pi-vision-bridge 架构） */
    apiKey: optional('VISION_API_KEY', ''),
    baseUrl: optional('VISION_BASE_URL', 'https://llmapi.paratera.com'),
    model: optional('VISION_MODEL', 'GLM-4V-Flash'),
    timeoutMs: 60_000,
    maxRetries: 1,
  },
  /** 免费图库（可选）：景点照片在维基百科/Commons 都找不到时的保底，未配置则跳过。 */
  photos: {
    unsplashKey: optional('UNSPLASH_ACCESS_KEY', ''),
    pexelsKey: optional('PEXELS_API_KEY', ''),
    wikimediaContact: optional('WIKIMEDIA_CONTACT', ''),
  },
  /** 元宝搜索：直接调用腾讯云 SearchPro，业务只接受返回的 standard 版。 */
  yuanbao: {
    secretId: optional('YUANBAO_SEARCH_SECRET_ID', ''),
    secretKey: optional('YUANBAO_SEARCH_SECRET_KEY', ''),
    token: optional('YUANBAO_SEARCH_TOKEN', ''),
    /** API KEY 方式（Bearer），优先于 SecretId/SecretKey：https://cloud.tencent.com/document/product/1806/130615 */
    apiKey: optional('YUANBAO_SEARCH_API_KEY', ''),
  },
  /**
   * 固定汇率（2026-09-14 人民币汇率中间价快照）。
   * 记账/预订结算统一折算为 CNY 基准；长期固定，不随市场波动。
   */
  fixedRates: {
    EUR: 7.8367,
    GBP: 9.121,
    CNY: 1.0,
    /** 结算基准币种 */
    base: 'CNY',
  },
  /**
   * 携程问道（机票/酒店真实查询）。
   * 仅后端代理调用，token 不下发前端；未配置时相关能力降级。
   */
  wendao: {
    apiKey: optional('WENDAO_API_KEY', ''),
    apiUrl: optional(
      'WENDAO_API_URL',
      'https://externalcallback.ctrip.com/skills/api/crew/workbuddy/searchInfo'
    ),
    timeoutMs: 30_000,
  },
  /**
   * 地理编码（地名 / POI → 坐标）。
   * 配置 googleKey 后优先走 Google（Places Text Search → Geocoding，POI 命中率远高于 Nominatim），
   * 否则回落到免 key 的 OSM Nominatim。
   */
  geocoding: {
    /** Google Maps API key：需启用 Places API (New) 与 Geocoding API */
    googleKey: optional('GOOGLE_MAPS_KEY', ''),
    /** Nominatim 兜底地址（无 key 时默认使用） */
    baseUrl: optional('GEOCODING_BASE_URL', 'https://nominatim.openstreetmap.org/search'),
    timeoutMs: 10_000,
  },
  /**
   * 周边 POI 搜索（Google Places API New）。
   * 线上由 Netlify Function 代理（容器访问不到 Google），本地开发由 Express 路由复用 tools/places.ts。
   * 未配置 key 时对外返回 `source='none'`，由前端显式提示，不做静默降级。
   */
  places: {
    googleKey: optional('GOOGLE_MAPS_KEY', ''),
    timeoutMs: 10_000,
  },
  /**
   * 日历订阅链接导入。
   * 浏览器直连第三方 .ics 会被 CORS 拦截（如高校课表订阅），因此由服务端代理抓取。
   * 抓到的原文回传前端解析，链接本身登记到 storeFile，便于一键重新同步。
   */
  calendar: {
    /** 单次抓取超时（毫秒） */
    timeoutMs: Number(optional('CALENDAR_FETCH_TIMEOUT_MS', '15000')),
    /** 响应体上限（字节）：正常 .ics 仅几十 KB，2MB 已足够 */
    maxBytes: Number(optional('CALENDAR_MAX_BYTES', String(2 * 1024 * 1024))),
    /** 订阅登记表落盘路径（相对服务进程工作目录） */
    storeFile: optional('CALENDAR_STORE_FILE', 'data/calendar-subscriptions.json'),
  },
  /**
   * 行程大纲生成任务（后台任务）。
   * 生成耗时动辄十几分钟，不能让前端一直挂着 SSE——改为「服务端后台跑 + 前端轮询」，
   * 用户切页面 / 刷新 / 关掉再回来都能取到当前阶段与最终结果。
   * 任务记录落盘，服务重启后仍可读到已完成的结果（进行中的任务会被标记为中断）。
   */
  outlineJobs: {
    /** 任务记录落盘路径（相对服务进程工作目录） */
    storeFile: optional('OUTLINE_JOBS_FILE', 'data/outline-jobs.json'),
    /** 最多保留的任务条数（超出按更新时间淘汰） */
    maxRecords: Number(optional('OUTLINE_JOBS_MAX', '100')),
    /** 已完成任务保留时长（毫秒），默认 3 天；过期清理，避免文件无限增长 */
    retentionMs: Number(optional('OUTLINE_JOBS_RETENTION_MS', String(3 * 24 * 60 * 60 * 1000))),
  },
  /**
   * 全球旅行知识库数据目录（地区推荐的季节/节庆/提醒上下文来源）。
   * 默认指向前端静态数据目录；缺失时降级为纯 LLM 推荐。
   */
  travelKbDir: optional('TRAVEL_KB_DIR', '../client/public/data/travel'),
  /**
   * Dida flight and hotel search (search only, no booking). `file` keeps the OAuth session in
   * server/data/dida-oauth for local development; `database` keeps the site-wide session sealed in
   * cems_dida_session (live site). DIDA_TOKEN_SECRET seals it and unlocks the database functions.
   */
  dida: {
    store: optional('DIDA_STORE', 'file') === 'database' ? 'database' as const : 'file' as const,
    secret: optional('DIDA_TOKEN_SECRET', ''),
    /** The OAuth client Dida registered for us (confidential: the secret never leaves the backend). */
    clientId: optional('DIDA_CLIENT_ID', ''),
    clientSecret: optional('DIDA_CLIENT_SECRET', ''),
    /** Must match a redirect URI Dida registered: the backend's /api/dida/oauth/callback live, a loopback URL locally. */
    redirectUri: optional('DIDA_REDIRECT_URI', ''),
    /** CloudBase publishable key: lets the OAuth callback (which carries no user login) save the sealed session. */
    publicKey: optional('CLOUDBASE_PUBLISHABLE_KEY', ''),
  },
} as const;

/** 业务含义常量（与技术方案对齐） */
export const CONSTANTS = {
  /** 行程条目来源 */
  itinerarySource: { manual: 'manual', agent: 'agent' } as const,
  /** 大纲状态 */
  outlineStatus: { draft: 'draft', published: 'published' } as const,
  /** 天气数据来源 */
  weatherSource: { forecast: 'forecast', climate: 'climate', unavailable: 'unavailable' } as const,
  /** 攻略输入通道 */
  guideSourceType: { link: 'link', screenshot: 'screenshot', text: 'text' } as const,
  /** 大纲图片允许的域名（Wikimedia 官方 CDN：原图 + 缩略图） */
  imageUrlAllowDomains: ['upload.wikimedia.org', 'thumb.wikimedia.org'],
} as const;

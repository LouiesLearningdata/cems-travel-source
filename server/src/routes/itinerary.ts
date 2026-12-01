import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  adjustOutline,
  generateOutline,
  generateOutlineStream,
  OutlineSchema,
  type MemberInfoInput,
  type Outline,
  type GenerateStyleInput,
} from '../agent/itineraryAgent.js';
import { askStyle } from '../agent/styleAgent.js';
import { recommendRegionStream } from '../agent/regionAgent.js';
import { cancelOutlineJob, startOutlineJob } from '../agent/outlineJobRunner.js';
import { getOwnedJob, latestJobForProposal, type OutlineJob } from '../utils/outlineJobStore.js';
import { ApiError, sendError } from '../utils/http.js';
import { identity, pg, TravelError } from '../travel/gateway.js';

export const itineraryRouter = Router();

const MemberSchema = z.object({
  name: z.string().min(1),
  arrival_time: z.string().default(''),
  arrival_method: z.enum(['flight', 'train', 'bus', 'car', 'other']).default('other'),
  arrival_place: z.string().default(''),
  departure_time: z.string().default(''),
  departure_method: z.enum(['flight', 'train', 'bus', 'car', 'other']).default('other'),
  departure_place: z.string().default(''),
  interests: z.array(z.string()).default([]),
  notes: z.string().default(''),
});

/** 旅行风格（单选，可空） */
const StyleSchema = z.object({
  key: z.string().default(''),
  label: z.string().default(''),
  desc: z.string().default(''),
  daily_poi_count: z.number().optional(),
});

/** 住宿信息（一段入住 = 一条；members 为空表示全体成员） */
const LodgingSchema = z.object({
  name: z.string().default(''),
  address: z.string().default(''),
  check_in: z.string().default(''),
  check_out: z.string().default(''),
  members: z.array(z.string()).default([]),
  notes: z.string().default(''),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lon: z.number().min(-180).max(180).nullable().optional(),
});

const GenerateBodySchema = z.object({
  destination: z.string().min(1),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  goals: z.string().default(''),
  guide: z.unknown().nullable().default(null),
  members: z.array(MemberSchema).default([]),
  /** 旅行风格（新增，可空；向后兼容） */
  style: StyleSchema.nullable().default(null),
  /** 用户勾选的必含地点（新增，可空） */
  selectedPois: z.array(z.string()).default([]),
  /** 住宿安排（新增，可空；向后兼容） */
  lodging: z.array(LodgingSchema).nullable().default(null),
});

function toStyleInput(style: z.infer<typeof StyleSchema> | null): GenerateStyleInput | undefined {
  if (!style) return undefined;
  return { key: style.key, label: style.label, desc: style.desc, dailyPoiCount: style.daily_poi_count };
}

/** POST /api/itinerary/generate —— 生成完整旅行大纲 */
itineraryRouter.post('/generate', async (req, res) => {
  try {
    const body = GenerateBodySchema.parse(req.body ?? {});
    const members: MemberInfoInput[] = body.members;
    const outline = await generateOutline({
      destination: body.destination,
      startDate: body.startDate,
      endDate: body.endDate,
      goals: body.goals,
      guide: body.guide,
      members,
      style: toStyleInput(body.style),
      selectedPois: body.selectedPois,
      lodging: body.lodging ?? null,
    });
    res.json(outline);
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ error: { code: 'bad_request', message: '请求体格式错误' } });
      return;
    }
    sendError(res, error);
  }
});

/** POST /api/itinerary/generate-stream —— SSE 流式生成（thinking + 进度 + 结果） */
itineraryRouter.post('/generate-stream', async (req, res) => {
  let parsed;
  try {
    parsed = GenerateBodySchema.parse(req.body ?? {});
  } catch (error) {
    res.status(400).json({ error: { code: 'bad_request', message: '请求体格式错误' } });
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    for await (const evt of generateOutlineStream({
      destination: parsed.destination,
      startDate: parsed.startDate,
      endDate: parsed.endDate,
      goals: parsed.goals,
      guide: parsed.guide,
      members: parsed.members as MemberInfoInput[],
      style: toStyleInput(parsed.style),
      selectedPois: parsed.selectedPois,
      lodging: parsed.lodging ?? null,
    })) {
      send(evt.event, evt.data);
    }
  } catch (error) {
    send('error', { message: error instanceof Error ? error.message : String(error) });
  } finally {
    res.end();
  }
});

/* ---------------- 后台生成任务（推荐用法） ----------------
 *
 * 生成一份行程需要十几分钟（逐城市设计当地交通），
 * 前端不应挂长连接等待：这里改为「创建任务立刻返回 jobId + 前端短轮询」，
 * 用户切页面 / 刷新 / 关掉再回来都能继续看到阶段与结果。
 * 旧接口 /generate-stream 保留供本地调试，前端不再使用。
 */

const JobBodySchema = GenerateBodySchema.extend({
  /** 归属提案 id（前端据此找回「上次那次生成」） */
  proposalId: z.number().int().positive().safe().nullable().default(null),
});

async function jobIdentity(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'private, no-store');
  return identity(req);
}

function jobNotFound(): ApiError {
  return new ApiError(404, 'not_found', '生成任务不存在或无权访问');
}

async function requireProposalAccess(proposalId: number | null, token: string): Promise<void> {
  if (proposalId === null) return;
  // The caller's session is subject to proposal RLS. Never use a service key here.
  const rows = await pg<{ id: number | string }[]>(`/travel_proposal?id=eq.${proposalId}&select=id&limit=1`, token);
  if (!rows?.some(row => String(row.id) === String(proposalId))) throw jobNotFound();
}

function publicJob(job: OutlineJob | null): Omit<OutlineJob, 'ownerUid'> | null {
  if (!job) return null;
  const { ownerUid: _ownerUid, ...result } = job;
  return result;
}

function sendJobError(res: Response, error: unknown): void {
  if (error instanceof TravelError) {
    res.status(error.status).json({ error: {
      code: error.status === 401 ? 'login_required' : error.status === 403 ? 'forbidden' : 'access_check_failed',
      message: error.status === 401 || error.status === 403 ? '请登录后重试' : '暂时无法确认旅行访问权限，请稍后重试',
    } });
    return;
  }
  sendError(res, error);
}

/** POST /api/itinerary/jobs —— 创建后台生成任务，立即返回任务状态 */
itineraryRouter.post('/jobs', async (req, res) => {
  try {
    const { token, user } = await jobIdentity(req, res);
    const body = JobBodySchema.parse(req.body ?? {});
    await requireProposalAccess(body.proposalId, token);
    const job = await startOutlineJob(
      {
        destination: body.destination,
        startDate: body.startDate,
        endDate: body.endDate,
        goals: body.goals,
        guide: body.guide,
        members: body.members as MemberInfoInput[],
        style: toStyleInput(body.style),
        selectedPois: body.selectedPois,
        lodging: body.lodging ?? null,
      },
      body.proposalId,
      user.uid
    );
    res.json(publicJob(job));
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ error: { code: 'bad_request', message: '请求体格式错误' } });
      return;
    }
    sendJobError(res, error);
  }
});

/** GET /api/itinerary/jobs?proposalId=1 —— 该提案最近一次生成任务 */
itineraryRouter.get('/jobs', async (req, res) => {
  try {
    const { token, user } = await jobIdentity(req, res);
    const proposalId = Number(req.query.proposalId);
    if (!Number.isSafeInteger(proposalId) || proposalId <= 0) {
      res.status(400).json({ error: { code: 'bad_request', message: '缺少合法的 proposalId' } });
      return;
    }
    await requireProposalAccess(proposalId, token);
    res.json(publicJob(await latestJobForProposal(proposalId, user.uid)));
  } catch (error) {
    sendJobError(res, error);
  }
});

/** GET /api/itinerary/jobs/:id —— 轮询任务阶段 / 取最终结果 */
itineraryRouter.get('/jobs/:id', async (req, res) => {
  try {
    const { token, user } = await jobIdentity(req, res);
    const job = await getOwnedJob(String(req.params.id ?? ''), user.uid);
    if (!job) throw jobNotFound();
    await requireProposalAccess(job.proposalId, token);
    res.json(publicJob(job));
  } catch (error) {
    sendJobError(res, error);
  }
});

/** POST /api/itinerary/jobs/:id/cancel —— 用户主动取消生成 */
itineraryRouter.post('/jobs/:id/cancel', async (req, res) => {
  try {
    const { token, user } = await jobIdentity(req, res);
    const job = await getOwnedJob(String(req.params.id ?? ''), user.uid);
    if (!job) throw jobNotFound();
    await requireProposalAccess(job.proposalId, token);
    const cancelled = await cancelOutlineJob(job.id, user.uid);
    if (!cancelled) throw jobNotFound();
    res.json(publicJob(cancelled));
  } catch (error) {
    sendJobError(res, error);
  }
});

const ChatBodySchema = z.object({
  outline: OutlineSchema,
  instruction: z.string().min(1),
  history: z.array(z.string()).default([]),
});

/** POST /api/itinerary/chat —— 对当前大纲对话微调，返回修订版完整大纲 */
itineraryRouter.post('/chat', async (req, res) => {
  try {
    const body = ChatBodySchema.parse(req.body ?? {});
    const result = await adjustOutline({
      outline: body.outline as Outline,
      instruction: body.instruction,
      history: body.history,
    });
    res.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ error: { code: 'bad_request', message: '请求体格式错误（outline/instruction 必填）' } });
      return;
    }
    sendError(res, error);
  }
});

/* ---------------- 风格反问 ---------------- */

const AskStyleBodySchema = z.object({
  destination: z.string().min(1),
  goals: z.string().default(''),
  memberCount: z.number().default(0),
});

/** POST /api/itinerary/ask-style —— 生成前反问旅行风格（单选） */
itineraryRouter.post('/ask-style', async (req, res) => {
  try {
    const body = AskStyleBodySchema.parse(req.body ?? {});
    res.json(await askStyle(body));
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ error: { code: 'bad_request', message: '请求体格式错误' } });
      return;
    }
    sendError(res, error);
  }
});

/* ---------------- 地区推荐（SSE） ---------------- */

const RecommendBodySchema = z.object({
  destination: z.string().min(1),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  goals: z.string().default(''),
  style: StyleSchema.nullable().default(null),
  memberCount: z.number().default(0),
});

/** POST /api/itinerary/recommend —— 流式地区推荐（progress/thinking/done/error） */
itineraryRouter.post('/recommend', async (req, res) => {
  let parsed;
  try {
    parsed = RecommendBodySchema.parse(req.body ?? {});
  } catch (error) {
    res.status(400).json({ error: { code: 'bad_request', message: '请求体格式错误' } });
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    for await (const evt of recommendRegionStream({
      destination: parsed.destination,
      startDate: parsed.startDate,
      endDate: parsed.endDate,
      goals: parsed.goals,
      styleLabel: parsed.style?.label,
      styleDesc: parsed.style?.desc,
      dailyPoiCount: parsed.style?.daily_poi_count,
      memberCount: parsed.memberCount,
    })) {
      send(evt.event, evt.data);
    }
  } catch (error) {
    send('error', { message: error instanceof Error ? error.message : String(error) });
  } finally {
    res.end();
  }
});

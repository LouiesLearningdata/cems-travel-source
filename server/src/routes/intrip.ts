import { Router } from 'express';
import { z } from 'zod';
import { chatInTrip, listInTripTools } from '../agent/intripAgent.js';
import {identity,TravelError} from '../travel/gateway.js'
import { sendError } from '../utils/http.js';

export const intripRouter = Router();

const BodySchema = z.object({
  message: z.string().min(1),
  context: z.object({
    destination: z.string().default(''),
    date: z.string().default(''),
    dayIndex: z.number().default(0),
    here: z.object({ lat: z.number(), lon: z.number() }).nullable().optional(),
    todayPlan: z
      .array(
        z.object({
          id: z.number(),
          name: z.string(),
          lat: z.number().nullable().optional(),
          lon: z.number().nullable().optional(),
          visited: z.boolean().default(false),
          status: z.enum(['pending', 'visited', 'skipped']).optional(),
          category: z.string().max(50).optional(),
          duration: z.string().max(80).optional(),
        })
      )
      .default([]),
    progress: z.object({ done: z.number(), total: z.number() }).default({ done: 0, total: 0 }),
    city: z.string().optional(),
    plan: z.object({
      editable: z.boolean(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      localTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    }).optional(),
  }),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string() })).default([]),
  /** 前端执行上一轮 tool_calls 后回传的结果（工具循环第二轮） */
  tool_results: z
    .array(
      z.object({
        tool: z.string(),
        args: z.record(z.unknown()).optional(),
        ok: z.boolean(),
        data: z.unknown().optional(),
        error: z.string().optional(),
      })
    )
    .max(20)
    .optional(),
});

/**
 * GET /api/intrip/tools
 * 让前端拿到工具清单（含描述），便于调试面板展示「模型可用哪些地图能力」。
 */
intripRouter.get('/tools', (_req, res) => {
  res.json({ tools: listInTripTools() });
});

/** POST /api/intrip/chat —— 旅行中随行助手（LLM 决策 + 前端执行地图工具，共享任务控制器） */
intripRouter.post('/chat', async (req, res) => {
  try {
    await identity(req);
    const body = BodySchema.parse(req.body ?? {});
    const result = await chatInTrip(body.message, body.context, body.history, body.tool_results);
    res.json(result);
  } catch (error) {
    if(error instanceof TravelError){res.status(error.status).json({error:{code:'login_required',message:'请登录后重试'}});return}
    if (error instanceof z.ZodError) {
      res.status(400).json({ error: { code: 'bad_request', message: '请求体格式错误' } });
      return;
    }
    // 显式失败：不走兜底文案，前端会提示用户重试（见 docs/archive/SPEC-InTripMode.md §12）
    sendError(res, error);
  }
});

import { parseTravellerContext } from '../../shared/travellerContext.js';
import { Router } from 'express';
import { z } from 'zod';
import { chatWithAssistant } from '../agent/assistantAgent.js';
import { identity, TravelError } from '../travel/gateway.js';
import { parsePlanningDraft } from '../../shared/assistantPlanning.js';
import { assistantTools, validateTool } from '../../shared/assistant.js';
import { currentPeerEvidence } from '../travel/peerEvidence.js';

export const assistantRouter = Router();
const BodySchema = z.object({
  locale: z.enum(['zh-CN', 'en-US']).optional(),
  message: z.string().trim().min(1).max(16000),
  pageContext: z.object({
    route: z.string().max(500).default(''),
    recommendationOnly:z.boolean().optional(),
    scheduleRequest:z.boolean().optional(),
    semesterId:z.string().uuid().optional(),
    wishId:z.string().uuid().optional(),
    proposalId: z.number().int().positive().optional(),
    tripId: z.string().uuid().optional(),
    groupId: z.number().int().positive().optional(),
    proposalDestination: z.string().max(200).optional(),
    destinationId: z.enum(['swiss','barcelona','vienna','custom']).optional(),
    currentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    planningDraft: z.unknown().transform((value, ctx) => {
      try { return value === undefined ? undefined : parsePlanningDraft(value); }
      catch { ctx.addIssue({ code: z.ZodIssueCode.custom, message: '规划草稿格式不正确' }); return z.NEVER; }
    }).optional(),
  }).refine(page => [page.tripId,page.proposalId,page.semesterId].filter(Boolean).length<=1, '旅行编号不能混用'),
  history: z.array(z.object({ role: z.enum(['user','assistant']), content: z.string().max(12000) })).max(8).default([]),
  tool_results: z.array(z.object({
    tool: z.enum(assistantTools), ok: z.boolean(), data: z.unknown().optional(), error: z.string().max(500).optional(),
    args: z.record(z.unknown()).optional(),
  }).refine(result => {
    if (result.args === undefined) return true;
    try { validateTool({ tool:result.tool, args:result.args }); return true; } catch { return false; }
  })).max(24).default([]),
  traveller: z.unknown().optional().transform(parseTravellerContext),
}).refine(body => JSON.stringify(body).length <= 100000, '请求过大');

// Authenticate before paying for an LLM request. Never use the worker/admin key for assistant data.
assistantRouter.use('/chat-stream', async (req, res, next) => {
  try { await identity(req); if (!req.aborted && !res.destroyed) next(); }
  catch (error) { res.status(error instanceof TravelError ? error.status : 401).json({ error: { code: 'login_required', message: '请登录后重试' } }); }
});
assistantRouter.post('/chat', async (req, res) => {
  try {
    const body = BodySchema.parse(req.body);
    // Existing introductory interview has no access to tools or account context.
    if (!/^\/plan\/[a-zA-Z0-9-]+$/.test(body.pageContext.route) || body.pageContext.proposalId || body.pageContext.tripId || body.tool_results.length) {
      await identity(req);
    }
    if(body.tool_results.some(r=>r.tool==='search_peer_routes')) {const {token}=await identity(req);body.tool_results=await currentPeerEvidence(body.tool_results,token);}
    const result = await chatWithAssistant(body);
    res.json({ ...result, actions:[], tool_calls:[] });
  }
  catch (error) { res.status(error instanceof z.ZodError ? 400 : 502).json({ error: { code: 'assistant_error', message: error instanceof z.ZodError ? '请求内容过长或格式不正确' : '助手暂时未能完成回复，请重试' } }); }
});
assistantRouter.post('/chat-stream', async (req, res) => {
  const parsed = BodySchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { code: 'bad_request', message: '请求内容过长或格式不正确' } }); return; }
  const controller = new AbortController();
  const close = () => controller.abort();
  res.on('close', close);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  const send = (event: string, data: unknown) => { if (!res.destroyed && !controller.signal.aborted) res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n'); };
  const heartbeat = setInterval(() => { if (!res.destroyed) res.write(': keep-alive\n\n'); }, 15000);
  try {
    if(parsed.data.tool_results.some(r=>r.tool==='search_peer_routes')) {const {token}=await identity(req);parsed.data.tool_results=await currentPeerEvidence(parsed.data.tool_results,token);}
    const result = await chatWithAssistant(parsed.data, controller.signal);
    send('done', result);
  } catch {
    if (!controller.signal.aborted) send('error', { message: '助手暂时未能完成回复，请重试。尚未应用的建议不会保存。' });
  } finally {
    clearInterval(heartbeat); res.off('close', close); res.end();
  }
});

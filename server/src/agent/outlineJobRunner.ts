/**
 * 行程大纲「后台生成任务」执行器。
 *
 * 把原先「前端挂 SSE 等生成」改为「服务端后台跑 + 前端短轮询」：
 *   - 任务一启动就返回 jobId，HTTP 请求立刻结束，不受网关/浏览器超时限制；
 *   - 用户切页面 / 刷新 / 关掉再回来，凭 jobId 继续查询阶段与结果；
 *   - 支持用户主动取消（abort 底层 LLM 流与后续图片/坐标补全）。
 *
 * 注意：模型思考过程（thinking 事件）在此**直接丢弃**，只保留阶段进度，
 *      避免把冗长的推理原文暴露给用户。
 */
import { generateOutlineStream, type GenerateOutlineInput, type Outline } from './itineraryAgent.js';
import { createJob, getJob, getOwnedJob, patchJob, type OutlineJob } from '../utils/outlineJobStore.js';

/** 运行中的任务 → 取消控制器 */
const controllers = new Map<string, AbortController>();

/** 启动一个后台生成任务，立即返回任务快照（status=running） */
export async function startOutlineJob(
  input: GenerateOutlineInput,
  proposalId: number | null,
  ownerUid: string
): Promise<OutlineJob> {
  const job = await createJob(proposalId, ownerUid);
  const controller = new AbortController();
  controllers.set(job.id, controller);
  // 故意不 await：任务在后台推进，HTTP 立刻返回
  void runJob(job.id, input, controller);
  return job;
}

async function runJob(
  jobId: string,
  input: GenerateOutlineInput,
  controller: AbortController
): Promise<void> {
  let settled = false;
  try {
    for await (const evt of generateOutlineStream(input, { signal: controller.signal })) {
      if (evt.event === 'progress') {
        const data = evt.data as { stage?: string; message?: string };
        await patchJob(jobId, { stage: data.stage ?? '', message: data.message ?? '' });
      } else if (evt.event === 'done') {
        settled = true;
        await patchJob(jobId, {
          status: 'done',
          stage: 'done',
          message: '行程大纲生成完成',
          outline: evt.data as Outline,
          error: null,
        });
      } else if (evt.event === 'cancelled') {
        settled = true;
        await patchJob(jobId, { status: 'cancelled', stage: 'cancelled', message: '已取消生成' });
      } else if (evt.event === 'error') {
        settled = true;
        const data = evt.data as { message?: string };
        await patchJob(jobId, {
          status: 'error',
          stage: 'error',
          message: '生成失败',
          error: data.message ?? '生成失败',
        });
      }
      // thinking 事件：后台任务不展示模型思考过程，直接忽略
    }
  } catch (error) {
    settled = true;
    if (controller.signal.aborted) {
      await patchJob(jobId, { status: 'cancelled', stage: 'cancelled', message: '已取消生成' });
    } else {
      await patchJob(jobId, {
        status: 'error',
        stage: 'error',
        message: '生成失败',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  } finally {
    controllers.delete(jobId);
    // 兜底：生成器意外提前结束且未给出终态时，不能把任务永久留在 running
    if (!settled) {
      await patchJob(jobId, {
        status: 'error',
        stage: 'error',
        message: '生成中断',
        error: '生成进程意外结束，请重新生成',
      });
    }
  }
}

/** 取消后等待终态的最长时间（毫秒）：天气等非 LLM 步骤需等当前外呼结束 */
const CANCEL_WAIT_MS = 5_000;
const CANCEL_POLL_MS = 200;

/** 用户主动取消：abort 底层调用，等任务落到 cancelled 终态后返回 */
export async function cancelOutlineJob(jobId: string, ownerUid: string): Promise<OutlineJob | null> {
  // Check ownership before touching an in-flight controller or persisted state.
  if (!await getOwnedJob(jobId, ownerUid)) return null;
  const controller = controllers.get(jobId);
  if (!controller) {
    // 任务已结束（或服务重启后遗留）：直接把 running 标记为已取消
    const job = await getJob(jobId);
    if (job?.status === 'running') {
      await patchJob(jobId, { status: 'cancelled', stage: 'cancelled', message: '已取消生成' });
    }
    return getJob(jobId);
  }

  controller.abort(new Error('用户取消生成'));
  const deadline = Date.now() + CANCEL_WAIT_MS;
  while (Date.now() < deadline) {
    const job = await getJob(jobId);
    if (!job || job.status !== 'running') return job;
    await new Promise((resolve) => setTimeout(resolve, CANCEL_POLL_MS));
  }
  // 生成器尚未收尾（可能卡在不可中断的外呼里）：先按取消标记，避免前端一直转圈
  await patchJob(jobId, { status: 'cancelled', stage: 'cancelled', message: '已取消生成' });
  return getJob(jobId);
}

/** 任务是否仍在服务端运行（用于前端提示「后台仍在生成」） */
export function isOutlineJobRunning(jobId: string): boolean {
  return controllers.has(jobId);
}

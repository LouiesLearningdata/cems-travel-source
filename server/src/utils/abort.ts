/**
 * 取消信号工具。
 *
 * 背景：行程生成是长耗时任务（推理模型可能跑十几分钟），既需要「超时兜底」，
 * 又需要「用户主动取消」。旧运行时使用下方兼容实现。
 */

/** 组合多个 AbortSignal：任一被 abort，返回的信号即 abort；全部为空时返回 undefined */
export function combineSignals(
  ...signals: (AbortSignal | undefined | null)[]
): AbortSignal | undefined {
  const valid = signals.filter((s): s is AbortSignal => Boolean(s));
  if (valid.length === 0) return undefined;
  if (valid.length === 1) return valid[0];
  // Node 22 provides AbortSignal.any; the pinned @types/node 20 does not declare it yet.
  const any = (AbortSignal as unknown as { any?: (signals: AbortSignal[]) => AbortSignal }).any;
  if (typeof any === 'function') return any.call(AbortSignal, valid);

  const controller = new AbortController();
  const abort = (reason: unknown) => {
    if (!controller.signal.aborted) controller.abort(reason);
  };
  for (const signal of valid) {
    if (signal.aborted) {
      abort(signal.reason);
      break;
    }
    signal.addEventListener('abort', () => abort(signal.reason), { once: true });
  }
  return controller.signal;
}

/** 若信号已取消则抛出，供长循环在每一步之间主动中断 */
export function throwIfAborted(signal?: AbortSignal | null): void {
  if (signal?.aborted) {
    throw signal.reason instanceof Error ? signal.reason : new Error('已取消');
  }
}

/** 判断一个错误是否来自取消/超时中断 */
export function isAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

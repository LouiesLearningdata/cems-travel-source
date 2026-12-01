/** Keep fast page actions perceptible. Cancellation ends this feedback interval immediately. */
export async function finishAgentFeedback(startedAt: number, signal: AbortSignal): Promise<void> {
  const remaining = Math.min(1000, Math.max(0, 1000 - (performance.now() - startedAt)))
  if (!remaining || signal.aborted) return
  await new Promise<void>(resolve => {
    const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', finish); resolve() }
    const timer = setTimeout(finish, remaining)
    signal.addEventListener('abort', finish, { once:true })
    if (signal.aborted) finish()
  })
}

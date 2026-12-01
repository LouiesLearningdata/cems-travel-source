import type { AssistantAction } from '../../../server/shared/assistant'
export interface AssistantPageBridge {
  draft: () => unknown
  settle: () => Promise<unknown>
  sync: (action: AssistantAction, row: Record<string, unknown>) => void
  /** The assistant saved a new AI draft version; show it without reloading. */
  syncOutline?: (row: import('@/stores/agent').TravelOutlineRow) => void
}
const pages = new Map<number, AssistantPageBridge>()
export function registerAssistantPage(id: number, page: AssistantPageBridge): () => void {
  pages.set(id, page)
  return () => { if (pages.get(id) === page) pages.delete(id) }
}
export function assistantPage(id: number) { return pages.get(id) }

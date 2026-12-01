import { validateAction, type AssistantAction, type PageContext } from '../../../server/shared/assistant'
import { adjustOutline } from './agentApi'
import { assistantPage } from './assistantBridge'
import { useAuthStore } from '@/stores/auth'
import { useAgentStore } from '@/stores/agent'

/**
 * Revise the latest AI draft. Nothing reaches the formal itinerary: the result is saved as a
 * new draft version, which the traveller applies from the itinerary tab.
 */
export async function reviseAssistantDraft(value: AssistantAction, context: PageContext, signal: AbortSignal): Promise<{ reply: string; version: number | null }> {
  if (!useAuthStore().uid) throw new Error('请先登录')
  const action = validateAction(value, context.proposalId)
  if (action.type !== 'revise_draft') throw new Error('不支持的修改')
  const agent = useAgentStore(), row = await agent.loadOutline(action.proposalId)
  if (!row?.outline.days?.length) throw new Error('这趟旅行还没有 AI 草案，请先在 AI 规划里生成')
  signal.throwIfAborted()
  const result = await adjustOutline({ outline: row.outline, instruction: action.patch.instruction, history: [] })
  signal.throwIfAborted()
  if (!result.outline) return { reply: result.reply, version: null }
  const saved = await agent.saveOutline(action.proposalId, result.outline, row.version)
  assistantPage(action.proposalId)?.syncOutline?.(saved)
  agent.assistantRevision = { proposalId: action.proposalId, at: Date.now() }
  return { reply: result.reply, version: saved.version }
}

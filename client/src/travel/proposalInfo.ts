export interface ProposalInfo { destination: string; estimated_cost: number; note: string }
export interface ProposalInfoInput { destination: string; estimatedCost: string; note: string }
export function proposalInfoSnapshot(row: { destination: string; estimated_cost: unknown; note: string }): ProposalInfo {
  return { destination: row.destination, estimated_cost: Number(row.estimated_cost), note: row.note }
}
export function proposalInfoFromInput(input: ProposalInfoInput): ProposalInfo {
  const destination = input.destination.trim(), note = input.note.trim(), amount = input.estimatedCost.trim()
  if (!destination || Array.from(destination).length > 100) throw new Error('proposal_destination_invalid')
  if (Array.from(note).length > 300) throw new Error('proposal_note_invalid')
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(amount) || Number(amount) > 99999999.99) throw new Error('proposal_cost_invalid')
  return { destination, estimated_cost: Number(amount), note }
}
export function canEditProposalInfo(uid: string, proposal: { proposer_id: string; group_id: number | null }, owner?: { id?: number; owner_id: string } | null): boolean {
  return !!uid && (proposal.proposer_id === uid || (!!proposal.group_id && owner?.id === proposal.group_id && owner.owner_id === uid))
}

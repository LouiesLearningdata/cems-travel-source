-- INSERT ... RETURNING also checks SELECT permission. A STABLE function that
-- looks up travel_proposal cannot see the row being inserted in this statement.
-- Check the candidate row's owner directly; preserve existing participant access.
-- INSERT/UPDATE/DELETE checks, roles and RLS remain unchanged.
ALTER POLICY proposal_select ON public.travel_proposal
  USING (proposer_id = auth.uid() OR public.is_proposal_member(id));

-- Rollback (reintroduces the INSERT RETURNING bug):
-- ALTER POLICY proposal_select ON public.travel_proposal
--   USING (public.is_proposal_member(id));

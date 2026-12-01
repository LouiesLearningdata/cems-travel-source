-- 旅行提案：群成员可在组内发起旅行申请（地点、日期、费用），其他成员可接受/拒绝

CREATE TABLE IF NOT EXISTS public.travel_proposal (
  id BIGSERIAL PRIMARY KEY,
  group_id BIGINT NOT NULL,
  proposer_id TEXT NOT NULL,
  destination VARCHAR(100) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  estimated_cost NUMERIC(10, 2) NOT NULL DEFAULT 0,
  note VARCHAR(300) NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  create_time TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_proposal_group ON public.travel_proposal(group_id);
CREATE INDEX IF NOT EXISTS idx_proposal_proposer ON public.travel_proposal(proposer_id);

CREATE TABLE IF NOT EXISTS public.travel_response (
  id BIGSERIAL PRIMARY KEY,
  proposal_id BIGINT NOT NULL,
  user_id TEXT NOT NULL,
  response VARCHAR(20) NOT NULL,
  create_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(proposal_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_response_proposal ON public.travel_response(proposal_id);
CREATE INDEX IF NOT EXISTS idx_response_user ON public.travel_response(user_id);

ALTER TABLE public.travel_proposal ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS proposal_select ON public.travel_proposal;
CREATE POLICY proposal_select ON public.travel_proposal
  FOR SELECT
  TO anon, authenticated
  USING (is_group_member(group_id));

DROP POLICY IF EXISTS proposal_insert ON public.travel_proposal;
CREATE POLICY proposal_insert ON public.travel_proposal
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    proposer_id = auth.uid()
    AND is_group_member(group_id)
  );

DROP POLICY IF EXISTS proposal_update ON public.travel_proposal;
CREATE POLICY proposal_update ON public.travel_proposal
  FOR UPDATE
  TO anon, authenticated
  USING (proposer_id = auth.uid())
  WITH CHECK (proposer_id = auth.uid());

DROP POLICY IF EXISTS proposal_delete ON public.travel_proposal;
CREATE POLICY proposal_delete ON public.travel_proposal
  FOR DELETE
  TO anon, authenticated
  USING (proposer_id = auth.uid());

ALTER TABLE public.travel_response ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS response_select ON public.travel_response;
CREATE POLICY response_select ON public.travel_response
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

DROP POLICY IF EXISTS response_insert ON public.travel_response;
CREATE POLICY response_insert ON public.travel_response
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

DROP POLICY IF EXISTS response_update ON public.travel_response;
CREATE POLICY response_update ON public.travel_response
  FOR UPDATE
  TO anon, authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS response_delete ON public.travel_response;
CREATE POLICY response_delete ON public.travel_response
  FOR DELETE
  TO anon, authenticated
  USING (user_id = auth.uid());

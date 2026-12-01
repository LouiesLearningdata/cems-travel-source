-- 成员汇合信息：每个提案下每个成员的到达/离开/想玩项（单目的地）
-- 本人可写、群内可读（Agent 生成行程时由前端聚合全员信息）

CREATE TABLE IF NOT EXISTS public.trip_member_info (
  id BIGSERIAL PRIMARY KEY,
  proposal_id BIGINT NOT NULL,
  user_id TEXT NOT NULL,
  arrival_time VARCHAR(30) NOT NULL DEFAULT '',
  arrival_method VARCHAR(20) NOT NULL DEFAULT 'other',
  arrival_place VARCHAR(100) NOT NULL DEFAULT '',
  departure_time VARCHAR(30) NOT NULL DEFAULT '',
  departure_method VARCHAR(20) NOT NULL DEFAULT 'other',
  departure_place VARCHAR(100) NOT NULL DEFAULT '',
  interests JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes VARCHAR(500) NOT NULL DEFAULT '',
  create_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  update_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(proposal_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_trip_member_proposal ON public.trip_member_info(proposal_id);

ALTER TABLE public.trip_member_info
  DROP CONSTRAINT IF EXISTS trip_member_info_proposal_fk;
ALTER TABLE public.trip_member_info
  ADD CONSTRAINT trip_member_info_proposal_fk
  FOREIGN KEY (proposal_id) REFERENCES public.travel_proposal(id) ON DELETE CASCADE;

ALTER TABLE public.trip_member_info ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS trip_member_info_select ON public.trip_member_info;
CREATE POLICY trip_member_info_select ON public.trip_member_info
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

DROP POLICY IF EXISTS trip_member_info_insert ON public.trip_member_info;
CREATE POLICY trip_member_info_insert ON public.trip_member_info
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

DROP POLICY IF EXISTS trip_member_info_update ON public.trip_member_info;
CREATE POLICY trip_member_info_update ON public.trip_member_info
  FOR UPDATE
  TO anon, authenticated
  USING (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

DROP POLICY IF EXISTS trip_member_info_delete ON public.trip_member_info;
CREATE POLICY trip_member_info_delete ON public.trip_member_info
  FOR DELETE
  TO anon, authenticated
  USING (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

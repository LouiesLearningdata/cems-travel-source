-- 旅行大纲（Agent 生成）：每个提案的版本化结构化大纲（JSON），
-- 前端组件渲染富视图；群成员可读、可更新（版本递增）

CREATE TABLE IF NOT EXISTS public.travel_outline (
  id BIGSERIAL PRIMARY KEY,
  proposal_id BIGINT NOT NULL,
  version INT NOT NULL DEFAULT 1,
  outline JSONB NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  created_by TEXT NOT NULL,
  create_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  update_time TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_outline_proposal ON public.travel_outline(proposal_id);

ALTER TABLE public.travel_outline
  DROP CONSTRAINT IF EXISTS travel_outline_proposal_fk;
ALTER TABLE public.travel_outline
  ADD CONSTRAINT travel_outline_proposal_fk
  FOREIGN KEY (proposal_id) REFERENCES public.travel_proposal(id) ON DELETE CASCADE;

ALTER TABLE public.travel_outline ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS outline_select ON public.travel_outline;
CREATE POLICY outline_select ON public.travel_outline
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

DROP POLICY IF EXISTS outline_insert ON public.travel_outline;
CREATE POLICY outline_insert ON public.travel_outline
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

DROP POLICY IF EXISTS outline_update ON public.travel_outline;
CREATE POLICY outline_update ON public.travel_outline
  FOR UPDATE
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

DROP POLICY IF EXISTS outline_delete ON public.travel_outline;
CREATE POLICY outline_delete ON public.travel_outline
  FOR DELETE
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

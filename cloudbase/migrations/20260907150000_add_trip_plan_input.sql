-- AI 行程规划输入（步骤 1 团队目标 + 步骤 2 攻略解析结果）的持久化。
-- 背景：这两项此前只存在于组件内存中，关闭对话框即丢失，
-- 重新打开后 Agent 只能拿到空的目标与「无攻略」，生成质量无法保证。
-- 每个提案一行；群成员可写可读（与汇合信息一致）。

CREATE TABLE IF NOT EXISTS public.trip_plan_input (
  id BIGSERIAL PRIMARY KEY,
  proposal_id BIGINT NOT NULL,
  goals TEXT NOT NULL DEFAULT '',
  guide JSONB NULL,
  updated_by TEXT NOT NULL DEFAULT '',
  create_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  update_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(proposal_id)
);

ALTER TABLE public.trip_plan_input
  DROP CONSTRAINT IF EXISTS trip_plan_input_proposal_fk;
ALTER TABLE public.trip_plan_input
  ADD CONSTRAINT trip_plan_input_proposal_fk
  FOREIGN KEY (proposal_id) REFERENCES public.travel_proposal(id) ON DELETE CASCADE;

ALTER TABLE public.trip_plan_input ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS trip_plan_input_select ON public.trip_plan_input;
CREATE POLICY trip_plan_input_select ON public.trip_plan_input
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

DROP POLICY IF EXISTS trip_plan_input_insert ON public.trip_plan_input;
CREATE POLICY trip_plan_input_insert ON public.trip_plan_input
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

DROP POLICY IF EXISTS trip_plan_input_update ON public.trip_plan_input;
CREATE POLICY trip_plan_input_update ON public.trip_plan_input
  FOR UPDATE
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

DROP POLICY IF EXISTS trip_plan_input_delete ON public.trip_plan_input;
CREATE POLICY trip_plan_input_delete ON public.trip_plan_input
  FOR DELETE
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

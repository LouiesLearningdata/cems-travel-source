-- 为旅行提案添加共享计划链接字段，允许群成员在行程安排中放置外部共享计划超链接

ALTER TABLE public.travel_proposal
  ADD COLUMN IF NOT EXISTS share_link VARCHAR(500) NOT NULL DEFAULT '';

-- 放宽更新策略：允许群成员更新提案（用于协作编辑共享链接）
DROP POLICY IF EXISTS proposal_update ON public.travel_proposal;
CREATE POLICY proposal_update ON public.travel_proposal
  FOR UPDATE
  TO anon, authenticated
  USING (is_group_member(group_id))
  WITH CHECK (is_group_member(group_id));

-- 出行人数：允许在规划器里手动覆盖群成员数（NULL 表示取群成员数）。
-- 对应「人数要能够修改」需求；与同表 style/recommendation/selected_pois 扩展保持一致的向后兼容策略。

ALTER TABLE public.trip_plan_input ADD COLUMN IF NOT EXISTS member_count INTEGER NULL;

COMMENT ON COLUMN public.trip_plan_input.member_count IS '手动指定的出行人数；NULL 表示取群成员数';

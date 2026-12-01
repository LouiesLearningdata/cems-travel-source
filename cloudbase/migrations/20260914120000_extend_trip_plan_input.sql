-- trip_plan_input 扩展：旅行风格 + 地区推荐结果 + 用户勾选 POI（均为可空/带默认，向后兼容）。
-- 对应需求分析报告 CP-04；技术方案 §A/CP-04。

ALTER TABLE public.trip_plan_input ADD COLUMN IF NOT EXISTS style JSONB NULL;
ALTER TABLE public.trip_plan_input ADD COLUMN IF NOT EXISTS recommendation JSONB NULL;
ALTER TABLE public.trip_plan_input ADD COLUMN IF NOT EXISTS selected_pois JSONB NOT NULL DEFAULT '[]'::jsonb;

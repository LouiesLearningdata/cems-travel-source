-- 住宿信息：一段入住 = 一条（name / address / check_in / check_out / members / notes）
-- Agent 生成行程时会结合住宿位置编排每日出发/返回与换城衔接
ALTER TABLE public.trip_plan_input
  ADD COLUMN IF NOT EXISTS lodging JSONB NULL;

-- travel_itinerary 扩展：支持 Agent 生成的结构化条目（向后兼容）
--   detail：结构化详情（地点描述/图片/游玩时长等 JSON，agent 条目使用；手工条目为 NULL）
--   source：来源 manual（手工）| agent（AI 生成），旧数据默认 manual

ALTER TABLE public.travel_itinerary
  ADD COLUMN IF NOT EXISTS detail JSONB NULL;
ALTER TABLE public.travel_itinerary
  ADD COLUMN IF NOT EXISTS source VARCHAR(10) NOT NULL DEFAULT 'manual';

CREATE INDEX IF NOT EXISTS idx_itinerary_source ON public.travel_itinerary(proposal_id, source);

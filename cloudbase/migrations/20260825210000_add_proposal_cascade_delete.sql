-- 优化：旅行提案删除时级联删除关联响应，并添加外键约束

-- 先清理可能存在的孤儿响应数据（proposal 已被删除的响应）
DELETE FROM public.travel_response
WHERE proposal_id NOT IN (SELECT id FROM public.travel_proposal);

-- 添加外键约束，级联删除
ALTER TABLE public.travel_response
  DROP CONSTRAINT IF EXISTS travel_response_proposal_fk;

ALTER TABLE public.travel_response
  ADD CONSTRAINT travel_response_proposal_fk
  FOREIGN KEY (proposal_id) REFERENCES public.travel_proposal(id) ON DELETE CASCADE;

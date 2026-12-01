-- 旅行提案 → 个人日程 / 忙碌格 的自动同步
--
-- 背景：travel_proposal 此前只作为提案存在，不会写入 user_schedule / schedule_busy。
-- 结果：成员在自己日历上能看到旅程覆盖层（纯前端按提案渲染），
--       但其它群组读 schedule_busy 时看不到这些日期，误以为他空闲。
-- 目标：旅程一经发起/接受，就落为真实日程 + 脱敏忙碌格，
--       从而在所有群组中都能看到“这些日子忙碌”，但提案本身仍按群隔离。

-- 1) 溯源字段：标记某条日程/忙碌格由哪类来源派生
--    source_type: 'manual' = 手动添加，'trip' = 由旅行提案自动生成
--    source_id  : source_type='trip' 时为 travel_proposal.id
ALTER TABLE public.user_schedule
  ADD COLUMN IF NOT EXISTS source_type VARCHAR(20) NOT NULL DEFAULT 'manual';
ALTER TABLE public.user_schedule
  ADD COLUMN IF NOT EXISTS source_id BIGINT;
CREATE INDEX IF NOT EXISTS idx_schedule_source ON public.user_schedule(source_type, source_id);

ALTER TABLE public.schedule_busy
  ADD COLUMN IF NOT EXISTS source_type VARCHAR(20) NOT NULL DEFAULT 'manual';
ALTER TABLE public.schedule_busy
  ADD COLUMN IF NOT EXISTS source_id BIGINT;
CREATE INDEX IF NOT EXISTS idx_busy_source ON public.schedule_busy(source_type, source_id);

-- 2) 核心重建逻辑（内部函数，不做权限校验）
--    参与者 = 发起人 + 所有已接受者；覆盖提案起止日期的每一天，按“全天”占位。
CREATE OR REPLACE FUNCTION public.rebuild_trip_busy(p_proposal_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_start    date;
  v_end      date;
  v_dest     text;
  v_status   text;
  v_uid      text;
  v_d        date;
  v_sched_id bigint;
  v_users    int := 0;
  v_days     int := 0;
BEGIN
  SELECT start_date::date, end_date::date, destination, status
    INTO v_start, v_end, v_dest, v_status
  FROM public.travel_proposal
  WHERE id = p_proposal_id;

  IF v_start IS NULL OR v_end IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'PROPOSAL_NOT_FOUND');
  END IF;

  -- 先清掉该提案此前派生的一切：有人从 accepted 改为 rejected 时，
  -- 其派生日程必须一并消失，否则会残留幽灵忙碌。
  DELETE FROM public.schedule_busy  WHERE source_type = 'trip' AND source_id = p_proposal_id;
  DELETE FROM public.user_schedule  WHERE source_type = 'trip' AND source_id = p_proposal_id;

  FOR v_uid IN
      SELECT tp.proposer_id
        FROM public.travel_proposal tp
       WHERE tp.id = p_proposal_id
    UNION
      SELECT tr.user_id
        FROM public.travel_response tr
       WHERE tr.proposal_id = p_proposal_id
         AND tr.response = 'accepted'
  LOOP
    v_users := v_users + 1;
    v_d := v_start;
    WHILE v_d <= v_end LOOP
      INSERT INTO public.user_schedule
        (user_id, activity_name, remark, week_list, weekday, section_list,
         schedule_date, source_type, source_id)
      VALUES
        (v_uid,
         '✈️ ' || v_dest,
         '群组旅行 · ' || CASE WHEN v_status = 'confirmed' THEN '已成团' ELSE '待定' END,
         '[1]'::jsonb,
         EXTRACT(DOW FROM v_d)::smallint,
         '[0]'::jsonb,          -- 0 = 全天
         v_d,
         'trip',
         p_proposal_id)
      RETURNING id INTO v_sched_id;

      INSERT INTO public.schedule_busy
        (user_id, weekday, section, schedule_id, schedule_date, source_type, source_id)
      VALUES
        (v_uid, EXTRACT(DOW FROM v_d)::smallint, 0, v_sched_id, v_d, 'trip', p_proposal_id);

      v_days := v_days + 1;
      v_d := v_d + 1;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'users', v_users, 'days', v_days);
END;
$$;

-- 3) 对外的同步入口：只有本群成员能触发
--    以 SECURITY DEFINER 运行，用表属主身份写入，才能为所有参与者跨 RLS 落库。
CREATE OR REPLACE FUNCTION public.sync_trip_busy(p_proposal_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_group_id bigint;
BEGIN
  SELECT group_id INTO v_group_id
  FROM public.travel_proposal WHERE id = p_proposal_id;

  IF v_group_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'PROPOSAL_NOT_FOUND');
  END IF;

  IF NOT public.is_group_member(v_group_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_MEMBER');
  END IF;

  RETURN public.rebuild_trip_busy(p_proposal_id);
END;
$$;

-- 4) 仅清理某个提案的派生数据（提案被取消 / 删除后调用）
CREATE OR REPLACE FUNCTION public.clear_trip_busy(p_proposal_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_group_id bigint;
BEGIN
  SELECT group_id INTO v_group_id
  FROM public.travel_proposal WHERE id = p_proposal_id;

  -- 提案已删除时无法再校验群成员，此时只要派生数据存在就允许清理
  IF v_group_id IS NOT NULL AND NOT public.is_group_member(v_group_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_MEMBER');
  END IF;

  DELETE FROM public.schedule_busy WHERE source_type = 'trip' AND source_id = p_proposal_id;
  DELETE FROM public.user_schedule WHERE source_type = 'trip' AND source_id = p_proposal_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- 5) 全量重算（迁移回填 / 数据修复用）
CREATE OR REPLACE FUNCTION public.sync_all_trip_busy()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r       record;
  v_total int := 0;
BEGIN
  FOR r IN SELECT id FROM public.travel_proposal ORDER BY id LOOP
    PERFORM public.rebuild_trip_busy(r.id);
    v_total := v_total + 1;
  END LOOP;

  -- 清掉已不存在提案的孤儿派生数据
  DELETE FROM public.schedule_busy b
   WHERE b.source_type = 'trip'
     AND NOT EXISTS (SELECT 1 FROM public.travel_proposal tp WHERE tp.id = b.source_id);
  DELETE FROM public.user_schedule u
   WHERE u.source_type = 'trip'
     AND NOT EXISTS (SELECT 1 FROM public.travel_proposal tp WHERE tp.id = u.source_id);

  RETURN jsonb_build_object('ok', true, 'proposals', v_total);
END;
$$;

GRANT EXECUTE ON FUNCTION public.sync_trip_busy(bigint) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clear_trip_busy(bigint) TO anon, authenticated;

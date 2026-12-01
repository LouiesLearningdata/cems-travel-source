-- 旅程派生日程：整段旅程按「整天」占用（00:00–24:00），与迁移前语义一致。
-- 上一个迁移（20260905000000）把时间模型换成分钟区间，这里同步 rebuild 函数的写入字段，
-- 否则新派生的日程 start_min/end_min 为 NULL，会被 CHECK 约束拒绝。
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
         schedule_date, source_type, source_id, start_min, end_min)
      VALUES
        (v_uid,
         '✈️ ' || v_dest,
         '群组旅行 · ' || CASE WHEN v_status = 'confirmed' THEN '已成团' ELSE '待定' END,
         '[1]'::jsonb,
         EXTRACT(DOW FROM v_d)::smallint,
         '[0]'::jsonb,          -- 兼容旧列：0 = 全天
         v_d,
         'trip',
         p_proposal_id,
         0,
         1440)
      RETURNING id INTO v_sched_id;

      INSERT INTO public.schedule_busy
        (user_id, weekday, section, schedule_id, schedule_date, source_type, source_id,
         start_min, end_min)
      VALUES
        (v_uid, EXTRACT(DOW FROM v_d)::smallint, 0, v_sched_id, v_d, 'trip', p_proposal_id,
         0, 1440);

      v_days := v_days + 1;
      v_d := v_d + 1;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'users', v_users, 'days', v_days);
END;
$$;

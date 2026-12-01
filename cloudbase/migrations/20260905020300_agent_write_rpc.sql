-- Agent 写入接口。设计前提：Agent 先把「要做什么」交给用户确认，用户点头后才调用这里。
-- 安全边界：只写令牌主人自己的数据；靠 external_id 做幂等，重复执行同一指令不会插重。

-- 1) 新增 / 更新一条日程
CREATE OR REPLACE FUNCTION public.agent_upsert_schedule(
  p_token text,
  p_date date,
  p_start_min int,
  p_end_min int,
  p_activity text DEFAULT '',
  p_remark text DEFAULT '',
  p_external_id text DEFAULT NULL,
  p_schedule_id bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.agent_resolve(p_token);
  v_tz text;
  v_id bigint;
  v_offset int;
  v_weekday int;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'INVALID_TOKEN');
  END IF;
  IF p_date IS NULL OR p_start_min IS NULL OR p_end_min IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'BAD_INPUT');
  END IF;
  IF p_start_min < 0 OR p_end_min > 1440 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'OUT_OF_DAY');
  END IF;
  IF p_end_min <= p_start_min THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'END_BEFORE_START');
  END IF;

  SELECT timezone INTO v_tz FROM public.profiles WHERE uid = v_uid;
  v_tz := COALESCE(v_tz, 'Asia/Shanghai');
  v_offset := public.tz_offset_minutes(p_date, p_start_min, v_tz);
  v_weekday := EXTRACT(DOW FROM p_date)::int;

  IF p_schedule_id IS NOT NULL THEN
    UPDATE public.user_schedule
       SET activity_name = COALESCE(p_activity, activity_name),
           remark = COALESCE(p_remark, remark),
           start_min = p_start_min,
           end_min = p_end_min,
           weekday = v_weekday,
           schedule_date = p_date
     WHERE id = p_schedule_id AND user_id = v_uid
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND');
    END IF;
  ELSIF p_external_id IS NOT NULL THEN
    SELECT id INTO v_id
    FROM public.user_schedule
    WHERE user_id = v_uid AND external_id = p_external_id;
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO public.user_schedule
      (user_id, activity_name, remark, week_list, weekday, section_list,
       schedule_date, start_min, end_min, external_id, source_type)
    VALUES
      (v_uid, COALESCE(p_activity, ''), COALESCE(p_remark, ''), '[1]'::jsonb, v_weekday, '[0]'::jsonb,
       p_date, p_start_min, p_end_min, p_external_id, 'manual')
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.user_schedule
       SET activity_name = COALESCE(p_activity, activity_name),
           remark = COALESCE(p_remark, remark),
           start_min = p_start_min,
           end_min = p_end_min,
           weekday = v_weekday,
           schedule_date = p_date
     WHERE id = v_id;
  END IF;

  -- 同步脱敏忙碌格：一条日程一行，带上当天该时区的 UTC 偏移
  DELETE FROM public.schedule_busy WHERE schedule_id = v_id;
  INSERT INTO public.schedule_busy
    (user_id, weekday, section, schedule_id, schedule_date, start_min, end_min, tz_offset_minutes)
  VALUES
    (v_uid, v_weekday, 0, v_id, p_date, p_start_min, p_end_min, v_offset);

  RETURN jsonb_build_object(
    'ok', true, 'id', v_id,
    'date', to_char(p_date, 'YYYY-MM-DD'),
    'start_min', p_start_min, 'end_min', p_end_min,
    'timezone', v_tz, 'utc_offset_minutes', v_offset
  );
END;
$$;

-- 2) 删除一条日程（旅程派生的日程不允许删，需到群里取消）
CREATE OR REPLACE FUNCTION public.agent_delete_schedule(p_token text, p_schedule_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.agent_resolve(p_token);
  v_rows int;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'INVALID_TOKEN');
  END IF;

  DELETE FROM public.user_schedule
   WHERE id = p_schedule_id AND user_id = v_uid AND COALESCE(source_type, 'manual') <> 'trip';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND_OR_TRIP');
  END IF;

  DELETE FROM public.schedule_busy WHERE schedule_id = p_schedule_id;
  RETURN jsonb_build_object('ok', true, 'id', p_schedule_id);
END;
$$;

-- 3) 设置自己的时区；切换后重算全部忙碌格的偏移，避免历史数据仍按旧时区参与匹配
CREATE OR REPLACE FUNCTION public.set_my_timezone(p_timezone text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_AUTHED');
  END IF;
  IF p_timezone IS NULL OR p_timezone = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'BAD_TIMEZONE');
  END IF;

  INSERT INTO public.profiles (uid, nickname, timezone)
  VALUES (v_uid, '', p_timezone)
  ON CONFLICT (uid) DO UPDATE SET timezone = EXCLUDED.timezone;

  UPDATE public.schedule_busy b
     SET tz_offset_minutes = public.tz_offset_minutes(b.schedule_date, b.start_min, p_timezone)
   WHERE b.user_id = v_uid;

  RETURN jsonb_build_object('ok', true, 'timezone', p_timezone);
END;
$$;

GRANT EXECUTE ON FUNCTION public.agent_upsert_schedule(text, date, int, int, text, text, text, bigint) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_delete_schedule(text, bigint) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_my_timezone(text) TO anon, authenticated;

-- 修复 agent_group_free_slots：时间轴是 timestamptz，区间类型必须用 tstzrange / tstzmultirange，
-- 之前误用 tsrange（不带时区）导致调用报 42883。

CREATE OR REPLACE FUNCTION public.agent_group_free_slots(
  p_token text,
  p_group_id bigint,
  p_from date,
  p_to date,
  p_min_minutes int DEFAULT 60
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.agent_resolve(p_token);
  v_tz text;
  v_members text[];
  v_member_count int;
  v_day date;
  v_free tstzmultirange;
  v_days jsonb := '[]'::jsonb;
  v_slots jsonb;
  v_busy_count int;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'INVALID_TOKEN');
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'BAD_RANGE');
  END IF;
  -- 必须是本群成员：防止拿自己的令牌去扫别的群
  IF NOT EXISTS (
    SELECT 1 FROM public.group_member WHERE group_id = p_group_id AND user_id = v_uid
  ) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_MEMBER');
  END IF;

  SELECT timezone INTO v_tz FROM public.profiles WHERE uid = v_uid;
  v_tz := COALESCE(v_tz, 'Asia/Shanghai');

  SELECT array_agg(m.user_id), count(*)
    INTO v_members, v_member_count
  FROM public.group_member m
  WHERE m.group_id = p_group_id;

  FOR v_day IN SELECT g::date FROM generate_series(p_from, p_to, '1 day') g LOOP
    DECLARE
      v_from_ts timestamptz := public.to_utc_ts(v_day, 0, v_tz);
      v_to_ts timestamptz := public.to_utc_ts(v_day, 1440, v_tz);
    BEGIN
      WITH busy AS (
        SELECT public.to_utc_ts(b.schedule_date, b.start_min, COALESCE(p.timezone, 'Asia/Shanghai')) AS s,
               public.to_utc_ts(b.schedule_date, b.end_min, COALESCE(p.timezone, 'Asia/Shanghai')) AS e
        FROM public.schedule_busy b
        LEFT JOIN public.profiles p ON p.uid = b.user_id
        WHERE b.user_id = ANY(v_members)
      ),
      clipped AS (
        SELECT GREATEST(s, v_from_ts) AS s, LEAST(e, v_to_ts) AS e
        FROM busy
        WHERE s < v_to_ts AND e > v_from_ts
      )
      SELECT COALESCE(
        (SELECT tstzmultirange(tstzrange(v_from_ts, v_to_ts, '[)')) - range_agg(tstzrange(s, e, '[)')) FROM clipped),
        tstzmultirange(tstzrange(v_from_ts, v_to_ts, '[)'))
      ) INTO v_free;

      SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
          'start_utc', to_char(lower(r) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"'),
          'end_utc', to_char(upper(r) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"'),
          'start_local', to_char(lower(r) AT TIME ZONE v_tz, 'HH24:MI'),
          'end_local', to_char(upper(r) AT TIME ZONE v_tz, 'HH24:MI'),
          'minutes', (EXTRACT(EPOCH FROM (upper(r) - lower(r))) / 60)::int
        ) ORDER BY lower(r)
      ), '[]'::jsonb)
      INTO v_slots
      FROM unnest(v_free) r
      WHERE (EXTRACT(EPOCH FROM (upper(r) - lower(r))) / 60)::int >= GREATEST(COALESCE(p_min_minutes, 0), 0);

      SELECT count(DISTINCT b.user_id) INTO v_busy_count
      FROM public.schedule_busy b
      WHERE b.user_id = ANY(v_members) AND b.schedule_date = v_day;

      v_days := v_days || jsonb_build_object(
        'date', to_char(v_day, 'YYYY-MM-DD'),
        'free', v_slots,
        'busy_member_count', COALESCE(v_busy_count, 0),
        'member_count', v_member_count
      );
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'group_id', p_group_id,
    'timezone', v_tz,
    'member_count', v_member_count,
    'min_minutes', COALESCE(p_min_minutes, 60),
    'days', v_days
  );
END;
$$;

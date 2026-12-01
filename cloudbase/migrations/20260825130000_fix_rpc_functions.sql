DROP FUNCTION IF EXISTS public.perform_login(text);
DROP FUNCTION IF EXISTS public.create_group(text, text, text, text);
DROP FUNCTION IF EXISTS public.join_group(bigint, text, text);
DROP FUNCTION IF EXISTS public.match_free_time(bigint);

CREATE OR REPLACE FUNCTION public.create_group(
  p_name text,
  p_desc text,
  p_uid text,
  p_nick text
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_code text;
  v_gid  bigint;
BEGIN
  LOOP
    v_code := '';
    SELECT string_agg(substring('ABCDEFGHJKLMNPQRSTUVWXYZ23456789' FROM (floor(random()*32)::int + 1) FOR 1), '')
      INTO v_code
      FROM generate_series(1, 6);
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.group_info WHERE invite_code = v_code);
  END LOOP;
  INSERT INTO public.group_info (name, description, owner_id, invite_code)
  VALUES (p_name, p_desc, p_uid, v_code)
  RETURNING id INTO v_gid;
  INSERT INTO public.group_member (group_id, user_id, nick)
  VALUES (v_gid, p_uid, p_nick);
  INSERT INTO public.profiles (id, nick)
  VALUES (p_uid, p_nick)
  ON CONFLICT (id) DO UPDATE SET nick = EXCLUDED.nick;
  RETURN v_gid;
END;
$$;

CREATE OR REPLACE FUNCTION public.join_group(
  p_group_id bigint,
  p_uid text,
  p_nick text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_code text;
BEGIN
  SELECT invite_code INTO v_code FROM public.group_info WHERE id = p_group_id;
  IF v_code IS NULL THEN
    RAISE EXCEPTION 'GROUP_NOT_FOUND';
  END IF;
  INSERT INTO public.group_member (group_id, user_id, nick)
  VALUES (p_group_id, p_uid, p_nick)
  ON CONFLICT (group_id, user_id) DO UPDATE SET nick = EXCLUDED.nick;
  INSERT INTO public.profiles (id, nick)
  VALUES (p_uid, p_nick)
  ON CONFLICT (id) DO UPDATE SET nick = EXCLUDED.nick;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.match_free_time(p_group_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  member_uids text[];
  result      jsonb;
BEGIN
  SELECT array_agg(user_id) INTO member_uids
  FROM public.group_member
  WHERE group_id = p_group_id;
  IF member_uids IS NULL OR array_length(member_uids, 1) IS NULL THEN
    RETURN jsonb_build_object('freeByWeekday', jsonb_build_array(), 'freeCount', 0);
  END IF;
  WITH slots AS (
    SELECT wd.v AS weekday, sec.v AS section
    FROM generate_series(0, 6) wd(v)
    CROSS JOIN generate_series(0, 12) sec(v)
  )
  SELECT jsonb_agg(
           jsonb_build_object(
             'weekday', s.weekday,
             'sections', (
               SELECT jsonb_agg(s2.section)
               FROM slots s2
               WHERE s2.weekday = s.weekday
                 AND NOT EXISTS (
                   SELECT 1 FROM public.schedule_busy b
                   WHERE b.user_id = ANY(member_uids)
                     AND b.weekday = s2.weekday
                     AND b.section = s2.section
                 )
             )
           )
         )
  INTO result
  FROM (SELECT DISTINCT weekday FROM slots ORDER BY weekday) s;
  RETURN jsonb_build_object(
    'freeByWeekday', COALESCE(result, jsonb_build_array()),
    'freeCount', (
      SELECT count(*) FROM (
        SELECT 1 FROM (
          SELECT wd.v AS weekday, sec.v AS section
          FROM generate_series(0, 6) wd(v), generate_series(0, 12) sec(v)
        ) all_slots
        WHERE NOT EXISTS (
          SELECT 1 FROM public.schedule_busy b
          WHERE b.user_id = ANY(member_uids)
            AND b.weekday = all_slots.weekday
            AND b.section = all_slots.section
        )
      ) t
    )
  );
END;
$$;

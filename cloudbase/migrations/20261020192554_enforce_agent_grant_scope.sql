-- Enforce the scope selected when an external Agent grant is issued.
-- Review-only local migration: applying it is a separate deployment step.
-- Existing RPC signatures, ownership checks and response shapes stay unchanged.
-- A write attempted with a read-only grant returns the existing INVALID_TOKEN
-- response before touching business data. Revoked/expired grants still fail.
BEGIN;

-- The required scope has no DEFAULT: existing one-argument callers keep using
-- the read-compatible overload below. One lookup checks and records usage only
-- when the token satisfies every requirement.
CREATE OR REPLACE FUNCTION public.agent_resolve(p_token text, p_required_scope text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text;
BEGIN
  IF p_token IS NULL OR p_token = '' THEN RETURN NULL; END IF;
  IF p_required_scope IS NULL OR p_required_scope NOT IN ('read', 'read_write') THEN
    RETURN NULL;
  END IF;

  UPDATE public.agent_grants
     SET last_used_at = now()
   WHERE token_hash = encode(sha256(p_token::bytea), 'hex')
     AND revoked_at IS NULL
     AND (expires_at IS NULL OR expires_at > now())
     AND scope IN ('read', 'read_write')
     AND (p_required_scope = 'read' OR scope = 'read_write')
  RETURNING user_id INTO v_uid;
  RETURN v_uid;
END;
$$;

-- This overload is internal to the SECURITY DEFINER RPCs. Do not expose a new
-- helper RPC to browser/anonymous callers. Existing function ACLs are retained.
REVOKE ALL ON FUNCTION public.agent_resolve(text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.agent_resolve(p_token text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN public.agent_resolve(p_token, 'read');
END;
$$;

-- Replace all six token-backed business writers explicitly. Their bodies are
-- copied from the latest preceding migrations with only the resolver call changed.
-- Future write RPCs must request read_write from the same resolver.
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
  v_uid text := public.agent_resolve(p_token, 'read_write');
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

CREATE OR REPLACE FUNCTION public.agent_delete_schedule(p_token text, p_schedule_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.agent_resolve(p_token, 'read_write');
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

CREATE OR REPLACE FUNCTION public.agent_add_itinerary(
  p_token text, p_proposal_id bigint, p_date date, p_category text, p_content text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.agent_resolve(p_token, 'read_write');
  v_id bigint;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'INVALID_TOKEN'); END IF;
  IF p_category NOT IN ('attraction','food','accommodation','transport','note') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'BAD_CATEGORY');
  END IF;
  IF COALESCE(btrim(p_content), '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'EMPTY_CONTENT');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.travel_proposal WHERE id = p_proposal_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND');
  END IF;
  IF NOT public.is_proposal_member_uid(p_proposal_id, v_uid) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_MEMBER');
  END IF;

  INSERT INTO public.travel_itinerary (proposal_id, itinerary_date, category, content, sort_order)
  VALUES (p_proposal_id, p_date, p_category, btrim(p_content), (EXTRACT(EPOCH FROM now())::bigint % 10000))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id, 'proposal_id', p_proposal_id,
                            'date', to_char(p_date,'YYYY-MM-DD'), 'category', p_category);
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_update_share_link(p_token text, p_proposal_id bigint, p_link text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.agent_resolve(p_token, 'read_write');
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'INVALID_TOKEN'); END IF;
  IF p_link IS NOT NULL AND btrim(p_link) <> '' AND NOT (btrim(p_link) ~ '^https?://') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'BAD_LINK');
  END IF;

  UPDATE public.travel_proposal
     SET share_link = COALESCE(btrim(p_link), '')
   WHERE id = p_proposal_id AND proposer_id = v_uid
  RETURNING share_link INTO p_link;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND_OR_NOT_OWNER');
  END IF;
  RETURN jsonb_build_object('ok', true, 'proposal_id', p_proposal_id, 'share_link', p_link);
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_create_proposal(
  p_token text, p_group_id bigint, p_destination text, p_start_date date, p_end_date date,
  p_estimated_cost numeric DEFAULT 0, p_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.agent_resolve(p_token, 'read_write');
  v_id bigint;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'INVALID_TOKEN'); END IF;
  IF COALESCE(btrim(p_destination), '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'EMPTY_DESTINATION');
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'BAD_DATE_RANGE');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.group_member WHERE group_id = p_group_id AND user_id = v_uid) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_MEMBER');
  END IF;

  INSERT INTO public.travel_proposal
    (group_id, proposer_id, destination, start_date, end_date, estimated_cost, note, status)
  VALUES
    (p_group_id, v_uid, btrim(p_destination), p_start_date, p_end_date,
     COALESCE(p_estimated_cost, 0), COALESCE(p_note, ''), 'pending')
  RETURNING id INTO v_id;

  -- 发起人自己占满这些日期（直接调内部 rebuild，绕过 sync 的 is_group_member 校验，
  -- 因为 agent 鉴权不走 auth.uid()）
  PERFORM public.rebuild_trip_busy(v_id);

  RETURN jsonb_build_object('ok', true, 'id', v_id, 'group_id', p_group_id,
                            'destination', btrim(p_destination),
                            'start_date', p_start_date, 'end_date', p_end_date);
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_respond_proposal(p_token text, p_proposal_id bigint, p_response text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.agent_resolve(p_token, 'read_write');
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'INVALID_TOKEN'); END IF;
  IF p_response NOT IN ('accepted', 'rejected') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'BAD_RESPONSE');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.travel_proposal WHERE id = p_proposal_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND');
  END IF;
  IF NOT public.is_proposal_member_uid(p_proposal_id, v_uid) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_MEMBER');
  END IF;

  INSERT INTO public.travel_response (proposal_id, user_id, response)
  VALUES (p_proposal_id, v_uid, p_response)
  ON CONFLICT (proposal_id, user_id) DO UPDATE SET response = EXCLUDED.response;

  -- 接受/拒绝都重建该提案的派生日程（拒绝会清掉该用户此前派生的）
  PERFORM public.rebuild_trip_busy(p_proposal_id);

  RETURN jsonb_build_object('ok', true, 'proposal_id', p_proposal_id, 'response', p_response);
END;
$$;

COMMIT;

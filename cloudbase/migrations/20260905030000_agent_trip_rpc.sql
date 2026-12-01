-- Agent 旅行计划接口：让 Agent 能读自己参与的旅行、看某群提案、查提案详情、
-- 添加每日行程项、更新共享链接、发起提案、响应提案。
-- 一律凭令牌鉴权；写操作（发起/响应/加行程/改链接）按"人工确认后才调用"使用。

-- 1) 我参与的旅行提案（我发起的 + 我已接受的，跨所有群）
CREATE OR REPLACE FUNCTION public.agent_my_trips(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.agent_resolve(p_token);
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'INVALID_TOKEN');
  END IF;

  RETURN (
    SELECT jsonb_build_object(
      'ok', true,
      'trips', COALESCE(jsonb_agg(jsonb_build_object(
        'id', tp.id,
        'group_id', tp.group_id,
        'group_name', gi.group_name,
        'destination', tp.destination,
        'start_date', tp.start_date,
        'end_date', tp.end_date,
        'estimated_cost', tp.estimated_cost,
        'note', tp.note,
        'status', tp.status,
        'share_link', tp.share_link,
        'my_role', CASE WHEN tp.proposer_id = v_uid THEN 'proposer' ELSE 'accepter' END,
        'create_time', to_char(tp.create_time, 'YYYY-MM-DD"T"HH24:MI"Z"')
      ) ORDER BY tp.create_time DESC), '[]'::jsonb)
    )
    FROM public.travel_proposal tp
    LEFT JOIN public.group_info gi ON gi.id = tp.group_id
    WHERE tp.proposer_id = v_uid
       OR EXISTS (
         SELECT 1 FROM public.travel_response r
         WHERE r.proposal_id = tp.id AND r.user_id = v_uid AND r.response = 'accepted'
       )
  );
END;
$$;

-- 2) 某群的提案列表（含统计与我的响应）
CREATE OR REPLACE FUNCTION public.agent_group_proposals(p_token text, p_group_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.agent_resolve(p_token);
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'INVALID_TOKEN');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.group_member WHERE group_id = p_group_id AND user_id = v_uid) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_MEMBER');
  END IF;

  RETURN (
    SELECT jsonb_build_object(
      'ok', true,
      'group_id', p_group_id,
      'proposals', COALESCE(jsonb_agg(jsonb_build_object(
        'id', tp.id,
        'destination', tp.destination,
        'start_date', tp.start_date,
        'end_date', tp.end_date,
        'estimated_cost', tp.estimated_cost,
        'status', tp.status,
        'proposer_id', tp.proposer_id,
        'proposer_nick', COALESCE(p.nickname, '旅人'),
        'is_mine', tp.proposer_id = v_uid,
        'my_response', COALESCE((SELECT r.response FROM public.travel_response r WHERE r.proposal_id = tp.id AND r.user_id = v_uid), ''),
        'accepted_count', (SELECT count(*) FROM public.travel_response r WHERE r.proposal_id = tp.id AND r.response = 'accepted'),
        'rejected_count', (SELECT count(*) FROM public.travel_response r WHERE r.proposal_id = tp.id AND r.response = 'rejected'),
        'create_time', to_char(tp.create_time, 'YYYY-MM-DD"T"HH24:MI"Z"')
      ) ORDER BY tp.create_time DESC), '[]'::jsonb)
    )
    FROM public.travel_proposal tp
    LEFT JOIN public.profiles p ON p.uid = tp.proposer_id
    WHERE tp.group_id = p_group_id
  );
END;
$$;

-- 3) 提案详情（含响应名单 + 每日行程）
CREATE OR REPLACE FUNCTION public.agent_proposal_detail(p_token text, p_proposal_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.agent_resolve(p_token);
  v_group_id bigint;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'INVALID_TOKEN');
  END IF;
  SELECT group_id INTO v_group_id FROM public.travel_proposal WHERE id = p_proposal_id;
  IF v_group_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.group_member WHERE group_id = v_group_id AND user_id = v_uid) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_MEMBER');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'proposal', (
      SELECT jsonb_build_object(
        'id', tp.id, 'group_id', tp.group_id, 'destination', tp.destination,
        'start_date', tp.start_date, 'end_date', tp.end_date,
        'estimated_cost', tp.estimated_cost, 'note', tp.note, 'status', tp.status,
        'share_link', tp.share_link, 'proposer_id', tp.proposer_id,
        'proposer_nick', COALESCE(p.nickname, '旅人'),
        'my_response', COALESCE((SELECT r.response FROM public.travel_response r WHERE r.proposal_id = tp.id AND r.user_id = v_uid), '')
      )
      FROM public.travel_proposal tp
      LEFT JOIN public.profiles p ON p.uid = tp.proposer_id
      WHERE tp.id = p_proposal_id
    ),
    'responses', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'user_id', r.user_id, 'nickname', COALESCE(p.nickname, '旅人'),
        'response', r.response
      ) ORDER BY r.create_time) FROM public.travel_response r
      LEFT JOIN public.profiles p ON p.uid = r.user_id
      WHERE r.proposal_id = p_proposal_id), '[]'::jsonb),
    'itinerary', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', i.id, 'date', to_char(i.itinerary_date,'YYYY-MM-DD'),
        'category', i.category, 'content', i.content, 'sort_order', i.sort_order
      ) ORDER BY i.itinerary_date, i.sort_order) FROM public.travel_itinerary i
      WHERE i.proposal_id = p_proposal_id), '[]'::jsonb)
  );
END;
$$;

-- 4) 添加每日行程项（景点/美食/住宿/交通/备注）
CREATE OR REPLACE FUNCTION public.agent_add_itinerary(
  p_token text, p_proposal_id bigint, p_date date, p_category text, p_content text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.agent_resolve(p_token);
  v_group_id bigint;
  v_id bigint;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'INVALID_TOKEN'); END IF;
  IF p_category NOT IN ('attraction','food','accommodation','transport','note') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'BAD_CATEGORY');
  END IF;
  IF COALESCE(btrim(p_content), '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'EMPTY_CONTENT');
  END IF;
  SELECT group_id INTO v_group_id FROM public.travel_proposal WHERE id = p_proposal_id;
  IF v_group_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.group_member WHERE group_id = v_group_id AND user_id = v_uid) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_MEMBER');
  END IF;

  INSERT INTO public.travel_itinerary (proposal_id, itinerary_date, category, content, sort_order)
  VALUES (p_proposal_id, p_date, p_category, btrim(p_content), (EXTRACT(EPOCH FROM now())::bigint % 10000))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id, 'proposal_id', p_proposal_id,
                            'date', to_char(p_date,'YYYY-MM-DD'), 'category', p_category);
END;
$$;

-- 5) 更新提案的共享计划链接（仅发起人）
CREATE OR REPLACE FUNCTION public.agent_update_share_link(p_token text, p_proposal_id bigint, p_link text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.agent_resolve(p_token);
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

-- 6) 发起旅行提案（自动给发起人占满日期）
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
  v_uid text := public.agent_resolve(p_token);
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

-- 7) 响应提案（接受/拒绝）；接受则给该用户落旅程日程，拒绝则清掉之前派生的
CREATE OR REPLACE FUNCTION public.agent_respond_proposal(p_token text, p_proposal_id bigint, p_response text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.agent_resolve(p_token);
  v_group_id bigint;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'INVALID_TOKEN'); END IF;
  IF p_response NOT IN ('accepted', 'rejected') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'BAD_RESPONSE');
  END IF;
  SELECT group_id INTO v_group_id FROM public.travel_proposal WHERE id = p_proposal_id;
  IF v_group_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.group_member WHERE group_id = v_group_id AND user_id = v_uid) THEN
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

GRANT EXECUTE ON FUNCTION public.agent_my_trips(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_group_proposals(text, bigint) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_proposal_detail(text, bigint) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_add_itinerary(text, bigint, date, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_update_share_link(text, bigint, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_create_proposal(text, bigint, text, date, date, numeric, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_respond_proposal(text, bigint, text) TO anon, authenticated;

-- ============================================================
-- 个人提案与一人成团 · Agent 侧（见 SPEC-PersonalTrip.md）
--
-- agent_* 系列函数用 token 解析身份（agent_resolve(p_token)），不依赖 auth.uid()，
-- 因此统一改用 is_proposal_member_uid(proposal_id, v_uid)（见上一迁移）。
--
-- 同时修掉三处「group_id IS NULL 即视为提案不存在」的误判：
-- 个人提案的 group_id 本就为 NULL，旧逻辑会把它当作 NOT_FOUND。
--
-- 兼容性：群组提案的判定不变（群成员仍满足分支②）。
-- ============================================================

-- ============================================================
-- 1) 提案详情（含响应名单 + 每日行程）
--    变更：权限门禁改为提案参与人；返回体新增 invite_code（个人提案用）
-- ============================================================
CREATE OR REPLACE FUNCTION public.agent_proposal_detail(p_token text, p_proposal_id bigint)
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
  -- 注意：不能用 group_id IS NULL 判定不存在——个人提案的 group_id 就是 NULL
  IF NOT EXISTS (SELECT 1 FROM public.travel_proposal WHERE id = p_proposal_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND');
  END IF;
  IF NOT public.is_proposal_member_uid(p_proposal_id, v_uid) THEN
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
        'invite_code', tp.invite_code,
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

-- ============================================================
-- 2) 添加每日行程项
--    变更：权限门禁改为提案参与人
-- ============================================================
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

-- ============================================================
-- 3) 响应提案（接受/拒绝）
--    变更：权限门禁改为提案参与人；修掉 group_id IS NULL 误判
-- ============================================================
CREATE OR REPLACE FUNCTION public.agent_respond_proposal(p_token text, p_proposal_id bigint, p_response text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.agent_resolve(p_token);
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

GRANT EXECUTE ON FUNCTION public.agent_proposal_detail(text, bigint) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_add_itinerary(text, bigint, date, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_respond_proposal(text, bigint, text) TO anon, authenticated;

-- ============================================================
-- 个人提案与一人成团（见 SPEC-PersonalTrip.md）
--
--   1) travel_proposal.group_id 放开为可空，NULL = 个人提案
--   2) 新增提案邀请码 invite_code（可重置/关闭）
--   3) 新增 is_proposal_member()：提案参与人统一判定
--   4) 9 张 trip 相关表 RLS 从「本群成员」切换为「提案参与人」
--   5) 新增 join_proposal_by_code()：受邀者凭码加入
--   6) sync_trip_busy / clear_trip_busy / trip_expense_summary /
--      trip_booking_timeline 去掉「必须属于群组」的隐含假设
--
-- 兼容性：群组提案的判定不变（群成员仍满足 is_group_member 分支），
--         因此本迁移对现有群组流程是行为等价的。
-- ============================================================

-- ============================================================
-- 1. 放开群组约束
-- ============================================================
ALTER TABLE public.travel_proposal ALTER COLUMN group_id DROP NOT NULL;

-- ============================================================
-- 2. 提案邀请码
-- ============================================================
ALTER TABLE public.travel_proposal ADD COLUMN IF NOT EXISTS invite_code VARCHAR(6);

-- 仅对非空邀请码建唯一索引（历史数据与"不邀请"的提案留空）
CREATE UNIQUE INDEX IF NOT EXISTS uq_proposal_invite_code
  ON public.travel_proposal(invite_code)
  WHERE invite_code IS NOT NULL;

-- ============================================================
-- 3. 提案参与人判定（唯一收敛点）
--    ① 发起人  ② 群组成员（group_id 为 NULL 时恒 false）
--    ③ 已加入的受邀者（travel_response = accepted）
-- ============================================================
-- 3.1 按指定 uid 判定（Agent 侧用 token 解析出的 uid，不能依赖 auth.uid()）
CREATE OR REPLACE FUNCTION public.is_proposal_member_uid(p_proposal_id bigint, p_uid text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_uid IS NOT NULL AND EXISTS (
    SELECT 1
      FROM public.travel_proposal tp
     WHERE tp.id = p_proposal_id
       AND (
         tp.proposer_id = p_uid
         OR EXISTS (
              SELECT 1 FROM public.group_member gm
               WHERE gm.group_id = tp.group_id AND gm.user_id = p_uid
            )
         OR EXISTS (
              SELECT 1
                FROM public.travel_response tr
               WHERE tr.proposal_id = tp.id
                 AND tr.user_id = p_uid
                 AND tr.response = 'accepted'
            )
       )
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_proposal_member_uid(bigint, text) TO anon, authenticated;

-- 3.2 按当前登录用户判定（RLS 策略统一使用）
CREATE OR REPLACE FUNCTION public.is_proposal_member(p_proposal_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_proposal_member_uid(p_proposal_id, auth.uid());
$$;

GRANT EXECUTE ON FUNCTION public.is_proposal_member(bigint) TO anon, authenticated;

-- ============================================================
-- 4. 重建 RLS：9 张表的策略从「本群成员」切换为「提案参与人」
--    先按表清空既有策略（避免策略名不一致导致旧策略残留、与新策略形成 OR）
-- ============================================================
DO $$
DECLARE
  r record;
  t text;
  tbls text[] := ARRAY[
    'travel_proposal', 'travel_response', 'travel_itinerary', 'travel_outline',
    'trip_plan_input', 'trip_member_info', 'trip_expense', 'trip_expense_split',
    'trip_booking'
  ];
BEGIN
  FOREACH t IN ARRAY tbls LOOP
    FOR r IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, t);
    END LOOP;
  END LOOP;
END $$;

-- ---- travel_proposal ----
CREATE POLICY proposal_select ON public.travel_proposal
  FOR SELECT TO anon, authenticated
  USING (is_proposal_member(id));

CREATE POLICY proposal_insert ON public.travel_proposal
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    proposer_id = auth.uid()
    AND (group_id IS NULL OR is_group_member(group_id))
  );

CREATE POLICY proposal_update ON public.travel_proposal
  FOR UPDATE TO anon, authenticated
  USING (proposer_id = auth.uid())
  WITH CHECK (proposer_id = auth.uid());

CREATE POLICY proposal_delete ON public.travel_proposal
  FOR DELETE TO anon, authenticated
  USING (proposer_id = auth.uid());

-- ---- travel_response ----
CREATE POLICY response_select ON public.travel_response
  FOR SELECT TO anon, authenticated
  USING (is_proposal_member(proposal_id));

-- 受邀者凭码加入走 join_proposal_by_code（SECURITY DEFINER），此处只保留既有参与人
CREATE POLICY response_insert ON public.travel_response
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND is_proposal_member(proposal_id)
  );

CREATE POLICY response_update ON public.travel_response
  FOR UPDATE TO anon, authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY response_delete ON public.travel_response
  FOR DELETE TO anon, authenticated
  USING (user_id = auth.uid());

-- ---- travel_itinerary ----
CREATE POLICY itinerary_select ON public.travel_itinerary
  FOR SELECT TO anon, authenticated
  USING (is_proposal_member(proposal_id));

CREATE POLICY itinerary_insert ON public.travel_itinerary
  FOR INSERT TO anon, authenticated
  WITH CHECK (is_proposal_member(proposal_id));

CREATE POLICY itinerary_update ON public.travel_itinerary
  FOR UPDATE TO anon, authenticated
  USING (is_proposal_member(proposal_id))
  WITH CHECK (is_proposal_member(proposal_id));

CREATE POLICY itinerary_delete ON public.travel_itinerary
  FOR DELETE TO anon, authenticated
  USING (is_proposal_member(proposal_id));

-- ---- travel_outline ----
CREATE POLICY outline_select ON public.travel_outline
  FOR SELECT TO anon, authenticated
  USING (is_proposal_member(proposal_id));

CREATE POLICY outline_insert ON public.travel_outline
  FOR INSERT TO anon, authenticated
  WITH CHECK (is_proposal_member(proposal_id));

CREATE POLICY outline_update ON public.travel_outline
  FOR UPDATE TO anon, authenticated
  USING (is_proposal_member(proposal_id))
  WITH CHECK (is_proposal_member(proposal_id));

CREATE POLICY outline_delete ON public.travel_outline
  FOR DELETE TO anon, authenticated
  USING (is_proposal_member(proposal_id));

-- ---- trip_plan_input ----
CREATE POLICY trip_plan_input_select ON public.trip_plan_input
  FOR SELECT TO anon, authenticated
  USING (is_proposal_member(proposal_id));

CREATE POLICY trip_plan_input_insert ON public.trip_plan_input
  FOR INSERT TO anon, authenticated
  WITH CHECK (is_proposal_member(proposal_id));

CREATE POLICY trip_plan_input_update ON public.trip_plan_input
  FOR UPDATE TO anon, authenticated
  USING (is_proposal_member(proposal_id))
  WITH CHECK (is_proposal_member(proposal_id));

CREATE POLICY trip_plan_input_delete ON public.trip_plan_input
  FOR DELETE TO anon, authenticated
  USING (is_proposal_member(proposal_id));

-- ---- trip_member_info（读：参与人；写：本人 + 参与人）----
CREATE POLICY trip_member_info_select ON public.trip_member_info
  FOR SELECT TO anon, authenticated
  USING (is_proposal_member(proposal_id));

CREATE POLICY trip_member_info_insert ON public.trip_member_info
  FOR INSERT TO anon, authenticated
  WITH CHECK (user_id = auth.uid() AND is_proposal_member(proposal_id));

CREATE POLICY trip_member_info_update ON public.trip_member_info
  FOR UPDATE TO anon, authenticated
  USING (user_id = auth.uid() AND is_proposal_member(proposal_id))
  WITH CHECK (user_id = auth.uid() AND is_proposal_member(proposal_id));

CREATE POLICY trip_member_info_delete ON public.trip_member_info
  FOR DELETE TO anon, authenticated
  USING (user_id = auth.uid() AND is_proposal_member(proposal_id));

-- ---- trip_expense（读：参与人；写：付款人本人）----
CREATE POLICY trip_expense_select ON public.trip_expense
  FOR SELECT TO anon, authenticated
  USING (is_proposal_member(proposal_id));

CREATE POLICY trip_expense_insert ON public.trip_expense
  FOR INSERT TO anon, authenticated
  WITH CHECK (payer_id = auth.uid() AND is_proposal_member(proposal_id));

CREATE POLICY trip_expense_update ON public.trip_expense
  FOR UPDATE TO anon, authenticated
  USING (payer_id = auth.uid())
  WITH CHECK (payer_id = auth.uid());

CREATE POLICY trip_expense_delete ON public.trip_expense
  FOR DELETE TO anon, authenticated
  USING (payer_id = auth.uid());

-- ---- trip_expense_split（经 trip_expense 归属提案）----
CREATE POLICY trip_expense_split_select ON public.trip_expense_split
  FOR SELECT TO anon, authenticated
  USING (EXISTS (
    SELECT 1 FROM public.trip_expense te
     WHERE te.id = expense_id AND is_proposal_member(te.proposal_id)
  ));

CREATE POLICY trip_expense_split_insert ON public.trip_expense_split
  FOR INSERT TO anon, authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.trip_expense te
     WHERE te.id = expense_id
       AND te.payer_id = auth.uid()
       AND is_proposal_member(te.proposal_id)
  ));

CREATE POLICY trip_expense_split_update ON public.trip_expense_split
  FOR UPDATE TO anon, authenticated
  USING (EXISTS (
    SELECT 1 FROM public.trip_expense te
     WHERE te.id = expense_id AND te.payer_id = auth.uid()
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.trip_expense te
     WHERE te.id = expense_id AND te.payer_id = auth.uid()
  ));

CREATE POLICY trip_expense_split_delete ON public.trip_expense_split
  FOR DELETE TO anon, authenticated
  USING (EXISTS (
    SELECT 1 FROM public.trip_expense te
     WHERE te.id = expense_id AND te.payer_id = auth.uid()
  ));

-- ---- trip_booking（读：参与人；写：本人）----
CREATE POLICY trip_booking_select ON public.trip_booking
  FOR SELECT TO anon, authenticated
  USING (is_proposal_member(proposal_id));

CREATE POLICY trip_booking_insert ON public.trip_booking
  FOR INSERT TO anon, authenticated
  WITH CHECK (user_id = auth.uid() AND is_proposal_member(proposal_id));

CREATE POLICY trip_booking_update ON public.trip_booking
  FOR UPDATE TO anon, authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY trip_booking_delete ON public.trip_booking
  FOR DELETE TO anon, authenticated
  USING (user_id = auth.uid());

-- ============================================================
-- 5. 凭邀请码加入提案
-- ============================================================
CREATE OR REPLACE FUNCTION public.join_proposal_by_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid  text := auth.uid();
  v_pid  bigint;
  v_prop text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_LOGGED_IN');
  END IF;
  IF p_code IS NULL OR length(trim(p_code)) <> 6 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'INVALID_CODE');
  END IF;

  SELECT id, proposer_id INTO v_pid, v_prop
    FROM public.travel_proposal
   WHERE invite_code = upper(trim(p_code));

  IF v_pid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'PROPOSAL_NOT_FOUND');
  END IF;
  IF v_prop = v_uid THEN
    RETURN jsonb_build_object('ok', true, 'proposal_id', v_pid, 'already', true);
  END IF;

  INSERT INTO public.travel_response (proposal_id, user_id, response)
  VALUES (v_pid, v_uid, 'accepted')
  ON CONFLICT (proposal_id, user_id)
  DO UPDATE SET response = 'accepted';

  -- 受邀者加入后，把旅程区间落到他的日程（全天占用）
  PERFORM public.rebuild_trip_busy(v_pid);

  RETURN jsonb_build_object('ok', true, 'proposal_id', v_pid, 'already', false);
END;
$$;

GRANT EXECUTE ON FUNCTION public.join_proposal_by_code(text) TO anon, authenticated;

-- ============================================================
-- 6. 去掉「提案必须属于群组」的隐含假设
-- ============================================================

-- 6.1 sync_trip_busy：原实现用 `group_id IS NULL` 判定「提案不存在」，
--     个人提案会被误判。改为按提案是否真实存在判定 + 参与人校验。
CREATE OR REPLACE FUNCTION public.sync_trip_busy(p_proposal_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.travel_proposal WHERE id = p_proposal_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'PROPOSAL_NOT_FOUND');
  END IF;

  IF NOT public.is_proposal_member(p_proposal_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_MEMBER');
  END IF;

  RETURN public.rebuild_trip_busy(p_proposal_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.sync_trip_busy(bigint) TO anon, authenticated;

-- 6.2 clear_trip_busy：原实现把「查不到 group_id」当作「提案已删除」，
--     个人提案同样会被误判为已删除。改为按提案是否存在判定。
CREATE OR REPLACE FUNCTION public.clear_trip_busy(p_proposal_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- 提案已删除时无从校验，只要派生数据存在就允许清理；
  -- 提案仍存在时必须是本人有权访问的提案。
  IF EXISTS (SELECT 1 FROM public.travel_proposal WHERE id = p_proposal_id)
     AND NOT public.is_proposal_member(p_proposal_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_MEMBER');
  END IF;

  DELETE FROM public.schedule_busy
   WHERE source_type = 'trip' AND source_id = p_proposal_id;
  DELETE FROM public.user_schedule
   WHERE source_type = 'trip' AND source_id = p_proposal_id;

  RETURN jsonb_build_object('ok', true, 'proposal_id', p_proposal_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.clear_trip_busy(bigint) TO anon, authenticated;

-- 6.3 trip_expense_summary：门禁由「本群成员」改为「提案参与人」
CREATE OR REPLACE FUNCTION public.trip_expense_summary(
  p_proposal_id bigint,
  p_rates jsonb DEFAULT '{"EUR": 7.8367, "GBP": 9.1210, "CNY": 1.0}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_net jsonb := '[]'::jsonb;
  v_settlements jsonb := '[]'::jsonb;
  v_total numeric := 0;
  v_cred_uids text[]; v_cred_amt numeric[];
  v_debt_uids text[]; v_debt_amt numeric[];
  i int; j int; pay numeric;
BEGIN
  -- 权限门禁：本提案参与人
  IF NOT public.is_proposal_member(p_proposal_id) THEN
    RAISE EXCEPTION 'NOT_PROPOSAL_MEMBER';
  END IF;

  CREATE TEMP TABLE _tmp_net (uid text PRIMARY KEY, net numeric) ON COMMIT DROP;

  -- 付款：+amount（折算 CNY）
  INSERT INTO _tmp_net(uid, net)
  SELECT payer_id, SUM(amount * COALESCE((p_rates ->> currency)::numeric, 1))
  FROM public.trip_expense WHERE proposal_id = p_proposal_id
  GROUP BY payer_id;

  -- 分摊：-share_amount（折算 CNY）
  INSERT INTO _tmp_net(uid, net)
  SELECT s.user_id, -SUM(s.share_amount * COALESCE((p_rates ->> e.currency)::numeric, 1))
  FROM public.trip_expense_split s
  JOIN public.trip_expense e ON e.id = s.expense_id
  WHERE e.proposal_id = p_proposal_id
  GROUP BY s.user_id
  ON CONFLICT (uid) DO UPDATE SET net = _tmp_net.net + EXCLUDED.net;

  -- 剔除分位误差（< 0.01）
  DELETE FROM _tmp_net WHERE ABS(net) < 0.01;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('user_id', uid, 'net_cny', ROUND(net, 2))), '[]'::jsonb)
  INTO v_net FROM _tmp_net;

  SELECT COALESCE(SUM(amount * COALESCE((p_rates ->> currency)::numeric, 1)), 0)
  INTO v_total FROM public.trip_expense WHERE proposal_id = p_proposal_id;

  SELECT array_agg(uid ORDER BY net DESC), array_agg(net ORDER BY net DESC)
  INTO v_cred_uids, v_cred_amt FROM _tmp_net WHERE net > 0;

  SELECT array_agg(uid ORDER BY net ASC), array_agg(-net ORDER BY net ASC)
  INTO v_debt_uids, v_debt_amt FROM _tmp_net WHERE net < 0;

  IF v_cred_uids IS NOT NULL AND v_debt_uids IS NOT NULL THEN
    i := 1; j := 1;
    WHILE i <= array_length(v_cred_uids, 1) AND j <= array_length(v_debt_uids, 1) LOOP
      pay := LEAST(v_cred_amt[i], v_debt_amt[j]);
      IF pay >= 0.01 THEN
        v_settlements := v_settlements || jsonb_build_object(
          'from', v_debt_uids[j], 'to', v_cred_uids[i], 'amount_cny', ROUND(pay, 2)
        );
      END IF;
      v_cred_amt[i] := ROUND(v_cred_amt[i] - pay, 2);
      v_debt_amt[j] := ROUND(v_debt_amt[j] - pay, 2);
      IF v_cred_amt[i] < 0.01 THEN i := i + 1; END IF;
      IF v_debt_amt[j] < 0.01 THEN j := j + 1; END IF;
    END LOOP;
  END IF;

  DROP TABLE IF EXISTS _tmp_net;

  RETURN jsonb_build_object(
    'base_currency', 'CNY',
    'total_cny', ROUND(v_total, 2),
    'net', v_net,
    'settlements', v_settlements
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.trip_expense_summary(bigint, jsonb) TO anon, authenticated;

-- 6.4 trip_booking_timeline：门禁同样改为「提案参与人」
CREATE OR REPLACE FUNCTION public.trip_booking_timeline(p_proposal_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v jsonb;
BEGIN
  IF NOT public.is_proposal_member(p_proposal_id) THEN
    RAISE EXCEPTION 'NOT_PROPOSAL_MEMBER';
  END IF;

  SELECT COALESCE(jsonb_agg(row), '[]'::jsonb) INTO v FROM (
    SELECT jsonb_build_object(
      'id', b.id,
      'user_id', b.user_id,
      'type', b.type,
      'title', b.title,
      'start_time', b.start_time,
      'end_time', b.end_time,
      'location', b.location,
      'detail', b.detail,
      'status', b.status
    ) AS row
    FROM public.trip_booking b
    WHERE b.proposal_id = p_proposal_id
    ORDER BY COALESCE(b.start_time, b.create_time) ASC
  ) t;

  RETURN v;
END;
$$;

GRANT EXECUTE ON FUNCTION public.trip_booking_timeline(bigint) TO anon, authenticated;

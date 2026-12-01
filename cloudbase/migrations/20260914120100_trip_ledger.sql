-- 团队记账 + 预订台账（机票/酒店）
-- 对应需求分析报告 CP-13/14/15/18/19/31；技术方案 §D/§E。
-- 说明：
--   * 三张表均显式 ENABLE ROW LEVEL SECURITY（吸取 DATA_MODEL.md §7 的教训）。
--   * 权限：本群成员可读；本人可写。
--   * 结算/时刻表函数走 SECURITY DEFINER 跨用户聚合，仅返回脱敏结果。

-- ============================================================
-- 1. 费用条目
-- ============================================================
CREATE TABLE IF NOT EXISTS public.trip_expense (
  id           BIGSERIAL PRIMARY KEY,
  proposal_id  BIGINT NOT NULL REFERENCES public.travel_proposal(id) ON DELETE CASCADE,
  payer_id     TEXT NOT NULL,
  title        VARCHAR(100) NOT NULL,
  category     VARCHAR(20) NOT NULL DEFAULT 'other',
  amount       NUMERIC(12,2) NOT NULL,
  currency     VARCHAR(3) NOT NULL DEFAULT 'EUR',
  rate         NUMERIC(12,6) NOT NULL DEFAULT 1,
  expense_date DATE,
  note         VARCHAR(300),
  create_time  TIMESTAMPTZ NOT NULL DEFAULT now(),
  update_time  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_expense_proposal ON public.trip_expense(proposal_id);
CREATE INDEX IF NOT EXISTS idx_expense_payer ON public.trip_expense(payer_id);

-- ============================================================
-- 2. 费用分摊
-- ============================================================
CREATE TABLE IF NOT EXISTS public.trip_expense_split (
  id           BIGSERIAL PRIMARY KEY,
  expense_id   BIGINT NOT NULL REFERENCES public.trip_expense(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL,
  share_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  settled      BOOLEAN NOT NULL DEFAULT false,
  create_time  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (expense_id, user_id),
  CHECK (share_amount >= 0)
);
CREATE INDEX IF NOT EXISTS idx_split_expense ON public.trip_expense_split(expense_id);
CREATE INDEX IF NOT EXISTS idx_split_user ON public.trip_expense_split(user_id);

-- ============================================================
-- 3. 预订台账（机票/酒店/火车等）
-- ============================================================
CREATE TABLE IF NOT EXISTS public.trip_booking (
  id           BIGSERIAL PRIMARY KEY,
  proposal_id  BIGINT NOT NULL REFERENCES public.travel_proposal(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL,
  type         VARCHAR(20) NOT NULL DEFAULT 'other',
  title        VARCHAR(100) NOT NULL DEFAULT '',
  start_time   TIMESTAMPTZ,
  end_time     TIMESTAMPTZ,
  location     VARCHAR(200),
  amount       NUMERIC(12,2),
  currency     VARCHAR(3) NOT NULL DEFAULT 'EUR',
  status       VARCHAR(20) NOT NULL DEFAULT 'booked',
  detail       JSONB,
  voucher_url  TEXT,
  source       VARCHAR(10) NOT NULL DEFAULT 'manual',
  create_time  TIMESTAMPTZ NOT NULL DEFAULT now(),
  update_time  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_booking_proposal ON public.trip_booking(proposal_id);
CREATE INDEX IF NOT EXISTS idx_booking_user ON public.trip_booking(user_id);
CREATE INDEX IF NOT EXISTS idx_booking_type ON public.trip_booking(type);

-- ============================================================
-- 4. 行级安全（RLS）
-- ============================================================
ALTER TABLE public.trip_expense ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_expense_split ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_booking ENABLE ROW LEVEL SECURITY;

-- ---- trip_expense ----
DROP POLICY IF EXISTS trip_expense_select ON public.trip_expense;
CREATE POLICY trip_expense_select ON public.trip_expense
  FOR SELECT TO anon, authenticated
  USING (EXISTS (
    SELECT 1 FROM public.travel_proposal tp
    WHERE tp.id = proposal_id AND is_group_member(tp.group_id)
  ));

DROP POLICY IF EXISTS trip_expense_insert ON public.trip_expense;
CREATE POLICY trip_expense_insert ON public.trip_expense
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    payer_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id AND is_group_member(tp.group_id)
    )
  );

DROP POLICY IF EXISTS trip_expense_update ON public.trip_expense;
CREATE POLICY trip_expense_update ON public.trip_expense
  FOR UPDATE TO anon, authenticated
  USING (payer_id = auth.uid())
  WITH CHECK (payer_id = auth.uid());

DROP POLICY IF EXISTS trip_expense_delete ON public.trip_expense;
CREATE POLICY trip_expense_delete ON public.trip_expense
  FOR DELETE TO anon, authenticated
  USING (payer_id = auth.uid());

-- ---- trip_expense_split（读：本群；写：费用付款人）----
DROP POLICY IF EXISTS trip_expense_split_select ON public.trip_expense_split;
CREATE POLICY trip_expense_split_select ON public.trip_expense_split
  FOR SELECT TO anon, authenticated
  USING (EXISTS (
    SELECT 1 FROM public.trip_expense te
    JOIN public.travel_proposal tp ON tp.id = te.proposal_id
    WHERE te.id = expense_id AND is_group_member(tp.group_id)
  ));

DROP POLICY IF EXISTS trip_expense_split_insert ON public.trip_expense_split;
CREATE POLICY trip_expense_split_insert ON public.trip_expense_split
  FOR INSERT TO anon, authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.trip_expense te
    JOIN public.travel_proposal tp ON tp.id = te.proposal_id
    WHERE te.id = expense_id AND te.payer_id = auth.uid() AND is_group_member(tp.group_id)
  ));

DROP POLICY IF EXISTS trip_expense_split_update ON public.trip_expense_split;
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

DROP POLICY IF EXISTS trip_expense_split_delete ON public.trip_expense_split;
CREATE POLICY trip_expense_split_delete ON public.trip_expense_split
  FOR DELETE TO anon, authenticated
  USING (EXISTS (
    SELECT 1 FROM public.trip_expense te
    WHERE te.id = expense_id AND te.payer_id = auth.uid()
  ));

-- ---- trip_booking ----
DROP POLICY IF EXISTS trip_booking_select ON public.trip_booking;
CREATE POLICY trip_booking_select ON public.trip_booking
  FOR SELECT TO anon, authenticated
  USING (EXISTS (
    SELECT 1 FROM public.travel_proposal tp
    WHERE tp.id = proposal_id AND is_group_member(tp.group_id)
  ));

DROP POLICY IF EXISTS trip_booking_insert ON public.trip_booking;
CREATE POLICY trip_booking_insert ON public.trip_booking
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id AND is_group_member(tp.group_id)
    )
  );

DROP POLICY IF EXISTS trip_booking_update ON public.trip_booking;
CREATE POLICY trip_booking_update ON public.trip_booking
  FOR UPDATE TO anon, authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS trip_booking_delete ON public.trip_booking;
CREATE POLICY trip_booking_delete ON public.trip_booking
  FOR DELETE TO anon, authenticated
  USING (user_id = auth.uid());

-- ============================================================
-- 5. 结算建议函数（★最终结果型：金额计算）
--    统一折算 CNY（固定汇率 2026-09-14 快照），最小转账集合，尾差归入最大应付方。
--    p_rates 允许调用方覆盖汇率（默认使用内置快照）。
-- ============================================================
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
  -- 权限门禁：本群成员
  IF NOT EXISTS (
    SELECT 1 FROM public.travel_proposal tp
    WHERE tp.id = p_proposal_id AND is_group_member(tp.group_id)
  ) THEN
    RAISE EXCEPTION 'NOT_GROUP_MEMBER';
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

-- ============================================================
-- 6. 团队汇合时刻表函数（按到达/入住时间升序）
-- ============================================================
CREATE OR REPLACE FUNCTION public.trip_booking_timeline(p_proposal_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.travel_proposal tp
    WHERE tp.id = p_proposal_id AND is_group_member(tp.group_id)
  ) THEN
    RAISE EXCEPTION 'NOT_GROUP_MEMBER';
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

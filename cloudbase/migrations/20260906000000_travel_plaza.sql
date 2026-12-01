-- 全球旅行广场
-- 场景：用户在自己的小队里拼不到合适的旅伴时，把需求公开到广场，
--       所有已登录用户都能浏览、筛选并"感兴趣"，双方再自行约伴。
-- 设计要点：
--   1) 广场是公开读的，所以列表/详情一律走 SECURITY DEFINER 的 RPC，
--      绕过 profiles 的 RLS（profiles 只允许看自己和同组成员），把发布者昵称/简介/社交链接一起带出。
--   2) 写操作仍走 RLS，保证只能改自己的帖子。
--   3) "感兴趣"名单只有发布者本人可见，其他人只看得到计数。

-- 1) profiles 扩展：个人介绍 + 社交平台链接（广场上用来了解发布者）
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS social_links jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 2) 招募帖
CREATE TABLE IF NOT EXISTS public.travel_post (
  id BIGSERIAL PRIMARY KEY,
  author_id TEXT NOT NULL,
  slogan VARCHAR(40) NOT NULL,
  destination VARCHAR(100) NOT NULL,
  region VARCHAR(20) NOT NULL DEFAULT '不限',
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  budget_per_person NUMERIC(10, 2) NOT NULL DEFAULT 0,
  currency VARCHAR(3) NOT NULL DEFAULT 'CNY',
  headcount SMALLINT NOT NULL DEFAULT 2,
  note VARCHAR(500) NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'open',
  view_count INTEGER NOT NULL DEFAULT 0,
  create_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  update_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT travel_post_date_check CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_plaza_post_author ON public.travel_post(author_id);
CREATE INDEX IF NOT EXISTS idx_plaza_post_status_time ON public.travel_post(status, create_time DESC);
CREATE INDEX IF NOT EXISTS idx_plaza_post_region ON public.travel_post(region);
CREATE INDEX IF NOT EXISTS idx_plaza_post_dates ON public.travel_post(start_date, end_date);

-- 3) 感兴趣 / 报名
CREATE TABLE IF NOT EXISTS public.travel_post_interest (
  id BIGSERIAL PRIMARY KEY,
  post_id BIGINT NOT NULL REFERENCES public.travel_post(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  message VARCHAR(200) NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'interested',
  create_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  update_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(post_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_plaza_interest_post ON public.travel_post_interest(post_id);
CREATE INDEX IF NOT EXISTS idx_plaza_interest_user ON public.travel_post_interest(user_id);

-- 4) RLS：帖子公开读，作者可改；感兴趣只有本人和发帖人可见
ALTER TABLE public.travel_post ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS plaza_post_select ON public.travel_post;
CREATE POLICY plaza_post_select ON public.travel_post
  FOR SELECT
  TO anon, authenticated
  USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS plaza_post_insert ON public.travel_post;
CREATE POLICY plaza_post_insert ON public.travel_post
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (author_id = auth.uid() AND auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS plaza_post_update ON public.travel_post;
CREATE POLICY plaza_post_update ON public.travel_post
  FOR UPDATE
  TO anon, authenticated
  USING (author_id = auth.uid())
  WITH CHECK (author_id = auth.uid());

DROP POLICY IF EXISTS plaza_post_delete ON public.travel_post;
CREATE POLICY plaza_post_delete ON public.travel_post
  FOR DELETE
  TO anon, authenticated
  USING (author_id = auth.uid());

ALTER TABLE public.travel_post_interest ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS plaza_interest_select ON public.travel_post_interest;
CREATE POLICY plaza_interest_select ON public.travel_post_interest
  FOR SELECT
  TO anon, authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.travel_post tp
      WHERE tp.id = post_id AND tp.author_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS plaza_interest_insert ON public.travel_post_interest;
CREATE POLICY plaza_interest_insert ON public.travel_post_interest
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.travel_post tp
      WHERE tp.id = post_id AND tp.status = 'open' AND tp.author_id <> auth.uid()
    )
  );

DROP POLICY IF EXISTS plaza_interest_update ON public.travel_post_interest;
CREATE POLICY plaza_interest_update ON public.travel_post_interest
  FOR UPDATE
  TO anon, authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS plaza_interest_delete ON public.travel_post_interest;
CREATE POLICY plaza_interest_delete ON public.travel_post_interest
  FOR DELETE
  TO anon, authenticated
  USING (user_id = auth.uid());

-- 5) 列表：关键词 / 区域 / 预算 / 时间 四维筛选 + 四种排序 + 分页
CREATE OR REPLACE FUNCTION public.plaza_list_posts(
  p_keyword text DEFAULT NULL,
  p_region text DEFAULT NULL,
  p_budget_min numeric DEFAULT NULL,
  p_budget_max numeric DEFAULT NULL,
  p_date_from date DEFAULT NULL,
  p_date_to date DEFAULT NULL,
  p_sort text DEFAULT 'latest',
  p_limit int DEFAULT 24,
  p_offset int DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := auth.uid();
  v_kw text := lower(coalesce(btrim(p_keyword), ''));
  v_region text := coalesce(btrim(p_region), '');
  v_limit int := least(greatest(coalesce(p_limit, 24), 1), 60);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_AUTHED');
  END IF;

  RETURN (
    WITH filtered AS (
      SELECT
        tp.*,
        COALESCE(p.nickname, '') AS author_nick,
        COALESCE(p.bio, '') AS author_bio,
        COALESCE(p.social_links, '[]'::jsonb) AS author_links,
        (SELECT count(*) FROM public.travel_post_interest ti
          WHERE ti.post_id = tp.id AND ti.status = 'interested') AS interest_count,
        (SELECT ti.status FROM public.travel_post_interest ti
          WHERE ti.post_id = tp.id AND ti.user_id = v_uid) AS my_interest
      FROM public.travel_post tp
      LEFT JOIN public.profiles p ON p.uid = tp.author_id
      WHERE tp.status = 'open'
        AND auth.uid() IS NOT NULL
        AND (v_kw = ''
             OR lower(coalesce(tp.slogan, '') || ' ' || coalesce(tp.destination, '') || ' '
                      || coalesce(tp.note, '') || ' ' || coalesce(p.nickname, '')) LIKE '%' || v_kw || '%')
        AND (v_region = '' OR v_region = '不限' OR tp.region = v_region)
        AND (p_budget_min IS NULL OR tp.budget_per_person >= p_budget_min)
        AND (p_budget_max IS NULL OR tp.budget_per_person <= p_budget_max)
        -- 时间筛选语义：与 [p_date_from, p_date_to] 有交集的行程
        AND (p_date_from IS NULL OR tp.end_date >= p_date_from)
        AND (p_date_to IS NULL OR tp.start_date <= p_date_to)
    ),
    ranked AS (
      SELECT
        f.*,
        CASE WHEN p_sort = 'budget_asc' THEN f.budget_per_person END AS _k1,
        CASE WHEN p_sort = 'budget_desc' THEN f.budget_per_person END AS _k2,
        CASE WHEN p_sort = 'departure' THEN f.start_date END AS _k3,
        CASE WHEN p_sort = 'hot' THEN f.interest_count END AS _k4
      FROM filtered f
    )
    SELECT jsonb_build_object(
      'ok', true,
      'total', (SELECT count(*) FROM ranked),
      'posts', COALESCE(
        (SELECT jsonb_agg(jsonb_build_object(
            'id', r.id,
            'author_id', r.author_id,
            'slogan', r.slogan,
            'destination', r.destination,
            'region', r.region,
            'start_date', to_char(r.start_date, 'YYYY-MM-DD'),
            'end_date', to_char(r.end_date, 'YYYY-MM-DD'),
            'days', (r.end_date - r.start_date + 1),
            'budget_per_person', r.budget_per_person,
            'currency', r.currency,
            'headcount', r.headcount,
            'note', r.note,
            'status', r.status,
            'view_count', r.view_count,
            'create_time', to_char(r.create_time, 'YYYY-MM-DD"T"HH24:MI"Z"'),
            'update_time', to_char(r.update_time, 'YYYY-MM-DD"T"HH24:MI"Z"'),
            'author', jsonb_build_object(
              'uid', r.author_id,
              'nickname', COALESCE(NULLIF(r.author_nick, ''), '旅人'),
              'bio', r.author_bio,
              'social_links', r.author_links
            ),
            'interest_count', r.interest_count,
            'my_interest', COALESCE(r.my_interest, ''),
            'is_author', r.author_id = v_uid
          ) ORDER BY r._k1 ASC NULLS LAST, r._k2 DESC NULLS LAST,
                     r._k3 ASC NULLS LAST, r._k4 DESC NULLS LAST,
                     r.create_time DESC)
         FROM (SELECT * FROM ranked
               ORDER BY _k1 ASC NULLS LAST, _k2 DESC NULLS LAST,
                        _k3 ASC NULLS LAST, _k4 DESC NULLS LAST,
                        create_time DESC
               LIMIT v_limit OFFSET v_offset) r),
        '[]'::jsonb)
    )
  );
END;
$$;

-- 6) 详情：浏览量 +1，发布者额外拿到"感兴趣"名单
CREATE OR REPLACE FUNCTION public.plaza_get_post(p_post_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := auth.uid();
  v_post public.travel_post;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_AUTHED');
  END IF;

  SELECT * INTO v_post FROM public.travel_post WHERE id = p_post_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND');
  END IF;

  UPDATE public.travel_post SET view_count = view_count + 1 WHERE id = p_post_id;

  RETURN jsonb_build_object(
    'ok', true,
    'is_author', v_post.author_id = v_uid,
    'post', (
      SELECT jsonb_build_object(
        'id', tp.id,
        'author_id', tp.author_id,
        'slogan', tp.slogan,
        'destination', tp.destination,
        'region', tp.region,
        'start_date', to_char(tp.start_date, 'YYYY-MM-DD'),
        'end_date', to_char(tp.end_date, 'YYYY-MM-DD'),
        'days', (tp.end_date - tp.start_date + 1),
        'budget_per_person', tp.budget_per_person,
        'currency', tp.currency,
        'headcount', tp.headcount,
        'note', tp.note,
        'status', tp.status,
        'view_count', tp.view_count,
        'create_time', to_char(tp.create_time, 'YYYY-MM-DD"T"HH24:MI"Z"'),
        'update_time', to_char(tp.update_time, 'YYYY-MM-DD"T"HH24:MI"Z"'),
        'author', jsonb_build_object(
          'uid', tp.author_id,
          'nickname', COALESCE(NULLIF(p.nickname, ''), '旅人'),
          'bio', COALESCE(p.bio, ''),
          'social_links', COALESCE(p.social_links, '[]'::jsonb)
        ),
        'interest_count', (SELECT count(*) FROM public.travel_post_interest ti
                            WHERE ti.post_id = tp.id AND ti.status = 'interested'),
        'my_interest', COALESCE((SELECT ti.status FROM public.travel_post_interest ti
                                  WHERE ti.post_id = tp.id AND ti.user_id = v_uid), ''),
        'is_author', tp.author_id = v_uid
      )
      FROM public.travel_post tp
      LEFT JOIN public.profiles p ON p.uid = tp.author_id
      WHERE tp.id = p_post_id
    ),
    'interests', CASE WHEN v_post.author_id = v_uid THEN COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'user_id', ti.user_id,
          'nickname', COALESCE(NULLIF(p.nickname, ''), '旅人'),
          'message', ti.message,
          'create_time', to_char(ti.create_time, 'YYYY-MM-DD"T"HH24:MI"Z"')
        ) ORDER BY ti.create_time)
        FROM public.travel_post_interest ti
        LEFT JOIN public.profiles p ON p.uid = ti.user_id
        WHERE ti.post_id = p_post_id AND ti.status = 'interested'
      ), '[]'::jsonb) ELSE '[]'::jsonb END
  );
END;
$$;

-- 7) 发布招募帖；同时把个人介绍 / 社交链接同步回 profiles，下次发帖免填
CREATE OR REPLACE FUNCTION public.plaza_create_post(
  p_slogan text,
  p_destination text,
  p_region text,
  p_start_date date,
  p_end_date date,
  p_budget_per_person numeric DEFAULT 0,
  p_currency text DEFAULT 'CNY',
  p_headcount int DEFAULT 2,
  p_note text DEFAULT '',
  p_bio text DEFAULT NULL,
  p_social_links jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := auth.uid();
  v_id bigint;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_AUTHED');
  END IF;
  IF coalesce(btrim(p_slogan), '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'EMPTY_SLOGAN');
  END IF;
  IF coalesce(btrim(p_destination), '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'EMPTY_DESTINATION');
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'BAD_DATE_RANGE');
  END IF;
  IF coalesce(p_budget_per_person, 0) < 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'BAD_BUDGET');
  END IF;

  INSERT INTO public.travel_post
    (author_id, slogan, destination, region, start_date, end_date,
     budget_per_person, currency, headcount, note, status)
  VALUES
    (v_uid, left(btrim(p_slogan), 40), left(btrim(p_destination), 100),
     coalesce(NULLIF(btrim(p_region), ''), '不限'), p_start_date, p_end_date,
     coalesce(p_budget_per_person, 0), coalesce(NULLIF(btrim(p_currency), ''), 'CNY'),
     least(greatest(coalesce(p_headcount, 2), 1), 99), left(coalesce(p_note, ''), 500), 'open')
  RETURNING id INTO v_id;

  IF p_bio IS NOT NULL OR p_social_links IS NOT NULL THEN
    PERFORM public.plaza_update_profile_ext(p_bio, p_social_links);
  END IF;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

-- 8) 编辑招募帖（仅作者）
CREATE OR REPLACE FUNCTION public.plaza_update_post(
  p_post_id bigint,
  p_slogan text,
  p_destination text,
  p_region text,
  p_start_date date,
  p_end_date date,
  p_budget_per_person numeric DEFAULT 0,
  p_currency text DEFAULT 'CNY',
  p_headcount int DEFAULT 2,
  p_note text DEFAULT ''
)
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
  IF coalesce(btrim(p_slogan), '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'EMPTY_SLOGAN');
  END IF;
  IF coalesce(btrim(p_destination), '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'EMPTY_DESTINATION');
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'BAD_DATE_RANGE');
  END IF;

  UPDATE public.travel_post
     SET slogan = left(btrim(p_slogan), 40),
         destination = left(btrim(p_destination), 100),
         region = coalesce(NULLIF(btrim(p_region), ''), '不限'),
         start_date = p_start_date,
         end_date = p_end_date,
         budget_per_person = coalesce(p_budget_per_person, 0),
         currency = coalesce(NULLIF(btrim(p_currency), ''), 'CNY'),
         headcount = least(greatest(coalesce(p_headcount, 2), 1), 99),
         note = left(coalesce(p_note, ''), 500),
         update_time = now()
   WHERE id = p_post_id AND author_id = v_uid;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND_OR_NOT_OWNER');
  END IF;

  RETURN jsonb_build_object('ok', true, 'id', p_post_id);
END;
$$;

-- 9) 关闭 / 重新开启招募（仅作者）
CREATE OR REPLACE FUNCTION public.plaza_set_post_status(p_post_id bigint, p_status text)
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
  IF p_status NOT IN ('open', 'closed') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'BAD_STATUS');
  END IF;

  UPDATE public.travel_post
     SET status = p_status, update_time = now()
   WHERE id = p_post_id AND author_id = v_uid;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND_OR_NOT_OWNER');
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', p_post_id, 'status', p_status);
END;
$$;

-- 10) 删除招募帖（仅作者）；先清报名记录，避免残留孤儿数据
CREATE OR REPLACE FUNCTION public.plaza_delete_post(p_post_id bigint)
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

  DELETE FROM public.travel_post_interest WHERE post_id = p_post_id;
  DELETE FROM public.travel_post WHERE id = p_post_id AND author_id = v_uid;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND_OR_NOT_OWNER');
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', p_post_id);
END;
$$;

-- 11) 感兴趣 / 取消感兴趣（不能对自己的帖子报名）
CREATE OR REPLACE FUNCTION public.plaza_toggle_interest(p_post_id bigint, p_message text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := auth.uid();
  v_author text;
  v_current text;
  v_next text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_AUTHED');
  END IF;

  SELECT author_id INTO v_author FROM public.travel_post WHERE id = p_post_id;
  IF v_author IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND');
  END IF;
  IF v_author = v_uid THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'SELF_POST');
  END IF;

  SELECT status INTO v_current
    FROM public.travel_post_interest
   WHERE post_id = p_post_id AND user_id = v_uid;

  v_next := CASE WHEN v_current = 'interested' THEN 'withdrawn' ELSE 'interested' END;

  INSERT INTO public.travel_post_interest (post_id, user_id, message, status)
  VALUES (p_post_id, v_uid, left(coalesce(p_message, ''), 200), v_next)
  ON CONFLICT (post_id, user_id)
  DO UPDATE SET status = EXCLUDED.status,
                message = EXCLUDED.message,
                update_time = now();

  RETURN jsonb_build_object(
    'ok', true,
    'post_id', p_post_id,
    'status', v_next,
    'interest_count', (SELECT count(*) FROM public.travel_post_interest ti
                        WHERE ti.post_id = p_post_id AND ti.status = 'interested')
  );
END;
$$;

-- 12) 我发布的招募（含已关闭的）
CREATE OR REPLACE FUNCTION public.plaza_my_posts()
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

  RETURN (
    SELECT jsonb_build_object(
      'ok', true,
      'posts', COALESCE(jsonb_agg(jsonb_build_object(
        'id', tp.id,
        'author_id', tp.author_id,
        'slogan', tp.slogan,
        'destination', tp.destination,
        'region', tp.region,
        'start_date', to_char(tp.start_date, 'YYYY-MM-DD'),
        'end_date', to_char(tp.end_date, 'YYYY-MM-DD'),
        'days', (tp.end_date - tp.start_date + 1),
        'budget_per_person', tp.budget_per_person,
        'currency', tp.currency,
        'headcount', tp.headcount,
        'note', tp.note,
        'status', tp.status,
        'view_count', tp.view_count,
        'create_time', to_char(tp.create_time, 'YYYY-MM-DD"T"HH24:MI"Z"'),
        'update_time', to_char(tp.update_time, 'YYYY-MM-DD"T"HH24:MI"Z"'),
        'interest_count', (SELECT count(*) FROM public.travel_post_interest ti
                            WHERE ti.post_id = tp.id AND ti.status = 'interested'),
        'my_interest', '',
        'is_author', true
      ) ORDER BY tp.create_time DESC), '[]'::jsonb)
    )
    FROM public.travel_post tp
    WHERE tp.author_id = v_uid
  );
END;
$$;

-- 13) 更新个人介绍 / 社交链接（URL 只接受 http(s)，最多 6 条）
CREATE OR REPLACE FUNCTION public.plaza_update_profile_ext(p_bio text, p_social_links jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := auth.uid();
  v_item jsonb;
  v_clean jsonb := '[]'::jsonb;
  v_bio text := left(coalesce(p_bio, ''), 300);
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_AUTHED');
  END IF;

  IF p_social_links IS NOT NULL AND jsonb_typeof(p_social_links) = 'array' THEN
    FOR v_item IN SELECT jsonb_array_elements(p_social_links) LOOP
      IF jsonb_array_length(v_clean) >= 6 THEN EXIT; END IF;
      IF coalesce(btrim(v_item ->> 'platform'), '') <> ''
         AND coalesce(btrim(v_item ->> 'url'), '') ~ '^https?://' THEN
        v_clean := v_clean || jsonb_build_object(
          'platform', left(btrim(v_item ->> 'platform'), 20),
          'url', left(btrim(v_item ->> 'url'), 300)
        );
      END IF;
    END LOOP;
  END IF;

  UPDATE public.profiles
     SET bio = v_bio,
         social_links = v_clean
   WHERE uid = v_uid;

  IF NOT FOUND THEN
    INSERT INTO public.profiles (uid, nickname, bio, social_links)
    VALUES (v_uid, '', v_bio, v_clean);
  END IF;

  RETURN jsonb_build_object('ok', true, 'bio', v_bio, 'social_links', v_clean);
END;
$$;

GRANT EXECUTE ON FUNCTION public.plaza_list_posts(text, text, numeric, numeric, date, date, text, int, int) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plaza_get_post(bigint) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plaza_create_post(text, text, text, date, date, numeric, text, int, text, text, jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plaza_update_post(bigint, text, text, text, date, date, numeric, text, int, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plaza_set_post_status(bigint, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plaza_delete_post(bigint) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plaza_toggle_interest(bigint, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plaza_my_posts() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plaza_update_profile_ext(text, jsonb) TO anon, authenticated;

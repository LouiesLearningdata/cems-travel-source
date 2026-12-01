-- Agent 授权：用户可以签发一枚令牌给外部 Agent，而不必交出自己的登录态。
-- 令牌明文只在签发时返回一次，库里只存 sha256；可单独撤销、可设过期。

CREATE TABLE IF NOT EXISTS public.agent_grants (
  id bigserial PRIMARY KEY,
  user_id text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  label text NOT NULL DEFAULT '',
  scope text NOT NULL DEFAULT 'read_write' CHECK (scope IN ('read', 'read_write')),
  expires_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz,
  create_time timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_agent_grants_user ON public.agent_grants(user_id);

ALTER TABLE public.agent_grants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS agent_grants_own ON public.agent_grants;
CREATE POLICY agent_grants_own ON public.agent_grants
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- 令牌 → 用户；无效/过期/已撤销一律返回 NULL（供其它 SECURITY DEFINER 函数复用）
CREATE OR REPLACE FUNCTION public.agent_resolve(p_token text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text;
BEGIN
  IF p_token IS NULL OR p_token = '' THEN RETURN NULL; END IF;
  UPDATE public.agent_grants
     SET last_used_at = now()
   WHERE token_hash = encode(sha256(p_token::bytea), 'hex')
     AND revoked_at IS NULL
     AND (expires_at IS NULL OR expires_at > now())
  RETURNING user_id INTO v_uid;
  RETURN v_uid;
END;
$$;

-- 签发：明文令牌仅此一次返回
CREATE OR REPLACE FUNCTION public.create_agent_grant(
  p_label text DEFAULT '',
  p_scope text DEFAULT 'read_write',
  p_days int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := auth.uid();
  v_token text;
  v_id bigint;
  v_expires timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_AUTHED');
  END IF;
  IF p_scope NOT IN ('read', 'read_write') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'BAD_SCOPE');
  END IF;

  v_token := 'ttm_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_expires := CASE WHEN p_days IS NULL OR p_days <= 0
                    THEN NULL
                    ELSE now() + make_interval(days => p_days) END;

  INSERT INTO public.agent_grants (user_id, token_hash, label, scope, expires_at)
  VALUES (v_uid, encode(sha256(v_token::bytea), 'hex'), coalesce(p_label, ''), p_scope, v_expires)
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id, 'token', v_token, 'scope', p_scope,
                            'expires_at', v_expires);
END;
$$;

-- 撤销
CREATE OR REPLACE FUNCTION public.revoke_agent_grant(p_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rows int;
BEGIN
  UPDATE public.agent_grants
     SET revoked_at = now()
   WHERE id = p_id AND user_id = auth.uid() AND revoked_at IS NULL;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN jsonb_build_object('ok', v_rows > 0, 'revoked', v_rows);
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_agent_grant(text, text, int) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_agent_grant(bigint) TO anon, authenticated;

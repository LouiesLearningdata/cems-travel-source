-- Dida's OAuth callback reaches the backend with no user login, so the backend saves the new site-wide session
-- with the CloudBase publishable key (role anon). The function still requires DIDA_TOKEN_SECRET (cems_dida_key_ok),
-- so the publishable key alone cannot write; reading sessions stays limited to signed-in requests.
GRANT EXECUTE ON FUNCTION public.cems_dida_session_put(text, text, text) TO anon;

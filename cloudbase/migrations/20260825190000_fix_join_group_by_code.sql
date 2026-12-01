DROP FUNCTION IF EXISTS public.join_group(bigint, text, text);

CREATE OR REPLACE FUNCTION public.join_group(
  p_code text,
  p_uid text,
  p_nick text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_group public.group_info%ROWTYPE;
  v_already boolean := false;
BEGIN
  IF p_uid IS NULL OR btrim(p_uid) = '' THEN
    RAISE EXCEPTION 'INVALID_USER';
  END IF;
  IF p_code IS NULL OR length(btrim(p_code)) <> 6 THEN
    RAISE EXCEPTION 'INVALID_CODE';
  END IF;

  SELECT * INTO v_group
  FROM public.group_info
  WHERE upper(invite_code) = upper(btrim(p_code));
  IF v_group.id IS NULL THEN
    RAISE EXCEPTION 'GROUP_NOT_FOUND';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.group_member
    WHERE group_id = v_group.id AND user_id = p_uid
  ) INTO v_already;

  INSERT INTO public.group_member (group_id, user_id)
  VALUES (v_group.id, p_uid)
  ON CONFLICT (group_id, user_id) DO NOTHING;

  INSERT INTO public.profiles (uid, nickname)
  VALUES (p_uid, NULLIF(btrim(p_nick), ''))
  ON CONFLICT (uid) DO UPDATE
    SET nickname = COALESCE(NULLIF(btrim(EXCLUDED.nickname), ''), public.profiles.nickname);

  RETURN jsonb_build_object(
    'id', v_group.id,
    'group_name', v_group.group_name,
    'invite_code', v_group.invite_code,
    'owner_id', v_group.owner_id,
    'already_member', v_already
  );
END;
$$;

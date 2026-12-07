-- First-run onboarding moves from the local preview to the live site, and Dida search keeps its
-- site-wide OAuth session here, sealed by the backend (AES-GCM) so the database never holds plain tokens.

CREATE TABLE IF NOT EXISTS public.cems_onboarding(
  uid text PRIMARY KEY,
  version integer NOT NULL,
  profile jsonb NOT NULL,
  step integer NOT NULL DEFAULT 0,
  confirmed_steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  completed_at timestamptz,
  semester_id uuid,
  community_group_id bigint,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cems_onboarding ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cems_onboarding_owner ON public.cems_onboarding;
CREATE POLICY cems_onboarding_owner ON public.cems_onboarding FOR SELECT TO authenticated USING (uid = auth.uid());
REVOKE ALL ON public.cems_onboarding FROM PUBLIC, anon;
GRANT SELECT ON public.cems_onboarding TO authenticated;

-- One travel group per home school, shared by everyone from that school.
CREATE TABLE IF NOT EXISTS public.cems_school_group(
  school_key text PRIMARY KEY,
  group_id bigint NOT NULL REFERENCES public.group_info(id) ON DELETE CASCADE
);
ALTER TABLE public.cems_school_group ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cems_school_group FROM PUBLIC, anon, authenticated;

-- Accounts created before onboarding went live are not sent to it; they can open it themselves.
CREATE OR REPLACE FUNCTION public.cems_onboarding_get() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE r public.cems_onboarding%ROWTYPE; created timestamptz;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() = '' THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO r FROM public.cems_onboarding WHERE uid = auth.uid();
  SELECT create_time INTO created FROM public.profiles WHERE uid = auth.uid();
  RETURN jsonb_build_object(
    'row', CASE WHEN r.uid IS NULL THEN NULL ELSE to_jsonb(r) END,
    'required', r.uid IS NOT NULL OR created IS NULL OR created >= timestamptz '2026-12-05 22:30:00+00');
END $$;

CREATE OR REPLACE FUNCTION public.cems_onboarding_put(
  p_expected integer, p_profile jsonb, p_step integer, p_confirmed jsonb,
  p_semester_id uuid, p_group_id bigint, p_completed boolean, p_timezone text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE r public.cems_onboarding%ROWTYPE; current_version integer;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() = '' THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_step < 0 OR p_step > 4 OR jsonb_typeof(p_profile) <> 'object' OR jsonb_typeof(p_confirmed) <> 'array'
     OR octet_length(p_profile::text) > 200000 THEN RAISE EXCEPTION 'ONBOARDING_INVALID'; END IF;
  IF p_group_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.group_member WHERE group_id = p_group_id AND user_id = auth.uid())
    THEN RAISE EXCEPTION 'ONBOARDING_INVALID'; END IF;
  IF p_semester_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cems_semester WHERE id = p_semester_id AND owner_id = auth.uid())
    THEN RAISE EXCEPTION 'ONBOARDING_INVALID'; END IF;
  SELECT version INTO current_version FROM public.cems_onboarding WHERE uid = auth.uid() FOR UPDATE;
  IF coalesce(current_version, 0) <> p_expected THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  IF p_timezone IS NOT NULL AND p_timezone <> '' THEN
    UPDATE public.profiles SET timezone = p_timezone
    WHERE uid = auth.uid() AND NOT EXISTS (SELECT 1 FROM public.user_schedule WHERE user_id = auth.uid());
  END IF;
  INSERT INTO public.cems_onboarding AS o(uid, version, profile, step, confirmed_steps, completed_at, semester_id, community_group_id, updated_at)
  VALUES (auth.uid(), p_expected + 1, p_profile, p_step, p_confirmed, CASE WHEN p_completed THEN now() END, p_semester_id, p_group_id, now())
  ON CONFLICT (uid) DO UPDATE SET version = excluded.version, profile = excluded.profile, step = excluded.step,
    confirmed_steps = excluded.confirmed_steps,
    completed_at = CASE WHEN p_completed THEN coalesce(o.completed_at, now()) END,
    semester_id = excluded.semester_id, community_group_id = excluded.community_group_id, updated_at = now()
  RETURNING * INTO r;
  RETURN to_jsonb(r);
END $$;

CREATE OR REPLACE FUNCTION public.cems_school_group_info(p_key text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT jsonb_build_object('id', g.id, 'name', g.group_name,
    'members', (SELECT count(*)::int FROM public.group_member m WHERE m.group_id = g.id),
    'joined', EXISTS (SELECT 1 FROM public.group_member m WHERE m.group_id = g.id AND m.user_id = auth.uid()))
  FROM public.cems_school_group s JOIN public.group_info g ON g.id = s.group_id
  WHERE s.school_key = p_key AND auth.uid() IS NOT NULL AND auth.uid() <> ''
$$;

-- Join the school's group, or create it when asked and none exists yet. Returns the group id.
CREATE OR REPLACE FUNCTION public.cems_school_group_join(p_key text, p_name text, p_create boolean) RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE gid bigint; code text; nick text;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() = '' THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_key IS NULL OR length(p_key) NOT BETWEEN 1 AND 200 OR length(coalesce(p_name, '')) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'ONBOARDING_INVALID'; END IF;
  SELECT coalesce(nullif(nickname, ''), 'Student') INTO nick FROM public.profiles WHERE uid = auth.uid();
  PERFORM pg_advisory_xact_lock(hashtext('cems_school_group:' || p_key));
  SELECT group_id INTO gid FROM public.cems_school_group WHERE school_key = p_key;
  IF gid IS NULL THEN
    IF NOT p_create THEN RAISE EXCEPTION 'SCHOOL_GROUP_MISSING'; END IF;
    gid := public.create_group(p_name, '', auth.uid(), coalesce(nick, 'Student'));
    INSERT INTO public.cems_school_group(school_key, group_id) VALUES (p_key, gid);
  ELSIF NOT EXISTS (SELECT 1 FROM public.group_member WHERE group_id = gid AND user_id = auth.uid()) THEN
    SELECT invite_code INTO code FROM public.group_info WHERE id = gid;
    PERFORM public.join_group(code, auth.uid(), coalesce(nick, 'Student'));
  END IF;
  RETURN gid;
END $$;

-- Busy days for travel-window suggestions: dates and minutes only, no course names or notes.
CREATE OR REPLACE FUNCTION public.cems_onboarding_busy() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT jsonb_build_object(
    'timeZone', (SELECT timezone FROM public.profiles WHERE uid = auth.uid()),
    'busy', coalesce((SELECT jsonb_agg(jsonb_build_object('date', d, 'start', s, 'end', e) ORDER BY d)
      FROM (SELECT schedule_date::text AS d, start_min AS s, end_min AS e FROM public.user_schedule
            WHERE user_id = auth.uid() AND schedule_date IS NOT NULL ORDER BY schedule_date LIMIT 3001) x), '[]'::jsonb))
  WHERE auth.uid() IS NOT NULL AND auth.uid() <> ''
$$;

-- Dida OAuth sessions (site-wide, search only). Only a caller holding the backend's secret can read or write.
CREATE TABLE IF NOT EXISTS public.cems_dida_session(
  kind text PRIMARY KEY CHECK (kind IN ('flight', 'hotel')),
  sealed text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cems_dida_session ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cems_dida_session FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.cems_dida_key_ok(p_key text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT p_key IS NOT NULL AND encode(sha256(convert_to(p_key, 'UTF8')), 'hex') = '8ac220483cd79cd4740057942ed36428fe67472ab6c4ee0b0d5590540448df0b'
$$;
REVOKE ALL ON FUNCTION public.cems_dida_key_ok(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.cems_dida_session_get(p_kind text, p_key text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE v text;
BEGIN
  IF NOT public.cems_dida_key_ok(p_key) THEN RAISE EXCEPTION 'DIDA_ACCESS_DENIED'; END IF;
  SELECT sealed INTO v FROM public.cems_dida_session WHERE kind = p_kind;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.cems_dida_session_put(p_kind text, p_key text, p_sealed text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
  IF NOT public.cems_dida_key_ok(p_key) THEN RAISE EXCEPTION 'DIDA_ACCESS_DENIED'; END IF;
  IF p_kind NOT IN ('flight', 'hotel') OR length(coalesce(p_sealed, '')) NOT BETWEEN 1 AND 60000 THEN RAISE EXCEPTION 'DIDA_INVALID'; END IF;
  INSERT INTO public.cems_dida_session(kind, sealed, updated_at) VALUES (p_kind, p_sealed, now())
  ON CONFLICT (kind) DO UPDATE SET sealed = excluded.sealed, updated_at = now();
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.cems_onboarding_get(), public.cems_onboarding_put(integer, jsonb, integer, jsonb, uuid, bigint, boolean, text),
  public.cems_school_group_info(text), public.cems_school_group_join(text, text, boolean), public.cems_onboarding_busy(),
  public.cems_dida_session_get(text, text), public.cems_dida_session_put(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cems_onboarding_get(), public.cems_onboarding_put(integer, jsonb, integer, jsonb, uuid, bigint, boolean, text),
  public.cems_school_group_info(text), public.cems_school_group_join(text, text, boolean), public.cems_onboarding_busy(),
  public.cems_dida_session_get(text, text), public.cems_dida_session_put(text, text, text) TO authenticated;

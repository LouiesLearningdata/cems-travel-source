BEGIN;

-- Meeting point for a trip (travel_proposal), designed by the travel assistant and adopted by the organiser.
-- Every trip member can read it; only the organiser can set or change it.
CREATE TABLE public.proposal_meeting (
  proposal_id bigint PRIMARY KEY REFERENCES public.travel_proposal(id) ON DELETE CASCADE,
  point jsonb NOT NULL CHECK (jsonb_typeof(point) = 'object' AND length(point::text) <= 20000),
  decided_by text NOT NULL DEFAULT auth.uid(),
  decided_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.proposal_meeting ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.proposal_meeting FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.proposal_meeting TO authenticated;
GRANT ALL ON public.proposal_meeting TO service_role;
CREATE POLICY proposal_meeting_read ON public.proposal_meeting FOR SELECT TO authenticated
  USING (public.is_proposal_member(proposal_id));
CREATE POLICY proposal_meeting_insert ON public.proposal_meeting FOR INSERT TO authenticated
  WITH CHECK (decided_by = auth.uid() AND EXISTS (SELECT 1 FROM public.travel_proposal tp WHERE tp.id = proposal_id AND tp.proposer_id = auth.uid()));
CREATE POLICY proposal_meeting_update ON public.proposal_meeting FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.travel_proposal tp WHERE tp.id = proposal_id AND tp.proposer_id = auth.uid()))
  WITH CHECK (decided_by = auth.uid() AND EXISTS (SELECT 1 FROM public.travel_proposal tp WHERE tp.id = proposal_id AND tp.proposer_id = auth.uid()));
CREATE POLICY proposal_meeting_delete ON public.proposal_meeting FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.travel_proposal tp WHERE tp.id = proposal_id AND tp.proposer_id = auth.uid()));

-- One transport comparison per member: from their departure city to the meeting point.
-- A member reads only their own row; the organiser reads every row of the trip.
CREATE TABLE public.proposal_member_route (
  proposal_id bigint NOT NULL REFERENCES public.travel_proposal(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  origin text NOT NULL CHECK (length(origin) BETWEEN 1 AND 120),
  meeting text NOT NULL CHECK (length(meeting) BETWEEN 1 AND 160),
  result jsonb NOT NULL CHECK (jsonb_typeof(result) = 'object' AND length(result::text) <= 30000),
  source text NOT NULL CHECK (source IN ('wendao', 'estimate')),
  checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (proposal_id, user_id)
);
ALTER TABLE public.proposal_member_route ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.proposal_member_route FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.proposal_member_route TO authenticated;
GRANT ALL ON public.proposal_member_route TO service_role;
CREATE POLICY proposal_member_route_read ON public.proposal_member_route FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.travel_proposal tp WHERE tp.id = proposal_id AND tp.proposer_id = auth.uid()));

-- Saved by the travel service with the caller's credentials: a member for themselves, the organiser for any member.
CREATE FUNCTION public.save_member_route(p_proposal_id bigint, p_user_id text, p_origin text, p_meeting text, p_result jsonb, p_source text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_proposal_member_uid(p_proposal_id, p_user_id) THEN RAISE EXCEPTION 'Not a trip member' USING ERRCODE = '42501'; END IF;
  IF p_user_id <> auth.uid() AND NOT EXISTS (SELECT 1 FROM public.travel_proposal tp WHERE tp.id = p_proposal_id AND tp.proposer_id = auth.uid()) THEN
    RAISE EXCEPTION 'Only the organiser can update other members' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.proposal_member_route(proposal_id, user_id, origin, meeting, result, source, checked_at)
  VALUES (p_proposal_id, p_user_id, p_origin, p_meeting, p_result, p_source, now())
  ON CONFLICT (proposal_id, user_id) DO UPDATE
    SET origin = excluded.origin, meeting = excluded.meeting, result = excluded.result, source = excluded.source, checked_at = now();
  RETURN true;
END; $$;
REVOKE EXECUTE ON FUNCTION public.save_member_route(bigint, text, text, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_member_route(bigint, text, text, text, jsonb, text) TO authenticated;

-- Shared cache of Ctrip Wendao answers (public travel information, no personal data), to save the per-key quota.
CREATE TABLE public.cems_wendao_cache (
  cache_key text PRIMARY KEY CHECK (cache_key ~ '^[0-9a-f]{64}$'),
  answer text NOT NULL CHECK (length(answer) BETWEEN 1 AND 20000),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cems_wendao_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cems_wendao_cache FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.cems_wendao_cache TO authenticated;
GRANT ALL ON public.cems_wendao_cache TO service_role;
CREATE POLICY cems_wendao_cache_read ON public.cems_wendao_cache FOR SELECT TO authenticated USING (true);

CREATE FUNCTION public.cems_wendao_cache_put(p_key text, p_answer text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.cems_wendao_cache(cache_key, answer, created_at) VALUES (p_key, p_answer, now())
  ON CONFLICT (cache_key) DO UPDATE SET answer = excluded.answer, created_at = now();
  RETURN true;
END; $$;
REVOKE EXECUTE ON FUNCTION public.cems_wendao_cache_put(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cems_wendao_cache_put(text, text) TO authenticated;

COMMIT;

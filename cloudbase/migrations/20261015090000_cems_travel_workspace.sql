-- Additive v2 workspace. Existing travel_proposal / itinerary / ledger tables are preserved.
BEGIN;
CREATE TABLE public.cems_reviewer (uid text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.cems_reviewer(uid) VALUES ('2102405294528139264');
REVOKE ALL ON public.cems_reviewer FROM anon, authenticated;
GRANT ALL ON public.cems_reviewer TO service_role;
CREATE FUNCTION public.cems_google_user() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT EXISTS(SELECT 1 FROM auth.users u WHERE u.sub=auth.uid() AND
 (u.created_from='google' OR EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(u.providers)='array' THEN u.providers ELSE '[]'::jsonb END) p WHERE p->>'id' LIKE 'google:%')));
$$;
CREATE FUNCTION public.cems_is_reviewer() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT public.cems_google_user() AND EXISTS(SELECT 1 FROM public.cems_reviewer WHERE uid=auth.uid());
$$;
CREATE FUNCTION public.cems_identity() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT jsonb_build_object('uid',auth.uid(),'google',public.cems_google_user(),'reviewer',public.cems_is_reviewer());
$$;
REVOKE ALL ON FUNCTION public.cems_identity() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cems_identity() TO authenticated,service_role;

CREATE TABLE public.cems_trip (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id text NOT NULL DEFAULT auth.uid(), group_id bigint REFERENCES public.group_info(id),
 version integer NOT NULL DEFAULT 1, data jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cems_trip_owner ON public.cems_trip(owner_id);
CREATE TABLE public.cems_trip_member (
 trip_id uuid NOT NULL REFERENCES public.cems_trip(id) ON DELETE CASCADE, uid text NOT NULL, role text NOT NULL CHECK(role IN ('editor','viewer')),
 joined_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(trip_id,uid)
);
CREATE INDEX cems_trip_member_uid ON public.cems_trip_member(uid);
CREATE TABLE public.cems_trip_invite (
 trip_id uuid PRIMARY KEY REFERENCES public.cems_trip(id) ON DELETE CASCADE, code uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days'
);
CREATE FUNCTION public.cems_trip_access(p_id uuid,p_edit boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT public.cems_google_user() AND EXISTS(SELECT 1 FROM public.cems_trip t WHERE t.id=p_id AND
 (t.owner_id=auth.uid() OR EXISTS(SELECT 1 FROM public.cems_trip_member m WHERE m.trip_id=t.id AND m.uid=auth.uid() AND (NOT p_edit OR m.role='editor'))
 OR (NOT p_edit AND t.group_id IS NOT NULL AND public.is_group_member(t.group_id))));
$$;
ALTER TABLE public.cems_trip ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_trip_member ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_trip_invite ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.cems_trip,public.cems_trip_member TO authenticated;
GRANT ALL ON public.cems_trip,public.cems_trip_member,public.cems_trip_invite TO service_role;
CREATE POLICY cems_trip_read ON public.cems_trip FOR SELECT TO authenticated USING(public.cems_trip_access(id));
CREATE POLICY cems_member_read ON public.cems_trip_member FOR SELECT TO authenticated USING(public.cems_trip_access(trip_id));
-- Writes use versioned RPC, never a client-side owner/role field.
CREATE FUNCTION public.cems_save_trip(p_id uuid,p_version integer,p_data jsonb,p_group_id bigint DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE t public.cems_trip; result public.cems_trip;
BEGIN
 IF NOT public.cems_google_user() THEN RAISE EXCEPTION 'Google login required' USING ERRCODE='42501'; END IF;
 IF p_data->>'destination' NOT IN ('swiss','barcelona','vienna') OR (p_data->>'schemaVersion')::int<>2 THEN RAISE EXCEPTION 'Unsupported destination/schema'; END IF;
 IF length(trim(p_data->>'title')) NOT BETWEEN 1 AND 120 OR (p_data->>'travelerCount')::int NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid title or traveler count'; END IF;
 IF (p_data->>'endDate')::date < (p_data->>'startDate')::date OR (p_data->>'endDate')::date-(p_data->>'startDate')::date>59 THEN RAISE EXCEPTION 'Invalid date range'; END IF;
 IF p_id IS NULL THEN
  IF p_group_id IS NOT NULL AND NOT public.is_group_member(p_group_id) THEN RAISE EXCEPTION 'Group membership required' USING ERRCODE='42501'; END IF;
  INSERT INTO public.cems_trip(owner_id,group_id,data) VALUES(auth.uid(),p_group_id,p_data) RETURNING * INTO result;
 ELSE
  SELECT * INTO t FROM public.cems_trip WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR NOT public.cems_trip_access(p_id,true) THEN RAISE EXCEPTION 'Trip edit denied' USING ERRCODE='42501'; END IF;
  IF t.version<>p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT: Reload before saving' USING ERRCODE='40001'; END IF;
  UPDATE public.cems_trip SET data=p_data,version=version+1,updated_at=now() WHERE id=p_id RETURNING * INTO result;
 END IF;
 -- Obsolete weather nodes are cancelled; successful snapshots remain in the trip/history.
 UPDATE public.cems_weather_job SET status='cancelled' WHERE trip_id=result.id AND date_version<>concat(p_data->>'destination',':',p_data->>'startDate',':',p_data->>'endDate') AND status IN ('pending','failed');
 RETURN to_jsonb(result);
END; $$;
CREATE FUNCTION public.cems_invite(p_trip_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE i public.cems_trip_invite;
BEGIN
 IF NOT public.cems_google_user() OR NOT EXISTS(SELECT 1 FROM public.cems_trip WHERE id=p_trip_id AND owner_id=auth.uid()) THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
 INSERT INTO public.cems_trip_invite(trip_id) VALUES(p_trip_id) ON CONFLICT(trip_id) DO UPDATE SET code=gen_random_uuid(),expires_at=now()+interval '7 days' RETURNING * INTO i;
 RETURN to_jsonb(i);
END; $$;
CREATE FUNCTION public.cems_join_trip(p_code uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE tid uuid;
BEGIN
 IF NOT public.cems_google_user() THEN RAISE EXCEPTION 'Google login required' USING ERRCODE='42501'; END IF;
 SELECT trip_id INTO tid FROM public.cems_trip_invite WHERE code=p_code AND expires_at>now();
 IF tid IS NULL THEN RAISE EXCEPTION 'Invite invalid or expired'; END IF;
 INSERT INTO public.cems_trip_member(trip_id,uid,role) VALUES(tid,auth.uid(),'viewer') ON CONFLICT DO NOTHING;
 RETURN tid;
END; $$;
CREATE FUNCTION public.cems_member_role(p_trip_id uuid,p_uid text,p_role text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
BEGIN
 IF NOT public.cems_google_user() OR NOT EXISTS(SELECT 1 FROM public.cems_trip WHERE id=p_trip_id AND owner_id=auth.uid()) THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
 IF p_role NOT IN ('viewer','editor','remove') THEN RAISE EXCEPTION 'Invalid role'; END IF;
 IF p_role='remove' THEN DELETE FROM public.cems_trip_member WHERE trip_id=p_trip_id AND uid=p_uid;
 ELSE UPDATE public.cems_trip_member SET role=p_role WHERE trip_id=p_trip_id AND uid=p_uid; END IF;
END; $$;

CREATE TABLE public.cems_expense (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),trip_id uuid NOT NULL REFERENCES public.cems_trip(id) ON DELETE CASCADE,author_id text NOT NULL DEFAULT auth.uid(),data jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX cems_expense_trip ON public.cems_expense(trip_id);
CREATE TABLE public.cems_journal (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),trip_id uuid NOT NULL REFERENCES public.cems_trip(id) ON DELETE CASCADE,author_id text NOT NULL DEFAULT auth.uid(),date date NOT NULL,title text NOT NULL DEFAULT '',text text NOT NULL DEFAULT '',place text NOT NULL DEFAULT '',visibility text NOT NULL DEFAULT 'private' CHECK(visibility IN ('private','trip')),photos jsonb NOT NULL DEFAULT '[]',created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX cems_journal_trip ON public.cems_journal(trip_id,date);
ALTER TABLE public.cems_expense ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_journal ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.cems_expense,public.cems_journal TO authenticated;
GRANT ALL ON public.cems_expense,public.cems_journal TO service_role;
CREATE POLICY cems_expense_read ON public.cems_expense FOR SELECT TO authenticated USING(public.cems_trip_access(trip_id));
CREATE POLICY cems_expense_insert ON public.cems_expense FOR INSERT TO authenticated WITH CHECK(author_id=auth.uid() AND public.cems_trip_access(trip_id,true));
CREATE POLICY cems_expense_update ON public.cems_expense FOR UPDATE TO authenticated USING(author_id=auth.uid() AND public.cems_trip_access(trip_id,true)) WITH CHECK(author_id=auth.uid() AND public.cems_trip_access(trip_id,true));
CREATE POLICY cems_expense_delete ON public.cems_expense FOR DELETE TO authenticated USING(author_id=auth.uid() AND public.cems_trip_access(trip_id,true));
CREATE POLICY cems_journal_read ON public.cems_journal FOR SELECT TO authenticated USING(public.cems_google_user() AND (author_id=auth.uid() OR (visibility='trip' AND public.cems_trip_access(trip_id))));
CREATE POLICY cems_journal_insert ON public.cems_journal FOR INSERT TO authenticated WITH CHECK(author_id=auth.uid() AND public.cems_trip_access(trip_id));
CREATE POLICY cems_journal_update ON public.cems_journal FOR UPDATE TO authenticated USING(author_id=auth.uid() AND public.cems_trip_access(trip_id)) WITH CHECK(author_id=auth.uid() AND public.cems_trip_access(trip_id));
CREATE POLICY cems_journal_delete ON public.cems_journal FOR DELETE TO authenticated USING(author_id=auth.uid() AND public.cems_trip_access(trip_id));

CREATE TABLE public.cems_weather_job (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),trip_id uuid NOT NULL REFERENCES public.cems_trip(id) ON DELETE CASCADE,date_version text NOT NULL,node text NOT NULL CHECK(node IN ('creation','seven_days','one_day')),due_at timestamptz NOT NULL,status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','ready','failed','cancelled')),attempts int NOT NULL DEFAULT 0,result jsonb,error text NOT NULL DEFAULT '',updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(trip_id,date_version,node));
CREATE INDEX cems_weather_due ON public.cems_weather_job(status,due_at);
ALTER TABLE public.cems_weather_job ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.cems_weather_job TO authenticated;
GRANT ALL ON public.cems_weather_job TO service_role;
CREATE POLICY cems_weather_read ON public.cems_weather_job FOR SELECT TO authenticated USING(public.cems_trip_access(trip_id));

CREATE TABLE public.cems_contribution (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),author_id text NOT NULL DEFAULT auth.uid(),version int NOT NULL DEFAULT 1,status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','checking','review','returned','rejected','published','withdrawn')),data jsonb NOT NULL,agent_report jsonb,reviewed_version int,reason text NOT NULL DEFAULT '',created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX cems_contribution_author ON public.cems_contribution(author_id);
CREATE TABLE public.cems_place_release (id uuid PRIMARY KEY REFERENCES public.cems_contribution(id),version int NOT NULL,data jsonb NOT NULL,agent_report jsonb NOT NULL,reviewer_id text NOT NULL,published_at timestamptz NOT NULL DEFAULT now(),active boolean NOT NULL DEFAULT true);
ALTER TABLE public.cems_contribution ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_place_release ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.cems_contribution,public.cems_place_release TO authenticated;
GRANT ALL ON public.cems_contribution,public.cems_place_release TO service_role;
CREATE POLICY cems_contribution_read ON public.cems_contribution FOR SELECT TO authenticated USING(public.cems_google_user() AND (author_id=auth.uid() OR public.cems_is_reviewer()));
CREATE POLICY cems_release_read ON public.cems_place_release FOR SELECT TO authenticated USING(public.cems_google_user() AND active);
CREATE FUNCTION public.cems_submit_place(p_id uuid,p_version int,p_data jsonb,p_submit boolean DEFAULT true) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE old public.cems_contribution; result public.cems_contribution;
BEGIN
 IF NOT public.cems_google_user() THEN RAISE EXCEPTION 'Google login required' USING ERRCODE='42501'; END IF;
 IF p_data->>'destination' NOT IN ('swiss','barcelona','vienna') OR length(trim(p_data->>'name'))=0 OR length(p_data->>'description')<20 OR p_data->>'sourceUrl' !~ '^https://' OR (p_data->>'latitude')::numeric NOT BETWEEN 34 AND 72 OR (p_data->>'longitude')::numeric NOT BETWEEN -25 AND 45 THEN RAISE EXCEPTION 'Invalid place or source'; END IF;
 IF p_id IS NULL THEN
 INSERT INTO public.cems_contribution(data,status) VALUES(p_data,CASE WHEN p_submit THEN 'submitted' ELSE 'draft' END) RETURNING * INTO result;
 ELSE
 SELECT * INTO old FROM public.cems_contribution WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR old.author_id<>auth.uid() THEN RAISE EXCEPTION 'Author required' USING ERRCODE='42501'; END IF;
 IF old.version<>p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 UPDATE public.cems_contribution SET data=p_data,version=version+1,status=CASE WHEN p_submit THEN 'submitted' ELSE 'draft' END,agent_report=NULL,reviewed_version=NULL,reason='',updated_at=now() WHERE id=p_id RETURNING * INTO result;
 END IF;
 RETURN to_jsonb(result);
END; $$;
CREATE FUNCTION public.cems_review_place(p_id uuid,p_version int,p_decision text,p_reason text DEFAULT '') RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE c public.cems_contribution;
BEGIN
 IF NOT public.cems_is_reviewer() THEN RAISE EXCEPTION 'Reviewer denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM public.cems_contribution WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR c.version<>p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF p_decision='approve' THEN
  IF c.status<>'review' OR c.reviewed_version<>c.version OR c.agent_report->>'result'<>'ready' THEN RAISE EXCEPTION 'Exact version must pass Agent review'; END IF;
  INSERT INTO public.cems_place_release(id,version,data,agent_report,reviewer_id) VALUES(c.id,c.version,c.data,c.agent_report,auth.uid()) ON CONFLICT(id) DO UPDATE SET version=EXCLUDED.version,data=EXCLUDED.data,agent_report=EXCLUDED.agent_report,reviewer_id=EXCLUDED.reviewer_id,published_at=now(),active=true;
  UPDATE public.cems_contribution SET status='published',reason=p_reason,updated_at=now() WHERE id=c.id;
 ELSIF p_decision IN ('return','reject') THEN
  IF length(trim(p_reason))=0 THEN RAISE EXCEPTION 'Decision reason required'; END IF;
  UPDATE public.cems_contribution SET status=CASE WHEN p_decision='return' THEN 'returned' ELSE 'rejected' END,reason=p_reason,updated_at=now() WHERE id=c.id;
 ELSIF p_decision='unpublish' THEN
  IF length(trim(p_reason))=0 THEN RAISE EXCEPTION 'Reason required'; END IF;
  UPDATE public.cems_place_release SET active=false WHERE id=c.id;
  UPDATE public.cems_contribution SET status='withdrawn',reason=p_reason,updated_at=now() WHERE id=c.id;
 ELSE RAISE EXCEPTION 'Invalid decision'; END IF;
END; $$;
CREATE FUNCTION public.cems_withdraw_place(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
BEGIN
 IF NOT public.cems_google_user() OR NOT EXISTS(SELECT 1 FROM public.cems_contribution WHERE id=p_id AND author_id=auth.uid()) THEN RAISE EXCEPTION 'Author required' USING ERRCODE='42501'; END IF;
 UPDATE public.cems_place_release SET active=false WHERE id=p_id;
 UPDATE public.cems_contribution SET status='withdrawn',updated_at=now() WHERE id=p_id;
END; $$;
CREATE TABLE public.cems_route_share (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),author_id text NOT NULL DEFAULT auth.uid(),trip_id uuid REFERENCES public.cems_trip(id),data jsonb NOT NULL,active boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.cems_route_share ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON public.cems_route_share TO authenticated;
GRANT ALL ON public.cems_route_share TO service_role;
CREATE POLICY cems_share_read ON public.cems_route_share FOR SELECT TO authenticated USING(public.cems_google_user() AND (active OR author_id=auth.uid()));
CREATE POLICY cems_share_insert ON public.cems_route_share FOR INSERT TO authenticated WITH CHECK(author_id=auth.uid() AND public.cems_trip_access(trip_id,true));
CREATE POLICY cems_share_update ON public.cems_route_share FOR UPDATE TO authenticated USING(author_id=auth.uid() AND public.cems_google_user()) WITH CHECK(author_id=auth.uid() AND public.cems_google_user());

-- Private object storage. Raw recordings are never uploaded. Journals/photos are author-private by default.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types) VALUES('cems-private','CEMS private travel media',false,10485760,ARRAY['image/jpeg','image/png','image/webp']);
CREATE POLICY cems_media_read ON storage.objects FOR SELECT TO authenticated USING(bucket_id='cems-private' AND public.cems_google_user() AND (storage.foldername(name))[1]=auth.uid());
CREATE POLICY cems_media_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='cems-private' AND public.cems_google_user() AND (storage.foldername(name))[1]=auth.uid());
CREATE POLICY cems_media_update ON storage.objects FOR UPDATE TO authenticated USING(bucket_id='cems-private' AND public.cems_google_user() AND (storage.foldername(name))[1]=auth.uid()) WITH CHECK(bucket_id='cems-private' AND public.cems_google_user() AND (storage.foldername(name))[1]=auth.uid());
CREATE POLICY cems_media_delete ON storage.objects FOR DELETE TO authenticated USING(bucket_id='cems-private' AND public.cems_google_user() AND (storage.foldername(name))[1]=auth.uid());

REVOKE ALL ON FUNCTION public.cems_save_trip(uuid,int,jsonb,bigint),public.cems_invite(uuid),public.cems_join_trip(uuid),public.cems_member_role(uuid,text,text),public.cems_submit_place(uuid,int,jsonb,boolean),public.cems_review_place(uuid,int,text,text),public.cems_withdraw_place(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cems_save_trip(uuid,int,jsonb,bigint),public.cems_invite(uuid),public.cems_join_trip(uuid),public.cems_member_role(uuid,text,text),public.cems_submit_place(uuid,int,jsonb,boolean),public.cems_review_place(uuid,int,text,text),public.cems_withdraw_place(uuid) TO authenticated;
COMMIT;

-- Local testing uses a real password account. A trusted local launcher grants an
-- eight-hour window; the account has no reviewer role and keeps all owner checks.
CREATE TABLE public.cems_test_access (
  uid text PRIMARY KEY,
  enabled_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at <= enabled_at + interval '12 hours')
);
ALTER TABLE public.cems_test_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cems_test_access FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cems_test_access TO service_role;

CREATE FUNCTION public.cems_app_user() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT CASE WHEN EXISTS (SELECT 1 FROM public.cems_test_access WHERE uid=auth.uid())
 THEN EXISTS (SELECT 1 FROM public.cems_test_access WHERE uid=auth.uid() AND expires_at>now())
 ELSE public.cems_google_user() END;
$$;
REVOKE ALL ON FUNCTION public.cems_app_user() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cems_app_user() TO authenticated,service_role;

-- Keep provider verification honest: test users never claim a Google identity.
CREATE OR REPLACE FUNCTION public.cems_identity() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT jsonb_build_object('uid',auth.uid(),'google',public.cems_google_user(),
 'reviewer',public.cems_is_reviewer() AND NOT EXISTS(SELECT 1 FROM public.cems_test_access WHERE uid=auth.uid()),
 'test',EXISTS(SELECT 1 FROM public.cems_test_access WHERE uid=auth.uid()),
 'testExpiresAt',(SELECT expires_at FROM public.cems_test_access WHERE uid=auth.uid()));
$$;

-- The following definitions were captured from the live schema. Only their
-- admission helper changes; ownership, membership and version checks stay intact.

CREATE OR REPLACE FUNCTION public.cems_invite(p_trip_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE i public.cems_trip_invite;
BEGIN
 IF NOT public.cems_app_user() OR NOT EXISTS(SELECT 1 FROM public.cems_trip WHERE id=p_trip_id AND owner_id=auth.uid()) THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
 INSERT INTO public.cems_trip_invite(trip_id) VALUES(p_trip_id) ON CONFLICT(trip_id) DO UPDATE SET code=gen_random_uuid(),expires_at=now()+interval '7 days' RETURNING * INTO i;
 RETURN to_jsonb(i);
END; $function$
;

CREATE OR REPLACE FUNCTION public.cems_join_trip(p_code uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE tid uuid;
BEGIN
 IF NOT public.cems_app_user() THEN RAISE EXCEPTION 'Google login required' USING ERRCODE='42501'; END IF;
 SELECT trip_id INTO tid FROM public.cems_trip_invite WHERE code=p_code AND expires_at>now();
 IF tid IS NULL THEN RAISE EXCEPTION 'Invite invalid or expired'; END IF;
 INSERT INTO public.cems_trip_member(trip_id,uid,role) VALUES(tid,auth.uid(),'viewer') ON CONFLICT DO NOTHING;
 RETURN tid;
END; $function$
;

CREATE OR REPLACE FUNCTION public.cems_member_role(p_trip_id uuid, p_uid text, p_role text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
BEGIN
 IF NOT public.cems_app_user() OR NOT EXISTS(SELECT 1 FROM public.cems_trip WHERE id=p_trip_id AND owner_id=auth.uid()) THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
 IF p_role NOT IN ('viewer','editor','remove') THEN RAISE EXCEPTION 'Invalid role'; END IF;
 IF p_role='remove' THEN DELETE FROM public.cems_trip_member WHERE trip_id=p_trip_id AND uid=p_uid;
 ELSE UPDATE public.cems_trip_member SET role=p_role WHERE trip_id=p_trip_id AND uid=p_uid; END IF;
END; $function$
;

CREATE OR REPLACE FUNCTION public.cems_submit_place(p_id uuid, p_version integer, p_data jsonb, p_submit boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE old public.cems_contribution; result public.cems_contribution;
BEGIN
 IF NOT public.cems_app_user() THEN RAISE EXCEPTION 'Google login required' USING ERRCODE='42501'; END IF;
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
END; $function$
;

CREATE OR REPLACE FUNCTION public.cems_withdraw_place(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
BEGIN
 IF NOT public.cems_app_user() OR NOT EXISTS(SELECT 1 FROM public.cems_contribution WHERE id=p_id AND author_id=auth.uid()) THEN RAISE EXCEPTION 'Author required' USING ERRCODE='42501'; END IF;
 UPDATE public.cems_place_release SET active=false WHERE id=p_id;
 UPDATE public.cems_contribution SET status='withdrawn',updated_at=now() WHERE id=p_id;
END; $function$
;

CREATE OR REPLACE FUNCTION public.cems_save_trip(p_id uuid, p_version integer, p_data jsonb, p_group_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE t public.cems_trip; result public.cems_trip;
BEGIN
 IF NOT public.cems_app_user() THEN RAISE EXCEPTION 'Google login required' USING ERRCODE='42501'; END IF;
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
 INSERT INTO public.cems_weather_job(trip_id,date_version,node,due_at)
 VALUES(result.id,concat(p_data->>'destination',':',p_data->>'startDate',':',p_data->>'endDate'),'creation',now()) ON CONFLICT DO NOTHING;
 INSERT INTO public.cems_weather_job(trip_id,date_version,node,due_at)
 SELECT result.id,concat(p_data->>'destination',':',p_data->>'startDate',':',p_data->>'endDate'),n.node,n.due
 FROM (VALUES ('seven_days',((p_data->>'startDate')::date-7+time '09:00') AT TIME ZONE 'Europe/Zurich'),('one_day',((p_data->>'startDate')::date-1+time '09:00') AT TIME ZONE 'Europe/Zurich')) n(node,due)
 WHERE n.due>=now() ON CONFLICT DO NOTHING;
 RETURN to_jsonb(result);
END; $function$
;

CREATE OR REPLACE FUNCTION public.cems_trip_access(p_id uuid, p_edit boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
 SELECT public.cems_app_user() AND EXISTS(SELECT 1 FROM public.cems_trip t WHERE t.id=p_id AND
 (t.owner_id=auth.uid() OR EXISTS(SELECT 1 FROM public.cems_trip_member m WHERE m.trip_id=t.id AND m.uid=auth.uid() AND (NOT p_edit OR m.role='editor'))
 OR (NOT p_edit AND t.group_id IS NOT NULL AND public.is_group_member(t.group_id))));
$function$
;

ALTER POLICY "cems_contribution_read" ON "public"."cems_contribution" USING ((cems_app_user() AND ((author_id = auth.uid()) OR cems_is_reviewer())));

ALTER POLICY "cems_release_read" ON "public"."cems_place_release" USING ((cems_app_user() AND active));

ALTER POLICY "cems_share_read" ON "public"."cems_route_share" USING ((cems_app_user() AND (active OR (author_id = auth.uid()))));

ALTER POLICY "cems_share_update" ON "public"."cems_route_share" USING (((author_id = auth.uid()) AND cems_app_user())) WITH CHECK (((author_id = auth.uid()) AND cems_app_user()));

ALTER POLICY "cems_journal_read" ON "public"."cems_journal" USING ((cems_app_user() AND ((author_id = auth.uid()) OR ((visibility = 'trip'::text) AND cems_trip_access(trip_id)))));

ALTER POLICY "cems_media_read" ON "storage"."objects" USING (((bucket_id = 'cems-private'::text) AND cems_app_user() AND ((storage.foldername(name))[1] = auth.uid())));

ALTER POLICY "cems_media_insert" ON "storage"."objects" WITH CHECK (((bucket_id = 'cems-private'::text) AND cems_app_user() AND ((storage.foldername(name))[1] = auth.uid())));

ALTER POLICY "cems_media_update" ON "storage"."objects" USING (((bucket_id = 'cems-private'::text) AND cems_app_user() AND ((storage.foldername(name))[1] = auth.uid()))) WITH CHECK (((bucket_id = 'cems-private'::text) AND cems_app_user() AND ((storage.foldername(name))[1] = auth.uid())));

ALTER POLICY "cems_media_delete" ON "storage"."objects" USING (((bucket_id = 'cems-private'::text) AND cems_app_user() AND ((storage.foldername(name))[1] = auth.uid())));

ALTER POLICY "cems_media_explicit_journal" ON "storage"."objects" USING (((bucket_id = 'cems-private'::text) AND cems_app_user() AND (EXISTS ( SELECT 1
   FROM cems_journal j
  WHERE ((j.visibility = 'trip'::text) AND (j.author_id = (storage.foldername(objects.name))[1]) AND (j.photos @> jsonb_build_array(jsonb_build_object('path', objects.name))) AND cems_trip_access(j.trip_id))))));

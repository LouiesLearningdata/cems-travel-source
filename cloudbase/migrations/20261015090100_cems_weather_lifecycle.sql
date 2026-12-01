BEGIN;
CREATE TABLE public.cems_weather_review(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),trip_id uuid NOT NULL REFERENCES public.cems_trip(id) ON DELETE CASCADE,data jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX cems_weather_review_trip ON public.cems_weather_review(trip_id,created_at);
ALTER TABLE public.cems_weather_review ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.cems_weather_review TO authenticated;
GRANT ALL ON public.cems_weather_review TO service_role;
CREATE POLICY cems_weather_review_read ON public.cems_weather_review FOR SELECT TO authenticated USING(public.cems_trip_access(trip_id));
CREATE UNIQUE INDEX cems_legacy_import_once ON public.cems_trip(owner_id,(data->'legacySource'->>'type'),(data->'legacySource'->>'id')) WHERE data ? 'legacySource';
CREATE POLICY cems_media_explicit_journal ON storage.objects FOR SELECT TO authenticated USING(bucket_id='cems-private' AND public.cems_google_user() AND EXISTS(SELECT 1 FROM public.cems_journal j WHERE j.visibility='trip' AND j.author_id=(storage.foldername(name))[1] AND j.photos @> jsonb_build_array(jsonb_build_object('path',name)) AND public.cems_trip_access(j.trip_id)));
CREATE OR REPLACE FUNCTION public.cems_save_trip(p_id uuid,p_version integer,p_data jsonb,p_group_id bigint DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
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
 INSERT INTO public.cems_weather_job(trip_id,date_version,node,due_at)
 VALUES(result.id,concat(p_data->>'destination',':',p_data->>'startDate',':',p_data->>'endDate'),'creation',now()) ON CONFLICT DO NOTHING;
 INSERT INTO public.cems_weather_job(trip_id,date_version,node,due_at)
 SELECT result.id,concat(p_data->>'destination',':',p_data->>'startDate',':',p_data->>'endDate'),n.node,n.due
 FROM (VALUES ('seven_days',((p_data->>'startDate')::date-7+time '09:00') AT TIME ZONE 'Europe/Zurich'),('one_day',((p_data->>'startDate')::date-1+time '09:00') AT TIME ZONE 'Europe/Zurich')) n(node,due)
 WHERE n.due>=now() ON CONFLICT DO NOTHING;
 RETURN to_jsonb(result);
END; $$;

COMMIT;

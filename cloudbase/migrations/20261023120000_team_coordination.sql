-- Additive coordination for the existing UUID Trip. No production data is rewritten.
-- These tables deliberately have no browser grants: all access uses the bounded RPCs below.
BEGIN;
CREATE TABLE public.cems_coordination (
 trip_id uuid PRIMARY KEY REFERENCES public.cems_trip(id) ON DELETE CASCADE,
 version integer NOT NULL DEFAULT 1,
 decision jsonb NOT NULL DEFAULT '{"status":"collecting","deadline":null,"optionId":null,"tiedOptionIds":[],"tally":[],"reason":""}',
 departure text NOT NULL DEFAULT 'planning' CHECK(departure IN ('planning','departed','completed')),
 report text NOT NULL DEFAULT '', report_updated_at timestamptz, report_input_version integer,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.cems_coordination_person (
 trip_id uuid NOT NULL REFERENCES public.cems_coordination(trip_id) ON DELETE CASCADE,
 uid text NOT NULL, participation text NOT NULL DEFAULT 'interested' CHECK(participation IN ('interested','confirmed','withdrawn')),
 questionnaire jsonb, questionnaire_updated_at timestamptz, history jsonb NOT NULL DEFAULT '[]', availability jsonb,
 display_name text NOT NULL DEFAULT '', avatar_url text NOT NULL DEFAULT '',
 PRIMARY KEY(trip_id,uid)
);
CREATE TABLE public.cems_coordination_wish (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), trip_id uuid NOT NULL REFERENCES public.cems_coordination(trip_id) ON DELETE CASCADE,
 uid text NOT NULL, data jsonb NOT NULL
);
CREATE INDEX cems_coordination_wish_trip ON public.cems_coordination_wish(trip_id);
CREATE TABLE public.cems_coordination_option (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), trip_id uuid NOT NULL REFERENCES public.cems_coordination(trip_id) ON DELETE CASCADE, data jsonb NOT NULL
);
CREATE INDEX cems_coordination_option_trip ON public.cems_coordination_option(trip_id);
CREATE TABLE public.cems_coordination_ballot (
 trip_id uuid NOT NULL REFERENCES public.cems_coordination(trip_id) ON DELETE CASCADE, uid text NOT NULL,
 option_id uuid NOT NULL REFERENCES public.cems_coordination_option(id) ON DELETE CASCADE, PRIMARY KEY(trip_id,uid)
);
CREATE TABLE public.cems_trip_join_request (
 trip_id uuid NOT NULL REFERENCES public.cems_coordination(trip_id) ON DELETE CASCADE, uid text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 note text NOT NULL DEFAULT '', requested_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(trip_id,uid)
);
CREATE TABLE public.cems_discovery_window (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), uid text NOT NULL, version integer NOT NULL DEFAULT 1,
 display_name text NOT NULL, avatar_url text NOT NULL DEFAULT '', city_name text NOT NULL, country_code text NOT NULL,
 city_key text NOT NULL, start_at timestamptz NOT NULL, end_at timestamptz NOT NULL, time_zone text NOT NULL,
 active boolean NOT NULL DEFAULT true, details jsonb NOT NULL DEFAULT '{"itinerary":"","contact":""}',
 CHECK(end_at>start_at), CHECK(end_at-start_at<=interval '120 days')
);
CREATE INDEX cems_discovery_active_city ON public.cems_discovery_window(city_key,start_at,end_at) WHERE active;
CREATE INDEX cems_discovery_owner ON public.cems_discovery_window(uid);
CREATE TABLE public.cems_encounter (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), from_window_id uuid NOT NULL REFERENCES public.cems_discovery_window(id),
 to_window_id uuid NOT NULL REFERENCES public.cems_discovery_window(id), requester_uid text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','cancelled','invalidated')),
 activity text NOT NULL CHECK(activity IN ('coffee','meal','chat')), message text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(from_window_id<>to_window_id)
);
CREATE UNIQUE INDEX cems_encounter_live_pair ON public.cems_encounter(LEAST(from_window_id,to_window_id),GREATEST(from_window_id,to_window_id)) WHERE status IN ('pending','accepted');
ALTER TABLE public.cems_coordination ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_coordination_person ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_coordination_wish ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_coordination_option ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_coordination_ballot ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_trip_join_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_discovery_window ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_encounter ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cems_coordination,public.cems_coordination_person,public.cems_coordination_wish,public.cems_coordination_option,public.cems_coordination_ballot,public.cems_trip_join_request,public.cems_discovery_window,public.cems_encounter FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.cems_coordination,public.cems_coordination_person,public.cems_coordination_wish,public.cems_coordination_option,public.cems_coordination_ballot,public.cems_trip_join_request,public.cems_discovery_window,public.cems_encounter TO service_role;

CREATE FUNCTION public.cems_coordination_logged_in() RETURNS boolean LANGUAGE sql STABLE SET search_path=public,auth AS $$
 SELECT coalesce(auth.uid(),'')<>'' AND coalesce(auth.role(),'') IN ('authenticated','service_role');
$$;
CREATE FUNCTION public.cems_coordination_has_access(p_trip_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT public.cems_coordination_logged_in() AND EXISTS(SELECT 1 FROM public.cems_trip t WHERE t.id=p_trip_id AND
 (t.owner_id=auth.uid() OR EXISTS(SELECT 1 FROM public.cems_trip_member m WHERE m.trip_id=t.id AND m.uid=auth.uid())
 OR (t.group_id IS NOT NULL AND public.is_group_member(t.group_id))));
$$;
CREATE FUNCTION public.cems_coordination_city(p_city text,p_country text) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
BEGIN
 IF length(trim(coalesce(p_city,''))) NOT BETWEEN 1 AND 100 OR upper(coalesce(p_country,''))<>ALL(string_to_array('AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH TR UA GB VA',' ')) THEN
 RAISE EXCEPTION 'INVALID_EUROPE_CITY'; END IF;
 RETURN upper(p_country)||':'||lower(regexp_replace(trim(p_city),'\s+',' ','g'));
END; $$;
CREATE FUNCTION public.cems_coordination_time(p_value text) RETURNS timestamptz LANGUAGE plpgsql STABLE SET search_path=public AS $$
DECLARE result timestamptz;
BEGIN
 IF p_value IS NULL OR p_value !~ '(Z|[+-][0-9]{2}:[0-9]{2})$' THEN RAISE EXCEPTION 'TIME_OFFSET_REQUIRED'; END IF;
 result:=p_value::timestamptz;
 IF NOT isfinite(result) THEN RAISE EXCEPTION 'INVALID_TIME'; END IF;
 RETURN result;
END; $$;
CREATE FUNCTION public.cems_coordination_strings(p_value jsonb,p_limit int DEFAULT 30) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=public AS $$
 SELECT CASE WHEN jsonb_typeof(p_value)='array' THEN jsonb_array_length(p_value)<=p_limit AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_value) v WHERE jsonb_typeof(v)<>'string' OR length(v#>>'{}')>200) ELSE false END;
$$;
CREATE FUNCTION public.cems_coordination_conflicts(p_trip_id uuid,p_option_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('uid',p.uid,'reason',r.reason)),'[]')
 FROM public.cems_coordination_person p CROSS JOIN public.cems_coordination_option o CROSS JOIN LATERAL (
 SELECT 'questionnaire_missing' AS reason WHERE p.questionnaire IS NULL
 UNION ALL SELECT 'budget' WHERE p.questionnaire->>'budgetPerPerson' IS NOT NULL AND (o.data->>'budgetPerPerson' IS NULL OR o.data->>'currency'<>p.questionnaire->>'currency' OR (o.data->>'budgetPerPerson')::numeric>(p.questionnaire->>'budgetPerPerson')::numeric)
 UNION ALL SELECT 'daily_hours' WHERE o.data->>'dailyStart'<p.questionnaire->>'earliestStart' OR o.data->>'dailyEnd'>p.questionnaire->>'latestEnd'
 UNION ALL SELECT 'availability_window' WHERE coalesce((p.availability->>'confirmed')::boolean,false) AND ((p.availability->>'from')::timestamptz>(o.data->>'startAt')::timestamptz OR (p.availability->>'to')::timestamptz<(o.data->>'endAt')::timestamptz)
 UNION ALL SELECT 'schedule_busy' WHERE EXISTS(SELECT 1 FROM public.schedule_busy busy LEFT JOIN public.profiles busy_profile ON busy_profile.uid=busy.user_id WHERE busy.user_id=p.uid AND
  (busy.schedule_date::timestamp+busy.start_min*interval '1 minute') AT TIME ZONE coalesce(busy_profile.timezone,'Europe/Rome') < (o.data->>'endAt')::timestamptz AND
  (busy.schedule_date::timestamp+busy.end_min*interval '1 minute') AT TIME ZONE coalesce(busy_profile.timezone,'Europe/Rome') > (o.data->>'startAt')::timestamptz)
 UNION ALL SELECT constraint_text FROM jsonb_array_elements_text(coalesce(p.questionnaire->'diet','[]')||coalesce(p.questionnaire->'hardConstraints','[]')) constraint_text WHERE NOT coalesce(o.data->'satisfiedConstraints','[]') ? constraint_text
 ) r WHERE p.trip_id=p_trip_id AND p.participation='confirmed' AND o.trip_id=p_trip_id AND o.id=p_option_id;
$$;
CREATE FUNCTION public.cems_coordination_invalidate_candidate(p_trip_id uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public,auth AS $$
 UPDATE public.cems_trip SET data=jsonb_set(jsonb_set(data,'{candidate}','null'::jsonb),'{candidateReason}','""'::jsonb),version=version+1,updated_at=now()
 WHERE id=p_trip_id AND (coalesce(data->'candidate','null'::jsonb)<>'null'::jsonb OR coalesce(data->>'candidateReason','')<>'');
$$;
CREATE FUNCTION public.cems_coordination_formal_ready(p_trip_id uuid,p_option_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT coalesce((SELECT
 CASE WHEN jsonb_typeof(t.data->'itinerary')='array' THEN jsonb_array_length(t.data->'itinerary')>0 ELSE false END
 AND coalesce(t.data->'candidate','null'::jsonb)='null'::jsonb
 AND t.data->>'startDate'=(((o.data->>'startAt')::timestamptz AT TIME ZONE (o.data->>'timeZone'))::date)::text
 AND t.data->>'endDate'=(((o.data->>'endAt')::timestamptz AT TIME ZONE (o.data->>'timeZone'))::date)::text
 AND t.data->>'timeZone'=o.data->>'timeZone'
 AND (t.data->>'travelerCount')::int=(SELECT count(*) FROM public.cems_coordination_person WHERE trip_id=p_trip_id AND participation='confirmed')
 FROM public.cems_trip t JOIN public.cems_coordination_option o ON o.trip_id=t.id AND o.id=p_option_id WHERE t.id=p_trip_id),false);
$$;
CREATE FUNCTION public.cems_coordination_context(p_trip_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE c public.cems_coordination; t public.cems_trip; result jsonb; count_confirmed integer; allowed boolean;
BEGIN
 IF NOT public.cems_coordination_logged_in() THEN RAISE EXCEPTION 'LOGIN_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT * INTO t FROM public.cems_trip WHERE id=p_trip_id;
 allowed:=public.cems_coordination_has_access(p_trip_id);
 IF NOT allowed THEN
  -- A pending applicant receives only their own request, never the trip's private context.
  IF NOT EXISTS(SELECT 1 FROM public.cems_trip_join_request WHERE trip_id=p_trip_id AND uid=auth.uid()) THEN RAISE EXCEPTION 'TRIP_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
 END IF;
 SELECT * INTO c FROM public.cems_coordination WHERE trip_id=p_trip_id;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT count(*) INTO count_confirmed FROM public.cems_coordination_person WHERE trip_id=p_trip_id AND participation='confirmed';
 result:=jsonb_build_object('tripId',p_trip_id,'version',c.version,'captainUid',t.owner_id,'groupId',t.group_id,'viewerUid',auth.uid(),
 'participants',CASE WHEN allowed THEN (WITH roster AS (
 SELECT uid,participation,questionnaire,history,availability,display_name,avatar_url FROM public.cems_coordination_person WHERE trip_id=p_trip_id
 UNION ALL SELECT candidates.uid,'interested',NULL::jsonb,'[]'::jsonb,NULL::jsonb,'','' FROM (SELECT t.owner_id uid UNION SELECT uid FROM public.cems_trip_member WHERE trip_id=p_trip_id UNION SELECT user_id FROM public.group_member WHERE group_id=t.group_id) candidates WHERE NOT EXISTS(SELECT 1 FROM public.cems_coordination_person existing WHERE existing.trip_id=p_trip_id AND existing.uid=candidates.uid)
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('uid',p.uid,'displayName',coalesce(nullif(p.display_name,''),nullif(pr.nickname,''),'Traveller'),'avatarUrl',p.avatar_url,
 'role',CASE WHEN p.uid=t.owner_id THEN 'captain' ELSE coalesce(m.role,'viewer') END,'participation',p.participation,'questionnaire',p.questionnaire,'history',p.history,'availability',p.availability) ORDER BY p.uid),'[]') FROM roster p LEFT JOIN public.profiles pr ON pr.uid=p.uid LEFT JOIN public.cems_trip_member m ON m.trip_id=p_trip_id AND m.uid=p.uid) ELSE '[]'::jsonb END,
 'wishes',CASE WHEN allowed THEN (SELECT coalesce(jsonb_agg(w.data||jsonb_build_object('id',w.id,'uid',w.uid) ORDER BY (w.data->>'rank')::int,w.id),'[]') FROM public.cems_coordination_wish w WHERE w.trip_id=p_trip_id) ELSE '[]'::jsonb END,
 'options',CASE WHEN allowed THEN (SELECT coalesce(jsonb_agg(o.data||jsonb_build_object('id',o.id) ORDER BY o.id),'[]') FROM public.cems_coordination_option o WHERE o.trip_id=p_trip_id) ELSE '[]'::jsonb END,
 'ballots',CASE WHEN allowed THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('uid',b.uid,'optionId',b.option_id)),'[]') FROM public.cems_coordination_ballot b WHERE b.trip_id=p_trip_id) ELSE '[]'::jsonb END,
 'decision',CASE WHEN allowed THEN c.decision ELSE '{"status":"collecting","deadline":null,"optionId":null,"tiedOptionIds":[],"tally":[],"reason":""}'::jsonb END,
 'departure',CASE WHEN allowed THEN c.departure ELSE 'planning' END,'confirmedCount',CASE WHEN allowed THEN count_confirmed ELSE 0 END,'minimumParticipants',2,
 'formalReady',allowed AND public.cems_coordination_formal_ready(p_trip_id,(c.decision->>'optionId')::uuid),
 'canDepart',allowed AND c.departure='planning' AND count_confirmed>=2 AND EXISTS(SELECT 1 FROM public.cems_coordination_person WHERE trip_id=p_trip_id AND uid=t.owner_id AND participation='confirmed') AND c.decision->>'status'='decided' AND public.cems_coordination_formal_ready(p_trip_id,(c.decision->>'optionId')::uuid) AND jsonb_array_length(public.cems_coordination_conflicts(p_trip_id,(c.decision->>'optionId')::uuid))=0,
 'joinRequests',(SELECT coalesce(jsonb_agg(jsonb_build_object('uid',r.uid,'displayName',coalesce(nullif(p.nickname,''),'Traveller'),'note',r.note,'status',r.status,'requestedAt',r.requested_at) ORDER BY r.requested_at),'[]') FROM public.cems_trip_join_request r LEFT JOIN public.profiles p ON p.uid=r.uid WHERE r.trip_id=p_trip_id AND (r.uid=auth.uid() OR t.owner_id=auth.uid())),
 'report',CASE WHEN allowed THEN c.report ELSE '' END,'reportUpdatedAt',CASE WHEN allowed THEN c.report_updated_at ELSE NULL END,'reportStale',allowed AND c.report<>'' AND c.report_input_version IS DISTINCT FROM c.version);
 RETURN result;
END; $$;

CREATE FUNCTION public.cems_my_travel_context() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE result jsonb;
BEGIN
 IF NOT public.cems_coordination_logged_in() THEN RAISE EXCEPTION 'LOGIN_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT jsonb_build_object(
 'questionnaire',(SELECT p.questionnaire FROM public.cems_coordination_person p JOIN public.cems_trip t ON t.id=p.trip_id WHERE p.uid=auth.uid() AND p.questionnaire IS NOT NULL ORDER BY p.questionnaire_updated_at DESC NULLS LAST,t.updated_at DESC LIMIT 1),
 'history',(SELECT coalesce(jsonb_agg(evidence),'[]') FROM (SELECT DISTINCT e.value evidence FROM public.cems_coordination_person p CROSS JOIN LATERAL jsonb_array_elements(p.history) e WHERE p.uid=auth.uid()) own_evidence),
 'planned',(SELECT coalesce(jsonb_agg(jsonb_build_object('tripId',t.id,'title',t.data->>'title','endDate',t.data->>'endDate','places',(SELECT coalesce(jsonb_agg(DISTINCT item->>'name') FILTER(WHERE length(coalesce(item->>'name',''))>0),'[]') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(t.data->'itinerary')='array' THEN t.data->'itinerary' ELSE '[]'::jsonb END) item)) ORDER BY t.data->>'endDate' DESC),'[]') FROM (SELECT * FROM public.cems_trip trip WHERE (trip.owner_id=auth.uid() OR EXISTS(SELECT 1 FROM public.cems_trip_member member WHERE member.trip_id=trip.id AND member.uid=auth.uid())) AND trip.data->>'endDate' ~ '^\d{4}-\d{2}-\d{2}$' AND trip.data->>'endDate'<current_date::text ORDER BY trip.data->>'endDate' DESC LIMIT 50) t)
 ) INTO result;
 RETURN result;
END; $$;
CREATE FUNCTION public.cems_coordination_command(p_trip_id uuid,p_version integer,p_command text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE t public.cems_trip; c public.cems_coordination; v jsonb; option_data jsonb; identifier uuid; target text; is_captain boolean; stamp timestamptz; finish timestamptz; tally jsonb; winners jsonb; max_votes integer; n integer; selected_start date; selected_end date; mutable_fields text[];
BEGIN
 IF NOT public.cems_coordination_logged_in() THEN RAISE EXCEPTION 'LOGIN_REQUIRED' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_payload)<>'object' OR octet_length(p_payload::text)>100000 THEN RAISE EXCEPTION 'INVALID_COMMAND_PAYLOAD'; END IF;
 -- Consistent lock order also used by legacy membership RPCs.
 SELECT * INTO t FROM public.cems_trip WHERE id=p_trip_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'TRIP_NOT_FOUND'; END IF;
 is_captain:=t.owner_id=auth.uid();
 IF p_command='enable' THEN
  IF NOT is_captain THEN RAISE EXCEPTION 'CAPTAIN_REQUIRED' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM public.cems_coordination WHERE trip_id=p_trip_id) THEN RETURN public.cems_coordination_context(p_trip_id); END IF;
  IF p_version<>0 THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
  INSERT INTO public.cems_coordination(trip_id) VALUES(p_trip_id);
  INSERT INTO public.cems_coordination_person(trip_id,uid)
  SELECT p_trip_id,uid FROM (SELECT t.owner_id AS uid UNION SELECT m.uid FROM public.cems_trip_member m WHERE m.trip_id=p_trip_id UNION SELECT gm.user_id FROM public.group_member gm WHERE gm.group_id=t.group_id) people;
  RETURN public.cems_coordination_context(p_trip_id);
 END IF;
 SELECT * INTO c FROM public.cems_coordination WHERE trip_id=p_trip_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'COORDINATION_NOT_ENABLED'; END IF;
 IF p_version IS DISTINCT FROM c.version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF p_command='request_join' THEN
  IF NOT public.cems_coordination_has_access(p_trip_id) AND NOT EXISTS(SELECT 1 FROM public.cems_trip_invite WHERE trip_id=p_trip_id AND code::text=p_payload->>'inviteCode' AND expires_at>now()) THEN RAISE EXCEPTION 'VALID_INVITE_REQUIRED' USING ERRCODE='42501'; END IF;
  IF c.departure='completed' THEN RAISE EXCEPTION 'TRIP_COMPLETED'; END IF;
  INSERT INTO public.cems_trip_join_request(trip_id,uid,note) VALUES(p_trip_id,auth.uid(),left(coalesce(p_payload->>'note',''),500)) ON CONFLICT(trip_id,uid) DO UPDATE SET status='pending',note=excluded.note,requested_at=now();
 ELSE
  IF NOT public.cems_coordination_has_access(p_trip_id) THEN RAISE EXCEPTION 'TRIP_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
  IF p_command IN ('save_option','remove_option','open_vote','close_vote','resolve_tie','depart','complete','review_join','reopen_collection') AND NOT is_captain THEN RAISE EXCEPTION 'CAPTAIN_REQUIRED' USING ERRCODE='42501'; END IF;
  IF c.departure='completed' AND p_command NOT IN ('save_history','save_report') THEN RAISE EXCEPTION 'TRIP_COMPLETED'; END IF;
  INSERT INTO public.cems_coordination_person(trip_id,uid) VALUES(p_trip_id,auth.uid()) ON CONFLICT DO NOTHING;
  CASE p_command
  WHEN 'save_questionnaire' THEN
   v:=p_payload->'questionnaire';
   IF v IS NULL OR jsonb_typeof(v)<>'object' OR coalesce(v->>'pace','') NOT IN ('relaxed','balanced','active') OR coalesce(v->>'currency','') NOT IN ('EUR','CHF','CNY','GBP','USD') OR (v->>'budgetPerPerson' IS NOT NULL AND ((v->>'budgetPerPerson')::numeric<0 OR (v->>'budgetPerPerson')::numeric>1000000))
   OR coalesce(v->>'earliestStart','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR coalesce(v->>'latestEnd','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR v->>'latestEnd'<=v->>'earliestStart'
   OR NOT public.cems_coordination_strings(v->'diet') OR NOT public.cems_coordination_strings(v->'interests') OR NOT public.cems_coordination_strings(v->'hardConstraints') OR length(coalesce(v->>'note',''))>2000 THEN RAISE EXCEPTION 'INVALID_QUESTIONNAIRE'; END IF;
   UPDATE public.cems_coordination_person SET questionnaire=v,questionnaire_updated_at=now(),display_name=left(coalesce(p_payload->>'displayName',display_name),100),avatar_url=CASE WHEN coalesce(p_payload->>'avatarUrl',avatar_url)='' OR coalesce(p_payload->>'avatarUrl',avatar_url)~'^https://' THEN left(coalesce(p_payload->>'avatarUrl',avatar_url),2000) ELSE '' END WHERE trip_id=p_trip_id AND uid=auth.uid();
  WHEN 'save_availability' THEN
   v:=p_payload->'availability'; stamp:=public.cems_coordination_time(v->>'from');finish:=public.cems_coordination_time(v->>'to');
   IF finish<=stamp OR finish-stamp>interval '120 days' OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=v->>'timeZone') OR jsonb_typeof(v->'confirmed')<>'boolean' THEN RAISE EXCEPTION 'INVALID_AVAILABILITY'; END IF;
   UPDATE public.cems_coordination_person SET availability=jsonb_build_object('from',stamp,'to',finish,'timeZone',v->>'timeZone','confirmed',(v->>'confirmed')::boolean) WHERE trip_id=p_trip_id AND uid=auth.uid();
  WHEN 'save_history' THEN
   v:=p_payload->'history';
   IF jsonb_typeof(v) IS DISTINCT FROM 'array' OR jsonb_array_length(v)>50 THEN RAISE EXCEPTION 'INVALID_HISTORY'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(v) e WHERE jsonb_typeof(e)<>'object' OR jsonb_typeof(e->'confirmedVisited') IS DISTINCT FROM 'boolean' OR length(coalesce(e->>'cityName','')) NOT BETWEEN 1 AND 100 OR length(coalesce(e->>'placeName','')) NOT BETWEEN 1 AND 200 OR length(coalesce(e->>'note',''))>1000 OR CASE WHEN coalesce(e->>'visitedOn','')='' THEN false WHEN e->>'visitedOn' !~ '^\d{4}-\d{2}-\d{2}$' THEN true ELSE (e->>'visitedOn')::date>current_date END OR (e->'liked'<>'null'::jsonb AND jsonb_typeof(e->'liked')<>'boolean')) THEN RAISE EXCEPTION 'INVALID_HISTORY'; END IF;
   UPDATE public.cems_coordination_person SET history=v WHERE trip_id=p_trip_id AND uid=auth.uid();
  WHEN 'confirm_participation' THEN
   IF jsonb_typeof(p_payload->'confirmed') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'CONFIRMATION_REQUIRED'; END IF;
   -- Someone who withdrew while the trip was running needs the captain's approval to rejoin.
   IF (p_payload->>'confirmed')::boolean AND c.departure='departed' AND NOT is_captain AND NOT EXISTS(SELECT 1 FROM public.cems_coordination_person WHERE trip_id=p_trip_id AND uid=auth.uid() AND participation='confirmed') AND NOT EXISTS(SELECT 1 FROM public.cems_trip_join_request WHERE trip_id=p_trip_id AND uid=auth.uid() AND status='approved') THEN RAISE EXCEPTION 'JOIN_APPROVAL_REQUIRED'; END IF;
   UPDATE public.cems_coordination_person SET participation=CASE WHEN (p_payload->>'confirmed')::boolean THEN 'confirmed' ELSE 'withdrawn' END WHERE trip_id=p_trip_id AND uid=auth.uid();
   IF (p_payload->>'confirmed')::boolean AND auth.uid()<>t.owner_id THEN INSERT INTO public.cems_trip_member(trip_id,uid,role) VALUES(p_trip_id,auth.uid(),'viewer') ON CONFLICT DO NOTHING; END IF;
   IF NOT (p_payload->>'confirmed')::boolean THEN DELETE FROM public.cems_coordination_ballot WHERE trip_id=p_trip_id AND uid=auth.uid(); UPDATE public.cems_trip_join_request SET status='pending' WHERE trip_id=p_trip_id AND uid=auth.uid() AND status='approved'; END IF;
  WHEN 'save_wish' THEN
   IF c.departure<>'planning' OR c.decision->>'status'<>'collecting' THEN RAISE EXCEPTION 'COLLECTION_CLOSED'; END IF;
   v:=p_payload->'wish'; PERFORM public.cems_coordination_city(v->>'cityName',v->>'countryCode'); identifier:=coalesce(nullif(v->>'id','')::uuid,gen_random_uuid());
   IF coalesce((v->>'rank')::int,0) NOT BETWEEN 1 AND 100 OR length(coalesce(v->>'placeName',''))>200 OR length(coalesce(v->>'note',''))>1000 OR coalesce(v->>'source','') NOT IN ('catalog','manual') OR jsonb_typeof(v->'must') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'INVALID_WISH'; END IF;
   IF EXISTS(SELECT 1 FROM public.cems_coordination_wish WHERE id=identifier AND (trip_id<>p_trip_id OR uid<>auth.uid())) THEN RAISE EXCEPTION 'WISH_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
   INSERT INTO public.cems_coordination_wish(id,trip_id,uid,data) VALUES(identifier,p_trip_id,auth.uid(),v-'uid'-'id') ON CONFLICT(id) DO UPDATE SET data=excluded.data;
  WHEN 'remove_wish' THEN
   IF c.departure<>'planning' OR c.decision->>'status'<>'collecting' THEN RAISE EXCEPTION 'COLLECTION_CLOSED'; END IF;
   DELETE FROM public.cems_coordination_wish WHERE id=(p_payload->>'id')::uuid AND trip_id=p_trip_id AND uid=auth.uid();
  WHEN 'save_option' THEN
   IF c.departure<>'planning' OR c.decision->>'status'<>'collecting' THEN RAISE EXCEPTION 'COLLECTION_CLOSED'; END IF;
   v:=p_payload->'option'; PERFORM public.cems_coordination_city(v->>'cityName',v->>'countryCode'); identifier:=coalesce(nullif(v->>'id','')::uuid,gen_random_uuid()); stamp:=public.cems_coordination_time(v->>'startAt'); finish:=public.cems_coordination_time(v->>'endAt');
   IF length(coalesce(v->>'title','')) NOT BETWEEN 1 AND 200 OR finish<=stamp OR finish-stamp>interval '60 days' OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=v->>'timeZone') OR coalesce(v->>'pace','') NOT IN ('relaxed','balanced','active') OR coalesce(v->>'currency','') NOT IN ('EUR','CHF','CNY','GBP','USD') OR (v->>'budgetPerPerson' IS NOT NULL AND ((v->>'budgetPerPerson')::numeric<0 OR (v->>'budgetPerPerson')::numeric>1000000))
   OR coalesce(v->>'dailyStart','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR coalesce(v->>'dailyEnd','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR v->>'dailyEnd'<=v->>'dailyStart' OR NOT public.cems_coordination_strings(v->'placeNames',100) OR NOT public.cems_coordination_strings(v->'satisfiedConstraints') OR coalesce(v->>'source','') NOT IN ('catalog','manual') OR length(coalesce(v->>'note',''))>3000 THEN RAISE EXCEPTION 'INVALID_OPTION'; END IF;
   IF EXISTS(SELECT 1 FROM public.cems_coordination_option WHERE id=identifier AND trip_id<>p_trip_id) THEN RAISE EXCEPTION 'OPTION_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
   INSERT INTO public.cems_coordination_option(id,trip_id,data) VALUES(identifier,p_trip_id,v-'id') ON CONFLICT(id) DO UPDATE SET data=excluded.data;
  WHEN 'remove_option' THEN
   IF c.departure<>'planning' OR c.decision->>'status'<>'collecting' THEN RAISE EXCEPTION 'COLLECTION_CLOSED'; END IF;
   DELETE FROM public.cems_coordination_option WHERE trip_id=p_trip_id AND id=(p_payload->>'id')::uuid;
  WHEN 'reopen_collection' THEN
   IF c.departure<>'planning' THEN RAISE EXCEPTION 'TRIP_ALREADY_DEPARTED'; END IF;
   DELETE FROM public.cems_coordination_ballot WHERE trip_id=p_trip_id;
   UPDATE public.cems_coordination SET decision='{"status":"collecting","deadline":null,"optionId":null,"tiedOptionIds":[],"tally":[],"reason":""}'::jsonb WHERE trip_id=p_trip_id;
  WHEN 'open_vote' THEN
   IF c.departure<>'planning' THEN RAISE EXCEPTION 'TRIP_ALREADY_DEPARTED'; END IF;
   stamp:=public.cems_coordination_time(p_payload->>'deadline');
   IF stamp<=now() OR stamp>now()+interval '30 days' THEN RAISE EXCEPTION 'INVALID_VOTE_DEADLINE'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.cems_coordination_option WHERE trip_id=p_trip_id) THEN RAISE EXCEPTION 'OPTIONS_REQUIRED'; END IF;
   IF EXISTS(SELECT 1 FROM public.cems_coordination_option o WHERE o.trip_id=p_trip_id AND jsonb_array_length(public.cems_coordination_conflicts(p_trip_id,o.id))>0) THEN RAISE EXCEPTION 'HARD_CONSTRAINT_CONFLICT'; END IF;
   DELETE FROM public.cems_coordination_ballot WHERE trip_id=p_trip_id;
   UPDATE public.cems_coordination SET decision=jsonb_build_object('status','voting','deadline',stamp,'optionId',NULL,'tiedOptionIds','[]'::jsonb,'tally','[]'::jsonb,'reason','') WHERE trip_id=p_trip_id;
  WHEN 'cast_vote' THEN
   IF c.decision->>'status'<>'voting' OR now()>=(c.decision->>'deadline')::timestamptz THEN RAISE EXCEPTION 'VOTING_CLOSED'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.cems_coordination_person WHERE trip_id=p_trip_id AND uid=auth.uid() AND participation='confirmed') THEN RAISE EXCEPTION 'CONFIRMED_PARTICIPANT_REQUIRED'; END IF;
   identifier:=(p_payload->>'optionId')::uuid;
   IF NOT EXISTS(SELECT 1 FROM public.cems_coordination_option WHERE trip_id=p_trip_id AND id=identifier) THEN RAISE EXCEPTION 'INVALID_OPTION'; END IF;
   IF jsonb_array_length(public.cems_coordination_conflicts(p_trip_id,identifier))>0 THEN RAISE EXCEPTION 'HARD_CONSTRAINT_CONFLICT'; END IF;
   INSERT INTO public.cems_coordination_ballot(trip_id,uid,option_id) VALUES(p_trip_id,auth.uid(),identifier) ON CONFLICT(trip_id,uid) DO UPDATE SET option_id=excluded.option_id;
  WHEN 'close_vote' THEN
   IF c.decision->>'status'<>'voting' OR now()<(c.decision->>'deadline')::timestamptz THEN RAISE EXCEPTION 'DEADLINE_NOT_REACHED'; END IF;
   SELECT coalesce(jsonb_agg(jsonb_build_object('optionId',o.id,'votes',coalesce(votes.n,0)) ORDER BY o.id),'[]'),coalesce(max(votes.n),0) INTO tally,max_votes
   FROM public.cems_coordination_option o LEFT JOIN (SELECT b.option_id,count(*)::int n FROM public.cems_coordination_ballot b JOIN public.cems_coordination_person p ON p.trip_id=b.trip_id AND p.uid=b.uid AND p.participation='confirmed' WHERE b.trip_id=p_trip_id GROUP BY b.option_id) votes ON votes.option_id=o.id WHERE o.trip_id=p_trip_id;
   SELECT coalesce(jsonb_agg(entry->'optionId'),'[]') INTO winners FROM jsonb_array_elements(tally) entry WHERE (entry->>'votes')::int=max_votes AND max_votes>0;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(winners) x WHERE jsonb_array_length(public.cems_coordination_conflicts(p_trip_id,x::uuid))>0) THEN RAISE EXCEPTION 'HARD_CONSTRAINT_CONFLICT'; END IF;
   UPDATE public.cems_coordination SET decision=jsonb_build_object('status',CASE WHEN jsonb_array_length(winners)=1 THEN 'decided' WHEN jsonb_array_length(winners)>1 THEN 'tied' ELSE 'collecting' END,'deadline',c.decision->'deadline','optionId',CASE WHEN jsonb_array_length(winners)=1 THEN winners->0 ELSE NULL END,'tiedOptionIds',CASE WHEN jsonb_array_length(winners)>1 THEN winners ELSE '[]'::jsonb END,'tally',tally,'reason',CASE WHEN max_votes=0 THEN 'No valid votes' ELSE '' END) WHERE trip_id=p_trip_id;
  WHEN 'resolve_tie' THEN
   IF c.decision->>'status'<>'tied' OR NOT (c.decision->'tiedOptionIds') ? (p_payload->>'optionId') OR length(trim(coalesce(p_payload->>'reason',''))) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'INVALID_TIE_RESOLUTION'; END IF;
   IF jsonb_array_length(public.cems_coordination_conflicts(p_trip_id,(p_payload->>'optionId')::uuid))>0 THEN RAISE EXCEPTION 'HARD_CONSTRAINT_CONFLICT'; END IF;
   UPDATE public.cems_coordination SET decision=decision||jsonb_build_object('status','decided','optionId',p_payload->>'optionId','reason',p_payload->>'reason') WHERE trip_id=p_trip_id;
  WHEN 'depart' THEN
   SELECT count(*) INTO n FROM public.cems_coordination_person WHERE trip_id=p_trip_id AND participation='confirmed';
   IF c.departure<>'planning' OR n<2 OR NOT EXISTS(SELECT 1 FROM public.cems_coordination_person WHERE trip_id=p_trip_id AND uid=t.owner_id AND participation='confirmed') OR c.decision->>'status'<>'decided' OR NOT EXISTS(SELECT 1 FROM public.cems_coordination_option WHERE trip_id=p_trip_id AND id=(c.decision->>'optionId')::uuid) THEN RAISE EXCEPTION 'DEPARTURE_NOT_READY'; END IF;
   IF jsonb_array_length(public.cems_coordination_conflicts(p_trip_id,(c.decision->>'optionId')::uuid))>0 THEN RAISE EXCEPTION 'HARD_CONSTRAINT_CONFLICT'; END IF;
   IF NOT public.cems_coordination_formal_ready(p_trip_id,(c.decision->>'optionId')::uuid) THEN RAISE EXCEPTION 'FORMAL_ITINERARY_CONFIRMATION_REQUIRED'; END IF;
   UPDATE public.cems_coordination SET departure='departed' WHERE trip_id=p_trip_id;
  WHEN 'complete' THEN
   IF c.departure<>'departed' THEN RAISE EXCEPTION 'TRIP_NOT_DEPARTED'; END IF;
   UPDATE public.cems_coordination SET departure='completed' WHERE trip_id=p_trip_id;
  WHEN 'review_join' THEN
   target:=p_payload->>'targetUid';
   IF jsonb_typeof(p_payload->'approved') IS DISTINCT FROM 'boolean' OR NOT EXISTS(SELECT 1 FROM public.cems_trip_join_request WHERE trip_id=p_trip_id AND uid=target AND status='pending') THEN RAISE EXCEPTION 'PENDING_REQUEST_REQUIRED'; END IF;
   UPDATE public.cems_trip_join_request SET status=CASE WHEN (p_payload->>'approved')::boolean THEN 'approved' ELSE 'rejected' END WHERE trip_id=p_trip_id AND uid=target;
   IF (p_payload->>'approved')::boolean THEN INSERT INTO public.cems_trip_member(trip_id,uid,role) VALUES(p_trip_id,target,'viewer') ON CONFLICT DO NOTHING; INSERT INTO public.cems_coordination_person(trip_id,uid) VALUES(p_trip_id,target) ON CONFLICT(trip_id,uid) DO UPDATE SET participation='interested'; END IF;
  WHEN 'save_report' THEN
   IF NOT is_captain AND NOT EXISTS(SELECT 1 FROM public.cems_trip_member WHERE trip_id=p_trip_id AND uid=auth.uid() AND role='editor') THEN RAISE EXCEPTION 'TRIP_EDIT_REQUIRED' USING ERRCODE='42501'; END IF;
   IF length(coalesce(p_payload->>'report',''))>30000 THEN RAISE EXCEPTION 'REPORT_TOO_LONG'; END IF;
   UPDATE public.cems_coordination SET report=coalesce(p_payload->>'report',''),report_updated_at=now(),report_input_version=c.version+1 WHERE trip_id=p_trip_id;
  WHEN 'save_candidate' THEN
   IF NOT is_captain AND NOT EXISTS(SELECT 1 FROM public.cems_trip_member WHERE trip_id=p_trip_id AND uid=auth.uid() AND role='editor') THEN RAISE EXCEPTION 'TRIP_EDIT_REQUIRED' USING ERRCODE='42501'; END IF;
   IF c.decision->>'status'<>'decided' OR c.departure<>'planning' THEN RAISE EXCEPTION 'DECIDED_OPTION_REQUIRED'; END IF;
   SELECT data INTO option_data FROM public.cems_coordination_option WHERE trip_id=p_trip_id AND id=(c.decision->>'optionId')::uuid;
   IF option_data IS NULL OR jsonb_array_length(public.cems_coordination_conflicts(p_trip_id,(c.decision->>'optionId')::uuid))>0 THEN RAISE EXCEPTION 'HARD_CONSTRAINT_CONFLICT'; END IF;
   SELECT count(*) INTO n FROM public.cems_coordination_person WHERE trip_id=p_trip_id AND participation='confirmed';
   selected_start:=((option_data->>'startAt')::timestamptz AT TIME ZONE (option_data->>'timeZone'))::date;
   selected_end:=((option_data->>'endAt')::timestamptz AT TIME ZONE (option_data->>'timeZone'))::date;
   v:=p_payload->'data';
   mutable_fields:=ARRAY['candidate','candidateReason','selected','startDate','endDate','timeZone','pace','budget','currency','travelerCount','memberCountConfirmed','destination','customDestination'];
   IF jsonb_typeof(v) IS DISTINCT FROM 'object' OR (v-mutable_fields) IS DISTINCT FROM (t.data-mutable_fields) THEN RAISE EXCEPTION 'CANDIDATE_MUST_PRESERVE_FORMAL_PLAN'; END IF;
   IF v->>'startDate' IS DISTINCT FROM selected_start::text OR v->>'endDate' IS DISTINCT FROM selected_end::text OR v->>'timeZone' IS DISTINCT FROM option_data->>'timeZone' OR v->>'pace' IS DISTINCT FROM option_data->>'pace' OR v->>'currency' IS DISTINCT FROM option_data->>'currency' OR (v->>'travelerCount')::int IS DISTINCT FROM n OR v->'memberCountConfirmed' IS DISTINCT FROM 'true'::jsonb OR (v->>'budget')::numeric IS DISTINCT FROM (option_data->>'budgetPerPerson')::numeric*n THEN RAISE EXCEPTION 'CANDIDATE_CONDITIONS_MUST_MATCH_DECISION'; END IF;
   IF (v->>'destination'='custom' AND public.cems_coordination_city(v->'customDestination'->>'city',v->'customDestination'->>'country') IS DISTINCT FROM public.cems_coordination_city(option_data->>'cityName',option_data->>'countryCode')) OR
      (v->>'destination'<>'custom' AND CASE v->>'destination' WHEN 'swiss' THEN 'CH' WHEN 'barcelona' THEN 'ES' WHEN 'vienna' THEN 'AT' ELSE '' END IS DISTINCT FROM upper(option_data->>'countryCode')) THEN RAISE EXCEPTION 'CANDIDATE_DESTINATION_MUST_MATCH_DECISION'; END IF;
   IF jsonb_typeof(v->'candidate') IS DISTINCT FROM 'array' OR jsonb_array_length(v->'candidate') NOT BETWEEN 1 AND 300 OR jsonb_typeof(v->'selected') IS DISTINCT FROM 'object' OR length(coalesce(v->>'candidateReason',''))>10000 THEN RAISE EXCEPTION 'INVALID_CANDIDATE'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_each_text(v->'selected') choice WHERE choice.value NOT IN ('want','must','skip')) THEN RAISE EXCEPTION 'INVALID_SELECTED_PLACES'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(t.data->'itinerary','[]')) item WHERE (item->>'date')::date<selected_start OR (item->>'date')::date>selected_end) OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(t.data->'stays','[]')) stay WHERE (stay->>'checkIn')::date<selected_start OR (stay->>'checkOut')::date>selected_end+1) THEN RAISE EXCEPTION 'DECISION_CONFLICTS_WITH_SAVED_PLAN'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(v->'candidate') item WHERE jsonb_typeof(item)<>'object' OR length(coalesce(item->>'id','')) NOT BETWEEN 1 AND 200 OR length(coalesce(item->>'name','')) NOT BETWEEN 1 AND 200 OR coalesce(item->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' OR (item->>'date')::date NOT BETWEEN selected_start AND selected_end OR coalesce(item->>'start','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR coalesce((item->>'durationMinutes')::int,0) NOT BETWEEN 1 AND 1440) THEN RAISE EXCEPTION 'INVALID_CANDIDATE_ITEMS'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(t.data->'itinerary','[]')) locked_item WHERE coalesce((locked_item->>'locked')::boolean,false) AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v->'candidate') candidate_item WHERE candidate_item=locked_item)) THEN RAISE EXCEPTION 'CANDIDATE_MUST_PRESERVE_LOCKED_ITEMS'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(v->'candidate') item CROSS JOIN LATERAL (
    SELECT ((item->>'date')::date+(item->>'start')::time) local_start,((((item->>'date')::date+(item->>'start')::time) AT TIME ZONE (option_data->>'timeZone'))+((item->>'durationMinutes')::int*interval '1 minute')) AT TIME ZONE (option_data->>'timeZone') local_end
   ) times WHERE (times.local_start AT TIME ZONE (option_data->>'timeZone'))<(option_data->>'startAt')::timestamptz
    OR (times.local_start AT TIME ZONE (option_data->>'timeZone'))+((item->>'durationMinutes')::int*interval '1 minute')>(option_data->>'endAt')::timestamptz
    OR ((times.local_start AT TIME ZONE (option_data->>'timeZone')) AT TIME ZONE (option_data->>'timeZone'))<>times.local_start
    OR times.local_start::date<>times.local_end::date OR times.local_start::time<(option_data->>'dailyStart')::time OR times.local_end::time>(option_data->>'dailyEnd')::time
    OR EXISTS(SELECT 1 FROM public.cems_coordination_person person WHERE person.trip_id=p_trip_id AND person.participation='confirmed' AND (times.local_start::time<(person.questionnaire->>'earliestStart')::time OR times.local_end::time>(person.questionnaire->>'latestEnd')::time))
   ) THEN RAISE EXCEPTION 'CANDIDATE_OUTSIDE_CONFIRMED_TIME'; END IF;
   PERFORM public.cems_save_trip(p_trip_id,(p_payload->>'tripVersion')::int,v,t.group_id);
  ELSE RAISE EXCEPTION 'UNKNOWN_COORDINATION_COMMAND';
  END CASE;
 END IF;
 IF p_command IN ('save_questionnaire','save_availability','save_history','save_wish','remove_wish','save_option','remove_option','confirm_participation','review_join','open_vote','close_vote','resolve_tie','reopen_collection') THEN
  PERFORM public.cems_coordination_invalidate_candidate(p_trip_id);
 END IF;
 IF p_command IN ('save_questionnaire','save_availability','save_history','save_wish','remove_wish','save_option','remove_option','confirm_participation','review_join','reopen_collection') THEN
  UPDATE public.cems_coordination SET report='',report_updated_at=NULL,report_input_version=NULL WHERE trip_id=p_trip_id;
 ELSE
  UPDATE public.cems_coordination SET report_input_version=c.version+1 WHERE trip_id=p_trip_id AND report<>'';
 END IF;
 UPDATE public.cems_coordination SET version=version+1,updated_at=now() WHERE trip_id=p_trip_id;
 RETURN public.cems_coordination_context(p_trip_id);
END; $$;

-- Extend the existing Trip writer to European manual destinations. Existing data is preserved.
CREATE OR REPLACE FUNCTION public.cems_save_trip(p_id uuid,p_version integer,p_data jsonb,p_group_id bigint DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE t public.cems_trip; result public.cems_trip; custom jsonb; date_version_value text; zone text;
BEGIN
 IF NOT public.cems_app_user() THEN RAISE EXCEPTION 'Google login required' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR coalesce(p_data->>'destination','') NOT IN ('swiss','barcelona','vienna','custom') OR (p_data->>'schemaVersion')::int IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Unsupported destination/schema'; END IF;
 IF length(trim(coalesce(p_data->>'title',''))) NOT BETWEEN 1 AND 120 OR coalesce((p_data->>'travelerCount')::int,0) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid title or traveler count'; END IF;
 IF p_data->>'startDate' IS NULL OR p_data->>'endDate' IS NULL OR (p_data->>'endDate')::date < (p_data->>'startDate')::date OR (p_data->>'endDate')::date-(p_data->>'startDate')::date>59 THEN RAISE EXCEPTION 'Invalid date range'; END IF;
 zone:=p_data->>'timeZone';
 IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=zone) THEN RAISE EXCEPTION 'INVALID_TIME_ZONE'; END IF;
 IF p_data->>'destination'='custom' THEN
  custom:=p_data->'customDestination'; PERFORM public.cems_coordination_city(custom->>'city',custom->>'country');
  IF custom->>'timeZone' IS DISTINCT FROM zone OR (custom->>'latitude' IS NULL)<>(custom->>'longitude' IS NULL) OR (custom->>'latitude' IS NOT NULL AND (abs((custom->>'latitude')::numeric)>90 OR abs((custom->>'longitude')::numeric)>180)) THEN RAISE EXCEPTION 'INVALID_CUSTOM_DESTINATION'; END IF;
 END IF;
 IF p_id IS NULL THEN
  IF p_group_id IS NOT NULL AND NOT public.is_group_member(p_group_id) THEN RAISE EXCEPTION 'Group membership required' USING ERRCODE='42501'; END IF;
  INSERT INTO public.cems_trip(owner_id,group_id,data) VALUES(auth.uid(),p_group_id,p_data) RETURNING * INTO result;
 ELSE
  SELECT * INTO t FROM public.cems_trip WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR NOT public.cems_trip_access(p_id,true) THEN RAISE EXCEPTION 'Trip edit denied' USING ERRCODE='42501'; END IF;
  IF t.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT: Reload before saving' USING ERRCODE='40001'; END IF;
  UPDATE public.cems_trip SET data=p_data,version=version+1,updated_at=now() WHERE id=p_id RETURNING * INTO result;
 END IF;
 date_version_value:=concat(p_data->>'destination',':',p_data->>'startDate',':',p_data->>'endDate');
 IF p_data->>'destination'='custom' THEN date_version_value:=concat(date_version_value,':',custom->>'city',':',coalesce(custom->>'latitude',''),':',coalesce(custom->>'longitude','')); END IF;
 UPDATE public.cems_weather_job SET status='cancelled' WHERE trip_id=result.id AND date_version<>date_version_value AND status IN ('pending','failed');
 INSERT INTO public.cems_weather_job(trip_id,date_version,node,due_at) VALUES(result.id,date_version_value,'creation',now()) ON CONFLICT DO NOTHING;
 INSERT INTO public.cems_weather_job(trip_id,date_version,node,due_at)
 SELECT result.id,date_version_value,n.node,n.due FROM (VALUES ('seven_days',((p_data->>'startDate')::date-7+time '09:00') AT TIME ZONE zone),('one_day',((p_data->>'startDate')::date-1+time '09:00') AT TIME ZONE zone)) n(node,due) WHERE n.due>=now() ON CONFLICT DO NOTHING;
 RETURN to_jsonb(result);
END; $$;

CREATE FUNCTION public.cems_coordination_availability(p_trip_id uuid,p_option_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE o public.cems_coordination_option; result jsonb; stamp timestamptz; finish timestamptz;
BEGIN
 IF NOT public.cems_coordination_has_access(p_trip_id) THEN RAISE EXCEPTION 'TRIP_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
 SELECT * INTO o FROM public.cems_coordination_option WHERE trip_id=p_trip_id AND id=p_option_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_OPTION'; END IF;
 stamp:=public.cems_coordination_time(o.data->>'startAt'); finish:=public.cems_coordination_time(o.data->>'endAt');
 SELECT coalesce(jsonb_agg(jsonb_build_object('uid',p.uid,'status',CASE WHEN jsonb_array_length(busy.items)>0 THEN 'busy' WHEN p.availability IS NULL OR NOT coalesce((p.availability->>'confirmed')::boolean,false) OR (p.availability->>'from')::timestamptz>stamp OR (p.availability->>'to')::timestamptz<finish THEN 'unknown' ELSE 'free' END,'busy',busy.items)),'[]') INTO result
 FROM public.cems_coordination_person p LEFT JOIN public.profiles profile ON profile.uid=p.uid CROSS JOIN LATERAL (
  SELECT coalesce(jsonb_agg(jsonb_build_object('startAt',GREATEST(s,stamp),'endAt',LEAST(e,finish))),'[]') items FROM (
   SELECT (b.schedule_date::timestamp+b.start_min*interval '1 minute') AT TIME ZONE coalesce(profile.timezone,'Europe/Rome') s,
   (b.schedule_date::timestamp+b.end_min*interval '1 minute') AT TIME ZONE coalesce(profile.timezone,'Europe/Rome') e
   FROM public.schedule_busy b WHERE b.user_id=p.uid
  ) spans WHERE spans.s<finish AND spans.e>stamp
 ) busy WHERE p.trip_id=p_trip_id;
 RETURN result;
END; $$;

-- Safe discovery projection. Before mutual consent only the explicitly published identity/city/time is visible.
CREATE FUNCTION public.cems_discovery_window_json(p_id uuid,p_private boolean DEFAULT false) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT jsonb_build_object('id',w.id,'uid',w.uid,'version',w.version,'displayName',w.display_name,'avatarUrl',w.avatar_url,'cityName',w.city_name,'countryCode',w.country_code,'startAt',w.start_at,'endAt',w.end_at,'timeZone',w.time_zone,'active',w.active)
 ||CASE WHEN p_private AND w.uid=auth.uid() THEN jsonb_build_object('details',w.details) ELSE '{}'::jsonb END FROM public.cems_discovery_window w WHERE w.id=p_id;
$$;
CREATE FUNCTION public.cems_discovery_context() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE result jsonb;
BEGIN
 IF NOT public.cems_coordination_logged_in() THEN RAISE EXCEPTION 'LOGIN_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT jsonb_build_object('viewerUid',auth.uid(),'windows',(SELECT coalesce(jsonb_agg(public.cems_discovery_window_json(w.id,true) ORDER BY w.uid<>auth.uid(),w.start_at),'[]') FROM (SELECT * FROM public.cems_discovery_window WHERE uid=auth.uid() OR (active AND end_at>now()) ORDER BY (uid=auth.uid()) DESC,start_at LIMIT 200) w),
 'encounters',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',e.id,'fromWindowId',a.id,'toWindowId',b.id,'requesterUid',e.requester_uid,'status',CASE WHEN NOT a.active OR NOT b.active OR a.city_key<>b.city_key OR LEAST(a.end_at,b.end_at)<=GREATEST(a.start_at,b.start_at) OR LEAST(a.end_at,b.end_at)<=now() THEN 'invalidated' ELSE e.status END,'activity',e.activity,'message',e.message,'from',public.cems_discovery_window_json(a.id,false),'to',public.cems_discovery_window_json(b.id,false),'overlapStart',GREATEST(a.start_at,b.start_at),'overlapEnd',LEAST(a.end_at,b.end_at))
 ||CASE WHEN e.status='accepted' AND a.active AND b.active AND a.city_key=b.city_key AND LEAST(a.end_at,b.end_at)>GREATEST(a.start_at,b.start_at) AND LEAST(a.end_at,b.end_at)>now() THEN jsonb_build_object('details',jsonb_build_object('from',a.details,'to',b.details)) ELSE '{}'::jsonb END ORDER BY e.created_at DESC),'[]') FROM public.cems_encounter e JOIN public.cems_discovery_window a ON a.id=e.from_window_id JOIN public.cems_discovery_window b ON b.id=e.to_window_id WHERE auth.uid() IN (a.uid,b.uid))) INTO result;
 RETURN result;
END; $$;
CREATE FUNCTION public.cems_discovery_command(p_command text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE w public.cems_discovery_window; a public.cems_discovery_window; b public.cems_discovery_window; e public.cems_encounter; v jsonb; identifier uuid; stamp timestamptz; finish timestamptz; key text;
BEGIN
 IF NOT public.cems_coordination_logged_in() THEN RAISE EXCEPTION 'LOGIN_REQUIRED' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_payload)<>'object' OR octet_length(p_payload::text)>30000 THEN RAISE EXCEPTION 'INVALID_COMMAND_PAYLOAD'; END IF;
 CASE p_command
 WHEN 'save_window' THEN
  v:=p_payload->'window'; key:=public.cems_coordination_city(v->>'cityName',v->>'countryCode'); stamp:=public.cems_coordination_time(v->>'startAt'); finish:=public.cems_coordination_time(v->>'endAt');
  IF finish<=stamp OR finish<=now() OR finish-stamp>interval '120 days' OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=v->>'timeZone') OR length(trim(coalesce(v->>'displayName',''))) NOT BETWEEN 1 AND 100 OR length(coalesce(v->>'avatarUrl',''))>2000 OR (coalesce(v->>'avatarUrl','')<>'' AND v->>'avatarUrl'!~'^https://') OR length(coalesce(v->'details'->>'itinerary',''))>10000 OR length(coalesce(v->'details'->>'contact',''))>2000 THEN RAISE EXCEPTION 'INVALID_DISCOVERY_WINDOW'; END IF;
  identifier:=coalesce(nullif(v->>'id','')::uuid,gen_random_uuid());
  SELECT * INTO w FROM public.cems_discovery_window WHERE id=identifier FOR UPDATE;
  IF FOUND AND (w.uid<>auth.uid() OR (v->>'version')::int IS DISTINCT FROM w.version) THEN RAISE EXCEPTION 'WINDOW_ACCESS_OR_VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
  IF NOT FOUND AND (SELECT count(*) FROM public.cems_discovery_window WHERE uid=auth.uid() AND active)>=20 THEN RAISE EXCEPTION 'WINDOW_LIMIT_REACHED'; END IF;
  INSERT INTO public.cems_discovery_window(id,uid,display_name,avatar_url,city_name,country_code,city_key,start_at,end_at,time_zone,details) VALUES(identifier,auth.uid(),trim(v->>'displayName'),coalesce(v->>'avatarUrl',''),trim(v->>'cityName'),upper(v->>'countryCode'),key,stamp,finish,v->>'timeZone',jsonb_build_object('itinerary',coalesce(v->'details'->>'itinerary',''),'contact',coalesce(v->'details'->>'contact','')))
  ON CONFLICT(id) DO UPDATE SET version=public.cems_discovery_window.version+1,display_name=excluded.display_name,avatar_url=excluded.avatar_url,city_name=excluded.city_name,country_code=excluded.country_code,city_key=excluded.city_key,start_at=excluded.start_at,end_at=excluded.end_at,time_zone=excluded.time_zone,active=true,details=excluded.details;
  UPDATE public.cems_encounter SET status='invalidated' WHERE identifier IN (from_window_id,to_window_id) AND status IN ('pending','accepted');
 WHEN 'close_window' THEN
  SELECT * INTO w FROM public.cems_discovery_window WHERE id=(p_payload->>'id')::uuid FOR UPDATE;
  IF NOT FOUND OR w.uid<>auth.uid() THEN RAISE EXCEPTION 'WINDOW_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
  IF (p_payload->>'version')::int IS DISTINCT FROM w.version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
  UPDATE public.cems_discovery_window SET active=false,version=version+1 WHERE id=w.id;
  UPDATE public.cems_encounter SET status='invalidated' WHERE w.id IN (from_window_id,to_window_id) AND status IN ('pending','accepted');
 WHEN 'request_encounter' THEN
  PERFORM 1 FROM public.cems_discovery_window WHERE id IN ((p_payload->>'fromWindowId')::uuid,(p_payload->>'toWindowId')::uuid) ORDER BY id FOR UPDATE;
  SELECT * INTO a FROM public.cems_discovery_window WHERE id=(p_payload->>'fromWindowId')::uuid;
  SELECT * INTO b FROM public.cems_discovery_window WHERE id=(p_payload->>'toWindowId')::uuid;
  IF a.id IS NULL OR b.id IS NULL OR a.uid<>auth.uid() OR b.uid=auth.uid() OR NOT a.active OR NOT b.active OR a.city_key<>b.city_key OR LEAST(a.end_at,b.end_at)<=GREATEST(a.start_at,b.start_at) OR LEAST(a.end_at,b.end_at)<=now() THEN RAISE EXCEPTION 'NO_ACTIVE_OVERLAP'; END IF;
  IF coalesce(p_payload->>'activity','') NOT IN ('coffee','meal','chat') OR length(coalesce(p_payload->>'message',''))>1000 THEN RAISE EXCEPTION 'INVALID_ENCOUNTER'; END IF;
  IF (SELECT count(*) FROM public.cems_encounter WHERE requester_uid=auth.uid() AND created_at>now()-interval '1 hour')>=20 THEN RAISE EXCEPTION 'ENCOUNTER_RATE_LIMIT'; END IF;
  INSERT INTO public.cems_encounter(from_window_id,to_window_id,requester_uid,activity,message) VALUES(a.id,b.id,auth.uid(),p_payload->>'activity',coalesce(p_payload->>'message',''));
 WHEN 'respond_encounter' THEN
  SELECT * INTO e FROM public.cems_encounter WHERE id=(p_payload->>'id')::uuid;
  IF NOT FOUND THEN RAISE EXCEPTION 'ENCOUNTER_NOT_FOUND'; END IF;
  PERFORM 1 FROM public.cems_discovery_window WHERE id IN(e.from_window_id,e.to_window_id) ORDER BY id FOR UPDATE;
  SELECT * INTO e FROM public.cems_encounter WHERE id=e.id FOR UPDATE;
  SELECT * INTO a FROM public.cems_discovery_window WHERE id=e.from_window_id;
  SELECT * INTO b FROM public.cems_discovery_window WHERE id=e.to_window_id;
  IF auth.uid() NOT IN (a.uid,b.uid) THEN RAISE EXCEPTION 'ENCOUNTER_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
  IF p_payload->>'response'='cancel' THEN UPDATE public.cems_encounter SET status='cancelled' WHERE id=e.id;
  ELSE
   IF auth.uid()<>b.uid OR e.status<>'pending' OR NOT a.active OR NOT b.active OR a.city_key<>b.city_key OR LEAST(a.end_at,b.end_at)<=GREATEST(a.start_at,b.start_at) OR LEAST(a.end_at,b.end_at)<=now() THEN RAISE EXCEPTION 'ENCOUNTER_CONSENT_REQUIRED'; END IF;
   IF coalesce(p_payload->>'response','') NOT IN ('accept','decline') THEN RAISE EXCEPTION 'INVALID_RESPONSE'; END IF;
   UPDATE public.cems_encounter SET status=CASE WHEN p_payload->>'response'='accept' THEN 'accepted' ELSE 'declined' END WHERE id=e.id;
  END IF;
 ELSE RAISE EXCEPTION 'UNKNOWN_DISCOVERY_COMMAND';
 END CASE;
 RETURN public.cems_discovery_context();
END; $$;

-- Existing invite paths cannot grant an unreviewed latecomer membership on an enabled Trip.
CREATE OR REPLACE FUNCTION public.cems_join_trip(p_code uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE tid uuid; c public.cems_coordination; t public.cems_trip; person public.cems_coordination_person;
BEGIN
 IF NOT public.cems_coordination_logged_in() THEN RAISE EXCEPTION 'LOGIN_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT trip_id INTO tid FROM public.cems_trip_invite WHERE code=p_code AND expires_at>now();
 IF tid IS NULL THEN RAISE EXCEPTION 'Invite invalid or expired'; END IF;
 SELECT * INTO t FROM public.cems_trip WHERE id=tid FOR UPDATE;
 SELECT * INTO c FROM public.cems_coordination WHERE trip_id=tid FOR UPDATE;
 IF c.trip_id IS NOT NULL THEN
  IF c.departure='completed' THEN RAISE EXCEPTION 'TRIP_COMPLETED'; END IF;
  IF c.departure='departed' AND auth.uid()<>t.owner_id AND NOT EXISTS(SELECT 1 FROM public.cems_coordination_person WHERE trip_id=tid AND uid=auth.uid() AND participation='confirmed') AND NOT EXISTS(SELECT 1 FROM public.cems_trip_join_request WHERE trip_id=tid AND uid=auth.uid() AND status='approved') THEN
   INSERT INTO public.cems_trip_join_request(trip_id,uid) VALUES(tid,auth.uid()) ON CONFLICT(trip_id,uid) DO UPDATE SET status=CASE WHEN public.cems_trip_join_request.status='approved' THEN 'approved' ELSE 'pending' END,requested_at=now();
   UPDATE public.cems_coordination SET version=version+1,updated_at=now() WHERE trip_id=tid;
   RETURN tid;
  END IF;
  INSERT INTO public.cems_coordination_person(trip_id,uid) VALUES(tid,auth.uid()) ON CONFLICT DO NOTHING;
  PERFORM public.cems_coordination_invalidate_candidate(tid);
  UPDATE public.cems_coordination SET version=version+1,updated_at=now(),report='',report_updated_at=NULL,report_input_version=NULL WHERE trip_id=tid;
 END IF;
 IF auth.uid()<>t.owner_id THEN INSERT INTO public.cems_trip_member(trip_id,uid,role) VALUES(tid,auth.uid(),'viewer') ON CONFLICT DO NOTHING; END IF;
 RETURN tid;
END; $$;
CREATE OR REPLACE FUNCTION public.cems_member_role(p_trip_id uuid,p_uid text,p_role text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE t public.cems_trip; c public.cems_coordination;
BEGIN
 SELECT * INTO t FROM public.cems_trip WHERE id=p_trip_id FOR UPDATE;
 IF NOT public.cems_coordination_logged_in() OR t.owner_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM public.cems_coordination WHERE trip_id=p_trip_id FOR UPDATE;
 IF p_role NOT IN ('viewer','editor','remove') OR p_uid=t.owner_id THEN RAISE EXCEPTION 'Invalid role'; END IF;
 IF p_role='remove' THEN
  DELETE FROM public.cems_trip_member WHERE trip_id=p_trip_id AND uid=p_uid;
  UPDATE public.cems_coordination_person SET participation='withdrawn' WHERE trip_id=p_trip_id AND uid=p_uid;
  DELETE FROM public.cems_coordination_ballot WHERE trip_id=p_trip_id AND uid=p_uid;
  UPDATE public.cems_trip_join_request SET status='rejected' WHERE trip_id=p_trip_id AND uid=p_uid;
 ELSE
  IF c.departure='departed' AND NOT EXISTS(SELECT 1 FROM public.cems_coordination_person WHERE trip_id=p_trip_id AND uid=p_uid AND participation='confirmed') AND NOT EXISTS(SELECT 1 FROM public.cems_trip_join_request WHERE trip_id=p_trip_id AND uid=p_uid AND status='approved') THEN RAISE EXCEPTION 'JOIN_APPROVAL_REQUIRED'; END IF;
  UPDATE public.cems_trip_member SET role=p_role WHERE trip_id=p_trip_id AND uid=p_uid;
 END IF;
 IF c.trip_id IS NOT NULL THEN PERFORM public.cems_coordination_invalidate_candidate(p_trip_id); UPDATE public.cems_coordination SET version=version+1,updated_at=now(),report='',report_updated_at=NULL,report_input_version=NULL WHERE trip_id=p_trip_id; END IF;
END; $$;

-- Revoke helper execution as well as table access. Only these six public APIs are exposed.
REVOKE ALL ON FUNCTION public.cems_coordination_logged_in(),public.cems_coordination_has_access(uuid),public.cems_coordination_city(text,text),public.cems_coordination_time(text),public.cems_coordination_strings(jsonb,integer),public.cems_coordination_conflicts(uuid,uuid),public.cems_coordination_formal_ready(uuid,uuid),public.cems_coordination_invalidate_candidate(uuid),public.cems_discovery_window_json(uuid,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.cems_coordination_context(uuid),public.cems_coordination_command(uuid,integer,text,jsonb),public.cems_coordination_availability(uuid,uuid),public.cems_discovery_context(),public.cems_discovery_command(text,jsonb),public.cems_join_trip(uuid),public.cems_member_role(uuid,text,text),public.cems_save_trip(uuid,integer,jsonb,bigint),public.cems_my_travel_context() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cems_coordination_context(uuid),public.cems_coordination_command(uuid,integer,text,jsonb),public.cems_coordination_availability(uuid,uuid),public.cems_discovery_context(),public.cems_discovery_command(text,jsonb),public.cems_join_trip(uuid),public.cems_member_role(uuid,text,text),public.cems_save_trip(uuid,integer,jsonb,bigint),public.cems_my_travel_context() TO authenticated,service_role;
COMMIT;

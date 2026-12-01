-- Completed-trip stories. Existing private trips, journals and ledgers remain private.
BEGIN;
CREATE TABLE public.cems_route_story (
 id uuid PRIMARY KEY,trip_id uuid NOT NULL REFERENCES public.cems_trip(id),author_id text NOT NULL,
 version integer NOT NULL DEFAULT 1,status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','pending','published','returned','withdrawn')),
 data jsonb NOT NULL,reason text NOT NULL DEFAULT '',source_version integer NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cems_story_author ON public.cems_route_story(author_id,updated_at DESC);
CREATE TABLE public.cems_route_release (
 id uuid PRIMARY KEY REFERENCES public.cems_route_story(id) ON DELETE CASCADE,version integer NOT NULL,author_id text NOT NULL,
 audience text NOT NULL CHECK(audience IN ('group','community')),group_id bigint REFERENCES public.group_info(id) ON DELETE CASCADE,data jsonb NOT NULL,published_at timestamptz NOT NULL DEFAULT now(),
 CHECK((audience='group' AND group_id IS NOT NULL) OR (audience='community' AND group_id IS NULL))
);
CREATE INDEX cems_route_release_countries ON public.cems_route_release USING gin((data->'countries'));
CREATE TABLE public.cems_route_photo (
 story_id uuid NOT NULL REFERENCES public.cems_route_release(id) ON DELETE CASCADE,path text NOT NULL,
 PRIMARY KEY(story_id,path)
);
CREATE INDEX cems_route_photo_path ON public.cems_route_photo(path);
ALTER TABLE public.cems_route_story ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_route_release ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_route_photo ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cems_route_story,public.cems_route_release,public.cems_route_photo FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.cems_route_story,public.cems_route_release TO authenticated;
GRANT ALL ON public.cems_route_story,public.cems_route_release,public.cems_route_photo TO service_role;

CREATE FUNCTION public.cems_story_participant(p_trip uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT public.cems_google_user() AND EXISTS(SELECT 1 FROM public.cems_trip t WHERE t.id=p_trip AND
 (t.owner_id=auth.uid() OR EXISTS(SELECT 1 FROM public.cems_trip_member m WHERE m.trip_id=t.id AND m.uid=auth.uid())
 OR EXISTS(SELECT 1 FROM public.cems_coordination_person p WHERE p.trip_id=t.id AND p.uid=auth.uid() AND p.participation='confirmed')
 OR (t.group_id IS NOT NULL AND public.is_group_owner(t.group_id))));
$$;
CREATE FUNCTION public.cems_story_organizer(p_trip uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT public.cems_google_user() AND EXISTS(SELECT 1 FROM public.cems_trip t WHERE t.id=p_trip AND (t.owner_id=auth.uid() OR (t.group_id IS NOT NULL AND public.is_group_owner(t.group_id))));
$$;
CREATE FUNCTION public.cems_route_visible(p_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT public.cems_google_user() AND EXISTS(SELECT 1 FROM public.cems_route_release r WHERE r.id=p_id AND (r.author_id=auth.uid() OR r.audience='community'
 OR (r.audience='group' AND (public.is_group_member(r.group_id) OR public.is_group_owner(r.group_id))
 AND EXISTS(SELECT 1 FROM public.group_info g WHERE g.id=r.group_id AND (g.owner_id=r.author_id OR EXISTS(SELECT 1 FROM public.group_member m WHERE m.group_id=g.id AND m.user_id=r.author_id))))));
$$;
CREATE POLICY cems_story_read ON public.cems_route_story FOR SELECT TO authenticated USING(public.cems_google_user() AND (author_id=auth.uid() OR (status='pending' AND public.cems_is_reviewer())));
CREATE POLICY cems_route_read ON public.cems_route_release FOR SELECT TO authenticated USING(public.cems_route_visible(id));
CREATE FUNCTION public.cems_route_photo_access(p_path text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT public.cems_google_user() AND (EXISTS(SELECT 1 FROM public.cems_route_photo p WHERE p.path=p_path AND public.cems_route_visible(p.story_id)) OR (public.cems_is_reviewer() AND EXISTS(SELECT 1 FROM public.cems_route_story s CROSS JOIN LATERAL jsonb_array_elements(s.data->'points') p CROSS JOIN LATERAL jsonb_array_elements(p->'photos') ph WHERE s.status='pending' AND ph->>'path'=p_path)));
$$;
CREATE POLICY cems_route_photo_read ON storage.objects FOR SELECT TO authenticated USING(bucket_id='cems-private' AND public.cems_google_user() AND public.cems_route_photo_access(name));
CREATE POLICY cems_route_photo_immutable ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated USING(bucket_id<>'cems-private' OR split_part(name,'/',3)<>'route-story') WITH CHECK(bucket_id<>'cems-private' OR split_part(name,'/',3)<>'route-story');

CREATE FUNCTION public.cems_route_costs(p_trip uuid,p_mode text,p_tickets jsonb DEFAULT '[]') RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE t public.cems_trip; daily jsonb; tickets jsonb;
BEGIN
 IF NOT public.cems_story_participant(p_trip) THEN RAISE EXCEPTION 'STORY_ACCESS_DENIED'; END IF;
 IF p_mode NOT IN ('none','my_records','trip_records') OR jsonb_typeof(p_tickets)<>'array' OR jsonb_array_length(p_tickets)>30 THEN RAISE EXCEPTION 'STORY_INVALID_COST'; END IF;
 IF p_mode='trip_records' AND NOT public.cems_story_organizer(p_trip) THEN RAISE EXCEPTION 'STORY_COST_DENIED'; END IF;
 SELECT * INTO t FROM public.cems_trip WHERE id=p_trip;
 WITH records AS (
 SELECT ((e.data->>'date')::date-(t.data->>'startDate')::date+1) AS day,
 CASE e.data->>'category' WHEN '餐饮' THEN 'food' WHEN 'Food' THEN 'food' WHEN '交通' THEN 'transport' WHEN 'Transport' THEN 'transport' WHEN '住宿' THEN 'lodging' WHEN 'Lodging' THEN 'lodging' WHEN '门票' THEN 'tickets' WHEN 'Tickets' THEN 'tickets' ELSE 'other' END AS category,
 e.data->>'currency' AS currency,(e.data->>'amount')::numeric AS amount
 FROM public.cems_expense e WHERE e.trip_id=p_trip AND p_mode<>'none' AND (p_mode='trip_records' OR e.author_id=auth.uid())
 AND e.data->>'date' BETWEEN t.data->>'startDate' AND t.data->>'endDate'
 AND e.data->>'currency' IN ('EUR','CHF','GBP','CNY','USD') AND (e.data->>'amount')~'^[0-9]+(\.[0-9]{1,2})?$'
 ), bands AS (SELECT day,category,currency,floor(sum(amount)/10)*10 AS low,CASE WHEN sum(amount)=0 THEN 0 ELSE (floor(sum(amount)/10)+1)*10 END AS high FROM records GROUP BY day,category,currency)
 SELECT coalesce(jsonb_agg(to_jsonb(bands) ORDER BY day,category,currency),'[]') INTO daily FROM bands;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_tickets) AS chosen(ticket_id) WHERE NOT EXISTS(SELECT 1 FROM public.cems_expense e WHERE e.id::text=chosen.ticket_id AND e.trip_id=p_trip AND e.author_id=auth.uid() AND e.data->>'category' IN ('门票','Tickets') AND e.data->>'date' BETWEEN t.data->>'startDate' AND t.data->>'endDate')) THEN RAISE EXCEPTION 'STORY_TICKET_DENIED'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('day',(e.data->>'date')::date-(t.data->>'startDate')::date+1,'title',left(e.data->>'title',160),'currency',e.data->>'currency','low',floor((e.data->>'amount')::numeric/10)*10,'high',(floor((e.data->>'amount')::numeric/10)+1)*10) ORDER BY e.data->>'date'),'[]') INTO tickets
 FROM public.cems_expense e WHERE p_mode<>'none' AND e.id::text IN(SELECT jsonb_array_elements_text(p_tickets)) AND e.data->>'currency' IN ('EUR','CHF','GBP','CNY','USD') AND (e.data->>'amount')~'^[0-9]+(\.[0-9]{1,2})?$';
 RETURN jsonb_build_object('basis',p_mode,'daily',daily,'tickets',tickets,'recordedAt',now());
END; $$;

CREATE FUNCTION public.cems_route_source(p_trip uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE t public.cems_trip; photos jsonb; tickets jsonb;
BEGIN
 IF NOT public.cems_story_participant(p_trip) THEN RAISE EXCEPTION 'STORY_ACCESS_DENIED'; END IF;
 SELECT * INTO t FROM public.cems_trip WHERE id=p_trip;
 SELECT coalesce(jsonb_agg(jsonb_build_object('path',p->>'path','caption',coalesce(p->>'caption',''),'date',j.date,'place',j.place)),'[]') INTO photos FROM public.cems_journal j CROSS JOIN LATERAL jsonb_array_elements(j.photos) p WHERE j.trip_id=p_trip AND j.author_id=auth.uid() AND split_part(p->>'path','/',1)=auth.uid();
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',e.id,'title',left(e.data->>'title',160),'date',e.data->>'date')),'[]') INTO tickets FROM public.cems_expense e WHERE e.trip_id=p_trip AND e.author_id=auth.uid() AND e.data->>'category' IN ('门票','Tickets') AND e.data->>'date' BETWEEN t.data->>'startDate' AND t.data->>'endDate';
 RETURN jsonb_build_object('trip',to_jsonb(t),'organizer',public.cems_story_organizer(p_trip),'photos',photos,'tickets',tickets,'costs',public.cems_route_costs(p_trip,'my_records'));
END; $$;

CREATE FUNCTION public.cems_validate_route_story(p_id uuid,p_trip uuid,v jsonb,p_submit boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE k text;p jsonb;ph jsonb;t public.cems_trip;days integer;ids text[]:='{}';paths text[]:='{}';sid text;pk text;
BEGIN
 IF jsonb_typeof(v)<>'object' OR octet_length(v::text)>350000 THEN RAISE EXCEPTION 'STORY_INVALID'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(v) x WHERE x<>ALL(ARRAY['title','reflection','tips','points','audience','groupId','allowAgent','completed','costMode','ticketIds'])) THEN RAISE EXCEPTION 'STORY_INVALID'; END IF;
 FOREACH k IN ARRAY ARRAY['title','reflection','tips','audience','costMode'] LOOP IF jsonb_typeof(v->k) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'STORY_INVALID'; END IF; END LOOP;
 IF length(v->>'title')>120 OR length(v->>'reflection')>12000 OR length(v->>'tips')>4000 OR v->>'audience' NOT IN ('group','community') OR v->>'costMode' NOT IN ('none','my_records','trip_records') OR jsonb_typeof(v->'allowAgent') IS DISTINCT FROM 'boolean' OR jsonb_typeof(v->'completed') IS DISTINCT FROM 'boolean' OR jsonb_typeof(v->'points') IS DISTINCT FROM 'array' OR jsonb_typeof(v->'ticketIds') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'STORY_INVALID'; END IF;
 IF jsonb_array_length(v->'points')>150 OR jsonb_array_length(v->'ticketIds')>30 THEN RAISE EXCEPTION 'STORY_INVALID'; END IF;
 IF v->'groupId' IS DISTINCT FROM 'null'::jsonb AND (jsonb_typeof(v->'groupId') IS DISTINCT FROM 'number' OR (v->>'groupId')!~'^[1-9][0-9]{0,14}$') THEN RAISE EXCEPTION 'STORY_INVALID'; END IF;
 IF v->>'audience'='group' AND v->'groupId'<>'null'::jsonb AND NOT (public.is_group_member((v->>'groupId')::bigint) OR public.is_group_owner((v->>'groupId')::bigint)) THEN RAISE EXCEPTION 'STORY_GROUP_DENIED'; END IF;
 SELECT * INTO t FROM public.cems_trip WHERE id=p_trip;days:=(t.data->>'endDate')::date-(t.data->>'startDate')::date+1;
 FOR p IN SELECT * FROM jsonb_array_elements(v->'points') LOOP
 IF jsonb_typeof(p)<>'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(p) x WHERE x<>ALL(ARRAY['id','name','day','start','durationMinutes','latitude','longitude','countryCode','note','transport','photos'])) THEN RAISE EXCEPTION 'STORY_INVALID_POINT'; END IF;
 FOREACH k IN ARRAY ARRAY['id','name','start','countryCode','note','transport'] LOOP IF jsonb_typeof(p->k) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'STORY_INVALID_POINT'; END IF; END LOOP;
 sid:=p->>'id';IF length(sid) NOT BETWEEN 1 AND 150 OR sid=ANY(ids) OR length(p->>'name')>200 OR length(p->>'note')>2000 OR length(p->>'transport')>200 OR (p->>'start')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$' OR p->>'countryCode'<>ALL(string_to_array('AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH TR UA GB VA',' ')) THEN RAISE EXCEPTION 'STORY_INVALID_POINT';END IF;ids:=array_append(ids,sid);
 IF jsonb_typeof(p->'day') IS DISTINCT FROM 'number' OR (p->>'day')!~'^[0-9]+$' OR (p->>'day')::numeric NOT BETWEEN 1 AND days OR jsonb_typeof(p->'durationMinutes') IS DISTINCT FROM 'number' OR (p->>'durationMinutes')!~'^[0-9]+$' OR (p->>'durationMinutes')::numeric NOT BETWEEN 1 AND 1440 THEN RAISE EXCEPTION 'STORY_INVALID_POINT'; END IF;
 IF NOT(p?'latitude' AND p?'longitude') OR ((p->'latitude'='null'::jsonb)<>(p->'longitude'='null'::jsonb)) THEN RAISE EXCEPTION 'STORY_INVALID_POINT'; END IF;
 IF p->'latitude'<>'null'::jsonb AND (jsonb_typeof(p->'latitude')<>'number' OR jsonb_typeof(p->'longitude')<>'number' OR abs((p->>'latitude')::numeric)>90 OR abs((p->>'longitude')::numeric)>180) THEN RAISE EXCEPTION 'STORY_INVALID_POINT'; END IF;
 IF jsonb_typeof(p->'photos') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'photos')>3 THEN RAISE EXCEPTION 'STORY_INVALID_PHOTO'; END IF;
 FOR ph IN SELECT * FROM jsonb_array_elements(p->'photos') LOOP
 IF jsonb_typeof(ph)<>'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(ph) x WHERE x<>ALL(ARRAY['path','caption'])) OR jsonb_typeof(ph->'path') IS DISTINCT FROM 'string' OR jsonb_typeof(ph->'caption') IS DISTINCT FROM 'string' OR length(ph->>'caption')>400 THEN RAISE EXCEPTION 'STORY_INVALID_PHOTO'; END IF;
 pk:=ph->>'path';IF length(pk)>500 OR pk LIKE '%..%' OR pk=ANY(paths) OR left(pk,length(auth.uid()||'/'||p_trip::text||'/route-story/'||p_id::text||'/'))<>auth.uid()||'/'||p_trip::text||'/route-story/'||p_id::text||'/' OR NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='cems-private' AND o.name=pk AND o.owner_id=auth.uid()) THEN RAISE EXCEPTION 'STORY_PHOTO_DENIED';END IF;paths:=array_append(paths,pk);
 END LOOP;
 IF p_submit AND length(trim(p->>'name'))=0 THEN RAISE EXCEPTION 'STORY_INCOMPLETE'; END IF;
 END LOOP;
 PERFORM public.cems_route_costs(p_trip,v->>'costMode',v->'ticketIds');
 IF p_submit AND (length(trim(v->>'title'))=0 OR length(trim(v->>'reflection'))<20 OR NOT(v->>'completed')::boolean OR jsonb_array_length(v->'points')=0 OR (v->>'audience'='group' AND v->'groupId'='null'::jsonb)) THEN RAISE EXCEPTION 'STORY_INCOMPLETE'; END IF;
 IF p_submit AND (t.data->>'endDate')::date>(now() AT TIME ZONE (t.data->>'timeZone'))::date THEN RAISE EXCEPTION 'STORY_NOT_FINISHED'; END IF;
END; $$;

CREATE FUNCTION public.cems_route_snapshot(p_story uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE s public.cems_route_story;t public.cems_trip;author_name text;countries jsonb;
BEGIN
 SELECT * INTO s FROM public.cems_route_story WHERE id=p_story;
 SELECT * INTO t FROM public.cems_trip WHERE id=s.trip_id;
 SELECT coalesce(nullif(u.user_metadata->>'name',''),nullif(u.user_metadata->>'nickname',''),'旅行者') INTO author_name FROM auth.users u WHERE u.sub=s.author_id;
 SELECT jsonb_agg(code ORDER BY code) INTO countries FROM(SELECT DISTINCT p->>'countryCode' code FROM jsonb_array_elements(s.data->'points') p) x;
 RETURN jsonb_build_object('title',s.data->>'title','reflection',s.data->>'reflection','tips',s.data->>'tips','points',s.data->'points','countries',countries,'days',(t.data->>'endDate')::date-(t.data->>'startDate')::date+1,'month',left(t.data->>'startDate',7),'timeZone',t.data->>'timeZone','author',left(coalesce(author_name,'旅行者'),100),'perspective',CASE WHEN public.cems_story_organizer(s.trip_id) THEN 'organizer' ELSE 'participant' END,'costs',public.cems_route_costs(s.trip_id,s.data->>'costMode',s.data->'ticketIds'),'allowAgent',(s.data->>'allowAgent')::boolean);
END; $$;

CREATE FUNCTION public.cems_publish_route_snapshot(p_id uuid,p_snapshot jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE s public.cems_route_story;
BEGIN
 SELECT * INTO s FROM public.cems_route_story WHERE id=p_id;
 INSERT INTO public.cems_route_release(id,version,author_id,audience,group_id,data) VALUES(s.id,s.version,s.author_id,s.data->>'audience',CASE WHEN s.data->>'audience'='group' THEN (s.data->>'groupId')::bigint ELSE NULL END,p_snapshot);
 INSERT INTO public.cems_route_photo(story_id,path) SELECT s.id,ph->>'path' FROM jsonb_array_elements(p_snapshot->'points') p CROSS JOIN LATERAL jsonb_array_elements(p->'photos') ph;
 UPDATE public.cems_route_story SET status='published' WHERE id=p_id;
END; $$;

-- Pending snapshot is stored separately from editable input so approval cannot drift with the ledger.
ALTER TABLE public.cems_route_story ADD COLUMN pending_snapshot jsonb;
CREATE FUNCTION public.cems_save_route_story(p_id uuid,p_trip uuid,p_version integer,p_source_version integer,p_data jsonb,p_submit boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE s public.cems_route_story;t public.cems_trip;shot jsonb;
BEGIN
 IF p_id IS NULL OR p_trip IS NULL OR p_version IS NULL OR p_version<0 OR p_source_version IS NULL OR p_source_version<1 THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 IF NOT public.cems_story_participant(p_trip) THEN RAISE EXCEPTION 'STORY_ACCESS_DENIED'; END IF;
 SELECT * INTO t FROM public.cems_trip WHERE id=p_trip FOR SHARE;
 IF t.version<>p_source_version THEN RAISE EXCEPTION 'STORY_SOURCE_CHANGED'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_id::text,0));
 SELECT * INTO s FROM public.cems_route_story WHERE id=p_id FOR UPDATE;
 IF FOUND THEN
 IF s.author_id<>auth.uid() OR s.trip_id<>p_trip THEN RAISE EXCEPTION 'STORY_ACCESS_DENIED'; END IF;
 IF s.version<>p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 ELSE IF p_version<>0 THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF; END IF;
 PERFORM public.cems_validate_route_story(p_id,p_trip,p_data,p_submit);
 DELETE FROM public.cems_route_release WHERE id=p_id;
 INSERT INTO public.cems_route_story(id,trip_id,author_id,version,data,source_version) VALUES(p_id,p_trip,auth.uid(),1,p_data,p_source_version)
 ON CONFLICT(id) DO UPDATE SET data=excluded.data,source_version=p_source_version,version=cems_route_story.version+1,status='draft',reason='',pending_snapshot=NULL,updated_at=now();
 IF p_submit THEN
 shot:=public.cems_route_snapshot(p_id);
 IF p_data->>'audience'='community' THEN UPDATE public.cems_route_story SET status='pending',pending_snapshot=shot WHERE id=p_id;
 ELSE PERFORM public.cems_publish_route_snapshot(p_id,shot);END IF;
 END IF;
 SELECT * INTO s FROM public.cems_route_story WHERE id=p_id;
 RETURN to_jsonb(s)-'pending_snapshot';
END; $$;
CREATE FUNCTION public.cems_withdraw_route_story(p_id uuid,p_version integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE s public.cems_route_story;
BEGIN
 IF p_id IS NULL OR p_version IS NULL OR p_version<1 THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 IF NOT public.cems_google_user() THEN RAISE EXCEPTION 'STORY_ACCESS_DENIED'; END IF;
 SELECT * INTO s FROM public.cems_route_story WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR s.author_id<>auth.uid() THEN RAISE EXCEPTION 'STORY_ACCESS_DENIED'; END IF;
 IF s.version<>p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 DELETE FROM public.cems_route_release WHERE id=p_id;
 UPDATE public.cems_route_story SET status='withdrawn',version=version+1,pending_snapshot=NULL,updated_at=now() WHERE id=p_id RETURNING * INTO s;
 RETURN to_jsonb(s)-'pending_snapshot';
END; $$;
CREATE FUNCTION public.cems_review_route_story(p_id uuid,p_version integer,p_approve boolean,p_reason text DEFAULT '') RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE s public.cems_route_story;
BEGIN
 IF p_id IS NULL OR p_version IS NULL OR p_version<1 OR p_approve IS NULL THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 IF NOT public.cems_is_reviewer() THEN RAISE EXCEPTION 'STORY_REVIEW_DENIED'; END IF;
 SELECT * INTO s FROM public.cems_route_story WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR s.version<>p_version OR s.status<>'pending' OR s.pending_snapshot IS NULL THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 IF p_approve THEN PERFORM public.cems_publish_route_snapshot(p_id,s.pending_snapshot);
 ELSE IF length(trim(p_reason)) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'STORY_REVIEW_REASON'; END IF;UPDATE public.cems_route_story SET status='returned',reason=p_reason,pending_snapshot=NULL,updated_at=now() WHERE id=p_id;END IF;
END; $$;
CREATE FUNCTION public.cems_route_knowledge(p_query text DEFAULT '',p_country text DEFAULT '') RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE result jsonb;
BEGIN
 IF NOT public.cems_google_user() THEN RAISE EXCEPTION 'STORY_ACCESS_DENIED'; END IF;
 IF length(p_query)>100 OR (p_country<>'' AND p_country!~'^[A-Z]{2}$') THEN RAISE EXCEPTION 'STORY_INVALID'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'version',x.version,'title',x.data->>'title','author',x.data->>'author','month',x.data->>'month','days',x.data->'days','countries',x.data->'countries','reflection',left(x.data->>'reflection',3000),'tips',left(x.data->>'tips',1500),'points',(SELECT jsonb_agg(p-'photos') FROM jsonb_array_elements(x.data->'points') p),'costs',x.data->'costs','publishedAt',x.published_at,'path','/#/route-map/'||x.id::text)),'[]') INTO result
 FROM(SELECT r.* FROM public.cems_route_release r WHERE public.cems_route_visible(r.id) AND r.data->'allowAgent'='true'::jsonb AND (p_country='' OR r.data->'countries'?p_country) AND (p_query='' OR position(lower(p_query) in lower((r.data->>'title')||' '||(r.data->>'reflection')||' '||(r.data->>'tips')||' '||(r.data->'points')::text))>0) ORDER BY r.published_at DESC LIMIT 5) x;
 RETURN result;
END; $$;
CREATE FUNCTION public.cems_revoke_departed_route_author(p_uid text,p_group bigint) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.group_info g WHERE g.id=p_group AND (g.owner_id=p_uid OR EXISTS(SELECT 1 FROM public.group_member m WHERE m.group_id=g.id AND m.user_id=p_uid))) THEN
 UPDATE public.cems_route_story SET status='withdrawn',version=version+1,updated_at=now() WHERE id IN(SELECT id FROM public.cems_route_release WHERE audience='group' AND group_id=p_group AND author_id=p_uid);
 DELETE FROM public.cems_route_release WHERE audience='group' AND group_id=p_group AND author_id=p_uid;
 END IF;
END; $$;
CREATE FUNCTION public.cems_route_member_departed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
BEGIN
 PERFORM public.cems_revoke_departed_route_author(OLD.user_id,OLD.group_id);RETURN NULL;
END; $$;
CREATE FUNCTION public.cems_route_owner_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
BEGIN
 IF OLD.owner_id IS DISTINCT FROM NEW.owner_id THEN PERFORM public.cems_revoke_departed_route_author(OLD.owner_id,OLD.id);END IF;RETURN NULL;
END; $$;
CREATE TRIGGER cems_route_member_departure AFTER DELETE OR UPDATE ON public.group_member FOR EACH ROW EXECUTE FUNCTION public.cems_route_member_departed();
CREATE TRIGGER cems_route_owner_departure AFTER UPDATE OF owner_id ON public.group_info FOR EACH ROW EXECUTE FUNCTION public.cems_route_owner_changed();
REVOKE ALL ON FUNCTION public.cems_revoke_departed_route_author(text,bigint),public.cems_route_member_departed(),public.cems_route_owner_changed() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.cems_story_participant(uuid),public.cems_story_organizer(uuid),public.cems_route_visible(uuid),public.cems_route_photo_access(text),public.cems_route_costs(uuid,text,jsonb),public.cems_route_source(uuid),public.cems_validate_route_story(uuid,uuid,jsonb,boolean),public.cems_route_snapshot(uuid),public.cems_publish_route_snapshot(uuid,jsonb),public.cems_save_route_story(uuid,uuid,integer,integer,jsonb,boolean),public.cems_withdraw_route_story(uuid,integer),public.cems_review_route_story(uuid,integer,boolean,text),public.cems_route_knowledge(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cems_story_participant(uuid),public.cems_story_organizer(uuid),public.cems_route_visible(uuid),public.cems_route_photo_access(text),public.cems_route_costs(uuid,text,jsonb),public.cems_route_source(uuid),public.cems_save_route_story(uuid,uuid,integer,integer,jsonb,boolean),public.cems_withdraw_route_story(uuid,integer),public.cems_review_route_story(uuid,integer,boolean,text),public.cems_route_knowledge(text,text) TO authenticated,service_role;
COMMIT;

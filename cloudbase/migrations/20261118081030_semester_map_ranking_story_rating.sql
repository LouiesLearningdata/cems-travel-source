-- Compatible optional fields; existing records and sharing policies remain intact.
BEGIN;
CREATE OR REPLACE FUNCTION public.cems_validate_semester_place(v jsonb) RETURNS void LANGUAGE plpgsql SET search_path=public,auth AS $$
DECLARE k text;
BEGIN
 IF jsonb_typeof(v) IS DISTINCT FROM 'object' OR NOT(v ?& ARRAY['source','placeId','name','query','latitude','longitude','resolvedAt']) OR (SELECT count(*) FROM jsonb_object_keys(v))<>7 OR v->>'source'<>'google_places' THEN RAISE EXCEPTION 'INVALID_SEMESTER_PLACE'; END IF;
 FOREACH k IN ARRAY ARRAY['placeId','name','query','resolvedAt'] LOOP IF jsonb_typeof(v->k) IS DISTINCT FROM 'string' OR length(trim(v->>k))=0 OR length(v->>k)>(CASE WHEN k='query' THEN 400 WHEN k='resolvedAt' THEN 40 ELSE 300 END) THEN RAISE EXCEPTION 'INVALID_SEMESTER_PLACE'; END IF; END LOOP;
 IF jsonb_typeof(v->'latitude') IS DISTINCT FROM 'number' OR jsonb_typeof(v->'longitude') IS DISTINCT FROM 'number' OR abs((v->>'latitude')::numeric)>90 OR abs((v->>'longitude')::numeric)>180 THEN RAISE EXCEPTION 'INVALID_SEMESTER_PLACE'; END IF;
 BEGIN PERFORM (v->>'resolvedAt')::timestamptz;EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'INVALID_SEMESTER_PLACE';END;
END; $$;
REVOKE ALL ON FUNCTION public.cems_validate_semester_place(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cems_validate_semester_place(jsonb) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.cems_validate_semester(v jsonb, p_submit boolean)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE full_ranks integer[]:='{}'; place_value jsonb; k text; w jsonb; p jsonb; ranks integer[]:='{}'; ids uuid[]:='{}'; pid uuid; rank_value integer; d1 date; d2 date;
 fields text[]:=ARRAY['schemaVersion','title','schoolName','campus','city','countryCode','timeZone','startDate','endDate','budgetMinor','reserveMinor','currency','pace','interests','calendarCoverage','availabilityNote','protectedPeriods','transport','nightTravel','room','notes','wishes'];
BEGIN
 IF jsonb_typeof(v) IS DISTINCT FROM 'object' OR octet_length(v::text)>100000 OR NOT (v ?& fields) OR EXISTS(SELECT 1 FROM jsonb_object_keys(v) key WHERE NOT key=ANY(fields) AND key<>'locations') OR v->'schemaVersion' IS DISTINCT FROM '1'::jsonb THEN RAISE EXCEPTION 'INVALID_SEMESTER'; END IF;
 FOREACH k IN ARRAY ARRAY['title','schoolName','campus','city','countryCode','timeZone','startDate','endDate','availabilityNote','notes'] LOOP
  IF jsonb_typeof(v->k) IS DISTINCT FROM 'string' OR length(v->>k)>(CASE k WHEN 'notes' THEN 2000 WHEN 'availabilityNote' THEN 1000 WHEN 'timeZone' THEN 100 WHEN 'countryCode' THEN 2 WHEN 'startDate' THEN 10 WHEN 'endDate' THEN 10 WHEN 'title' THEN 120 WHEN 'city' THEN 120 ELSE 160 END) THEN RAISE EXCEPTION 'INVALID_SEMESTER'; END IF;
 END LOOP;
 IF v->>'countryCode'<>'' AND v->>'countryCode'!~'^[A-Z]{2}$' THEN RAISE EXCEPTION 'INVALID_COUNTRY'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=v->>'timeZone') THEN RAISE EXCEPTION 'INVALID_TIME_ZONE'; END IF;
 BEGIN
  IF v->>'startDate'<>'' THEN IF v->>'startDate'!~'^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'INVALID_DATES'; END IF; d1:=(v->>'startDate')::date; END IF;
  IF v->>'endDate'<>'' THEN IF v->>'endDate'!~'^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'INVALID_DATES'; END IF; d2:=(v->>'endDate')::date; END IF;
 EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN RAISE EXCEPTION 'INVALID_DATES'; END;
 IF d1 IS NOT NULL AND d2 IS NOT NULL AND (d2<d1 OR d2-d1>370) THEN RAISE EXCEPTION 'INVALID_DATES'; END IF;
 IF (v->'budgetMinor'<>'null'::jsonb AND (jsonb_typeof(v->'budgetMinor')<>'number' OR v->>'budgetMinor'!~'^\d+$' OR (v->>'budgetMinor')::numeric>100000000)) OR jsonb_typeof(v->'reserveMinor')<>'number' OR v->>'reserveMinor'!~'^\d+$' OR (v->>'reserveMinor')::numeric>coalesce((v->>'budgetMinor')::numeric,0) THEN RAISE EXCEPTION 'INVALID_BUDGET'; END IF;
 IF coalesce(v->>'currency','') NOT IN ('EUR','CHF','GBP','CNY','USD') OR coalesce(v->>'pace','') NOT IN ('relaxed','balanced','active') OR coalesce(v->>'calendarCoverage','') NOT IN ('unknown','reviewed') OR coalesce(v->>'transport','') NOT IN ('public','car','either') OR coalesce(v->>'nightTravel','') NOT IN ('avoid','allow','ask') OR coalesce(v->>'room','') NOT IN ('private','shared','either') THEN RAISE EXCEPTION 'INVALID_SEMESTER'; END IF;
 IF jsonb_typeof(v->'interests') IS DISTINCT FROM 'array' OR jsonb_array_length(v->'interests')>20 THEN RAISE EXCEPTION 'INVALID_INTERESTS'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(v->'interests') e WHERE jsonb_typeof(e)<>'string' OR length(trim(e#>>'{}')) NOT BETWEEN 1 AND 80) OR (SELECT count(*)<>count(DISTINCT e) FROM jsonb_array_elements(v->'interests') e) THEN RAISE EXCEPTION 'INVALID_INTERESTS'; END IF;
 IF jsonb_typeof(v->'wishes') IS DISTINCT FROM 'array' OR jsonb_array_length(v->'wishes')>50 THEN RAISE EXCEPTION 'INVALID_WISH'; END IF;
 FOR w IN SELECT value FROM jsonb_array_elements(v->'wishes') LOOP
  IF jsonb_typeof(w)<>'object' OR NOT (w ?& ARRAY['id','destination','experience','priority','topRank','estimateMinor']) OR EXISTS(SELECT 1 FROM jsonb_object_keys(w) key WHERE key<>ALL(ARRAY['id','destination','experience','priority','topRank','estimateMinor','rank','location'])) OR coalesce(w->>'id','')!~*'^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' OR jsonb_typeof(w->'destination')<>'string' OR length(trim(w->>'destination')) NOT BETWEEN 1 AND 160 OR jsonb_typeof(w->'experience')<>'string' OR length(w->>'experience')>500 OR coalesce(w->>'priority','') NOT IN ('must','want','optional','skip') THEN RAISE EXCEPTION 'INVALID_WISH'; END IF;
  IF w?'rank' THEN
   IF jsonb_typeof(w->'rank') IS DISTINCT FROM 'number' OR w->>'rank'!~'^[1-9][0-9]?$' OR (w->>'rank')::integer>50 OR (w->>'rank')::integer=ANY(full_ranks) THEN RAISE EXCEPTION 'INVALID_WISH';END IF;
   full_ranks:=array_append(full_ranks,(w->>'rank')::integer);
  END IF;
  IF w?'location' THEN PERFORM public.cems_validate_semester_place(w->'location'); END IF;
  pid:=(w->>'id')::uuid; IF pid=ANY(ids) THEN RAISE EXCEPTION 'INVALID_WISH'; END IF; ids:=array_append(ids,pid);
  IF w->'topRank'<>'null'::jsonb THEN
   IF jsonb_typeof(w->'topRank')<>'number' OR w->>'topRank'!~'^[1-3]$' OR w->>'priority'='skip' THEN RAISE EXCEPTION 'INVALID_WISH'; END IF;
   rank_value:=(w->>'topRank')::integer; IF rank_value=ANY(ranks) THEN RAISE EXCEPTION 'INVALID_WISH'; END IF; ranks:=array_append(ranks,rank_value);
  END IF;
  IF w->'estimateMinor'<>'null'::jsonb AND (jsonb_typeof(w->'estimateMinor')<>'number' OR w->>'estimateMinor'!~'^\d+$' OR (w->>'estimateMinor')::numeric>100000000) THEN RAISE EXCEPTION 'INVALID_WISH'; END IF;
 END LOOP;
 IF v?'locations' THEN
  IF jsonb_typeof(v->'locations') IS DISTINCT FROM 'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(v->'locations') key WHERE key NOT IN ('city','school')) THEN RAISE EXCEPTION 'INVALID_SEMESTER_PLACE'; END IF;
  FOR place_value IN SELECT value FROM jsonb_each(v->'locations') LOOP PERFORM public.cems_validate_semester_place(place_value);END LOOP;
 END IF;
 IF jsonb_typeof(v->'protectedPeriods') IS DISTINCT FROM 'array' OR jsonb_array_length(v->'protectedPeriods')>100 THEN RAISE EXCEPTION 'INVALID_PROTECTED_PERIOD'; END IF;
 ids:='{}';
 FOR p IN SELECT value FROM jsonb_array_elements(v->'protectedPeriods') LOOP
  IF jsonb_typeof(p)<>'object' OR NOT (p ?& ARRAY['id','label','kind','startDate','endDate']) OR (SELECT count(*) FROM jsonb_object_keys(p))<>5 OR coalesce(p->>'id','')!~*'^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' OR jsonb_typeof(p->'label')<>'string' OR length(trim(p->>'label')) NOT BETWEEN 1 AND 160 OR coalesce(p->>'kind','') NOT IN ('study','exam','unavailable') OR coalesce(p->>'startDate','')!~'^\d{4}-\d{2}-\d{2}$' OR coalesce(p->>'endDate','')!~'^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'INVALID_PROTECTED_PERIOD'; END IF;
  pid:=(p->>'id')::uuid; IF pid=ANY(ids) THEN RAISE EXCEPTION 'INVALID_PROTECTED_PERIOD'; END IF; ids:=array_append(ids,pid);
  BEGIN
   IF (p->>'endDate')::date<(p->>'startDate')::date OR (d1 IS NOT NULL AND (p->>'startDate')::date<d1) OR (d2 IS NOT NULL AND (p->>'endDate')::date>d2) THEN RAISE EXCEPTION 'INVALID_PROTECTED_PERIOD'; END IF;
  EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN RAISE EXCEPTION 'INVALID_PROTECTED_PERIOD'; END;
 END LOOP;
 IF p_submit AND (length(trim(v->>'schoolName'))=0 OR length(trim(v->>'city'))=0 OR v->>'countryCode'='' OR d1 IS NULL OR d2 IS NULL OR v->'budgetMinor'='null'::jsonb OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v->'wishes') AS candidate(value) WHERE candidate.value->>'priority'<>'skip')) THEN RAISE EXCEPTION 'SEMESTER_INCOMPLETE'; END IF;
END; $function$;

CREATE OR REPLACE FUNCTION public.cems_semester_context(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE s public.cems_semester;
BEGIN
 IF NOT public.cems_semester_logged_in() THEN RAISE EXCEPTION 'LOGIN_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT * INTO s FROM public.cems_semester WHERE id=p_id AND owner_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'SEMESTER_NOT_FOUND' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('id',s.id,'ownerId',s.owner_id,'version',s.version,'status',s.status,'updatedAt',s.updated_at,
 'calendarVersion',coalesce((SELECT version FROM public.cems_calendar_revision WHERE owner_id=s.owner_id),0),
 'data',s.data||jsonb_build_object('calendarCoverage',CASE WHEN s.calendar_review_version=coalesce((SELECT version FROM public.cems_calendar_revision WHERE owner_id=s.owner_id),0) THEN s.data->>'calendarCoverage' ELSE 'unknown' END,'wishes',coalesce((SELECT jsonb_agg(w.data||jsonb_build_object('id',w.id) ORDER BY coalesce((w.data->>'rank')::integer,(w.data->>'topRank')::integer,100),w.data->>'destination',w.id) FROM public.cems_wish w WHERE w.semester_id=s.id),'[]'::jsonb)),
 'shares',coalesce((SELECT jsonb_agg(jsonb_build_object('teamId',t.id,'groupId',t.group_id,'groupName',g.group_name,'version',sh.version,'scopes',sh.scopes,'active',sh.active) ORDER BY g.group_name) FROM public.cems_semester_share sh JOIN public.cems_semester_team t ON t.id=sh.team_id JOIN public.group_info g ON g.id=t.group_id WHERE sh.semester_id=s.id),'[]'::jsonb));
END; $function$;

CREATE OR REPLACE FUNCTION public.cems_shared_semesters(p_group_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
BEGIN
 IF NOT public.cems_semester_group_access(p_group_id) THEN RAISE EXCEPTION 'GROUP_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(
  jsonb_build_object('semesterId',s.id,'ownerId',s.owner_id,'version',s.version,'title',s.data->>'title','city',s.data->>'city','timeZone',s.data->>'timeZone','startDate',s.data->>'startDate','endDate',s.data->>'endDate','scopes',sh.scopes)
  ||CASE WHEN 'wishes'=ANY(sh.scopes) THEN jsonb_build_object('wishes',coalesce((SELECT jsonb_agg((w.data-'estimateMinor'-'location')||jsonb_build_object('id',w.id,'estimateMinor',CASE WHEN 'budget_ceiling'=ANY(sh.scopes) THEN w.data->'estimateMinor' ELSE 'null'::jsonb END) ORDER BY coalesce((w.data->>'rank')::integer,(w.data->>'topRank')::integer,100),w.data->>'destination',w.id) FROM public.cems_wish w WHERE w.semester_id=s.id),'[]'::jsonb)) ELSE '{}'::jsonb END
  ||CASE WHEN 'budget_ceiling'=ANY(sh.scopes) THEN jsonb_build_object('budgetCeiling',jsonb_build_object('currency',s.data->>'currency','availableMinor',CASE WHEN s.data->>'budgetMinor' IS NULL THEN NULL ELSE (s.data->>'budgetMinor')::bigint-(s.data->>'reserveMinor')::bigint END)) ELSE '{}'::jsonb END
  ||CASE WHEN 'availability_summary'=ANY(sh.scopes) THEN jsonb_build_object('availability',jsonb_build_object('coverage',CASE WHEN s.calendar_review_version=coalesce(cr.version,0) THEN s.data->>'calendarCoverage' ELSE 'unknown' END,'calendarVersion',coalesce(cr.version,0),'protectedPeriods',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',p->>'kind','startDate',p->>'startDate','endDate',p->>'endDate')) FROM jsonb_array_elements(s.data->'protectedPeriods') p),'[]'::jsonb))) ELSE '{}'::jsonb END
  ||CASE WHEN 'travel_preferences'=ANY(sh.scopes) THEN jsonb_build_object('preferences',jsonb_build_object('pace',s.data->>'pace','interests',s.data->'interests','transport',s.data->>'transport','nightTravel',s.data->>'nightTravel','room',s.data->>'room')) ELSE '{}'::jsonb END
 ORDER BY s.owner_id,s.id)
 FROM public.cems_semester_share sh JOIN public.cems_semester s ON s.id=sh.semester_id JOIN public.cems_semester_team t ON t.id=sh.team_id LEFT JOIN public.cems_calendar_revision cr ON cr.owner_id=s.owner_id
 WHERE t.group_id=p_group_id AND sh.active AND (EXISTS(SELECT 1 FROM public.group_member gm WHERE gm.group_id=p_group_id AND gm.user_id=s.owner_id) OR EXISTS(SELECT 1 FROM public.group_info g WHERE g.id=p_group_id AND g.owner_id=s.owner_id))),'[]'::jsonb);
END; $function$;

-- ROUTE FIELDS
CREATE OR REPLACE FUNCTION public.cems_validate_route_story(p_id uuid, p_trip uuid, v jsonb, p_submit boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE k text;p jsonb;ph jsonb;t public.cems_trip;days integer;ids text[]:='{}';paths text[]:='{}';sid text;pk text;
BEGIN
 IF jsonb_typeof(v)<>'object' OR octet_length(v::text)>350000 THEN RAISE EXCEPTION 'STORY_INVALID'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(v) x WHERE x<>ALL(ARRAY['title','reflection','tips','points','audience','groupId','allowAgent','completed','costMode','ticketIds','rating'])) THEN RAISE EXCEPTION 'STORY_INVALID'; END IF;
 IF v?'rating' AND v->'rating'<>'null'::jsonb AND (jsonb_typeof(v->'rating') IS DISTINCT FROM 'string' OR v->>'rating' NOT IN ('夯','人上人','一半','NPC','拉完了')) THEN RAISE EXCEPTION 'STORY_INVALID';END IF;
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
END; $function$;

CREATE OR REPLACE FUNCTION public.cems_route_snapshot(p_story uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE s public.cems_route_story;t public.cems_trip;author_name text;countries jsonb;
BEGIN
 SELECT * INTO s FROM public.cems_route_story WHERE id=p_story;
 SELECT * INTO t FROM public.cems_trip WHERE id=s.trip_id;
 SELECT coalesce(nullif(p.nickname,''),nullif(u.name,''),'旅行者') INTO author_name FROM auth.users u LEFT JOIN public.profiles p ON p.uid=u.sub WHERE u.sub=s.author_id;
 SELECT jsonb_agg(code ORDER BY code) INTO countries FROM(SELECT DISTINCT p->>'countryCode' code FROM jsonb_array_elements(s.data->'points') p) x;
 RETURN jsonb_build_object('rating',s.data->'rating','title',s.data->>'title','reflection',s.data->>'reflection','tips',s.data->>'tips','points',s.data->'points','countries',countries,'days',(t.data->>'endDate')::date-(t.data->>'startDate')::date+1,'month',left(t.data->>'startDate',7),'timeZone',t.data->>'timeZone','author',left(coalesce(author_name,'旅行者'),100),'perspective',CASE WHEN public.cems_story_organizer(s.trip_id) THEN 'organizer' ELSE 'participant' END,'costs',public.cems_route_costs(s.trip_id,s.data->>'costMode',s.data->'ticketIds'),'allowAgent',(s.data->>'allowAgent')::boolean);
END; $function$;

CREATE OR REPLACE FUNCTION public.cems_route_knowledge(p_query text DEFAULT ''::text, p_country text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE result jsonb;
BEGIN
 IF NOT public.cems_verified_account() THEN RAISE EXCEPTION 'STORY_ACCESS_DENIED'; END IF;
 IF length(p_query)>100 OR (p_country<>'' AND p_country!~'^[A-Z]{2}$') THEN RAISE EXCEPTION 'STORY_INVALID'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'version',x.version,'rating',x.data->'rating','title',x.data->>'title','author',x.data->>'author','month',x.data->>'month','days',x.data->'days','countries',x.data->'countries','reflection',left(x.data->>'reflection',3000),'tips',left(x.data->>'tips',1500),'points',(SELECT jsonb_agg(p-'photos') FROM jsonb_array_elements(x.data->'points') p),'costs',x.data->'costs','publishedAt',x.published_at,'path','/#/route-map/'||x.id::text)),'[]') INTO result
 FROM(SELECT r.* FROM public.cems_route_release r WHERE public.cems_route_visible(r.id) AND r.data->'allowAgent'='true'::jsonb AND (p_country='' OR r.data->'countries'?p_country) AND (p_query='' OR position(lower(p_query) in lower((r.data->>'title')||' '||(r.data->>'reflection')||' '||(r.data->>'tips')||' '||(r.data->'points')::text))>0) ORDER BY r.published_at DESC LIMIT 5) x;
 RETURN result;
END; $function$;

COMMIT;

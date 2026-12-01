-- Additive production semester briefs. No demo records or existing account changes.
BEGIN;
CREATE TABLE public.cems_school_profile (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_key text NOT NULL, campus_key text NOT NULL DEFAULT '',
 version integer NOT NULL DEFAULT 1, data jsonb NOT NULL DEFAULT '{}', published boolean NOT NULL DEFAULT false,
 checked_at timestamptz, UNIQUE(school_key,campus_key)
);
CREATE TABLE public.cems_calendar_revision (
 owner_id text PRIMARY KEY, version bigint NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.cems_semester (
 id uuid PRIMARY KEY, owner_id text NOT NULL DEFAULT auth.uid(), version integer NOT NULL DEFAULT 1,
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','ready')), data jsonb NOT NULL,
 school_profile_id uuid REFERENCES public.cems_school_profile(id), calendar_review_version bigint,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cems_semester_owner_updated ON public.cems_semester(owner_id,updated_at DESC);
CREATE TABLE public.cems_wish (
 id uuid PRIMARY KEY, semester_id uuid NOT NULL REFERENCES public.cems_semester(id) ON DELETE CASCADE,
 owner_id text NOT NULL, data jsonb NOT NULL
);
CREATE INDEX cems_wish_semester ON public.cems_wish(semester_id);
CREATE TABLE public.cems_semester_team (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), group_id bigint NOT NULL UNIQUE REFERENCES public.group_info(id) ON DELETE CASCADE,
 version integer NOT NULL DEFAULT 1, rules jsonb NOT NULL DEFAULT '{"participation":"all","allowSubgroups":false}'
);
CREATE TABLE public.cems_semester_share (
 semester_id uuid NOT NULL REFERENCES public.cems_semester(id) ON DELETE CASCADE,
 team_id uuid NOT NULL REFERENCES public.cems_semester_team(id) ON DELETE CASCADE,
 owner_id text NOT NULL, version integer NOT NULL DEFAULT 1, scopes text[] NOT NULL,
 active boolean NOT NULL DEFAULT true, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(semester_id,team_id)
);
CREATE INDEX cems_semester_share_team ON public.cems_semester_share(team_id) WHERE active;

CREATE FUNCTION public.cems_semester_logged_in() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT public.cems_google_user() AND public.cems_app_user();
$$;
CREATE FUNCTION public.cems_semester_group_access(p_group_id bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT public.cems_semester_logged_in() AND (public.is_group_member(p_group_id) OR public.is_group_owner(p_group_id));
$$;
CREATE FUNCTION public.cems_validate_semester(v jsonb,p_submit boolean) RETURNS void LANGUAGE plpgsql SET search_path=public,auth AS $$
DECLARE k text; w jsonb; p jsonb; ranks integer[]:='{}'; ids uuid[]:='{}'; pid uuid; rank_value integer; d1 date; d2 date;
 fields text[]:=ARRAY['schemaVersion','title','schoolName','campus','city','countryCode','timeZone','startDate','endDate','budgetMinor','reserveMinor','currency','pace','interests','calendarCoverage','availabilityNote','protectedPeriods','transport','nightTravel','room','notes','wishes'];
BEGIN
 IF jsonb_typeof(v) IS DISTINCT FROM 'object' OR octet_length(v::text)>100000 OR NOT (v ?& fields) OR EXISTS(SELECT 1 FROM jsonb_object_keys(v) key WHERE NOT key=ANY(fields)) OR v->'schemaVersion' IS DISTINCT FROM '1'::jsonb THEN RAISE EXCEPTION 'INVALID_SEMESTER'; END IF;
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
  IF jsonb_typeof(w)<>'object' OR NOT (w ?& ARRAY['id','destination','experience','priority','topRank','estimateMinor']) OR (SELECT count(*) FROM jsonb_object_keys(w))<>6 OR coalesce(w->>'id','')!~*'^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' OR jsonb_typeof(w->'destination')<>'string' OR length(trim(w->>'destination')) NOT BETWEEN 1 AND 160 OR jsonb_typeof(w->'experience')<>'string' OR length(w->>'experience')>500 OR coalesce(w->>'priority','') NOT IN ('must','want','optional','skip') THEN RAISE EXCEPTION 'INVALID_WISH'; END IF;
  pid:=(w->>'id')::uuid; IF pid=ANY(ids) THEN RAISE EXCEPTION 'INVALID_WISH'; END IF; ids:=array_append(ids,pid);
  IF w->'topRank'<>'null'::jsonb THEN
   IF jsonb_typeof(w->'topRank')<>'number' OR w->>'topRank'!~'^[1-3]$' OR w->>'priority'='skip' THEN RAISE EXCEPTION 'INVALID_WISH'; END IF;
   rank_value:=(w->>'topRank')::integer; IF rank_value=ANY(ranks) THEN RAISE EXCEPTION 'INVALID_WISH'; END IF; ranks:=array_append(ranks,rank_value);
  END IF;
  IF w->'estimateMinor'<>'null'::jsonb AND (jsonb_typeof(w->'estimateMinor')<>'number' OR w->>'estimateMinor'!~'^\d+$' OR (w->>'estimateMinor')::numeric>100000000) THEN RAISE EXCEPTION 'INVALID_WISH'; END IF;
 END LOOP;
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
END; $$;

CREATE FUNCTION public.cems_semester_context(p_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE s public.cems_semester;
BEGIN
 IF NOT public.cems_semester_logged_in() THEN RAISE EXCEPTION 'LOGIN_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT * INTO s FROM public.cems_semester WHERE id=p_id AND owner_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'SEMESTER_NOT_FOUND' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('id',s.id,'ownerId',s.owner_id,'version',s.version,'status',s.status,'updatedAt',s.updated_at,
 'calendarVersion',coalesce((SELECT version FROM public.cems_calendar_revision WHERE owner_id=s.owner_id),0),
 'data',s.data||jsonb_build_object('calendarCoverage',CASE WHEN s.calendar_review_version=coalesce((SELECT version FROM public.cems_calendar_revision WHERE owner_id=s.owner_id),0) THEN s.data->>'calendarCoverage' ELSE 'unknown' END,'wishes',coalesce((SELECT jsonb_agg(w.data||jsonb_build_object('id',w.id) ORDER BY w.data->>'destination',w.id) FROM public.cems_wish w WHERE w.semester_id=s.id),'[]'::jsonb)),
 'shares',coalesce((SELECT jsonb_agg(jsonb_build_object('teamId',t.id,'groupId',t.group_id,'groupName',g.group_name,'version',sh.version,'scopes',sh.scopes,'active',sh.active) ORDER BY g.group_name) FROM public.cems_semester_share sh JOIN public.cems_semester_team t ON t.id=sh.team_id JOIN public.group_info g ON g.id=t.group_id WHERE sh.semester_id=s.id),'[]'::jsonb));
END; $$;
CREATE FUNCTION public.cems_save_semester(p_id uuid,p_version integer,p_data jsonb,p_submit boolean DEFAULT false,p_calendar_version bigint DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE s public.cems_semester; w jsonb; new_data jsonb; calendar_current bigint;
BEGIN
 IF NOT public.cems_semester_logged_in() THEN RAISE EXCEPTION 'LOGIN_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR p_version IS NULL OR p_submit IS NULL THEN RAISE EXCEPTION 'INVALID_SEMESTER'; END IF;
 PERFORM public.cems_validate_semester(p_data,p_submit); new_data:=p_data-'wishes';
 INSERT INTO public.cems_calendar_revision(owner_id,version) VALUES(auth.uid(),0) ON CONFLICT(owner_id) DO NOTHING;
 SELECT version INTO calendar_current FROM public.cems_calendar_revision WHERE owner_id=auth.uid() FOR UPDATE;
 IF p_data->>'calendarCoverage'='reviewed' AND p_calendar_version IS DISTINCT FROM calendar_current THEN RAISE EXCEPTION 'CALENDAR_CHANGED' USING ERRCODE='40001'; END IF;
 SELECT * INTO s FROM public.cems_semester WHERE id=p_id FOR UPDATE;
 IF FOUND THEN
  IF s.owner_id<>auth.uid() THEN RAISE EXCEPTION 'SEMESTER_NOT_FOUND' USING ERRCODE='42501'; END IF;
  IF s.version<>p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
  UPDATE public.cems_semester SET data=new_data,version=version+1,status=CASE WHEN p_submit THEN 'ready' ELSE 'draft' END,updated_at=now() WHERE id=p_id;
 ELSE
  IF p_version<>0 THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
  INSERT INTO public.cems_semester(id,owner_id,data,status) VALUES(p_id,auth.uid(),new_data,CASE WHEN p_submit THEN 'ready' ELSE 'draft' END);
 END IF;
 -- A foreign wish ID must not be used to replace another person's existing wish.
 IF EXISTS(SELECT 1 FROM public.cems_wish old JOIN jsonb_array_elements(p_data->'wishes') v ON old.id=(v->>'id')::uuid WHERE old.semester_id<>p_id) THEN RAISE EXCEPTION 'WISH_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
 DELETE FROM public.cems_wish WHERE semester_id=p_id;
 FOR w IN SELECT value FROM jsonb_array_elements(p_data->'wishes') LOOP INSERT INTO public.cems_wish(id,semester_id,owner_id,data) VALUES((w->>'id')::uuid,p_id,auth.uid(),w-'id'); END LOOP;
 IF s.id IS NULL OR (s.data->'protectedPeriods',s.data->'calendarCoverage',s.data->'timeZone',s.data->'startDate',s.data->'endDate') IS DISTINCT FROM (new_data->'protectedPeriods',new_data->'calendarCoverage',new_data->'timeZone',new_data->'startDate',new_data->'endDate') THEN
  INSERT INTO public.cems_calendar_revision(owner_id) VALUES(auth.uid()) ON CONFLICT(owner_id) DO UPDATE SET version=cems_calendar_revision.version+1,updated_at=now();
 END IF;
 UPDATE public.cems_semester SET calendar_review_version=CASE WHEN p_data->>'calendarCoverage'='reviewed' THEN coalesce((SELECT version FROM public.cems_calendar_revision WHERE owner_id=auth.uid()),0) ELSE NULL END WHERE id=p_id;
 RETURN public.cems_semester_context(p_id);
END; $$;
CREATE FUNCTION public.cems_semester_calendar_version() RETURNS bigint LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
BEGIN
 IF NOT public.cems_semester_logged_in() THEN RAISE EXCEPTION 'LOGIN_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT version FROM public.cems_calendar_revision WHERE owner_id=auth.uid()),0);
END; $$;
CREATE FUNCTION public.cems_semester_groups() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
BEGIN
 IF NOT public.cems_semester_logged_in() THEN RAISE EXCEPTION 'LOGIN_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',g.id,'name',g.group_name) ORDER BY g.group_name) FROM public.group_info g WHERE public.cems_semester_group_access(g.id)),'[]'::jsonb);
END; $$;
CREATE FUNCTION public.cems_set_semester_share(p_id uuid,p_version integer,p_group_id bigint,p_scopes text[]) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE s public.cems_semester; team uuid;
BEGIN
 IF NOT public.cems_semester_logged_in() THEN RAISE EXCEPTION 'LOGIN_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_scopes IS NULL OR cardinality(p_scopes)>4 OR array_position(p_scopes,NULL) IS NOT NULL OR NOT p_scopes<@ARRAY['availability_summary','wishes','budget_ceiling','travel_preferences']::text[] OR cardinality(p_scopes)<>(SELECT count(DISTINCT x) FROM unnest(p_scopes) x) THEN RAISE EXCEPTION 'INVALID_SHARE_SCOPE'; END IF;
 SELECT * INTO s FROM public.cems_semester WHERE id=p_id AND owner_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SEMESTER_NOT_FOUND' USING ERRCODE='42501'; END IF;
 IF p_version IS DISTINCT FROM s.version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF cardinality(p_scopes)>0 AND NOT public.cems_semester_group_access(p_group_id) THEN RAISE EXCEPTION 'GROUP_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
 SELECT id INTO team FROM public.cems_semester_team WHERE group_id=p_group_id;
 IF team IS NULL AND cardinality(p_scopes)>0 THEN INSERT INTO public.cems_semester_team(group_id) VALUES(p_group_id) ON CONFLICT(group_id) DO UPDATE SET group_id=excluded.group_id RETURNING id INTO team; END IF;
 IF team IS NULL THEN RETURN public.cems_semester_context(p_id); END IF;
 INSERT INTO public.cems_semester_share(semester_id,team_id,owner_id,scopes,active) VALUES(p_id,team,auth.uid(),p_scopes,cardinality(p_scopes)>0)
 ON CONFLICT(semester_id,team_id) DO UPDATE SET scopes=excluded.scopes,active=excluded.active,version=cems_semester_share.version+1,updated_at=now();
 UPDATE public.cems_semester SET version=version+1,updated_at=now() WHERE id=p_id;
 UPDATE public.cems_semester_team SET version=version+1 WHERE id=team;
 RETURN public.cems_semester_context(p_id);
END; $$;
CREATE FUNCTION public.cems_shared_semesters(p_group_id bigint) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
BEGIN
 IF NOT public.cems_semester_group_access(p_group_id) THEN RAISE EXCEPTION 'GROUP_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(
  jsonb_build_object('semesterId',s.id,'ownerId',s.owner_id,'version',s.version,'title',s.data->>'title','city',s.data->>'city','timeZone',s.data->>'timeZone','startDate',s.data->>'startDate','endDate',s.data->>'endDate','scopes',sh.scopes)
  ||CASE WHEN 'wishes'=ANY(sh.scopes) THEN jsonb_build_object('wishes',coalesce((SELECT jsonb_agg((w.data-'estimateMinor')||jsonb_build_object('id',w.id,'estimateMinor',CASE WHEN 'budget_ceiling'=ANY(sh.scopes) THEN w.data->'estimateMinor' ELSE 'null'::jsonb END) ORDER BY w.data->>'destination',w.id) FROM public.cems_wish w WHERE w.semester_id=s.id),'[]'::jsonb)) ELSE '{}'::jsonb END
  ||CASE WHEN 'budget_ceiling'=ANY(sh.scopes) THEN jsonb_build_object('budgetCeiling',jsonb_build_object('currency',s.data->>'currency','availableMinor',CASE WHEN s.data->>'budgetMinor' IS NULL THEN NULL ELSE (s.data->>'budgetMinor')::bigint-(s.data->>'reserveMinor')::bigint END)) ELSE '{}'::jsonb END
  ||CASE WHEN 'availability_summary'=ANY(sh.scopes) THEN jsonb_build_object('availability',jsonb_build_object('coverage',CASE WHEN s.calendar_review_version=coalesce(cr.version,0) THEN s.data->>'calendarCoverage' ELSE 'unknown' END,'calendarVersion',coalesce(cr.version,0),'protectedPeriods',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',p->>'kind','startDate',p->>'startDate','endDate',p->>'endDate')) FROM jsonb_array_elements(s.data->'protectedPeriods') p),'[]'::jsonb))) ELSE '{}'::jsonb END
  ||CASE WHEN 'travel_preferences'=ANY(sh.scopes) THEN jsonb_build_object('preferences',jsonb_build_object('pace',s.data->>'pace','interests',s.data->'interests','transport',s.data->>'transport','nightTravel',s.data->>'nightTravel','room',s.data->>'room')) ELSE '{}'::jsonb END
 ORDER BY s.owner_id,s.id)
 FROM public.cems_semester_share sh JOIN public.cems_semester s ON s.id=sh.semester_id JOIN public.cems_semester_team t ON t.id=sh.team_id LEFT JOIN public.cems_calendar_revision cr ON cr.owner_id=s.owner_id
 WHERE t.group_id=p_group_id AND sh.active AND (EXISTS(SELECT 1 FROM public.group_member gm WHERE gm.group_id=p_group_id AND gm.user_id=s.owner_id) OR EXISTS(SELECT 1 FROM public.group_info g WHERE g.id=p_group_id AND g.owner_id=s.owner_id))),'[]'::jsonb);
END; $$;
CREATE FUNCTION public.cems_touch_calendar_revision() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE who text;
BEGIN
 IF TG_OP<>'INSERT' THEN
  who:=OLD.user_id; INSERT INTO public.cems_calendar_revision(owner_id) VALUES(who) ON CONFLICT(owner_id) DO UPDATE SET version=cems_calendar_revision.version+1,updated_at=now();
 END IF;
 IF TG_OP='INSERT' OR (TG_OP='UPDATE' AND NEW.user_id IS DISTINCT FROM OLD.user_id) THEN
  who:=NEW.user_id; INSERT INTO public.cems_calendar_revision(owner_id) VALUES(who) ON CONFLICT(owner_id) DO UPDATE SET version=cems_calendar_revision.version+1,updated_at=now();
 END IF;
 RETURN NULL;
END; $$;
CREATE TRIGGER cems_schedule_calendar_version AFTER INSERT OR UPDATE OR DELETE ON public.user_schedule FOR EACH ROW EXECUTE FUNCTION public.cems_touch_calendar_revision();
CREATE TRIGGER cems_busy_calendar_version AFTER INSERT OR UPDATE OR DELETE ON public.schedule_busy FOR EACH ROW EXECUTE FUNCTION public.cems_touch_calendar_revision();

ALTER TABLE public.cems_semester ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_wish ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_school_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_calendar_revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_semester_team ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_semester_share ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cems_semester,public.cems_wish,public.cems_school_profile,public.cems_calendar_revision,public.cems_semester_team,public.cems_semester_share FROM anon,authenticated;
GRANT SELECT ON public.cems_semester,public.cems_wish,public.cems_school_profile,public.cems_calendar_revision TO authenticated;
GRANT ALL ON public.cems_semester,public.cems_wish,public.cems_school_profile,public.cems_calendar_revision,public.cems_semester_team,public.cems_semester_share TO service_role;
CREATE POLICY cems_semester_owner_read ON public.cems_semester FOR SELECT TO authenticated USING(public.cems_semester_logged_in() AND owner_id=auth.uid());
CREATE POLICY cems_wish_owner_read ON public.cems_wish FOR SELECT TO authenticated USING(public.cems_semester_logged_in() AND owner_id=auth.uid());
CREATE POLICY cems_school_public_read ON public.cems_school_profile FOR SELECT TO authenticated USING(public.cems_semester_logged_in() AND published);
CREATE POLICY cems_calendar_owner_read ON public.cems_calendar_revision FOR SELECT TO authenticated USING(public.cems_semester_logged_in() AND owner_id=auth.uid());
-- Team/share base tables deliberately have no browser SELECT grant: only bounded projections are exposed.
REVOKE ALL ON FUNCTION public.cems_semester_logged_in(),public.cems_semester_group_access(bigint),public.cems_validate_semester(jsonb,boolean),public.cems_semester_context(uuid),public.cems_save_semester(uuid,integer,jsonb,boolean,bigint),public.cems_semester_calendar_version(),public.cems_semester_groups(),public.cems_set_semester_share(uuid,integer,bigint,text[]),public.cems_shared_semesters(bigint),public.cems_touch_calendar_revision() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cems_semester_logged_in(),public.cems_semester_group_access(bigint),public.cems_semester_context(uuid),public.cems_save_semester(uuid,integer,jsonb,boolean,bigint),public.cems_semester_calendar_version(),public.cems_semester_groups(),public.cems_set_semester_share(uuid,integer,bigint,text[]),public.cems_shared_semesters(bigint) TO authenticated,service_role;
COMMIT;

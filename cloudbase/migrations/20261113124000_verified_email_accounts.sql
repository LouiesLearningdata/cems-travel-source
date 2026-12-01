-- Restore verified personal email accounts without mislabeling them as Google identities.
BEGIN;
CREATE FUNCTION public.cems_verified_account() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT coalesce(auth.uid(),'')<>'' AND NOT EXISTS(SELECT 1 FROM public.cems_test_access WHERE uid=auth.uid()) AND EXISTS(SELECT 1 FROM auth.users u WHERE u.sub=auth.uid() AND u.status=1 AND (public.cems_google_user() OR (u.email_verified IS TRUE AND length(trim(coalesce(u.email,'')))>0 AND coalesce(u.created_from,'')<>'anonymous')));
$$;
REVOKE ALL ON FUNCTION public.cems_verified_account() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cems_verified_account() TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.cems_app_user() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT CASE WHEN EXISTS(SELECT 1 FROM public.cems_test_access WHERE uid=auth.uid()) THEN EXISTS(SELECT 1 FROM public.cems_test_access WHERE uid=auth.uid() AND expires_at>now()) ELSE public.cems_verified_account() END;
$$;
CREATE OR REPLACE FUNCTION public.cems_identity() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT jsonb_build_object('uid',auth.uid(),'google',public.cems_google_user(),'verified',public.cems_verified_account(),'emailVerified',EXISTS(SELECT 1 FROM auth.users u WHERE u.sub=auth.uid() AND u.email_verified IS TRUE),'reviewer',public.cems_is_reviewer() AND NOT EXISTS(SELECT 1 FROM public.cems_test_access WHERE uid=auth.uid()),'test',EXISTS(SELECT 1 FROM public.cems_test_access WHERE uid=auth.uid()),'testExpiresAt',(SELECT expires_at FROM public.cems_test_access WHERE uid=auth.uid()));
$$;

-- Preserve the live function body; only change the account admission helper.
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
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'version',x.version,'title',x.data->>'title','author',x.data->>'author','month',x.data->>'month','days',x.data->'days','countries',x.data->'countries','reflection',left(x.data->>'reflection',3000),'tips',left(x.data->>'tips',1500),'points',(SELECT jsonb_agg(p-'photos') FROM jsonb_array_elements(x.data->'points') p),'costs',x.data->'costs','publishedAt',x.published_at,'path','/#/route-map/'||x.id::text)),'[]') INTO result
 FROM(SELECT r.* FROM public.cems_route_release r WHERE public.cems_route_visible(r.id) AND r.data->'allowAgent'='true'::jsonb AND (p_country='' OR r.data->'countries'?p_country) AND (p_query='' OR position(lower(p_query) in lower((r.data->>'title')||' '||(r.data->>'reflection')||' '||(r.data->>'tips')||' '||(r.data->'points')::text))>0) ORDER BY r.published_at DESC LIMIT 5) x;
 RETURN result;
END; $function$
;

-- Preserve the live function body; only change the account admission helper.
CREATE OR REPLACE FUNCTION public.cems_route_photo_access(p_path text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
 SELECT public.cems_verified_account() AND (EXISTS(SELECT 1 FROM public.cems_route_photo p WHERE p.path=p_path AND public.cems_route_visible(p.story_id)) OR (public.cems_is_reviewer() AND EXISTS(SELECT 1 FROM public.cems_route_story s CROSS JOIN LATERAL jsonb_array_elements(s.data->'points') p CROSS JOIN LATERAL jsonb_array_elements(p->'photos') ph WHERE s.status='pending' AND ph->>'path'=p_path)));
$function$
;

-- Preserve the live function body; only change the account admission helper.
CREATE OR REPLACE FUNCTION public.cems_route_visible(p_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
 SELECT public.cems_verified_account() AND EXISTS(SELECT 1 FROM public.cems_route_release r WHERE r.id=p_id AND (r.author_id=auth.uid() OR r.audience='community'
 OR (r.audience='group' AND (public.is_group_member(r.group_id) OR public.is_group_owner(r.group_id))
 AND EXISTS(SELECT 1 FROM public.group_info g WHERE g.id=r.group_id AND (g.owner_id=r.author_id OR EXISTS(SELECT 1 FROM public.group_member m WHERE m.group_id=g.id AND m.user_id=r.author_id))))));
$function$
;

-- Preserve the live function body; only change the account admission helper.
CREATE OR REPLACE FUNCTION public.cems_semester_logged_in()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
 SELECT public.cems_verified_account() AND public.cems_app_user();
$function$
;

-- Preserve the live function body; only change the account admission helper.
CREATE OR REPLACE FUNCTION public.cems_story_organizer(p_trip uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
 SELECT public.cems_verified_account() AND EXISTS(SELECT 1 FROM public.cems_trip t WHERE t.id=p_trip AND (t.owner_id=auth.uid() OR (t.group_id IS NOT NULL AND public.is_group_owner(t.group_id))));
$function$
;

-- Preserve the live function body; only change the account admission helper.
CREATE OR REPLACE FUNCTION public.cems_story_participant(p_trip uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
 SELECT public.cems_verified_account() AND EXISTS(SELECT 1 FROM public.cems_trip t WHERE t.id=p_trip AND
 (t.owner_id=auth.uid() OR EXISTS(SELECT 1 FROM public.cems_trip_member m WHERE m.trip_id=t.id AND m.uid=auth.uid())
 OR EXISTS(SELECT 1 FROM public.cems_coordination_person p WHERE p.trip_id=t.id AND p.uid=auth.uid() AND p.participation='confirmed')
 OR (t.group_id IS NOT NULL AND public.is_group_owner(t.group_id))));
$function$
;

-- Preserve the live function body; only change the account admission helper.
CREATE OR REPLACE FUNCTION public.cems_withdraw_route_story(p_id uuid, p_version integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE s public.cems_route_story;
BEGIN
 IF p_id IS NULL OR p_version IS NULL OR p_version<1 THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 IF NOT public.cems_verified_account() THEN RAISE EXCEPTION 'STORY_ACCESS_DENIED'; END IF;
 SELECT * INTO s FROM public.cems_route_story WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR s.author_id<>auth.uid() THEN RAISE EXCEPTION 'STORY_ACCESS_DENIED'; END IF;
 IF s.version<>p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 DELETE FROM public.cems_route_release WHERE id=p_id;
 UPDATE public.cems_route_story SET status='withdrawn',version=version+1,pending_snapshot=NULL,updated_at=now() WHERE id=p_id RETURNING * INTO s;
 RETURN to_jsonb(s)-'pending_snapshot';
END; $function$
;

ALTER POLICY "cems_story_read" ON "public"."cems_route_story" USING ((public.cems_verified_account() AND ((author_id = auth.uid()) OR ((status = 'pending'::text) AND cems_is_reviewer()))));

ALTER POLICY "cems_route_photo_read" ON "storage"."objects" USING (((bucket_id = 'cems-private'::text) AND public.cems_verified_account() AND cems_route_photo_access(name)));

COMMIT;

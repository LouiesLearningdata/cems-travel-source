-- Use the actual CloudBase auth.users and existing public profile schema.
BEGIN;
CREATE OR REPLACE FUNCTION public.cems_route_snapshot(p_story uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE s public.cems_route_story;t public.cems_trip;author_name text;countries jsonb;
BEGIN
 SELECT * INTO s FROM public.cems_route_story WHERE id=p_story;
 SELECT * INTO t FROM public.cems_trip WHERE id=s.trip_id;
 SELECT coalesce(nullif(p.nickname,''),nullif(u.name,''),'旅行者') INTO author_name FROM auth.users u LEFT JOIN public.profiles p ON p.uid=u.sub WHERE u.sub=s.author_id;
 SELECT jsonb_agg(code ORDER BY code) INTO countries FROM(SELECT DISTINCT p->>'countryCode' code FROM jsonb_array_elements(s.data->'points') p) x;
 RETURN jsonb_build_object('title',s.data->>'title','reflection',s.data->>'reflection','tips',s.data->>'tips','points',s.data->'points','countries',countries,'days',(t.data->>'endDate')::date-(t.data->>'startDate')::date+1,'month',left(t.data->>'startDate',7),'timeZone',t.data->>'timeZone','author',left(coalesce(author_name,'旅行者'),100),'perspective',CASE WHEN public.cems_story_organizer(s.trip_id) THEN 'organizer' ELSE 'participant' END,'costs',public.cems_route_costs(s.trip_id,s.data->>'costMode',s.data->'ticketIds'),'allowAgent',(s.data->>'allowAgent')::boolean);
END; $$;
COMMIT;

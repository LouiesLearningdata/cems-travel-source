-- Let a trip's creator permanently delete it from "My trips".
-- Members, invites, expenses, journals, weather, coordination and companion history cascade.
-- Route shares and route stories reference the trip without a cascade, so they are removed here first.
BEGIN;
CREATE OR REPLACE FUNCTION public.cems_delete_trip(p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE owner text;
BEGIN
 IF NOT public.cems_app_user() THEN RAISE EXCEPTION 'Google login required' USING ERRCODE='42501'; END IF;
 SELECT owner_id INTO owner FROM public.cems_trip WHERE id=p_id FOR UPDATE;
 IF owner IS NULL THEN RAISE EXCEPTION '旅行不存在或已删除' USING ERRCODE='P0002'; END IF;
 IF owner<>auth.uid() THEN RAISE EXCEPTION '只有旅行创建者可以删除这次旅行' USING ERRCODE='42501'; END IF;
 DELETE FROM public.cems_route_story WHERE trip_id=p_id;
 DELETE FROM public.cems_route_share WHERE trip_id=p_id;
 DELETE FROM public.cems_trip WHERE id=p_id;
 RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.cems_delete_trip(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cems_delete_trip(uuid) TO authenticated,service_role;
COMMIT;

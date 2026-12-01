-- Permit proposal initiators and group owners to edit descriptive information only.
-- Existing table RLS for status, invitations, dates and deletion stays unchanged.
BEGIN;

CREATE FUNCTION public.cems_can_edit_proposal_info(p_proposal_id bigint)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=public,auth AS $$
 SELECT coalesce(auth.uid(),'')<>''
   AND coalesce(auth.role(),'') IN ('authenticated','service_role')
   AND public.cems_app_user()
   AND EXISTS (
     SELECT 1 FROM public.travel_proposal p
     WHERE p.id=p_proposal_id AND (
       p.proposer_id=auth.uid()
       OR EXISTS (SELECT 1 FROM public.group_info g WHERE g.id=p.group_id AND g.owner_id=auth.uid())
     )
   );
$$;
REVOKE ALL ON FUNCTION public.cems_can_edit_proposal_info(bigint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cems_can_edit_proposal_info(bigint) TO authenticated,service_role;

CREATE FUNCTION public.cems_update_proposal_info(p_proposal_id bigint,p_expected jsonb,p_info jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public,auth AS $$
DECLARE
 v public.travel_proposal%ROWTYPE;
 v_owner text;
 v_name text;
 v_note text;
 v_cost numeric;
BEGIN
 IF NOT public.cems_can_edit_proposal_info(p_proposal_id) THEN
   RAISE EXCEPTION 'proposal_info_forbidden' USING ERRCODE='42501';
 END IF;
 IF jsonb_typeof(p_info) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_expected) IS DISTINCT FROM 'object'
    OR p_info - ARRAY['destination','note','estimated_cost']::text[] <> '{}'::jsonb
    OR p_expected - ARRAY['destination','note','estimated_cost']::text[] <> '{}'::jsonb
    OR NOT (p_info ?& ARRAY['destination','note','estimated_cost'])
    OR NOT (p_expected ?& ARRAY['destination','note','estimated_cost']) THEN
   RAISE EXCEPTION 'proposal_info_invalid' USING ERRCODE='22023';
 END IF;
 IF jsonb_typeof(p_info->'destination') IS DISTINCT FROM 'string'
    OR jsonb_typeof(p_info->'note') IS DISTINCT FROM 'string'
    OR jsonb_typeof(p_info->'estimated_cost') IS DISTINCT FROM 'number' THEN
   RAISE EXCEPTION 'proposal_info_invalid' USING ERRCODE='22023';
 END IF;
 v_name:=btrim(p_info->>'destination');
 v_note:=btrim(p_info->>'note');
 v_cost:=(p_info->>'estimated_cost')::numeric;
 IF length(v_name) NOT BETWEEN 1 AND 100 OR length(v_note)>300
    OR v_cost<0 OR v_cost>99999999.99 OR v_cost<>trunc(v_cost,2) THEN
   RAISE EXCEPTION 'proposal_info_invalid' USING ERRCODE='22023';
 END IF;

 SELECT * INTO v FROM public.travel_proposal WHERE id=p_proposal_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'proposal_info_forbidden' USING ERRCODE='42501'; END IF;
 IF v.group_id IS NOT NULL THEN
   SELECT owner_id INTO v_owner FROM public.group_info WHERE id=v.group_id FOR SHARE;
 END IF;
 -- Recheck after locking, so a concurrent ownership change cannot retain edit access.
 IF v.proposer_id IS DISTINCT FROM auth.uid() AND v_owner IS DISTINCT FROM auth.uid() THEN
   RAISE EXCEPTION 'proposal_info_forbidden' USING ERRCODE='42501';
 END IF;
 IF jsonb_build_object('destination',v.destination,'note',v.note,'estimated_cost',v.estimated_cost)
    IS DISTINCT FROM p_expected THEN
   RAISE EXCEPTION 'proposal_info_changed' USING ERRCODE='40001';
 END IF;
 UPDATE public.travel_proposal SET destination=v_name,note=v_note,estimated_cost=v_cost
 WHERE id=p_proposal_id RETURNING * INTO v;
 -- Rename derived calendar labels without recreating events or changing dates/participants.
 UPDATE public.user_schedule SET activity_name='✈️ ' || v_name
 WHERE source_type='trip' AND source_id=p_proposal_id AND activity_name IS DISTINCT FROM '✈️ ' || v_name;
 RETURN to_jsonb(v);
END;
$$;
REVOKE ALL ON FUNCTION public.cems_update_proposal_info(bigint,jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cems_update_proposal_info(bigint,jsonb,jsonb) TO authenticated,service_role;

COMMIT;

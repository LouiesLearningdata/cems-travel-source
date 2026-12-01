-- Run through ExecutePGSql as a trusted administrator. Synthetic identities and
-- fixtures live only inside the exception subtransaction and always roll back.
DO $$
DECLARE
 suffix text:=replace(gen_random_uuid()::text,'-','');
 creator text; captain text; member text; outsider text;
 gid bigint; pid bigint; original jsonb; expected jsonb; saved jsonb;
 before_date date; fixture_itinerary bigint;
BEGIN
 creator:='cems-edit-test-creator-'||suffix;
 captain:='cems-edit-test-captain-'||suffix;
 member:='cems-edit-test-member-'||suffix;
 outsider:='cems-edit-test-outsider-'||suffix;
 BEGIN
   INSERT INTO public.cems_test_access(uid,expires_at)
   SELECT u,now()+interval '1 hour' FROM unnest(ARRAY[creator,captain,member,outsider]) u;
   INSERT INTO public.group_info(group_name,invite_code,owner_id)
   VALUES ('CEMS edit rollback fixture',upper(left(suffix,6)),captain) RETURNING id INTO gid;
   INSERT INTO public.group_member(group_id,user_id) VALUES(gid,creator),(gid,captain),(gid,member);
   INSERT INTO public.travel_proposal(group_id,proposer_id,destination,start_date,end_date,estimated_cost,note)
   VALUES(gid,creator,'Original fixture','2026-10-08','2026-10-12',200,'Original notes') RETURNING id INTO pid;
   INSERT INTO public.travel_itinerary(proposal_id,itinerary_date,category,content,sort_order)
   VALUES(pid,'2026-10-08','attraction','Keep this existing stop',0) RETURNING id INTO fixture_itinerary;
   PERFORM public.rebuild_trip_busy(pid);
   PERFORM set_config('request.jwt.claim.role','authenticated',true);
   PERFORM set_config('request.jwt.claim.sub',creator,true);
   IF NOT public.cems_can_edit_proposal_info(pid) THEN RAISE EXCEPTION 'initiator edit denied'; END IF;
   SELECT jsonb_build_object('destination',destination,'note',note,'estimated_cost',estimated_cost),start_date
   INTO original,before_date FROM public.travel_proposal WHERE id=pid;
   saved:=public.cems_update_proposal_info(pid,original,'{"destination":"Initiator edit","estimated_cost":300.50,"note":"Updated notes"}'::jsonb);
   IF saved->>'destination'<>'Initiator edit' OR saved->>'start_date'<>before_date::text THEN RAISE EXCEPTION 'initiator save mismatch'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.user_schedule WHERE source_id=pid AND source_type='trip' AND activity_name='✈️ Initiator edit') THEN RAISE EXCEPTION 'calendar label not renamed'; END IF;
   PERFORM set_config('request.jwt.claim.sub',captain,true);
   IF NOT public.cems_can_edit_proposal_info(pid) THEN RAISE EXCEPTION 'group owner edit denied'; END IF;
   expected:=jsonb_build_object('destination',saved->'destination','note',saved->'note','estimated_cost',saved->'estimated_cost');
   saved:=public.cems_update_proposal_info(pid,expected,'{"destination":"Captain edit","estimated_cost":450,"note":"Group owner notes"}'::jsonb);
   IF saved->>'proposer_id'<>creator OR saved->>'destination'<>'Captain edit' THEN RAISE EXCEPTION 'captain changed ownership or save failed'; END IF;
   expected:=jsonb_build_object('destination',saved->'destination','note',saved->'note','estimated_cost',saved->'estimated_cost');
   PERFORM set_config('request.jwt.claim.sub',member,true);
   IF public.cems_can_edit_proposal_info(pid) THEN RAISE EXCEPTION 'ordinary member edit allowed'; END IF;
   BEGIN
     PERFORM public.cems_update_proposal_info(pid,expected,expected);
     RAISE EXCEPTION 'ordinary member mutation allowed';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   PERFORM set_config('request.jwt.claim.sub',outsider,true);
   IF public.cems_can_edit_proposal_info(pid) THEN RAISE EXCEPTION 'outsider edit allowed'; END IF;
   BEGIN
     PERFORM public.cems_update_proposal_info(pid,expected,expected);
     RAISE EXCEPTION 'outsider mutation allowed';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   PERFORM set_config('request.jwt.claim.sub',creator,true);
   BEGIN
     PERFORM public.cems_update_proposal_info(pid,original,expected);
     RAISE EXCEPTION 'stale snapshot overwrote information';
   EXCEPTION WHEN serialization_failure THEN NULL; END;
   BEGIN
     PERFORM public.cems_update_proposal_info(pid,expected,expected||jsonb_build_object('group_id',999));
     RAISE EXCEPTION 'extra field changed group';
   EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
   BEGIN
     PERFORM public.cems_update_proposal_info(pid,expected,expected||'{"estimated_cost":-1}'::jsonb);
     RAISE EXCEPTION 'negative cost accepted';
   EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
   IF NOT EXISTS(SELECT 1 FROM public.travel_itinerary WHERE id=fixture_itinerary AND content='Keep this existing stop') THEN RAISE EXCEPTION 'existing itinerary was modified'; END IF;
   IF has_function_privilege('anon','public.cems_update_proposal_info(bigint,jsonb,jsonb)','execute') THEN RAISE EXCEPTION 'anonymous execution granted'; END IF;
   -- Force success-path rollback of every fixture and every edit above.
   RAISE EXCEPTION 'successful_test_rollback' USING ERRCODE='PZ001';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;
 END;
END;
$$;

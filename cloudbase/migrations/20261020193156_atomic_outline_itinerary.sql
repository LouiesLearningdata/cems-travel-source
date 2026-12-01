-- Apply a legacy outline in one database transaction. A failed insert rolls
-- back the preceding delete; manual entries and other proposals are untouched.
-- Apply this migration before deploying clients that call the new RPC.
BEGIN;

CREATE OR REPLACE FUNCTION public.apply_outline_to_itinerary(p_proposal_id bigint, p_rows jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_inserted integer;
BEGIN
  -- Keep the caller's session and table RLS in force, including personal trips.
  IF auth.uid() IS NULL OR NOT public.is_proposal_member(p_proposal_id) THEN
    RAISE EXCEPTION 'Current proposal membership required' USING ERRCODE = '42501';
  END IF;
  IF p_proposal_id IS NULL OR p_proposal_id <= 0 THEN
    RAISE EXCEPTION 'Invalid proposal identifier' USING ERRCODE = '22023';
  END IF;
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'Outline rows must be an array' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_rows) AS items(item)
     WHERE jsonb_typeof(item) <> 'object'
        OR jsonb_typeof(item->'itinerary_date') IS DISTINCT FROM 'string'
        OR jsonb_typeof(item->'content') IS DISTINCT FROM 'string'
        OR length(item->>'content') > 200
        OR jsonb_typeof(item->'sort_order') IS DISTINCT FROM 'number'
        OR jsonb_typeof(item->'detail') IS DISTINCT FROM 'object'
  ) THEN
    RAISE EXCEPTION 'Invalid outline row' USING ERRCODE = '22023';
  END IF;

  -- Serialize replacements for the same proposal, including empty outlines.
  -- The lock is released at transaction end; no session lock can leak.
  PERFORM pg_advisory_xact_lock(p_proposal_id);
  DELETE FROM public.travel_itinerary
   WHERE proposal_id = p_proposal_id AND source = 'agent';

  -- Never take identity, ownership, category, or source from submitted rows.
  -- Dates/smallint values are cast by PostgreSQL and retain table constraints.
  -- An invalid row raises an error and rolls back the entire replacement.
  INSERT INTO public.travel_itinerary
    (proposal_id, itinerary_date, category, content, sort_order, source, detail)
  SELECT p_proposal_id, x.itinerary_date, 'attraction', x.content, x.sort_order, 'agent', x.detail
    FROM jsonb_to_recordset(p_rows) AS x(
      itinerary_date date, content text, sort_order smallint, detail jsonb
    );
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_outline_to_itinerary(bigint, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_outline_to_itinerary(bigint, jsonb) TO authenticated;

COMMIT;

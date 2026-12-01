-- A shared route link identifies a publication even when newer trips exist.
CREATE OR REPLACE FUNCTION public.cems_route_knowledge(p_query text DEFAULT '', p_country text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  term text := lower(trim(p_query));
  story_id uuid;
  result jsonb;
BEGIN
  IF NOT public.cems_verified_account() THEN RAISE EXCEPTION 'STORY_ACCESS_DENIED'; END IF;
  IF length(p_query) > 100 OR (p_country <> '' AND p_country !~ '^[A-Z]{2}$') THEN
    RAISE EXCEPTION 'STORY_INVALID';
  END IF;
  IF term ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
    story_id := term::uuid;
  END IF;

  WITH matches AS (
    SELECT r.* FROM public.cems_route_release r
    WHERE public.cems_route_visible(r.id) AND r.data->'allowAgent' = 'true'::jsonb
      AND (p_country = '' OR r.data->'countries' ? p_country)
      AND CASE
        WHEN story_id IS NOT NULL THEN r.id = story_id
        ELSE term = ''
          OR position(term in lower(concat_ws(' ', r.data->>'title', r.data->>'reflection', r.data->>'tips'))) > 0
          OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(r.data->'points') p
            WHERE position(term in lower((p - 'photos')::text)) > 0
          )
      END
    ORDER BY r.published_at DESC, r.id LIMIT 5
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'version', version, 'rating', data->'rating', 'title', data->>'title',
    'author', data->>'author', 'month', data->>'month', 'days', data->'days',
    'countries', data->'countries', 'reflection', left(data->>'reflection',3000),
    'tips', left(data->>'tips',1500),
    'points', (SELECT jsonb_agg(p - 'photos' ORDER BY ord) FROM jsonb_array_elements(data->'points') WITH ORDINALITY AS stops(p,ord)),
    'costs', data->'costs', 'publishedAt', published_at, 'path', '/#/route-map/' || id
  ) ORDER BY published_at DESC, id), '[]') INTO result FROM matches;
  RETURN result;
END;
$$;

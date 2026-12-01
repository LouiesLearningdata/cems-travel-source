BEGIN;

-- One saved photo per place (catalog id or normalised "name|city"), found once from free, reusable sources.
-- Google Places photos are never stored here (their terms do not allow it); they stay a live fallback.
CREATE TABLE public.cems_place_photo (
  place_key text PRIMARY KEY CHECK (length(place_key) BETWEEN 3 AND 300),
  source text NOT NULL CHECK (source IN ('wikipedia','commons','unsplash','pexels')),
  url text NOT NULL CHECK (length(url) <= 2000 AND url ~ '^https://(upload\.wikimedia\.org|images\.unsplash\.com|images\.pexels\.com)/'),
  page_url text NOT NULL DEFAULT '' CHECK (length(page_url) <= 2000 AND (page_url = '' OR page_url ~ '^https://')),
  credit text NOT NULL CHECK (length(credit) BETWEEN 1 AND 300),
  license text NOT NULL DEFAULT '' CHECK (length(license) <= 120),
  query text NOT NULL DEFAULT '' CHECK (length(query) <= 300),
  saved_by text NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cems_place_photo ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cems_place_photo FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.cems_place_photo TO authenticated;
GRANT ALL ON public.cems_place_photo TO service_role;
CREATE POLICY cems_place_photo_read ON public.cems_place_photo FOR SELECT TO authenticated USING (true);

-- Insert-only save used by the travel service. An existing photo is never overwritten from here;
-- replacing one is an administrator action (service role).
CREATE FUNCTION public.cems_save_place_photo(
  p_key text,p_source text,p_url text,p_page_url text,p_credit text,p_license text,p_query text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE written integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in required' USING ERRCODE='42501';
  END IF;
  INSERT INTO public.cems_place_photo(place_key,source,url,page_url,credit,license,query,saved_by)
  VALUES (p_key,p_source,p_url,coalesce(p_page_url,''),p_credit,coalesce(p_license,''),coalesce(p_query,''),auth.uid())
  ON CONFLICT (place_key) DO NOTHING;
  GET DIAGNOSTICS written=ROW_COUNT;
  RETURN written>0;
END; $$;
REVOKE EXECUTE ON FUNCTION public.cems_save_place_photo(text,text,text,text,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cems_save_place_photo(text,text,text,text,text,text,text) TO authenticated;

COMMIT;

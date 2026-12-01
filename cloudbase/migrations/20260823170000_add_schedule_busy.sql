CREATE TABLE IF NOT EXISTS public.schedule_busy (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  weekday SMALLINT NOT NULL,
  section SMALLINT NOT NULL,
  schedule_id BIGINT NOT NULL,
  UNIQUE(user_id, weekday, section, schedule_id)
);
CREATE INDEX IF NOT EXISTS idx_busy_user ON public.schedule_busy(user_id);

CREATE OR REPLACE FUNCTION public.is_groupmate(other_uid text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_member gm1
    JOIN public.group_member gm2 ON gm1.group_id = gm2.group_id
    WHERE gm1.user_id = auth.uid() AND gm2.user_id = other_uid
  );
$$;

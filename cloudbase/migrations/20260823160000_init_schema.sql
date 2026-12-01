CREATE TABLE IF NOT EXISTS public.profiles (
  uid TEXT PRIMARY KEY,
  nickname VARCHAR(30) NOT NULL DEFAULT '',
  create_time TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_schedule (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  activity_name VARCHAR(50) NOT NULL DEFAULT '',
  remark VARCHAR(200) NOT NULL DEFAULT '',
  week_list JSONB NOT NULL DEFAULT '[]'::jsonb,
  weekday SMALLINT NOT NULL,
  section_list JSONB NOT NULL DEFAULT '[]'::jsonb,
  create_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  update_time TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_schedule_user ON public.user_schedule(user_id);

CREATE TABLE IF NOT EXISTS public.group_info (
  id BIGSERIAL PRIMARY KEY,
  group_name VARCHAR(50) NOT NULL,
  invite_code VARCHAR(6) NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  create_time TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.group_member (
  id BIGSERIAL PRIMARY KEY,
  group_id BIGINT NOT NULL,
  user_id TEXT NOT NULL,
  join_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_member_user ON public.group_member(user_id);
CREATE INDEX IF NOT EXISTS idx_member_group ON public.group_member(group_id);

CREATE OR REPLACE FUNCTION public.is_group_member(gid bigint)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.group_member WHERE group_id = gid AND user_id = auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.is_group_owner(gid bigint)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.group_info WHERE id = gid AND owner_id = auth.uid());
$$;

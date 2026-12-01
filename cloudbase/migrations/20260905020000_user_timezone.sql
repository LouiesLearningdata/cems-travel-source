-- 跨时区支持：用户自选时区 + 日程记录 UTC 偏移快照
-- 约定：start_min/end_min 存的是「用户自己时区下的本地墙上时间」（0=00:00，1440=24:00），
--       同时快照写入时刻的 UTC 偏移，跨时区匹配时统一换算到 UTC 时间轴比较。

-- 1) 本地墙上时间 → UTC 的偏移（分钟）。东八区（Asia/Shanghai）为 +480，西一区为 -60。
CREATE OR REPLACE FUNCTION public.tz_offset_minutes(p_date date, p_minute int, p_tz text)
RETURNS int
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT (EXTRACT(EPOCH FROM (
    ((p_date::timestamp + make_interval(mins => p_minute)) AT TIME ZONE 'UTC')
  - ((p_date::timestamp + make_interval(mins => p_minute)) AT TIME ZONE p_tz)
  )) / 60)::int;
$$;

-- 2) 本地「日期 + 分钟」→ UTC 绝对时刻
CREATE OR REPLACE FUNCTION public.to_utc_ts(p_date date, p_minute int, p_tz text)
RETURNS timestamptz
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT (p_date::timestamp + make_interval(mins => p_minute)) AT TIME ZONE p_tz;
$$;

-- 3) 用户时区（IANA 名称，前端只给下拉选项，避免无效值）
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'Asia/Shanghai';

-- 4) 忙碌格：写入时刻的 UTC 偏移快照（按当天日期计算，规避夏令时切换导致的历史错位）
ALTER TABLE public.schedule_busy ADD COLUMN IF NOT EXISTS tz_offset_minutes smallint;

-- 5) 幂等键：Agent 重复执行同一条指令不会产生重复日程
ALTER TABLE public.user_schedule ADD COLUMN IF NOT EXISTS external_id text;
CREATE UNIQUE INDEX IF NOT EXISTS ux_schedule_user_external
  ON public.user_schedule(user_id, external_id)
  WHERE external_id IS NOT NULL;

-- 6) 回填历史数据的偏移（按各自时区；查不到资料的用户按东八区兜底）
UPDATE public.schedule_busy b
SET tz_offset_minutes = public.tz_offset_minutes(b.schedule_date, 720, p.timezone)
FROM public.profiles p
WHERE p.uid = b.user_id
  AND b.tz_offset_minutes IS NULL;

UPDATE public.schedule_busy SET tz_offset_minutes = 480 WHERE tz_offset_minutes IS NULL;

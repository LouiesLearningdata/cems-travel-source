-- 1) 新列：分钟区间
ALTER TABLE public.user_schedule ADD COLUMN IF NOT EXISTS start_min smallint;
ALTER TABLE public.user_schedule ADD COLUMN IF NOT EXISTS end_min smallint;
ALTER TABLE public.schedule_busy ADD COLUMN IF NOT EXISTS start_min smallint;
ALTER TABLE public.schedule_busy ADD COLUMN IF NOT EXISTS end_min smallint;

-- 新模型下一条日程只写一行忙碌记录，section 退化为兼容占位（唯一索引仍需要它）
ALTER TABLE public.schedule_busy ALTER COLUMN section SET DEFAULT 0;

-- 2) 回填 user_schedule：section_list 是 jsonb 数组，取其中的最小/最大段号展开为区间
UPDATE public.user_schedule s
SET start_min = agg.start_min,
    end_min = agg.end_min
FROM (
  SELECT x.id,
         CASE WHEN bool_or(x.v = 0) THEN 0 ELSE (8 + min(x.v) - 1) * 60 END AS start_min,
         CASE WHEN bool_or(x.v = 0) THEN 1440 ELSE least(1440, (8 + max(x.v)) * 60) END AS end_min
  FROM (
    SELECT us.id, t.v::int AS v
    FROM public.user_schedule us,
         LATERAL jsonb_array_elements_text(us.section_list) AS t(v)
    WHERE jsonb_array_length(us.section_list) > 0
      AND t.v ~ '^[0-9]+$'
  ) x
  GROUP BY x.id
) agg
WHERE s.id = agg.id
  AND (s.start_min IS NULL OR s.end_min IS NULL);

-- 3) 回填 schedule_busy：单段号直接换算
UPDATE public.schedule_busy
SET start_min = CASE WHEN section <= 0 THEN 0 ELSE (8 + section - 1) * 60 END,
    end_min = CASE WHEN section <= 0 THEN 1440 ELSE least(1440, (8 + section) * 60) END
WHERE start_min IS NULL OR end_min IS NULL;

-- 4) 兜底：空 section_list 等历史脏数据按「全天」处理，避免 NULL 让匹配逻辑失效
UPDATE public.user_schedule SET start_min = 0, end_min = 1440
WHERE start_min IS NULL OR end_min IS NULL;
UPDATE public.schedule_busy SET start_min = 0, end_min = 1440
WHERE start_min IS NULL OR end_min IS NULL;

-- 5) 区间合法性：0 <= start < end <= 1440
ALTER TABLE public.user_schedule DROP CONSTRAINT IF EXISTS user_schedule_time_chk;
ALTER TABLE public.user_schedule ADD CONSTRAINT user_schedule_time_chk
  CHECK (start_min >= 0 AND end_min <= 1440 AND end_min > start_min);

ALTER TABLE public.schedule_busy DROP CONSTRAINT IF EXISTS schedule_busy_time_chk;
ALTER TABLE public.schedule_busy ADD CONSTRAINT schedule_busy_time_chk
  CHECK (start_min >= 0 AND end_min <= 1440 AND end_min > start_min);

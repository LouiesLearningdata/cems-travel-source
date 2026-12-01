ALTER TABLE public.user_schedule ADD COLUMN IF NOT EXISTS schedule_date DATE NOT NULL DEFAULT CURRENT_DATE;
ALTER TABLE public.schedule_busy ADD COLUMN IF NOT EXISTS schedule_date DATE NOT NULL DEFAULT CURRENT_DATE;
CREATE INDEX IF NOT EXISTS idx_schedule_date ON public.user_schedule(schedule_date);
CREATE INDEX IF NOT EXISTS idx_busy_date ON public.schedule_busy(schedule_date);

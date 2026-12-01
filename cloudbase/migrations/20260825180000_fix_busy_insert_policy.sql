DROP POLICY IF EXISTS busy_insert ON public.schedule_busy;

CREATE POLICY busy_insert ON public.schedule_busy
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.user_schedule us
      WHERE us.id = schedule_id AND us.user_id = auth.uid()
    )
  );

CREATE POLICY busy_update ON public.schedule_busy
  FOR UPDATE
  TO anon, authenticated
  USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.user_schedule us
      WHERE us.id = schedule_id AND us.user_id = auth.uid()
    )
  );

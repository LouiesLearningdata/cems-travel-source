DROP POLICY IF EXISTS profiles_own ON public.profiles;

CREATE POLICY profiles_select ON public.profiles
  FOR SELECT
  TO anon, authenticated
  USING (uid = auth.uid() OR is_groupmate(uid));

CREATE POLICY profiles_insert ON public.profiles
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (uid = auth.uid());

CREATE POLICY profiles_update ON public.profiles
  FOR UPDATE
  TO anon, authenticated
  USING (uid = auth.uid())
  WITH CHECK (uid = auth.uid());

CREATE POLICY profiles_delete ON public.profiles
  FOR DELETE
  TO anon, authenticated
  USING (uid = auth.uid());

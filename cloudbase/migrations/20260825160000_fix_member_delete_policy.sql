DROP POLICY IF EXISTS member_delete ON public.group_member;

CREATE POLICY member_delete ON public.group_member
  FOR DELETE
  TO anon, authenticated
  USING (user_id = auth.uid() OR is_group_owner(group_id));

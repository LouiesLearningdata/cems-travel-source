-- 旅行每日行程：每个提案的每一天可以有多个条目（景点/美食/住宿/交通/备注）

CREATE TABLE IF NOT EXISTS public.travel_itinerary (
  id BIGSERIAL PRIMARY KEY,
  proposal_id BIGINT NOT NULL,
  itinerary_date DATE NOT NULL,
  category VARCHAR(20) NOT NULL,
  content VARCHAR(200) NOT NULL,
  sort_order SMALLINT NOT NULL DEFAULT 0,
  create_time TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_itinerary_proposal ON public.travel_itinerary(proposal_id);
CREATE INDEX IF NOT EXISTS idx_itinerary_date ON public.travel_itinerary(proposal_id, itinerary_date);

ALTER TABLE public.travel_itinerary
  DROP CONSTRAINT IF EXISTS travel_itinerary_proposal_fk;
ALTER TABLE public.travel_itinerary
  ADD CONSTRAINT travel_itinerary_proposal_fk
  FOREIGN KEY (proposal_id) REFERENCES public.travel_proposal(id) ON DELETE CASCADE;

ALTER TABLE public.travel_itinerary ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS itinerary_select ON public.travel_itinerary;
CREATE POLICY itinerary_select ON public.travel_itinerary
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

DROP POLICY IF EXISTS itinerary_insert ON public.travel_itinerary;
CREATE POLICY itinerary_insert ON public.travel_itinerary
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

DROP POLICY IF EXISTS itinerary_delete ON public.travel_itinerary;
CREATE POLICY itinerary_delete ON public.travel_itinerary
  FOR DELETE
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

DROP POLICY IF EXISTS itinerary_update ON public.travel_itinerary;
CREATE POLICY itinerary_update ON public.travel_itinerary
  FOR UPDATE
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.travel_proposal tp
      WHERE tp.id = proposal_id
        AND is_group_member(tp.group_id)
    )
  );

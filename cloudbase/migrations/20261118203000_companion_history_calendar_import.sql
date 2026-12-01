BEGIN;

CREATE TABLE public.cems_companion_message (
  position bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  trip_id uuid NOT NULL REFERENCES public.cems_trip(id) ON DELETE CASCADE,
  owner_id text NOT NULL DEFAULT auth.uid(),
  message_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('user','assistant')),
  content text NOT NULL CHECK (length(content) BETWEEN 1 AND 12000),
  tickets jsonb CHECK (tickets IS NULL OR
    (role='assistant' AND jsonb_typeof(tickets)='array' AND octet_length(tickets::text)<=12000)),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trip_id,owner_id,message_id)
);
CREATE INDEX cems_companion_history_order ON public.cems_companion_message(owner_id,trip_id,position DESC);
ALTER TABLE public.cems_companion_message ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cems_companion_message FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.cems_companion_message TO authenticated;
GRANT INSERT (trip_id,owner_id,message_id,role,content,tickets) ON public.cems_companion_message TO authenticated;
GRANT USAGE ON SEQUENCE public.cems_companion_message_position_seq TO authenticated;
CREATE POLICY cems_companion_history_read ON public.cems_companion_message
FOR SELECT TO authenticated USING (owner_id=auth.uid() AND public.cems_trip_access(trip_id,false));
CREATE POLICY cems_companion_history_write ON public.cems_companion_message
FOR INSERT TO authenticated WITH CHECK (owner_id=auth.uid() AND public.cems_trip_access(trip_id,false));

CREATE FUNCTION public.cems_append_companion_message(p_trip_id uuid,p_owner_id text,p_messages jsonb)
RETURNS integer LANGUAGE plpgsql SET search_path=public,auth AS $$
DECLARE written integer;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_owner_id OR NOT public.cems_trip_access(p_trip_id,false) THEN
    RAISE EXCEPTION 'Conversation access denied' USING ERRCODE='42501';
  END IF;
  IF p_messages IS NULL OR jsonb_typeof(p_messages)<>'array' OR jsonb_array_length(p_messages)>100 THEN
    RAISE EXCEPTION 'Invalid conversation entries' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('companion:'||p_owner_id||':'||p_trip_id,0));
  INSERT INTO public.cems_companion_message(trip_id,owner_id,message_id,role,content,tickets)
  SELECT p_trip_id,p_owner_id,(entry->>'id')::uuid,entry->>'role',entry->>'content',nullif(entry->'tickets','null'::jsonb)
  FROM jsonb_array_elements(p_messages) WITH ORDINALITY AS entries(entry,ordinal)
  ORDER BY ordinal
  ON CONFLICT(trip_id,owner_id,message_id) DO NOTHING;
  GET DIAGNOSTICS written=ROW_COUNT;
  RETURN written;
END; $$;
REVOKE EXECUTE ON FUNCTION public.cems_append_companion_message(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cems_append_companion_message(uuid,text,jsonb) TO authenticated;

CREATE FUNCTION public.cems_import_calendar(
  p_owner_id text,p_events jsonb,p_deduplicate boolean DEFAULT true,p_timezone text DEFAULT NULL
) RETURNS integer LANGUAGE plpgsql SET search_path=public,auth AS $$
DECLARE event record; saved_id bigint; personal_zone text; written integer:=0; event_weekday integer;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_owner_id THEN
    RAISE EXCEPTION 'Calendar access denied' USING ERRCODE='42501';
  END IF;
  IF p_events IS NULL OR jsonb_typeof(p_events)<>'array' OR jsonb_array_length(p_events)>1000 THEN
    RAISE EXCEPTION 'Invalid calendar events' USING ERRCODE='22023';
  END IF;
  SELECT timezone INTO personal_zone FROM public.profiles WHERE uid=p_owner_id;
  personal_zone:=coalesce(nullif(p_timezone,''),personal_zone,'Europe/Zurich');
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name=personal_zone) THEN
    RAISE EXCEPTION 'Invalid calendar timezone' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('calendar:'||p_owner_id,0));
  FOR event IN
    SELECT calendar_date, start_min, end_min, left(trim(activity_name),255) AS title, left(coalesce(remark,''),200) AS note
    FROM jsonb_to_recordset(p_events)
      AS e(activity_name text,remark text,calendar_date date,start_min integer,end_min integer)
  LOOP
    IF event.calendar_date IS NULL OR NOT isfinite(event.calendar_date) OR event.title IS NULL OR event.title=''
      OR event.start_min IS NULL OR event.end_min IS NULL
      OR event.start_min<0 OR event.end_min>1440 OR event.start_min>=event.end_min THEN
      RAISE EXCEPTION 'Invalid calendar event' USING ERRCODE='22023';
    END IF;
    event_weekday:=extract(dow FROM event.calendar_date);
    saved_id:=NULL;
    IF p_deduplicate THEN
      SELECT id INTO saved_id FROM public.user_schedule
      WHERE user_id=p_owner_id AND schedule_date=event.calendar_date AND start_min=event.start_min
        AND end_min=event.end_min AND activity_name=event.title AND coalesce(source_type,'manual')<>'trip'
      ORDER BY id LIMIT 1;
    END IF;
    IF saved_id IS NULL THEN
      INSERT INTO public.user_schedule(user_id,activity_name,remark,week_list,weekday,section_list,schedule_date,start_min,end_min)
      VALUES(p_owner_id,event.title,event.note,'[1]'::jsonb,event_weekday,'[]'::jsonb,event.calendar_date,event.start_min,event.end_min)
      RETURNING id INTO saved_id;
      written:=written+1;
    END IF;
    INSERT INTO public.schedule_busy(user_id,weekday,section,schedule_id,schedule_date,start_min,end_min,tz_offset_minutes)
    VALUES(p_owner_id,event_weekday,0,saved_id,event.calendar_date,event.start_min,event.end_min,
      public.tz_offset_minutes(event.calendar_date,event.start_min,personal_zone))
    ON CONFLICT(user_id,weekday,section,schedule_id) DO NOTHING;
  END LOOP;
  RETURN written;
END; $$;
REVOKE EXECUTE ON FUNCTION public.cems_import_calendar(text,jsonb,boolean,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cems_import_calendar(text,jsonb,boolean,text) TO authenticated;

COMMIT;

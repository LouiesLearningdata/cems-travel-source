BEGIN;
CREATE TABLE public.cems_pass_wallet (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id text NOT NULL DEFAULT auth.uid(),
  product text NOT NULL CHECK(product IN ('global','swiss','swiss-flex','half','halbtax','zurich','paris')),
  starts timestamp, ends timestamp, activate_by date,
  days_left smallint CHECK(days_left BETWEEN 0 AND 90),
  version integer NOT NULL DEFAULT 1,
  CHECK((starts IS NULL) = (ends IS NULL) AND (starts IS NULL OR starts <= ends)),
  CHECK(product NOT IN ('swiss-flex') OR days_left IS NOT NULL),
  CHECK(product IN ('global','swiss-flex') OR days_left IS NULL)
);
CREATE INDEX cems_pass_wallet_owner ON public.cems_pass_wallet(owner_id);
ALTER TABLE public.cems_pass_wallet ENABLE ROW LEVEL SECURITY;
CREATE POLICY pass_owner ON public.cems_pass_wallet TO authenticated
 USING(owner_id=auth.uid() AND public.cems_app_user()) WITH CHECK(owner_id=auth.uid() AND public.cems_app_user());
GRANT SELECT ON public.cems_pass_wallet TO authenticated;
CREATE FUNCTION public.cems_edit_pass(p_id uuid,p_version integer,p_product text,p_starts timestamp,p_ends timestamp,p_activate_by date,p_days_left smallint,p_remove boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
BEGIN
 IF NOT public.cems_app_user() OR nullif(auth.uid(),'') IS NULL THEN RAISE EXCEPTION 'Login required'; END IF;
 IF p_remove THEN
   DELETE FROM cems_pass_wallet WHERE id=p_id AND owner_id=auth.uid() AND version=p_version;
 ELSIF p_version=0 THEN
   INSERT INTO cems_pass_wallet(id,owner_id,product,starts,ends,activate_by,days_left)
   VALUES(p_id,auth.uid(),p_product,p_starts,p_ends,p_activate_by,p_days_left);
 ELSE
   UPDATE cems_pass_wallet SET product=p_product,starts=p_starts,ends=p_ends,activate_by=p_activate_by,
    days_left=p_days_left,version=version+1 WHERE id=p_id AND owner_id=auth.uid() AND version=p_version;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pass changed. Refresh and retry.'; END IF;
END $$;

-- A baseline belongs to a single comparable fare (product, class, age and duration).
CREATE TABLE public.cems_pass_source (
 product text PRIMARY KEY, price numeric, checked_at timestamptz NOT NULL
);
CREATE TABLE public.cems_pass_offer (
 id text PRIMARY KEY, product text NOT NULL, detail text NOT NULL, url text NOT NULL,
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, activation_months integer,
 checked_at timestamptz NOT NULL
);
CREATE TABLE public.cems_pass_reminder (
 owner_id text NOT NULL, offer_id text NOT NULL REFERENCES public.cems_pass_offer(id), dismissed boolean NOT NULL DEFAULT false,
 PRIMARY KEY(owner_id,offer_id)
);
ALTER TABLE public.cems_pass_source ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_pass_offer ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cems_pass_reminder ENABLE ROW LEVEL SECURITY;

-- Plans the student owns or travels on: the exchange semester, workspace trips (owner or member) and
-- group plans (proposer or group member). A weekday price check cannot re-send a dismissed campaign.
CREATE FUNCTION public.cems_pass_matches(p_product text,p_months integer)
RETURNS TABLE(uid text) LANGUAGE sql STABLE SET search_path=public AS $$
 WITH swiss AS (SELECT 'swiss|switzerland|schweiz|suisse|z[uü]rich|basel|bern|geneva|gen[eè]ve|lausanne|luzern|lucerne|interlaken|zermatt|lugano|st[.]? ?gallen|瑞士|苏黎世|蘇黎世|圣加仑|聖加侖|卢塞恩|琉森|盧塞恩|伯尔尼|日内瓦|洛桑|巴塞尔|因特拉肯|采尔马特|卢加诺|\mCH\M' AS re),
 trips AS (
   SELECT owner_id AS uid,data FROM cems_trip
   UNION SELECT m.uid,t.data FROM cems_trip t JOIN cems_trip_member m ON m.trip_id=t.id
 ),
 proposals AS (
   SELECT proposer_id AS uid,p.* FROM travel_proposal p
   UNION SELECT g.user_id,p.* FROM travel_proposal p JOIN group_member g ON g.group_id=p.group_id
 ),
 plans AS (
   -- A semester without a start date that has not ended yet is already under way.
   SELECT owner_id AS uid,coalesce(nullif(data->>'startDate',''),to_char(current_date,'YYYY-MM-DD')) AS start_day,data->>'endDate' AS end_day,
    concat_ws(' ',data->>'city',data->>'countryCode',
      (SELECT string_agg(concat_ws(' ',w->>'destination',w->'location'->>'countryCode'),' ')
       FROM jsonb_array_elements(coalesce(data->'wishes','[]')) w WHERE w->>'priority'<>'skip')) AS places FROM cems_semester
   UNION ALL
   SELECT uid,data->>'startDate',data->>'endDate',
    concat_ws(' ',data->>'departure',data->>'destination',data->'customDestination'->>'city',data->'customDestination'->>'country')
   FROM trips
   UNION ALL
   SELECT uid,to_char(start_date,'YYYY-MM-DD'),to_char(end_date,'YYYY-MM-DD'),destination FROM proposals
   WHERE coalesce(status,'') NOT IN ('cancelled','canceled','rejected')
 )
 SELECT DISTINCT p.uid FROM plans p,swiss
 WHERE p.uid IS NOT NULL AND coalesce(end_day,'')>=to_char(current_date,'YYYY-MM-DD') AND coalesce(start_day,'')<>''
 AND start_day<=to_char(current_date+make_interval(months=>coalesce(p_months,12)),'YYYY-MM-DD')
 AND NOT EXISTS(SELECT 1 FROM cems_pass_wallet w WHERE w.owner_id=p.uid AND coalesce(w.days_left,1)>0
   AND (w.product=p_product OR w.product IN ('swiss','swiss-flex') AND p_product IN ('swiss','swiss-flex','zurich')
        OR w.product IN ('half','halbtax') AND p_product IN ('half','halbtax'))
   AND (w.starts IS NULL AND coalesce(w.activate_by,'infinity'::date)>=greatest(current_date,nullif(p.start_day,'')::date)
     OR w.starts::date<=nullif(p.end_day,'')::date AND w.ends::date>=greatest(current_date,nullif(p.start_day,'')::date)))
 AND CASE WHEN p_product='paris' THEN places ~* '(Paris|巴黎)'
          WHEN p_product='zurich' THEN places ~* '(Z[uü]rich|苏黎世|蘇黎世)'
          WHEN p_product='global' THEN places ~* ('('||swiss.re||'|paris|london|berlin|vienna|wien|barcelona|madrid|rome|roma|milan|amsterdam|prague|munich|m[uü]nchen|europe|巴黎|伦敦|柏林|维也纳|巴塞罗那|马德里|罗马|米兰|阿姆斯特丹|布拉格|慕尼黑|德国|法国|意大利|西班牙|奥地利|欧洲|歐洲|\m(FR|DE|AT|IT|ES|GB|NL|BE|SE|NO|DK|FI|PL|PT|CZ|HU|GR|HR|RO|SI|SK|IE|LU|BG|EE|LT|LV|RS|BA|ME|MK|TR)\M)')
          ELSE places ~* ('('||swiss.re||')') END
$$;
CREATE FUNCTION public.cems_record_pass_check(p_product text,p_checked timestamptz,p_url text,p_price numeric,
 p_label text,p_currency text,p_promo text,p_starts timestamptz,p_ends timestamptz,p_months integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE old_price numeric; prior_check timestamptz; offer_key text; description text; finish timestamptz;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('pass-source-'||p_product));
 SELECT price,checked_at INTO old_price,prior_check FROM cems_pass_source WHERE product=p_product;
 IF prior_check >= p_checked THEN RETURN; END IF;
 INSERT INTO cems_pass_source VALUES(p_product,p_price,p_checked) ON CONFLICT(product) DO UPDATE SET price=excluded.price,checked_at=excluded.checked_at;
 IF p_promo IS NOT NULL AND p_starts<=p_checked AND p_ends>p_checked THEN
   offer_key:=p_product||':'||p_starts::date||':'||p_promo; description:=p_promo; finish:=p_ends;
 ELSIF p_price>0 AND old_price>0 AND p_price<=old_price*0.9 THEN
   offer_key:=p_product||':'||p_checked::date||':'||p_price;
   description:=p_label||' · '||old_price||' → '||p_price||' '||p_currency; finish:=p_checked+interval '3 days';
 END IF;
 IF p_price IS DISTINCT FROM old_price OR p_product='global' THEN
   UPDATE cems_pass_offer SET ends_at=least(ends_at,p_checked) WHERE product=p_product AND id IS DISTINCT FROM offer_key;
 END IF;
 IF offer_key IS NOT NULL THEN
   INSERT INTO cems_pass_offer VALUES(offer_key,p_product,description,p_url,coalesce(p_starts,p_checked),finish,p_months,p_checked)
   ON CONFLICT(id) DO UPDATE SET checked_at=excluded.checked_at,ends_at=excluded.ends_at;
 ELSE
   UPDATE cems_pass_offer SET checked_at=p_checked WHERE product=p_product AND ends_at>p_checked;
 END IF;
 INSERT INTO cems_pass_reminder(owner_id,offer_id)
 SELECT m.uid,o.id FROM cems_pass_offer o CROSS JOIN LATERAL cems_pass_matches(o.product,o.activation_months) m
 WHERE o.product=p_product AND p_checked BETWEEN o.starts_at AND o.ends_at
 ON CONFLICT DO NOTHING;
END $$;
CREATE FUNCTION public.cems_my_pass_reminders() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.ends_at),'[]'::jsonb) FROM cems_pass_offer o JOIN cems_pass_reminder r ON r.offer_id=o.id
 WHERE public.cems_app_user() AND r.owner_id=auth.uid() AND NOT r.dismissed AND now() BETWEEN o.starts_at AND o.ends_at
 AND o.checked_at>now()-interval '48 hours'
 AND EXISTS(SELECT 1 FROM cems_pass_matches(o.product,o.activation_months) m WHERE m.uid=auth.uid())

$$;
CREATE FUNCTION public.cems_dismiss_pass_offer(p_id text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public,auth AS $$
 UPDATE cems_pass_reminder SET dismissed=true WHERE public.cems_app_user() AND owner_id=auth.uid() AND offer_id=p_id
$$;
REVOKE ALL ON FUNCTION public.cems_pass_matches(text,integer),public.cems_record_pass_check(text,timestamptz,text,numeric,text,text,text,timestamptz,timestamptz,integer),
 public.cems_edit_pass(uuid,integer,text,timestamp,timestamp,date,smallint,boolean),public.cems_my_pass_reminders(),public.cems_dismiss_pass_offer(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cems_record_pass_check(text,timestamptz,text,numeric,text,text,text,timestamptz,timestamptz,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.cems_edit_pass(uuid,integer,text,timestamp,timestamp,date,smallint,boolean),public.cems_my_pass_reminders(),public.cems_dismiss_pass_offer(text) TO authenticated;
COMMIT;

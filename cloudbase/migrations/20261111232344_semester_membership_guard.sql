-- Leaving a group ends the member's prior sharing consent; rejoining requires new consent.
BEGIN;
CREATE FUNCTION public.cems_revoke_departed_semester_shares(p_uid text,p_group_id bigint) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.group_member WHERE group_id=p_group_id AND user_id=p_uid) OR EXISTS(SELECT 1 FROM public.group_info WHERE id=p_group_id AND owner_id=p_uid) THEN RETURN; END IF;
 WITH revoked AS (
  UPDATE public.cems_semester_share sh SET active=false,scopes='{}'::text[],version=sh.version+1,updated_at=now()
  FROM public.cems_semester_team t WHERE sh.team_id=t.id AND t.group_id=p_group_id AND sh.owner_id=p_uid AND sh.active RETURNING sh.semester_id
 ) UPDATE public.cems_semester SET version=version+1,updated_at=now() WHERE id IN(SELECT semester_id FROM revoked);
END; $$;
CREATE FUNCTION public.cems_semester_membership_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN
  PERFORM public.cems_revoke_departed_semester_shares(OLD.user_id,OLD.group_id);
  UPDATE public.cems_semester_team SET version=version+1 WHERE group_id=OLD.group_id;
 END IF;
 IF TG_OP='INSERT' THEN UPDATE public.cems_semester_team SET version=version+1 WHERE group_id=NEW.group_id;
 ELSIF TG_OP='UPDATE' AND (NEW.group_id,NEW.user_id) IS DISTINCT FROM (OLD.group_id,OLD.user_id) THEN UPDATE public.cems_semester_team SET version=version+1 WHERE group_id=NEW.group_id;
 END IF;
 RETURN NULL;
END; $$;
CREATE FUNCTION public.cems_semester_group_owner_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth AS $$
BEGIN
 IF OLD.owner_id IS DISTINCT FROM NEW.owner_id THEN
  PERFORM public.cems_revoke_departed_semester_shares(OLD.owner_id,OLD.id);
  UPDATE public.cems_semester_team SET version=version+1 WHERE group_id=NEW.id;
 END IF;
 RETURN NULL;
END; $$;
CREATE TRIGGER cems_semester_membership_guard AFTER INSERT OR UPDATE OR DELETE ON public.group_member FOR EACH ROW EXECUTE FUNCTION public.cems_semester_membership_changed();
CREATE TRIGGER cems_semester_owner_guard AFTER UPDATE OF owner_id ON public.group_info FOR EACH ROW EXECUTE FUNCTION public.cems_semester_group_owner_changed();
REVOKE ALL ON FUNCTION public.cems_revoke_departed_semester_shares(text,bigint),public.cems_semester_membership_changed(),public.cems_semester_group_owner_changed() FROM PUBLIC;
COMMIT;

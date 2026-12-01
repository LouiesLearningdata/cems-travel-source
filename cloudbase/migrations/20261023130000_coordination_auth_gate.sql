BEGIN;

-- Coordination and CEMS discovery share the application's existing admission gate.
-- A session alone must not extend an expired or revoked test-access window.
CREATE OR REPLACE FUNCTION public.cems_coordination_logged_in()
RETURNS boolean
LANGUAGE sql STABLE
SET search_path=public,auth AS $$
 SELECT coalesce(auth.uid(),'')<>''
   AND coalesce(auth.role(),'') IN ('authenticated','service_role')
   AND public.cems_app_user();
$$;

-- Keep this helper private; callers enter through the existing checked RPCs.
REVOKE ALL ON FUNCTION public.cems_coordination_logged_in() FROM PUBLIC,anon,authenticated;

COMMIT;

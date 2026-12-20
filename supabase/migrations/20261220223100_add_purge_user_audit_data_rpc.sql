-- =============================================================================
-- Migration: Add service_role-only GDPR audit_log purge RPC and supporting indexes
-- =============================================================================
-- Supports BL-H1 (GDPR Article 17 erasure):
-- Deleting tracker_entries/trackers/profiles fires audit_trigger_fn() which
-- captures row_to_json(OLD) into public.audit_log (with changed_by = NULL when
-- executed via service_role). This RPC purges all audit_log rows referencing
-- the deleted user (plus rate_limits and security_events) after user tables
-- are deleted.
-- =============================================================================

DO $$
BEGIN
  IF pg_catalog.to_regclass('public.audit_log') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_audit_log_changed_by
      ON public.audit_log (changed_by)
      WHERE changed_by IS NOT NULL;

    CREATE INDEX IF NOT EXISTS idx_audit_log_old_data_user_id
      ON public.audit_log ((old_data->>'user_id'))
      WHERE old_data->>'user_id' IS NOT NULL;

    CREATE INDEX IF NOT EXISTS idx_audit_log_new_data_user_id
      ON public.audit_log ((new_data->>'user_id'))
      WHERE new_data->>'user_id' IS NOT NULL;
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.purge_user_audit_data(p_user_id UUID)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_deleted_audit_rows BIGINT := 0;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN 0;
  END IF;

  IF pg_catalog.to_regclass('public.audit_log') IS NOT NULL THEN
    EXECUTE $sql$
      DELETE FROM public.audit_log
      WHERE changed_by = $1
         OR record_id = $1::text
         OR old_data->>'user_id' = $1::text
         OR new_data->>'user_id' = $1::text
         OR (
           table_name = 'profiles'
           AND (old_data->>'id' = $1::text OR new_data->>'id' = $1::text)
         )
    $sql$
    USING p_user_id;

    GET DIAGNOSTICS v_deleted_audit_rows = ROW_COUNT;
  END IF;

  IF pg_catalog.to_regclass('public.rate_limits') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.rate_limits WHERE user_id = $1'
    USING p_user_id;
  END IF;

  IF pg_catalog.to_regclass('public.security_events') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.security_events WHERE user_id = $1'
    USING p_user_id;
  END IF;

  RETURN v_deleted_audit_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_user_audit_data(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_user_audit_data(UUID) TO service_role;

-- =============================================================================
-- Migration: Harden public.create_default_tracker(UUID) SECURITY DEFINER RPC
-- =============================================================================
-- Fixes BL-C2:
-- 1. Pin SET search_path = '' and schema-qualify public.trackers to prevent
--    search_path hijacking inside SECURITY DEFINER execution.
-- 2. Revoke EXECUTE from PUBLIC, anon, and authenticated; only service_role
--    (used by the create-default-tracker Edge Function) may invoke this RPC.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.create_default_tracker(p_user_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tracker_id UUID;
BEGIN
  INSERT INTO public.trackers (user_id, name, type, preset_id, icon, color, is_default)
  VALUES (
    p_user_id,
    'Chronic Pain',
    'preset',
    'chronic_pain',
    'activity',
    '#ef4444',
    true
  )
  RETURNING id INTO v_tracker_id;

  RETURN v_tracker_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_default_tracker(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_default_tracker(UUID) TO service_role;

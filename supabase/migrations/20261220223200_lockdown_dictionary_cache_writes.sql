-- =============================================================================
-- Migration: Lock down writes on public.dictionary_cache to service_role only
-- =============================================================================
-- Fixes BL-H5:
-- Previously any authenticated user could INSERT arbitrary rows into the
-- globally shared dictionary_cache table, enabling second-order poisoning of
-- definitions fed into AI tracker configuration prompts for all users.
--
-- Keep dictionary_cache readable (SELECT) for anon/authenticated while
-- restricting INSERT/UPDATE/DELETE exclusively to service_role.
-- =============================================================================

DROP POLICY IF EXISTS "Authenticated users can insert cache" ON public.dictionary_cache;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.dictionary_cache FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.dictionary_cache TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dictionary_cache TO service_role;

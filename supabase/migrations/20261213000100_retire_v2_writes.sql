-- Retire direct v2 writes (Supabase configuration check 2026-12-04, finding D3).
--
-- v2 stays off (PLATFORM-AUTH-DESIGN-2026-12.md §5.3 and §8 M4): no Worker calls the v2
-- write or delete RPC unless JOURNEY_V2_ENABLED is "true", which neither production nor
-- staging sets; the Worker answers 426 before any v2 call. But both RPCs were still
-- granted to authenticated, so a signed-in caller holding the publishable key could call
-- them directly through PostgREST, and the database did not hold the design's 12.5 MiB
-- per-account bound (v1 0.5 + v3 4 + shelf 8; with v2, 16.5 MiB).
--
-- Kept: mythseal_backup_v2_read, so any existing v2 copy stays readable and exportable,
-- and account deletion still cascades every v2 row. The functions themselves stay, owned
-- by the migration owner, so the rollback file can re-grant them.
--
-- Before ever setting JOURNEY_V2_ENABLED "true", run
-- supabase/rollback/20261213000100_retire_v2_writes.down.sql; otherwise every v2 upload
-- is refused with SQLSTATE 42501.

revoke all on function public.mythseal_backup_v2_write(bigint, jsonb) from public, anon, authenticated;
revoke all on function public.mythseal_backup_v2_delete(bigint) from public, anon, authenticated;

notify pgrst, 'reload schema';

-- no-op: the constraint/index renames this migration originally performed
-- are now handled directly in 20260603_phase5e_conval_suggestion with standard names.
-- This file must remain to avoid breaking the _prisma_migrations history
-- on databases that already applied it.
SELECT 1;

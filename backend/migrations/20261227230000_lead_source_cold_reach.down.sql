-- leads_source_channel_check is left widened on purpose. Narrowing it would
-- fail as soon as one lead uses 'cold_reach'. The older code never writes that
-- value, so the wider CHECK is harmless to it, and the up migration drops and
-- re-adds the constraint, so migrating up again works.
SELECT 1;

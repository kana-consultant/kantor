-- The stage CHECKs are left widened on purpose. Narrowing them would fail as
-- soon as one lead or activity uses a new stage, and the up migration drops
-- and re-adds the constraints, so migrating up again works.
SELECT 1;

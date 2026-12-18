-- Leads that arrive through the public website form keep the intake details
-- (form source, hashed client IP, user agent, raw answers) next to the lead.
-- Nullable and additive: existing leads and the lead UI are untouched.
ALTER TABLE leads ADD COLUMN IF NOT EXISTS intake_meta JSONB;

-- When the sales person was last reminded about a lead nobody followed up, so
-- the same lead is not reported every day. Additive: one nullable column.
ALTER TABLE leads
    ADD COLUMN IF NOT EXISTS follow_up_reminded_at TIMESTAMPTZ;

-- 'cold_reach' as a lead source: leads the team contacted first.
-- Widening a CHECK keeps every existing row valid.
ALTER TABLE leads
    DROP CONSTRAINT IF EXISTS leads_source_channel_check;

ALTER TABLE leads
    ADD CONSTRAINT leads_source_channel_check
    CHECK (source_channel IN ('whatsapp', 'email', 'instagram', 'facebook', 'website', 'referral', 'cold_reach', 'other'));

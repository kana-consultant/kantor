-- Ten more lead sources, from LinkedIn to tenders.
-- Widening a CHECK keeps every existing row valid.
ALTER TABLE leads
    DROP CONSTRAINT IF EXISTS leads_source_channel_check;

ALTER TABLE leads
    ADD CONSTRAINT leads_source_channel_check
    CHECK (source_channel IN (
        'whatsapp', 'email', 'instagram', 'facebook', 'website', 'referral', 'cold_reach',
        'linkedin', 'threads', 'tiktok_youtube', 'paid_ads', 'event_webinar', 'community',
        'partner', 'existing_client', 'job_portal', 'tender', 'other'
    ));

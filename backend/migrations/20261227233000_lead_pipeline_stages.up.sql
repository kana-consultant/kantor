-- Two new lead stages: 'follow_up' and 'initial_meeting'. The order of the
-- stages lives in the application, so no lead changes stage here.
-- Widening a CHECK keeps every existing row valid.
ALTER TABLE leads
    DROP CONSTRAINT IF EXISTS leads_pipeline_status_check;

ALTER TABLE leads
    ADD CONSTRAINT leads_pipeline_status_check
    CHECK (pipeline_status IN ('new', 'contacted', 'follow_up', 'initial_meeting', 'proposal', 'qualified', 'negotiation', 'won', 'lost'));

ALTER TABLE lead_activities
    DROP CONSTRAINT IF EXISTS lead_activities_old_status_check,
    DROP CONSTRAINT IF EXISTS lead_activities_new_status_check;

ALTER TABLE lead_activities
    ADD CONSTRAINT lead_activities_old_status_check
    CHECK (old_status IN ('new', 'contacted', 'follow_up', 'initial_meeting', 'proposal', 'qualified', 'negotiation', 'won', 'lost')),
    ADD CONSTRAINT lead_activities_new_status_check
    CHECK (new_status IN ('new', 'contacted', 'follow_up', 'initial_meeting', 'proposal', 'qualified', 'negotiation', 'won', 'lost'));

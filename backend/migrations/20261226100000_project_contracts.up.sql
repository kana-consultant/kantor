-- Project contracts (issue #143): the agreed start date, the SOW behind a
-- project and how many client revisions it includes; every client revision is
-- logged. Kanban tasks get a start date so the project timeline can be drawn.
-- Additive only: new nullable columns and a new table, no existing row changes.
ALTER TABLE projects
    ADD COLUMN IF NOT EXISTS start_date DATE,
    ADD COLUMN IF NOT EXISTS revision_quota INT,
    ADD COLUMN IF NOT EXISTS sow_document_id UUID REFERENCES legal_documents (id) ON DELETE SET NULL;

ALTER TABLE projects DROP CONSTRAINT IF EXISTS chk_projects_revision_quota;
ALTER TABLE projects
    ADD CONSTRAINT chk_projects_revision_quota CHECK (revision_quota IS NULL OR revision_quota BETWEEN 0 AND 100);

CREATE INDEX IF NOT EXISTS idx_projects_sow_document ON projects (sow_document_id)
    WHERE sow_document_id IS NOT NULL;

ALTER TABLE kanban_tasks
    ADD COLUMN IF NOT EXISTS start_date DATE;

CREATE TABLE project_revisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL DEFAULT current_setting('app.current_tenant')::uuid REFERENCES tenants(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    -- 1, 2, 3... within the project.
    revision_no INT NOT NULL CHECK (revision_no > 0),
    title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
    description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 4000),
    requested_by TEXT NOT NULL DEFAULT '' CHECK (length(requested_by) <= 200),
    requested_on DATE NOT NULL,
    -- A rejected revision does not use up the quota.
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_progress', 'done', 'rejected')),
    extra_fee BIGINT NOT NULL DEFAULT 0 CHECK (extra_fee >= 0),
    created_by UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_project_revisions_no UNIQUE (project_id, revision_no)
);

CREATE INDEX idx_project_revisions_tenant_id ON project_revisions (tenant_id);

ALTER TABLE project_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_revisions FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON project_revisions
    USING (tenant_id = current_setting('app.current_tenant', true)::uuid)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::uuid);

DO $$ BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'kantor_app') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON project_revisions TO kantor_app';
    END IF;
END $$;

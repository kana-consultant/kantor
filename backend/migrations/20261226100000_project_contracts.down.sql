DROP TABLE IF EXISTS project_revisions;
ALTER TABLE kanban_tasks DROP COLUMN IF EXISTS start_date;
DROP INDEX IF EXISTS idx_projects_sow_document;
ALTER TABLE projects DROP CONSTRAINT IF EXISTS chk_projects_revision_quota;
ALTER TABLE projects
    DROP COLUMN IF EXISTS sow_document_id,
    DROP COLUMN IF EXISTS revision_quota,
    DROP COLUMN IF EXISTS start_date;

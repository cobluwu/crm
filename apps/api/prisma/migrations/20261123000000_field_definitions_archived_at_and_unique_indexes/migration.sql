-- 1. Add archived_at to field_definitions
ALTER TABLE field_definitions ADD COLUMN archived_at timestamptz;
CREATE INDEX field_definitions_workspace_archived_at_idx ON field_definitions (workspace_id, object, archived_at);

-- 2. Partial unique indexes for companies and people (where not soft-deleted)
CREATE UNIQUE INDEX companies_workspace_name_unique_idx ON companies (workspace_id, lower(name)) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX people_workspace_email_unique_idx ON people (workspace_id, lower(email)) WHERE deleted_at IS NULL AND email IS NOT NULL;

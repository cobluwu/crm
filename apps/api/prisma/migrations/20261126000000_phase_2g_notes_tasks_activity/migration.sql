-- Milestone 2, Phase 2G: Notes, Tasks & Activity Events

-- 1. Create Enums
CREATE TYPE task_status AS ENUM ('open', 'completed');
CREATE TYPE task_priority AS ENUM ('low', 'medium', 'high', 'urgent');
CREATE TYPE activity_event_type AS ENUM (
  'note_created',
  'task_created',
  'task_completed',
  'task_reopened',
  'deal_updated'
);

-- 2. Create notes table
CREATE TABLE notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  deal_id uuid,
  person_id uuid,
  company_id uuid,
  body text NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  creator_display_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT notes_workspace_id_id_unique UNIQUE (workspace_id, id),
  CONSTRAINT notes_workspace_deal_fkey
    FOREIGN KEY (workspace_id, deal_id)
    REFERENCES deals (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT notes_workspace_person_fkey
    FOREIGN KEY (workspace_id, person_id)
    REFERENCES people (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT notes_workspace_company_fkey
    FOREIGN KEY (workspace_id, company_id)
    REFERENCES companies (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT notes_single_target_check CHECK (
    ((deal_id IS NOT NULL)::int + (person_id IS NOT NULL)::int + (company_id IS NOT NULL)::int) = 1
  ),
  CONSTRAINT notes_body_length_check CHECK (length(trim(body)) BETWEEN 1 AND 10000)
);

CREATE INDEX notes_workspace_deal_deleted_created_idx
  ON notes (workspace_id, deal_id, deleted_at, created_at DESC);

CREATE INDEX notes_workspace_person_deleted_created_idx
  ON notes (workspace_id, person_id, deleted_at, created_at DESC);

CREATE INDEX notes_workspace_company_deleted_created_idx
  ON notes (workspace_id, company_id, deleted_at, created_at DESC);

-- 3. Create tasks table
CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  status task_status NOT NULL DEFAULT 'open',
  priority task_priority NOT NULL DEFAULT 'medium',
  due_date date,
  due_at timestamptz,
  completed_at timestamptz,
  completed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  completed_by_display_name text,
  assignee_id uuid,
  deal_id uuid,
  person_id uuid,
  company_id uuid,
  version integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  creator_display_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT tasks_workspace_id_id_unique UNIQUE (workspace_id, id),
  CONSTRAINT tasks_workspace_assignee_fkey
    FOREIGN KEY (workspace_id, assignee_id)
    REFERENCES workspace_members (workspace_id, user_id)
    ON DELETE SET NULL (assignee_id) ON UPDATE CASCADE,
  CONSTRAINT tasks_workspace_deal_fkey
    FOREIGN KEY (workspace_id, deal_id)
    REFERENCES deals (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT tasks_workspace_person_fkey
    FOREIGN KEY (workspace_id, person_id)
    REFERENCES people (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT tasks_workspace_company_fkey
    FOREIGN KEY (workspace_id, company_id)
    REFERENCES companies (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT tasks_title_length_check CHECK (length(trim(title)) BETWEEN 1 AND 200),
  CONSTRAINT tasks_version_positive_check CHECK (version >= 1),
  CONSTRAINT tasks_due_at_requires_date_check CHECK (due_at IS NULL OR due_date IS NOT NULL),
  CONSTRAINT tasks_completed_consistency_check CHECK (
    (status = 'completed' AND completed_at IS NOT NULL)
    OR (
      status = 'open'
      AND completed_at IS NULL
      AND completed_by IS NULL
      AND completed_by_display_name IS NULL
    )
  )
);

CREATE INDEX tasks_workspace_deleted_status_due_date_idx
  ON tasks (workspace_id, deleted_at, status, due_date);

CREATE INDEX tasks_workspace_assignee_deleted_status_due_date_idx
  ON tasks (workspace_id, assignee_id, deleted_at, status, due_date);

CREATE INDEX tasks_workspace_deal_deleted_status_created_idx
  ON tasks (workspace_id, deal_id, deleted_at, status, created_at DESC);

CREATE INDEX tasks_workspace_person_deleted_status_created_idx
  ON tasks (workspace_id, person_id, deleted_at, status, created_at DESC);

CREATE INDEX tasks_workspace_company_deleted_status_created_idx
  ON tasks (workspace_id, company_id, deleted_at, status, created_at DESC);

-- 4. Create append-only activity_events table
CREATE TABLE activity_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  event_type activity_event_type NOT NULL,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_display_name text,
  deal_id uuid,
  person_id uuid,
  company_id uuid,
  note_id uuid,
  task_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb,
  CONSTRAINT activity_events_workspace_deal_fkey
    FOREIGN KEY (workspace_id, deal_id)
    REFERENCES deals (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT activity_events_workspace_person_fkey
    FOREIGN KEY (workspace_id, person_id)
    REFERENCES people (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT activity_events_workspace_company_fkey
    FOREIGN KEY (workspace_id, company_id)
    REFERENCES companies (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT activity_events_workspace_note_fkey
    FOREIGN KEY (workspace_id, note_id)
    REFERENCES notes (workspace_id, id)
    ON DELETE SET NULL (note_id) ON UPDATE CASCADE,
  CONSTRAINT activity_events_workspace_task_fkey
    FOREIGN KEY (workspace_id, task_id)
    REFERENCES tasks (workspace_id, id)
    ON DELETE SET NULL (task_id) ON UPDATE CASCADE
);

CREATE INDEX activity_events_workspace_deal_occurred_idx
  ON activity_events (workspace_id, deal_id, occurred_at DESC, id DESC);

CREATE INDEX activity_events_workspace_person_occurred_idx
  ON activity_events (workspace_id, person_id, occurred_at DESC, id DESC);

CREATE INDEX activity_events_workspace_company_occurred_idx
  ON activity_events (workspace_id, company_id, occurred_at DESC, id DESC);

CREATE INDEX activity_events_workspace_note_occurred_idx
  ON activity_events (workspace_id, note_id, occurred_at DESC, id DESC)
  WHERE note_id IS NOT NULL;

CREATE INDEX activity_events_workspace_task_occurred_idx
  ON activity_events (workspace_id, task_id, occurred_at DESC, id DESC)
  WHERE task_id IS NOT NULL;

-- 5. Least-privilege grants for crm_app (activity_events is append-only)
REVOKE ALL ON notes, tasks, activity_events FROM PUBLIC;
REVOKE ALL ON notes, tasks, activity_events FROM crm_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON notes TO crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON tasks TO crm_app;
GRANT SELECT, INSERT ON activity_events TO crm_app;

-- 6. Enable & Force Row-Level Security on all 3 tenant tables
ALTER TABLE notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE notes FORCE ROW LEVEL SECURITY;

ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks FORCE ROW LEVEL SECURITY;

ALTER TABLE activity_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_events FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_policy ON notes
  FOR ALL
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY tenant_isolation_policy ON tasks
  FOR ALL
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY tenant_isolation_policy ON activity_events
  FOR ALL
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

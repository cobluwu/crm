-- Milestone 2, Phase 2A: Deals, Pipelines, Stages, Deal-People & Stage History

-- 1. Add missing composite unique constraint on people for cross-workspace FK safety
ALTER TABLE people
  ADD CONSTRAINT people_workspace_id_id_unique UNIQUE (workspace_id, id);

-- 2. Create Enum for pipeline stage categories
CREATE TYPE pipeline_stage_type AS ENUM ('open', 'won', 'lost');

-- 3. Create pipelines table
CREATE TABLE pipelines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  is_default boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT pipelines_workspace_id_id_unique UNIQUE (workspace_id, id),
  CONSTRAINT pipelines_name_length_check CHECK (length(trim(name)) BETWEEN 1 AND 120)
);

CREATE UNIQUE INDEX pipelines_workspace_name_unique_idx
  ON pipelines (workspace_id, lower(name))
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX pipelines_single_default_idx
  ON pipelines (workspace_id)
  WHERE is_default = true AND deleted_at IS NULL;

CREATE INDEX pipelines_workspace_deleted_created_idx
  ON pipelines (workspace_id, deleted_at, created_at);

-- 4. Create pipeline_stages table
CREATE TABLE pipeline_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  pipeline_id uuid NOT NULL,
  name text NOT NULL,
  description text,
  position integer NOT NULL,
  color text NOT NULL DEFAULT 'gray',
  stage_type pipeline_stage_type NOT NULL DEFAULT 'open',
  probability smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT pipeline_stages_pipeline_fkey
    FOREIGN KEY (workspace_id, pipeline_id)
    REFERENCES pipelines (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT pipeline_stages_workspace_id_id_unique UNIQUE (workspace_id, id),
  CONSTRAINT pipeline_stages_workspace_pipeline_id_unique UNIQUE (workspace_id, pipeline_id, id),
  CONSTRAINT pipeline_stages_probability_range_check CHECK (probability >= 0 AND probability <= 100),
  CONSTRAINT pipeline_stages_won_probability_check CHECK (stage_type <> 'won' OR probability = 100),
  CONSTRAINT pipeline_stages_lost_probability_check CHECK (stage_type <> 'lost' OR probability = 0),
  CONSTRAINT pipeline_stages_position_check CHECK (position >= 0),
  CONSTRAINT pipeline_stages_name_length_check CHECK (length(trim(name)) BETWEEN 1 AND 100)
);

CREATE UNIQUE INDEX pipeline_stages_name_unique_idx
  ON pipeline_stages (workspace_id, pipeline_id, lower(name))
  WHERE deleted_at IS NULL;

CREATE INDEX pipeline_stages_workspace_pipeline_deleted_pos_idx
  ON pipeline_stages (workspace_id, pipeline_id, deleted_at, position);

-- 5. Create deals table
CREATE TABLE deals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  pipeline_id uuid NOT NULL,
  stage_id uuid NOT NULL,
  name text NOT NULL,
  amount numeric(18, 4),
  currency char(3) NOT NULL DEFAULT 'USD',
  expected_close_date date,
  closed_at timestamptz,
  stage_entered_at timestamptz NOT NULL DEFAULT now(),
  description text,
  loss_reason text,
  position integer NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1,
  company_id uuid,
  owner_id uuid,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT deals_workspace_id_id_unique UNIQUE (workspace_id, id),
  CONSTRAINT deals_pipeline_fkey
    FOREIGN KEY (workspace_id, pipeline_id)
    REFERENCES pipelines (workspace_id, id) ON DELETE NO ACTION,
  CONSTRAINT deals_stage_fkey
    FOREIGN KEY (workspace_id, pipeline_id, stage_id)
    REFERENCES pipeline_stages (workspace_id, pipeline_id, id) ON DELETE NO ACTION,
  CONSTRAINT deals_company_fkey
    FOREIGN KEY (workspace_id, company_id)
    REFERENCES companies (workspace_id, id) ON DELETE SET NULL (company_id),
  CONSTRAINT deals_owner_fkey
    FOREIGN KEY (workspace_id, owner_id)
    REFERENCES workspace_members (workspace_id, user_id) ON DELETE SET NULL (owner_id),
  CONSTRAINT deals_amount_non_negative_check CHECK (amount IS NULL OR amount >= 0),
  CONSTRAINT deals_currency_iso_check CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT deals_version_positive_check CHECK (version >= 1),
  CONSTRAINT deals_name_length_check CHECK (length(trim(name)) BETWEEN 1 AND 200)
);

CREATE INDEX deals_kanban_idx
  ON deals (workspace_id, pipeline_id, deleted_at, stage_id, position);

CREATE INDEX deals_workspace_deleted_expected_close_idx
  ON deals (workspace_id, deleted_at, expected_close_date);

CREATE INDEX deals_workspace_deleted_closed_at_idx
  ON deals (workspace_id, deleted_at, closed_at);

CREATE INDEX deals_workspace_company_id_idx
  ON deals (workspace_id, company_id);

CREATE INDEX deals_workspace_owner_id_idx
  ON deals (workspace_id, owner_id);

CREATE INDEX deals_workspace_deleted_created_at_idx
  ON deals (workspace_id, deleted_at, created_at DESC);

-- 6. Create deal_people join table
CREATE TABLE deal_people (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  deal_id uuid NOT NULL,
  person_id uuid NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  role text,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, deal_id, person_id),
  CONSTRAINT deal_people_deal_fkey
    FOREIGN KEY (workspace_id, deal_id)
    REFERENCES deals (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT deal_people_person_fkey
    FOREIGN KEY (workspace_id, person_id)
    REFERENCES people (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT deal_people_role_length_check CHECK (role IS NULL OR length(trim(role)) <= 80)
);

CREATE UNIQUE INDEX deal_people_single_primary_idx
  ON deal_people (workspace_id, deal_id)
  WHERE is_primary = true;

CREATE INDEX deal_people_workspace_person_idx
  ON deal_people (workspace_id, person_id);

-- 7. Create immutable deal_stage_history table
CREATE TABLE deal_stage_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  deal_id uuid NOT NULL,
  pipeline_id uuid NOT NULL,
  previous_stage_id uuid,
  new_stage_id uuid NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  changed_at timestamptz NOT NULL DEFAULT now(),
  reason text,
  metadata jsonb,
  CONSTRAINT deal_stage_history_deal_fkey
    FOREIGN KEY (workspace_id, deal_id)
    REFERENCES deals (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT deal_stage_history_pipeline_fkey
    FOREIGN KEY (workspace_id, pipeline_id)
    REFERENCES pipelines (workspace_id, id) ON DELETE NO ACTION,
  CONSTRAINT deal_stage_history_prev_stage_fkey
    FOREIGN KEY (workspace_id, previous_stage_id)
    REFERENCES pipeline_stages (workspace_id, id) ON DELETE NO ACTION,
  CONSTRAINT deal_stage_history_new_stage_fkey
    FOREIGN KEY (workspace_id, new_stage_id)
    REFERENCES pipeline_stages (workspace_id, id) ON DELETE NO ACTION,
  CONSTRAINT deal_stage_history_distinct_stage_check
    CHECK (previous_stage_id IS NULL OR previous_stage_id <> new_stage_id)
);

CREATE INDEX deal_stage_history_workspace_deal_changed_idx
  ON deal_stage_history (workspace_id, deal_id, changed_at DESC);

CREATE INDEX deal_stage_history_workspace_pipeline_stage_idx
  ON deal_stage_history (workspace_id, pipeline_id, new_stage_id, changed_at);

-- 8. Explicit Grants for crm_app (least privilege; deal_stage_history is append-only)
REVOKE ALL ON pipelines, pipeline_stages, deals, deal_people, deal_stage_history FROM PUBLIC;
REVOKE ALL ON pipelines, pipeline_stages, deals, deal_people, deal_stage_history FROM crm_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON pipelines TO crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON pipeline_stages TO crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON deals TO crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON deal_people TO crm_app;
GRANT SELECT, INSERT ON deal_stage_history TO crm_app;

-- 9. Enable & Force Row-Level Security on all 5 tenant tables
ALTER TABLE pipelines ENABLE ROW LEVEL SECURITY;
ALTER TABLE pipelines FORCE ROW LEVEL SECURITY;

ALTER TABLE pipeline_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE pipeline_stages FORCE ROW LEVEL SECURITY;

ALTER TABLE deals ENABLE ROW LEVEL SECURITY;
ALTER TABLE deals FORCE ROW LEVEL SECURITY;

ALTER TABLE deal_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE deal_people FORCE ROW LEVEL SECURITY;

ALTER TABLE deal_stage_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE deal_stage_history FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_policy ON pipelines
  FOR ALL
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY tenant_isolation_policy ON pipeline_stages
  FOR ALL
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY tenant_isolation_policy ON deals
  FOR ALL
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY tenant_isolation_policy ON deal_people
  FOR ALL
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY tenant_isolation_policy ON deal_stage_history
  FOR ALL
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

-- 10. Idempotent default pipeline initialization helper + atomic create_workspace integration
CREATE OR REPLACE FUNCTION init_default_pipeline(p_workspace_id uuid, p_created_by uuid)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prev_ws text;
  v_pipeline_id uuid;
BEGIN
  -- Serialize concurrent initialization for the same workspace
  PERFORM 1 FROM workspaces WHERE id = p_workspace_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Workspace not found: %', p_workspace_id USING ERRCODE = 'foreign_key_violation';
  END IF;

  v_prev_ws := current_setting('app.workspace_id', true);
  PERFORM set_config('app.workspace_id', p_workspace_id::text, true);

  SELECT id INTO v_pipeline_id
  FROM pipelines
  WHERE workspace_id = p_workspace_id
    AND deleted_at IS NULL
  ORDER BY is_default DESC, created_at ASC
  LIMIT 1;

  IF v_pipeline_id IS NULL THEN
    INSERT INTO pipelines (workspace_id, name, description, is_default, created_by)
    VALUES (
      p_workspace_id,
      'Sales Pipeline',
      'Default workspace sales pipeline',
      true,
      p_created_by
    )
    RETURNING id INTO v_pipeline_id;

    INSERT INTO pipeline_stages (workspace_id, pipeline_id, name, position, color, stage_type, probability)
    VALUES
      (p_workspace_id, v_pipeline_id, 'Lead', 0, 'gray', 'open', 10),
      (p_workspace_id, v_pipeline_id, 'Qualified', 1, 'blue', 'open', 25),
      (p_workspace_id, v_pipeline_id, 'Proposal', 2, 'indigo', 'open', 50),
      (p_workspace_id, v_pipeline_id, 'Negotiation', 3, 'amber', 'open', 80),
      (p_workspace_id, v_pipeline_id, 'Closed Won', 4, 'green', 'won', 100),
      (p_workspace_id, v_pipeline_id, 'Closed Lost', 5, 'red', 'lost', 0);
  END IF;

  PERFORM set_config('app.workspace_id', COALESCE(v_prev_ws, ''), true);
  RETURN v_pipeline_id;
EXCEPTION
  WHEN OTHERS THEN
    PERFORM set_config('app.workspace_id', COALESCE(v_prev_ws, ''), true);
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION init_default_pipeline(uuid, uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION create_workspace(
  p_name text,
  p_slug text
)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_workspace_id uuid := gen_random_uuid();
  v_slug text := lower(trim(p_slug));
BEGIN
  v_user_id := nullif(current_setting('app.user_id', true), '')::uuid;
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to create a workspace' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF EXISTS (SELECT 1 FROM workspaces WHERE slug = v_slug) THEN
    RAISE EXCEPTION 'Workspace slug already taken' USING ERRCODE = 'unique_violation';
  END IF;

  INSERT INTO workspaces (id, name, slug, created_at)
  VALUES (v_workspace_id, p_name, v_slug, now());

  INSERT INTO workspace_members (workspace_id, user_id, role, created_at)
  VALUES (v_workspace_id, v_user_id, 'owner', now());

  PERFORM init_default_pipeline(v_workspace_id, v_user_id);

  RETURN v_workspace_id;
END;
$$;

REVOKE ALL ON FUNCTION create_workspace(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION create_workspace(text, text) TO crm_app;

-- 11. Idempotent backfill for existing workspaces
DO $$
DECLARE
  v_ws record;
BEGIN
  FOR v_ws IN
    SELECT w.id AS workspace_id,
      (
        SELECT wm.user_id
        FROM workspace_members wm
        WHERE wm.workspace_id = w.id
        ORDER BY (wm.role = 'owner') DESC, wm.created_at ASC
        LIMIT 1
      ) AS owner_id
    FROM workspaces w
  LOOP
    IF v_ws.owner_id IS NOT NULL THEN
      PERFORM init_default_pipeline(v_ws.workspace_id, v_ws.owner_id);
    END IF;
  END LOOP;
END $$;

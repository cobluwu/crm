-- Phase 2A Integrity Fixes:
-- 1. init_default_pipeline() checks specifically for active default pipeline (is_default = true)
-- 2. deal_stage_history composite FKs enforce deal-pipeline & stage-pipeline consistency

-- Fix 1: Replace init_default_pipeline to check is_default = true specifically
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
  v_pipeline_name text := 'Sales Pipeline';
BEGIN
  -- Serialize concurrent initialization for the same workspace
  PERFORM 1 FROM workspaces WHERE id = p_workspace_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Workspace not found: %', p_workspace_id USING ERRCODE = 'foreign_key_violation';
  END IF;

  v_prev_ws := current_setting('app.workspace_id', true);
  PERFORM set_config('app.workspace_id', p_workspace_id::text, true);

  -- Look specifically for an active DEFAULT pipeline
  SELECT id INTO v_pipeline_id
  FROM pipelines
  WHERE workspace_id = p_workspace_id
    AND deleted_at IS NULL
    AND is_default = true
  LIMIT 1;

  IF v_pipeline_id IS NULL THEN
    -- Avoid name collision if an active non-default pipeline already uses 'Sales Pipeline'
    IF EXISTS (
      SELECT 1 FROM pipelines
      WHERE workspace_id = p_workspace_id
        AND deleted_at IS NULL
        AND lower(name) = lower(v_pipeline_name)
    ) THEN
      v_pipeline_name := 'Default Sales Pipeline';
    END IF;

    INSERT INTO pipelines (workspace_id, name, description, is_default, created_by)
    VALUES (
      p_workspace_id,
      v_pipeline_name,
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

-- Re-run idempotent backfill in case any existing workspace had a non-default pipeline without a default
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

-- Fix 2: Composite unique on deals (workspace_id, pipeline_id, id) & composite FKs on deal_stage_history
ALTER TABLE deals
  ADD CONSTRAINT deals_workspace_pipeline_id_unique UNIQUE (workspace_id, pipeline_id, id);

ALTER TABLE deal_stage_history
  DROP CONSTRAINT deal_stage_history_deal_fkey,
  DROP CONSTRAINT deal_stage_history_prev_stage_fkey,
  DROP CONSTRAINT deal_stage_history_new_stage_fkey,
  ADD CONSTRAINT deal_stage_history_deal_fkey
    FOREIGN KEY (workspace_id, pipeline_id, deal_id)
    REFERENCES deals (workspace_id, pipeline_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT deal_stage_history_prev_stage_fkey
    FOREIGN KEY (workspace_id, pipeline_id, previous_stage_id)
    REFERENCES pipeline_stages (workspace_id, pipeline_id, id) ON DELETE NO ACTION,
  ADD CONSTRAINT deal_stage_history_new_stage_fkey
    FOREIGN KEY (workspace_id, pipeline_id, new_stage_id)
    REFERENCES pipeline_stages (workspace_id, pipeline_id, id) ON DELETE NO ACTION;

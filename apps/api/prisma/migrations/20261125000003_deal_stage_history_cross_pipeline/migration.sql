-- Phase 2A Follow-Up:
-- 1. Support cross-pipeline deal moves in deal_stage_history (previous_pipeline_id, new_pipeline_id)
-- 2. Deterministic collision-safe naming in init_default_pipeline()

-- Part 1: Update deal_stage_history to support cross-pipeline transitions
ALTER TABLE deal_stage_history
  ADD COLUMN previous_pipeline_id uuid,
  ADD COLUMN new_pipeline_id uuid;

-- Backfill any existing history rows using historical pipeline_id
UPDATE deal_stage_history
SET
  new_pipeline_id = pipeline_id,
  previous_pipeline_id = CASE WHEN previous_stage_id IS NOT NULL THEN pipeline_id ELSE NULL END;

ALTER TABLE deal_stage_history
  ALTER COLUMN new_pipeline_id SET NOT NULL;

ALTER TABLE deal_stage_history
  DROP CONSTRAINT deal_stage_history_deal_fkey,
  DROP CONSTRAINT deal_stage_history_pipeline_fkey,
  DROP CONSTRAINT deal_stage_history_prev_stage_fkey,
  DROP CONSTRAINT deal_stage_history_new_stage_fkey;

DROP INDEX IF EXISTS deal_stage_history_workspace_pipeline_stage_idx;

ALTER TABLE deal_stage_history
  DROP COLUMN pipeline_id;

ALTER TABLE deal_stage_history
  ADD CONSTRAINT deal_stage_history_deal_fkey
    FOREIGN KEY (workspace_id, deal_id)
    REFERENCES deals (workspace_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT deal_stage_history_prev_pipeline_fkey
    FOREIGN KEY (workspace_id, previous_pipeline_id)
    REFERENCES pipelines (workspace_id, id) ON DELETE NO ACTION,
  ADD CONSTRAINT deal_stage_history_new_pipeline_fkey
    FOREIGN KEY (workspace_id, new_pipeline_id)
    REFERENCES pipelines (workspace_id, id) ON DELETE NO ACTION,
  ADD CONSTRAINT deal_stage_history_prev_stage_fkey
    FOREIGN KEY (workspace_id, previous_pipeline_id, previous_stage_id)
    REFERENCES pipeline_stages (workspace_id, pipeline_id, id) ON DELETE NO ACTION,
  ADD CONSTRAINT deal_stage_history_new_stage_fkey
    FOREIGN KEY (workspace_id, new_pipeline_id, new_stage_id)
    REFERENCES pipeline_stages (workspace_id, pipeline_id, id) ON DELETE NO ACTION,
  ADD CONSTRAINT deal_stage_history_prev_pair_check
    CHECK ((previous_pipeline_id IS NULL) = (previous_stage_id IS NULL));

CREATE INDEX deal_stage_history_workspace_new_pipeline_stage_idx
  ON deal_stage_history (workspace_id, new_pipeline_id, new_stage_id, changed_at);

-- Part 2: Deterministic collision-safe default pipeline naming in init_default_pipeline()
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
  v_suffix integer := 2;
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
    -- Deterministic collision-safe name selection
    IF EXISTS (
      SELECT 1 FROM pipelines
      WHERE workspace_id = p_workspace_id
        AND deleted_at IS NULL
        AND lower(name) = lower(v_pipeline_name)
    ) THEN
      v_pipeline_name := 'Default Sales Pipeline';
      WHILE EXISTS (
        SELECT 1 FROM pipelines
        WHERE workspace_id = p_workspace_id
          AND deleted_at IS NULL
          AND lower(name) = lower(v_pipeline_name)
      ) LOOP
        v_pipeline_name := 'Default Sales Pipeline ' || v_suffix;
        v_suffix := v_suffix + 1;
      END LOOP;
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

-- Phase 2G.1 Follow-Up: Enforce non-empty completed_by_display_name on completed tasks

DO $$
DECLARE
  v_invalid_count integer;
BEGIN
  SELECT count(*) INTO v_invalid_count
  FROM tasks
  WHERE NOT (
    (
      status = 'completed'
      AND completed_at IS NOT NULL
      AND completed_by_display_name IS NOT NULL
      AND length(trim(completed_by_display_name)) > 0
    )
    OR (
      status = 'open'
      AND completed_at IS NULL
      AND completed_by IS NULL
      AND completed_by_display_name IS NULL
    )
  );

  IF v_invalid_count > 0 THEN
    RAISE EXCEPTION
      'Cannot tighten tasks_completed_consistency_check: % existing row(s) in tasks violate the completion consistency invariants',
      v_invalid_count
      USING ERRCODE = 'check_violation';
  END IF;
END $$;

ALTER TABLE tasks
  DROP CONSTRAINT tasks_completed_consistency_check,
  ADD CONSTRAINT tasks_completed_consistency_check CHECK (
    (
      status = 'completed'
      AND completed_at IS NOT NULL
      AND completed_by_display_name IS NOT NULL
      AND length(trim(completed_by_display_name)) > 0
    )
    OR (
      status = 'open'
      AND completed_at IS NULL
      AND completed_by IS NULL
      AND completed_by_display_name IS NULL
    )
  );

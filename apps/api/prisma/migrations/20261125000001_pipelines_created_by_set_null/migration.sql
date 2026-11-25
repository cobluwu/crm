-- Allow deleting a user without blocking on auto-created workspace pipelines
ALTER TABLE pipelines
  DROP CONSTRAINT pipelines_created_by_fkey,
  ALTER COLUMN created_by DROP NOT NULL,
  ADD CONSTRAINT pipelines_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;

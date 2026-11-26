-- Milestone 2, Phase 2H.1: Saved Views DB Foundation & Membership Deletion Lifecycle

-- 1. Create Enums
CREATE TYPE saved_view_object_type AS ENUM ('person', 'company', 'deal');
CREATE TYPE saved_view_visibility AS ENUM ('personal', 'workspace');

-- 2. Create saved_views table
CREATE TABLE saved_views (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id         uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  object_type          saved_view_object_type NOT NULL,
  name                 text NOT NULL,
  visibility           saved_view_visibility NOT NULL DEFAULT 'personal',
  config               jsonb NOT NULL,
  owner_user_id        uuid,
  creator_display_name text,
  version              integer NOT NULL DEFAULT 1,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT saved_views_workspace_id_id_unique UNIQUE (workspace_id, id),
  CONSTRAINT saved_views_workspace_owner_fkey
    FOREIGN KEY (workspace_id, owner_user_id)
    REFERENCES workspace_members (workspace_id, user_id)
    ON DELETE SET NULL (owner_user_id) ON UPDATE CASCADE,
  CONSTRAINT saved_views_name_length_check CHECK (length(trim(name)) BETWEEN 1 AND 80),
  CONSTRAINT saved_views_version_positive_check CHECK (version >= 1),
  CONSTRAINT saved_views_visibility_owner_check CHECK (
    visibility = 'workspace' OR owner_user_id IS NOT NULL
  )
);

CREATE INDEX saved_views_workspace_object_visibility_idx
  ON saved_views (workspace_id, object_type, visibility, owner_user_id);

-- 3. Least-privilege grants for crm_app
REVOKE ALL ON saved_views FROM PUBLIC;
REVOKE ALL ON saved_views FROM crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON saved_views TO crm_app;

-- 4. Enable & Force Row-Level Security
ALTER TABLE saved_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_views FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_policy ON saved_views
  FOR ALL
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

-- 5. Membership deletion lifecycle trigger (personal views deleted; workspace views survive with owner_user_id = NULL)
CREATE OR REPLACE FUNCTION public.delete_personal_saved_views_on_member_delete()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prev_ws text;
BEGIN
  v_prev_ws := current_setting('app.workspace_id', true);
  PERFORM set_config('app.workspace_id', OLD.workspace_id::text, true);

  DELETE FROM public.saved_views
  WHERE workspace_id = OLD.workspace_id
    AND visibility = 'personal'
    AND owner_user_id = OLD.user_id;

  PERFORM set_config('app.workspace_id', COALESCE(v_prev_ws, ''), true);
  RETURN OLD;
EXCEPTION
  WHEN OTHERS THEN
    PERFORM set_config('app.workspace_id', COALESCE(v_prev_ws, ''), true);
    RAISE;
END;
$$;

ALTER FUNCTION public.delete_personal_saved_views_on_member_delete() OWNER TO crm_owner;
REVOKE ALL ON FUNCTION public.delete_personal_saved_views_on_member_delete() FROM PUBLIC, crm_app;

CREATE TRIGGER workspace_members_delete_personal_views
  BEFORE DELETE ON public.workspace_members
  FOR EACH ROW
  EXECUTE FUNCTION public.delete_personal_saved_views_on_member_delete();

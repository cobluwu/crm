-- Force Row-Level Security on invitations table
ALTER TABLE invitations FORCE ROW LEVEL SECURITY;

-- Update invitations SELECT and UPDATE policies so that FORCE RLS allows
-- SECURITY DEFINER functions running as crm_owner (such as accept_invitation)
-- to look up and mark invitations accepted, while crm_app remains strictly restricted
-- to admin/owner access within its scoped app.workspace_id.
DROP POLICY IF EXISTS invitations_select_policy ON invitations;
CREATE POLICY invitations_select_policy ON invitations
  FOR SELECT
  USING (
    current_user = 'crm_owner'
    OR (
      workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
      AND is_workspace_admin(workspace_id, nullif(current_setting('app.user_id', true), '')::uuid)
    )
  );

DROP POLICY IF EXISTS invitations_update_policy ON invitations;
CREATE POLICY invitations_update_policy ON invitations
  FOR UPDATE
  USING (
    current_user = 'crm_owner'
    OR (
      workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
      AND is_workspace_admin(workspace_id, nullif(current_setting('app.user_id', true), '')::uuid)
    )
  )
  WITH CHECK (
    current_user = 'crm_owner'
    OR (
      workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
      AND is_workspace_admin(workspace_id, nullif(current_setting('app.user_id', true), '')::uuid)
    )
  );

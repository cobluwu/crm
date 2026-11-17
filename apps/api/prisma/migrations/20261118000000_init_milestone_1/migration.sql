-- 1. Create Enums
CREATE TYPE workspace_role AS ENUM ('owner', 'admin', 'member');
CREATE TYPE invitation_role AS ENUM ('admin', 'member');
CREATE TYPE field_object_type AS ENUM ('person', 'company');
CREATE TYPE field_type AS ENUM (
  'text', 'number', 'boolean', 'date', 'select',
  'multi_select', 'url', 'email', 'phone', 'currency'
);

-- 2. Create Global Tables
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX users_email_lower_idx ON users (lower(email));

CREATE TABLE user_credentials (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  user_agent text,
  ip text
);

CREATE INDEX sessions_user_id_idx ON sessions (user_id);

-- 3. Create Workspace Boundary Tables
CREATE TABLE workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE workspace_members (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role workspace_role NOT NULL DEFAULT 'member',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);

CREATE INDEX workspace_members_user_id_idx ON workspace_members (user_id);

-- 4. Create Tenant Data Tables
CREATE TABLE invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email text NOT NULL,
  role invitation_role NOT NULL DEFAULT 'member',
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  invited_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT invitations_role_check CHECK (role IN ('admin', 'member'))
);

CREATE INDEX invitations_workspace_email_idx ON invitations (workspace_id, lower(email));
CREATE INDEX invitations_workspace_expires_at_idx ON invitations (workspace_id, expires_at);

CREATE TABLE companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  domain text,
  industry text,
  employees integer,
  city text,
  country text,
  custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT companies_workspace_id_id_unique UNIQUE (workspace_id, id)
);

CREATE INDEX companies_workspace_name_idx ON companies (workspace_id, name);
CREATE INDEX companies_workspace_created_at_idx ON companies (workspace_id, created_at);
CREATE INDEX companies_workspace_deleted_at_idx ON companies (workspace_id, deleted_at);
CREATE INDEX companies_custom_fields_gin_idx ON companies USING gin (custom_fields);

CREATE TABLE people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  first_name text NOT NULL,
  last_name text,
  email text,
  phone text,
  job_title text,
  city text,
  company_id uuid,
  custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT people_company_fkey FOREIGN KEY (workspace_id, company_id)
    REFERENCES companies (workspace_id, id) ON DELETE SET NULL (company_id)
);

CREATE INDEX people_workspace_company_id_idx ON people (workspace_id, company_id);
CREATE INDEX people_workspace_name_idx ON people (workspace_id, last_name, first_name);
CREATE INDEX people_workspace_deleted_at_idx ON people (workspace_id, deleted_at);
CREATE INDEX people_custom_fields_gin_idx ON people USING gin (custom_fields);

CREATE TABLE field_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  object field_object_type NOT NULL,
  key text NOT NULL,
  label text NOT NULL,
  type field_type NOT NULL,
  options jsonb,
  position integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT field_definitions_workspace_object_key_unique UNIQUE (workspace_id, object, key)
);

CREATE INDEX field_definitions_workspace_position_idx ON field_definitions (workspace_id, object, position);

-- 5. Revoke Public Permissions & Grant Minimal Rights to crm_app
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
DO $$
BEGIN
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database());
END
$$;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM crm_app;
GRANT USAGE ON SCHEMA public TO crm_app;

-- Explicit table-level and column-level grants
GRANT SELECT, UPDATE (name) ON users TO crm_app;
GRANT SELECT, DELETE ON workspaces TO crm_app;
GRANT UPDATE (name) ON workspaces TO crm_app;
GRANT SELECT, INSERT, DELETE ON workspace_members TO crm_app;
GRANT UPDATE (role) ON workspace_members TO crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON sessions TO crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON companies TO crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON people TO crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON field_definitions TO crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON invitations TO crm_app;

-- 6. Helper Security Definer Functions
CREATE OR REPLACE FUNCTION is_workspace_admin(p_workspace_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM workspace_members
    WHERE workspace_id = p_workspace_id
      AND user_id = p_user_id
      AND role IN ('owner', 'admin')
  );
$$;

CREATE OR REPLACE FUNCTION is_workspace_owner(p_workspace_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM workspace_members
    WHERE workspace_id = p_workspace_id
      AND user_id = p_user_id
      AND role = 'owner'
  );
$$;

CREATE OR REPLACE FUNCTION is_workspace_member(p_workspace_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM workspace_members
    WHERE workspace_id = p_workspace_id
      AND user_id = p_user_id
  );
$$;

CREATE OR REPLACE FUNCTION auth_find_user_by_email(p_email text)
RETURNS TABLE (
  id uuid,
  name text,
  email text,
  password_hash text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.id, u.name, u.email, c.password_hash
  FROM users u
  JOIN user_credentials c ON c.user_id = u.id
  WHERE lower(u.email) = lower(trim(p_email));
$$;

CREATE OR REPLACE FUNCTION auth_register_user(
  p_email text,
  p_name text,
  p_password_hash text
)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_email text := lower(trim(p_email));
BEGIN
  IF EXISTS (SELECT 1 FROM users WHERE lower(email) = v_email) THEN
    RAISE EXCEPTION 'Email already registered' USING ERRCODE = 'unique_violation';
  END IF;

  INSERT INTO users (id, name, email, created_at)
  VALUES (gen_random_uuid(), p_name, v_email, now())
  RETURNING id INTO v_user_id;

  INSERT INTO user_credentials (user_id, password_hash, created_at, updated_at)
  VALUES (v_user_id, p_password_hash, now(), now());

  RETURN v_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION auth_find_session(p_token_hash text)
RETURNS TABLE (
  id text,
  user_id uuid,
  expires_at timestamptz,
  last_seen_at timestamptz,
  user_agent text,
  ip text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT s.id, s.user_id, s.expires_at, s.last_seen_at, s.user_agent, s.ip
  FROM sessions s
  WHERE s.id = p_token_hash
    AND s.expires_at > now();
$$;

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

  RETURN v_workspace_id;
END;
$$;

CREATE OR REPLACE FUNCTION accept_invitation(p_token_hash text)
RETURNS TABLE (
  workspace_id uuid,
  role text
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_user_email text;
  v_inv record;
  v_existing_role text;
BEGIN
  v_user_id := nullif(current_setting('app.user_id', true), '')::uuid;
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to accept an invitation' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT lower(u.email) INTO v_user_email FROM users u WHERE u.id = v_user_id;

  -- Lock the invitation row with FOR UPDATE before status checks to prevent race conditions
  SELECT * INTO v_inv FROM invitations i WHERE i.token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been accepted' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF v_inv.expires_at <= now() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF lower(v_inv.email) <> v_user_email THEN
    RAISE EXCEPTION 'Invitation email does not match user email' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT wm.role::text INTO v_existing_role
  FROM workspace_members wm
  WHERE wm.workspace_id = v_inv.workspace_id AND wm.user_id = v_user_id;

  IF v_existing_role IS NOT NULL THEN
    UPDATE invitations SET accepted_at = now() WHERE invitations.id = v_inv.id;
    RETURN QUERY SELECT v_inv.workspace_id, v_existing_role;
  ELSE
    INSERT INTO workspace_members (workspace_id, user_id, role, created_at)
    VALUES (v_inv.workspace_id, v_user_id, v_inv.role::text::workspace_role, now());

    UPDATE invitations SET accepted_at = now() WHERE invitations.id = v_inv.id;
    RETURN QUERY SELECT v_inv.workspace_id, v_inv.role::text;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION is_workspace_admin(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION is_workspace_owner(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION is_workspace_member(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_find_user_by_email(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_register_user(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_find_session(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION create_workspace(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION accept_invitation(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION is_workspace_admin(uuid, uuid) TO crm_app;
GRANT EXECUTE ON FUNCTION is_workspace_owner(uuid, uuid) TO crm_app;
GRANT EXECUTE ON FUNCTION is_workspace_member(uuid, uuid) TO crm_app;
GRANT EXECUTE ON FUNCTION auth_find_user_by_email(text) TO crm_app;
GRANT EXECUTE ON FUNCTION auth_register_user(text, text, text) TO crm_app;
GRANT EXECUTE ON FUNCTION auth_find_session(text) TO crm_app;
GRANT EXECUTE ON FUNCTION create_workspace(text, text) TO crm_app;
GRANT EXECUTE ON FUNCTION accept_invitation(text) TO crm_app;

-- 7. Trigger on workspace_members for Role Security & Last Owner Protection
CREATE OR REPLACE FUNCTION validate_workspace_member_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_acting_user_id uuid;
  v_owner_count int;
  v_is_first_member boolean;
BEGIN
  -- Allow database owner connected session (migrations, seed, admin scripts) to bypass mutation trigger
  IF session_user = 'crm_owner' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  v_acting_user_id := nullif(current_setting('app.user_id', true), '')::uuid;

  -- Allow cascade deletion if parent workspace is being deleted
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM workspaces WHERE id = OLD.workspace_id) THEN
      RETURN OLD;
    END IF;
  END IF;

  -- Allow initial member (first owner created during workspace creation)
  IF TG_OP = 'INSERT' THEN
    SELECT NOT EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id = NEW.workspace_id)
    INTO v_is_first_member;

    IF v_is_first_member AND NEW.role = 'owner' THEN
      RETURN NEW;
    END IF;
  END IF;

  -- Role checks for modifying or granting owner role:
  -- Only an owner can promote someone to owner or modify/delete an owner
  IF (TG_OP = 'INSERT' AND NEW.role = 'owner') OR
     (TG_OP = 'UPDATE' AND (OLD.role = 'owner' OR NEW.role = 'owner')) OR
     (TG_OP = 'DELETE' AND OLD.role = 'owner') THEN
    IF NOT is_workspace_owner(COALESCE(NEW.workspace_id, OLD.workspace_id), v_acting_user_id) THEN
      RAISE EXCEPTION 'Only workspace owners can grant, demote, or remove the owner role' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  -- Last Owner Protection: Cannot delete or demote the last remaining owner
  IF (TG_OP = 'DELETE' AND OLD.role = 'owner') OR
     (TG_OP = 'UPDATE' AND OLD.role = 'owner' AND NEW.role <> 'owner') THEN
    -- Lock remaining owner rows without aggregate FOR UPDATE
    PERFORM 1
    FROM workspace_members
    WHERE workspace_id = OLD.workspace_id
      AND role = 'owner'
      AND user_id <> OLD.user_id
    FOR UPDATE;

    SELECT COUNT(*) INTO v_owner_count
    FROM workspace_members
    WHERE workspace_id = OLD.workspace_id
      AND role = 'owner'
      AND user_id <> OLD.user_id;

    IF v_owner_count < 1 THEN
      RAISE EXCEPTION 'Cannot remove or demote the last remaining workspace owner' USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_validate_workspace_member
  BEFORE INSERT OR UPDATE OR DELETE ON workspace_members
  FOR EACH ROW
  EXECUTE FUNCTION validate_workspace_member_mutation();

-- 8. Enable Row-Level Security
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_members ENABLE ROW LEVEL SECURITY;

ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;

-- Tenant data tables get FORCE ROW LEVEL SECURITY
ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE companies FORCE ROW LEVEL SECURITY;

ALTER TABLE people ENABLE ROW LEVEL SECURITY;
ALTER TABLE people FORCE ROW LEVEL SECURITY;

ALTER TABLE field_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE field_definitions FORCE ROW LEVEL SECURITY;

-- 9. Row-Level Security Policies

-- A. Tenant Data Tables
CREATE POLICY tenant_isolation_policy ON companies
  FOR ALL
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY tenant_isolation_policy ON people
  FOR ALL
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY tenant_isolation_policy ON field_definitions
  FOR ALL
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

-- Invitations Policies: Admin/Owner only for SELECT, INSERT, UPDATE, DELETE
CREATE POLICY invitations_select_policy ON invitations
  FOR SELECT
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
    AND is_workspace_admin(workspace_id, nullif(current_setting('app.user_id', true), '')::uuid)
  );

CREATE POLICY invitations_insert_policy ON invitations
  FOR INSERT
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
    AND is_workspace_admin(workspace_id, nullif(current_setting('app.user_id', true), '')::uuid)
    AND invited_by = nullif(current_setting('app.user_id', true), '')::uuid
    AND role IN ('admin', 'member')
  );

CREATE POLICY invitations_update_policy ON invitations
  FOR UPDATE
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
    AND is_workspace_admin(workspace_id, nullif(current_setting('app.user_id', true), '')::uuid)
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
    AND is_workspace_admin(workspace_id, nullif(current_setting('app.user_id', true), '')::uuid)
  );

CREATE POLICY invitations_delete_policy ON invitations
  FOR DELETE
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
    AND is_workspace_admin(workspace_id, nullif(current_setting('app.user_id', true), '')::uuid)
  );

-- B. Global & Boundary Tables
CREATE POLICY users_select_policy ON users
  FOR SELECT
  USING (
    id = nullif(current_setting('app.user_id', true), '')::uuid
    OR EXISTS (
      SELECT 1 FROM workspace_members wm
      WHERE wm.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
        AND wm.user_id = users.id
    )
  );

CREATE POLICY users_update_policy ON users
  FOR UPDATE
  USING (id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (id = nullif(current_setting('app.user_id', true), '')::uuid);

CREATE POLICY sessions_policy ON sessions
  FOR ALL
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

CREATE POLICY workspaces_select_policy ON workspaces
  FOR SELECT
  USING (
    id = nullif(current_setting('app.workspace_id', true), '')::uuid
    OR EXISTS (
      SELECT 1 FROM workspace_members wm
      WHERE wm.workspace_id = workspaces.id
        AND wm.user_id = nullif(current_setting('app.user_id', true), '')::uuid
    )
  );

CREATE POLICY workspaces_update_policy ON workspaces
  FOR UPDATE
  USING (
    id = nullif(current_setting('app.workspace_id', true), '')::uuid
    AND is_workspace_admin(id, nullif(current_setting('app.user_id', true), '')::uuid)
  )
  WITH CHECK (
    id = nullif(current_setting('app.workspace_id', true), '')::uuid
  );

CREATE POLICY workspaces_delete_policy ON workspaces
  FOR DELETE
  USING (
    id = nullif(current_setting('app.workspace_id', true), '')::uuid
    AND is_workspace_owner(id, nullif(current_setting('app.user_id', true), '')::uuid)
  );

CREATE POLICY workspace_members_select_policy ON workspace_members
  FOR SELECT
  USING (
    user_id = nullif(current_setting('app.user_id', true), '')::uuid
    OR workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
  );

CREATE POLICY workspace_members_insert_policy ON workspace_members
  FOR INSERT
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
    AND is_workspace_admin(workspace_id, nullif(current_setting('app.user_id', true), '')::uuid)
  );

CREATE POLICY workspace_members_update_policy ON workspace_members
  FOR UPDATE
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
    AND is_workspace_admin(workspace_id, nullif(current_setting('app.user_id', true), '')::uuid)
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
  );

CREATE POLICY workspace_members_delete_policy ON workspace_members
  FOR DELETE
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
    AND (
      is_workspace_admin(workspace_id, nullif(current_setting('app.user_id', true), '')::uuid)
      OR user_id = nullif(current_setting('app.user_id', true), '')::uuid
    )
  );

# Database rules
- Every new tenant table: `workspace_id uuid NOT NULL`, RLS enabled + forced, SELECT/INSERT/UPDATE/DELETE
  policies keyed on `current_setting('app.workspace_id', true)::uuid`, composite indexes starting with workspace_id.
- Add an isolation test for every new tenant table before considering it done.
- Use `withWorkspace` for tenant data. Raw SQL must be parameterized.
- Migrations are forward-only and reviewed by me. Explain any migration that drops or rewrites data.

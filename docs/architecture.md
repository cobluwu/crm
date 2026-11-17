# Architecture

## 1. Multi-tenancy (shared schema + RLS)
- One database, one schema. Every tenant-owned table has `workspace_id uuid NOT NULL`.
- Postgres Row-Level Security is **enabled and forced** on every tenant table.
- Two DB roles:
  - `crm_owner` — owns tables, runs migrations. Never used by the running app.
  - `crm_app` — used by the API at runtime. NOT superuser, NOT owner, NO BYPASSRLS.
- Per request, after auth + membership check, the API opens a transaction and runs:
  `SELECT set_config('app.user_id', $1, true), set_config('app.workspace_id', $2, true)`
  (the `true` makes it transaction-local). Policies read `current_setting('app.workspace_id', true)`.
- Implement a helper `withWorkspace({ userId, workspaceId }, async (tx) => { ... })` built on a
  Prisma interactive transaction. **All tenant data access goes through it.**
- If `app.workspace_id` is unset, policies must return zero rows (fail closed).
- Non-tenant/global tables: `users`, `sessions`. Special cases needing careful policies:
  `workspaces` and `workspace_members` (a user must list their own memberships before choosing a
  workspace; creating a workspace + first owner membership must work atomically). The agent must
  propose these policies, explain them, and I review them manually.
- **Required tests:** with data in workspace A and B, a session scoped to A can never read, update,
  or delete B's rows — including via guessed IDs, joins, and raw filters. Also test: unset context
  returns nothing; `crm_app` cannot bypass RLS.

## 2. Data model (Milestone 1)
- `users` (id, email lower unique, name, created_at)
- `user_credentials` (user_id -> users.id PK, password_hash, created_at, updated_at; no access for crm_app, accessed via security definer functions only)
- `sessions` (id = hash of opaque token, user_id, expires_at, created_at, last_seen_at, user_agent, ip)
- `workspaces` (id, name, slug unique, created_at)
- `workspace_members` (workspace_id, user_id, role: owner|admin|member, created_at; PK workspace_id+user_id)
- `invitations` (id, workspace_id, email, role, token_hash, expires_at, accepted_at, invited_by)
- `companies` (id, workspace_id, name, domain, industry, employees, city, country, custom_fields jsonb,
  created_by, created_at, updated_at, deleted_at)
- `people` (id, workspace_id, first_name, last_name, email, phone, job_title, city, company_id → companies,
  custom_fields jsonb, created_by, created_at, updated_at, deleted_at)
- `field_definitions` (id, workspace_id, object: person|company, key, label,
  type: text|number|boolean|date|select|multi_select|url|email|phone|currency,
  options jsonb, position, created_at; unique (workspace_id, object, key))
- Soft delete via `deleted_at`; uniqueness constraints must be partial (`WHERE deleted_at IS NULL`).
- Index `(workspace_id, ...)` first on every tenant index. Add GIN index on `custom_fields`.
- Coming later (do NOT build now): deals/pipelines, tasks, notes, activity timeline, email, WhatsApp,
  saved views, audit log.

## 3. Custom fields
- Core fields are real columns. User-defined fields live in `custom_fields` JSONB keyed by
  `field_definitions.key`.
- Server validates custom field values against the definitions (type, select options) with Zod built at
  runtime. Unknown keys are rejected.
- Renaming a label never changes the key. Deleting a definition hides the field; data is retained.

## 4. Auth & sessions
- Email + password (argon2id). Opaque random session token in an httpOnly cookie; store only its hash
  in `sessions`. Sliding expiry, explicit logout, "log out everywhere" later.
- CSRF: SameSite=Lax cookie **plus** require a custom header (`X-Requested-With: crm`) on all
  state-changing requests; CORS locked to the web origin.
- Rate limit auth endpoints (`@nestjs/throttler`, Redis-backed). Generic error messages on login.
- Roles: `owner` (all, incl. billing/delete workspace), `admin` (manage members + data), `member` (data).
- Invites: single-use, expiring tokens (hashed in DB). Email delivery arrives in a later milestone;
  for now log the invite link in dev and expose it to the inviter in the UI.
- Google OAuth: later, not Milestone 1.

## 5. API conventions
- Workspace-scoped routes: `/api/v1/workspaces/:workspaceId/people` etc. A guard verifies membership,
  then `withWorkspace` is used by the service layer.
- List endpoints: `?limit=&offset=&sort=field:asc&filter=<json>&search=`
  - limit max 100, response `{ data, total, limit, offset }` (offset pagination for now).
  - `filter` is a Zod-validated array of `{ field, op, value }`; ops: eq, neq, contains, gt, lt,
    in, is_empty, is_not_empty. Allowed fields are whitelisted (core + custom field keys).
- Errors: `{ "error": { "code", "message", "details?" } }` with proper HTTP status codes.
- OpenAPI served at `/api/docs` in dev.
- Health: `GET /api/v1/health` checks DB and Redis.

## 6. Frontend structure (`apps/web/src`)
```
app/            router, providers, layout shell
features/       auth, workspaces, people, companies, fields, command-menu
components/ui/  design-system primitives (Button, Input, Dropdown, Dialog, Table cells, Chip, ...)
lib/            api client, query keys, utils
styles/         tokens.css, globals
```
- Data fetching with TanStack Query; no fetch calls inside components directly.
- Table: TanStack Table, virtualized rows, inline cell editing (Enter to edit, Esc to cancel, Tab moves),
  column visibility, resizing, filter/sort bar. Optimistic updates with rollback on error.
- Record page: header (title + actions), left details, right side panel (notes/activity placeholder).
- Command menu: Cmd/Ctrl+K — navigation, "Create person/company", search records.
- Light and dark themes via CSS variables; respect `prefers-color-scheme`, allow manual toggle.

## 7. Design tokens (Twenty-inspired, our own values)
- Font: Inter (fallback system-ui). Base text 13px, line-height 1.5; headings 14–18px, weight 500–600.
- Radius: 4px (inputs, chips), 8px (cards, dialogs). Row height 32px. Sidebar width 220px (collapsible).
- Light: bg `#ffffff`, bg-subtle `#fafafa`, border `#ebebeb`, text `#333333`, text-muted `#666666`,
  text-faint `#999999`, accent `#3e63dd`, danger `#e5484d`, success `#30a46c`.
- Dark: bg `#171717`, bg-subtle `#1c1c1c`, border `#2e2e2e`, text `#ebebeb`, text-muted `#a0a0a0`,
  text-faint `#6b6b6b`, accent `#5472e4`.
- Shadows are minimal; separation is done with borders and subtle background shifts.
- Hover/focus states on every interactive element; visible focus ring; full keyboard support.
- Empty states, loading skeletons, and error states are required for every list and page.

## 8. Quality bar
- CI (GitHub Actions): install, lint, typecheck, test (with a Postgres service). Must pass to merge.
- Conventional-style commits. Small PRs/commits per step.
- Structured logging (pino) with request IDs. Sentry later.
- Seed script creating two demo workspaces with sample data (useful for isolation testing).

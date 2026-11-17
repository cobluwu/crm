# Milestone 1 — Foundation + People & Companies

Goal: a working multi-tenant app where a user can sign up, get a workspace, invite teammates,
and manage People and Companies in a Twenty-style table with custom fields — with tenant isolation
proven by tests.

## Steps (do them in order, one at a time)

### 1A — Monorepo, infra, CI
Acceptance:
- `pnpm install && pnpm db:up && pnpm dev` starts web + api on a clean Windows machine.
- docker-compose: Postgres 16 (host port 5433 to avoid clashing with a local install) and Redis 7,
  with healthchecks and named volumes.
- Zod-validated env on the API; `.env.example` for root/api/web.
- `GET /api/v1/health` reports DB + Redis; the web app shows the status.
- ESLint, Prettier, strict tsconfig base, Turborepo pipeline, GitHub Actions CI green.

### 1B — Database, Prisma, RLS
Acceptance:
- Prisma schema + migrations for all Milestone 1 tables.
- `crm_owner` / `crm_app` roles created by migration or init script; app uses `crm_app`.
- RLS enabled + forced with policies per `docs/architecture.md`; `withWorkspace` helper implemented.
- Seed script with two demo workspaces.
- Isolation tests (Jest, real Postgres) pass, including fail-closed and no-bypass tests.

### 1C — Auth, workspaces, invites, roles
Acceptance:
- Register (creates user + workspace + owner membership atomically), login, logout, `me`.
- Session cookie auth, CSRF header requirement, rate limiting on auth routes.
- Workspace list/switch, member list, invite create/accept/revoke, role change, remove member.
- Guards: AuthGuard, WorkspaceMemberGuard, RolesGuard. Tests for each role's permissions.

### 1D — App shell (UI)
Acceptance:
- Login and register pages; protected routes; workspace switcher.
- Layout: collapsible sidebar (People, Companies, Settings), top bar, Cmd/Ctrl+K command menu.
- Design tokens implemented; light/dark theme toggle; UI primitives in `components/ui`.
- Empty/loading/error states; keyboard accessible.

### 1E — People & Companies
Acceptance:
- CRUD APIs with search, filter, sort, pagination, soft delete; custom field validation.
- `field_definitions` API + settings UI to add/rename/reorder custom fields.
- Table view: virtualized, inline editing, column show/hide, filter + sort bar, bulk select + delete.
- Record page with side panel for each of People and Companies; link person → company.
- Component tests for key UI pieces; API tests for validation and permissions.

## Out of scope for Milestone 1
Deals/kanban, tasks, notes, email, WhatsApp, imports/exports, billing, Google OAuth, saved views.

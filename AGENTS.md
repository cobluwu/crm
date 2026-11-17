# AGENTS.md — Standing rules for every agent in this repo

## Project
A production-grade, multi-tenant SaaS CRM. Customers each get a **workspace**.
Visual design is *inspired by* Twenty (twenty.com): minimal gray UI, table/kanban views,
record pages with side panel, Cmd+K command menu.
**Do NOT copy Twenty's source code, assets, or icons** (it is AGPL-licensed). Take design
inspiration only; write all code from scratch.

Read `docs/architecture.md` before planning anything. Build scope lives in `docs/milestone-1.md`.
Ready-made prompts live in `docs/prompts.md`.

## Stack (do not change without asking me first)
- Monorepo: pnpm workspaces + Turborepo
  - `apps/web`   — React + Vite + TypeScript, Tailwind, Radix UI primitives, TanStack Query + Table,
                   Zustand, react-router, react-hook-form, `cmdk`, `dnd-kit`
  - `apps/api`   — NestJS + TypeScript, Prisma, Passport-free custom session auth (see architecture)
  - `packages/shared` — Zod schemas + inferred types shared by web and api
- PostgreSQL 16 (row-level security), Redis 7 + BullMQ (background jobs)
- Tests: Jest (api), Vitest (web, shared), Playwright (e2e, later)
- Logging: pino. Config: Zod-validated env.

## Non-negotiable rules
1. **Tenant isolation.** Every tenant table has `workspace_id NOT NULL`, RLS ENABLED and FORCED.
   All tenant queries go through `withWorkspace(...)` (see architecture). Never query tenant
   tables with the raw Prisma client.
2. The application connects as a **non-owner, non-superuser** role without BYPASSRLS.
   Migrations run as a separate owner role.
3. Validate ALL input at the API boundary with Zod schemas from `packages/shared`. No `any`.
   TypeScript `strict` is on.
4. Every endpoint has: auth guard → workspace-membership guard → role check where relevant.
5. Passwords: argon2id. Session cookie: httpOnly, SameSite=Lax, Secure in production.
   Never log secrets, tokens, passwords, or full request bodies.
6. Schema changes only via Prisma migrations. Never edit a migration that has been applied.
7. Don't add a dependency without telling me why. Prefer what's already installed.
8. Never weaken, skip, or delete a test to make it pass. Fix the code.
9. Dynamic SQL (filters/sorts) must be parameterized and use a whitelist of allowed fields.

## How to work
- **Plan first.** Produce an implementation plan and wait for my approval before writing code.
- **One step at a time.** Do exactly the step I give you from `docs/prompts.md`. Do not start the next step.
- After each step run: `pnpm lint`, `pnpm typecheck`, `pnpm test`. Report results honestly.
  If something fails or is unfinished, say so plainly.
- End each step with: a short summary, files changed, anything I must review manually
  (especially security-related code), and a suggested commit message.
- Ask before destructive actions: deleting files outside the task, `docker system prune`,
  dropping databases, force-pushing, rewriting git history.
- Never commit secrets. `.env` is gitignored; keep `.env.example` current.

## Environment: Windows 11
- Shell is PowerShell. Package scripts must be cross-platform: no `rm -rf`, `cp`, `export VAR=...`,
  `&&` chains that assume bash features. Use `rimraf`, `cross-env`, etc.
- Line endings are LF (see `.gitattributes`).
- Postgres and Redis run in Docker Desktop; the apps run on the host.
- Keep paths short; avoid anything that depends on symlinks.

## Code conventions
- File names: kebab-case. Named exports preferred.
- API: REST under `/api/v1`. Errors always shaped `{ "error": { "code", "message", "details?" } }`.
- Dates are ISO-8601 UTC strings over the wire. IDs are UUIDs.
- Small, focused modules. Co-locate tests next to the code (`*.spec.ts`, `*.test.tsx`).
- UI follows the design tokens in `docs/architecture.md` — no ad-hoc colors or magic spacing.

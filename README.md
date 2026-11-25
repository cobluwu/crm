# Multi-Tenant SaaS CRM

![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7%20strict-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%20FORCE%20RLS-4169E1?logo=postgresql&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-10-E0234E?logo=nestjs&logoColor=white)
![React](https://img.shields.io/badge/React-18%20%2B%20Vite-61DAFB?logo=react&logoColor=black)
![Prisma](https://img.shields.io/badge/Prisma-6-2D3748?logo=prisma&logoColor=white)

A production-oriented, multi-tenant SaaS CRM built in a `pnpm` + Turborepo monorepo. Each customer operates inside an isolated **workspace** backed by PostgreSQL 16 Row-Level Security (`FORCE ROW LEVEL SECURITY`), a restricted non-superuser runtime database role (`crm_app`), end-to-end Zod contracts shared between client and server, and optimistic concurrency control.

---

## Table of Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Technology Stack](#technology-stack)
- [Architecture Overview](#architecture-overview)
- [Multi-Tenant Isolation & PostgreSQL RLS](#multi-tenant-isolation--postgresql-rls)
- [Database Design & Engineering Decisions](#database-design--engineering-decisions)
- [Repository Structure](#repository-structure)
- [Local Development Setup](#local-development-setup)
- [Environment Variables](#environment-variables)
- [Database Migration & Prisma Commands](#database-migration--prisma-commands)
- [Testing & Quality Checks](#testing--quality-checks)
- [Implementation Status & Roadmap](#implementation-status--roadmap)
- [Engineering Principles & Security](#engineering-principles--security)

---

## Features

Only features currently implemented and exposed in the application are listed below:

- **Authentication & Sessions**
  - Custom Passport-free session authentication (`argon2id` password hashing, `httpOnly`, `SameSite=Lax` cookies, sliding session extension, Redis-backed rate limiting).
- **Multi-Tenant Workspaces & RBAC**
  - Atomic workspace provisioning (`create_workspace` SQL function initializing workspace, owner membership, and default sales pipeline).
  - Workspace switcher, member management (`owner`, `admin`, `member`), and token-hashed email invitations.
- **People, Companies & Custom Fields**
  - Full CRUD, soft deletion, bulk delete, inline cell editing, column visibility preferences, dynamic custom field definitions (`text`, `number`, `boolean`, `date`, `select`, `multi_select`, `url`, `email`, `phone`, `currency`), and whitelisted filter/sort queries.
  - Dedicated `PersonDetailPage` and `CompanyDetailPage` views.
- **Pipelines & Stages Management**
  - Multiple pipelines per workspace, custom stage creation, keyboard-accessible stage reordering, won/lost probability locking, and safe stage/pipeline archival with deal reassignment.
- **Deals Kanban Board & Deal Detail Pages**
  - Drag-and-drop Kanban board (`@dnd-kit`) with keyboard-accessible drag handles, multi-page stage column reconciliation, deal creation with atomic contact linking, and search filtering.
  - `DealDetailPage` with contextual inline property editing, pipeline/stage progress bar, optional `LossReasonDialog`, primary/secondary contact management, immutable stage history, and soft-delete with confirmation.
- **Navigation & Workspace UX**
  - Global `Cmd+K` / `Ctrl+K` command menu (`cmdk`) for quick record search, navigation, and creation dialogs, plus Light/Dark theme switching.

> **Pending features (not yet available in the UI or REST API):** Notes, Tasks, and the unified Activity Timeline currently have only their **database foundation and shared Zod schemas** implemented (Phase 2G.1). Their backend APIs (Phase 2G.2) and frontend UI panels (Phases 2G.3–2G.4) are not yet implemented.

---

## Screenshots

> Screenshots are not yet captured in the repository. Placeholders below mark the planned visual documentation slots:

- `[Placeholder: Deals Kanban Board — Light & Dark Themes]`
- `[Placeholder: Deal Detail Page — Properties, Contacts, Stage Progress & History]`
- `[Placeholder: Pipeline Settings — Stage Reordering & Archival]`
- `[Placeholder: People & Companies Table — Inline Editing & Filter Bar]`

---

## Technology Stack

| Layer | Technology |
|---|---|
| **Monorepo** | `pnpm` workspaces (`9.15.5`) + Turborepo (`2.3.0`) |
| **Frontend** | React 18, Vite 5, TypeScript 5.7 (`strict`), Tailwind CSS, Radix UI primitives |
| **Frontend State & UI** | TanStack Query 5, TanStack Table 8, TanStack Virtual 3, React Hook Form, `react-router-dom` 7, `cmdk`, `@dnd-kit/core` |
| **Backend** | NestJS 10, TypeScript 5.7, `nestjs-pino` (structured logging), `helmet`, `@nestjs/throttler` |
| **Shared Contracts** | `packages/shared` (`@crm/shared`) with Zod 3 schemas & inferred TypeScript types |
| **Database & ORM** | PostgreSQL 16 (`postgres:16-alpine`), Prisma 6 (`@prisma/client` / `prisma`) |
| **Cache / Rate Limit** | Redis 7 (`redis:7-alpine`), `ioredis`, `@nest-lab/throttler-storage-redis` |
| **Testing** | Jest + Supertest (`@crm/api`), Vitest + Testing Library (`@crm/web`, `@crm/shared`) |

---

## Architecture Overview

```mermaid
flowchart LR
  Web["React + Vite SPA (apps/web :5173)"] -->|"REST /api/v1 + httpOnly Cookie"| Api["NestJS API (apps/api :3001)"]
  Shared["@crm/shared (Zod Schemas & Types)"] -.->|"Compile & Runtime Validation"| Web
  Shared -.->|"Compile & Runtime Validation"| Api
  Api -->|"Rate Limiting / Throttler"| Redis[("Redis 7 (:6379)")]
  Api -->|"withWorkspace() as crm_app"| Pg[("PostgreSQL 16 (:5433) + FORCE RLS")]
  Migrate["Prisma Migrations as crm_owner"] -->|"DDL & Grants"| Pg
```

---

## Multi-Tenant Isolation & PostgreSQL RLS

Tenant isolation is enforced at **both** the application layer and the PostgreSQL engine layer:

1. **Separated Database Roles**
   - `crm_owner` owns the schema and executes `prisma migrate deploy` via `MIGRATION_DATABASE_URL`.
   - `crm_app` is the runtime role used by `DATABASE_URL` — it is **non-owner**, **non-superuser**, and has **no `BYPASSRLS`**.
2. **Transaction-Scoped Context (`withWorkspace`)**
   - Every tenant endpoint passes through `AuthGuard` -> `WorkspaceMemberGuard` -> `withWorkspace(prisma, { userId, workspaceId }, fn)`.
   - `withWorkspace` validates UUIDs, sets `app.user_id` transaction-locally, verifies active membership via `is_workspace_member(workspace_id, user_id)`, and sets `app.workspace_id` using `set_config(..., true)`.
3. **Fail-Closed `FORCE ROW LEVEL SECURITY`**
   - Every tenant-owned table has `workspace_id uuid NOT NULL`, `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, and a policy checking:
     ```sql
     workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
     ```
   - Queries without an active `withWorkspace` transaction evaluate to `NULL` and return zero rows / fail closed.
4. **Cross-Workspace Foreign Key Prevention**
   - Tenant tables define composite unique keys (`UNIQUE (workspace_id, id)`) and composite foreign keys `(workspace_id, <fk_id>)`, preventing cross-tenant references even at the database constraint level.

---

## Database Design & Engineering Decisions

- **Exact Monetary Precision (`NUMERIC(18,4)`)**: Deal `amount` values are stored as `NUMERIC(18,4)` (`@db.Decimal(18, 4)`) alongside an ISO `CHAR(3)` `currency` code and validated via shared currency precision helpers (`currency.ts`), avoiding IEEE-754 floating-point rounding errors.
- **Transactional Deal Stage History**: `deal_stage_history` is an append-only audit table (`crm_app` has `SELECT, INSERT` grants only — no `UPDATE` or `DELETE`) updated inside the same `withWorkspace` transaction as deal creation and stage/pipeline moves.
- **Optimistic Concurrency (`version` / `expected_version`)**: `deals` (and the Phase 2G `tasks` table) carry an integer `version` column. Mutations verify `expected_version` under row-level locking and return `409 STALE_VERSION` on concurrent edits; the frontend serializes per-record mutations via a versioned mutation queue.
- **Soft Deletion & Partial Unique Indexes**: `companies`, `people`, `pipelines`, `pipeline_stages`, and `deals` use `deleted_at timestamptz` with partial unique indexes (`WHERE deleted_at IS NULL`) so archived records preserve historical references while allowing name/key reuse.
- **PostgreSQL 16 Column-Scoped `ON DELETE SET NULL`**: On composite tenant foreign keys, migrations use PostgreSQL 16's `ON DELETE SET NULL (<column>)` syntax (`tasks.assignee_id` referencing `workspace_members(workspace_id, user_id)`, and `activity_events.note_id` / `activity_events.task_id` referencing `notes` / `tasks`) so deleting a member, note, or task nullifies only the target column while preserving `workspace_id NOT NULL`.
- **Phase 2G.1 Database Foundation (`notes`, `tasks`, `activity_events`)**:
  - **Models & Enums**: `Note`, `Task`, `ActivityEvent`, `TaskStatus` (`open`, `completed`), `TaskPriority` (`low`, `medium`, `high`, `urgent`), and `ActivityEventType` (`note_created`, `task_created`, `task_completed`, `task_reopened`, `deal_updated`) in `apps/api/prisma/schema.prisma`, paired with shared Zod schemas in `packages/shared/src/schemas/{notes,tasks,activity}.ts`.
  - **Integrity & Constraints**: `notes` enforces exact-one-target (`deal_id`, `person_id`, or `company_id`); `tasks` enforces `version >= 1`, `due_at` requiring `due_date`, and `tasks_completed_consistency_check` (open tasks must have `NULL` completion fields; completed tasks require `completed_at`).
  - **Immutable Attribution Snapshots**: `notes.created_by`, `tasks.created_by`, `tasks.completed_by`, and `activity_events.actor_user_id` are nullable (`ON DELETE SET NULL`), paired with `creator_display_name`, `completed_by_display_name`, and `actor_display_name` snapshots so user deletion preserves historical attribution.
  - **RLS & Append-Only Grants**: All three tables have `ENABLE` + `FORCE ROW LEVEL SECURITY` with fail-closed `tenant_isolation_policy`. `crm_app` receives `SELECT, INSERT, UPDATE, DELETE` on `notes` and `tasks`, and **`SELECT, INSERT` only** on `activity_events` (append-only).

---

## Repository Structure

```text
.
├── apps/
│   ├── api/                  # NestJS REST API (:3001, /api/v1)
│   │   ├── prisma/           # schema.prisma, migrations/, seed.ts
│   │   ├── scripts/          # init-db.ts (roles & database bootstrap)
│   │   └── src/              # auth, health, prisma, workspaces (deals, pipelines, people, companies, members, invitations, field-definitions)
│   └── web/                  # React + Vite SPA (:5173, proxies /api -> :3001)
│       └── src/              # app (router, layout), components/ui, features (auth, workspaces, people, companies, deals, pipelines, records, settings, command-menu)
├── packages/
│   └── shared/               # @crm/shared — Zod schemas & TypeScript types (CJS + ESM)
├── docs/                     # Architecture, API reference, milestone & phase plans
├── docker-compose.yml        # PostgreSQL 16 (:5433) + Redis 7 (:6379)
├── package.json              # Root workspace scripts
└── turbo.json                # Turborepo task pipeline
```

---

## Local Development Setup

### Prerequisites

- **Node.js** `>= 22`
- **pnpm** `9.15.5` (`corepack enable` / `corepack prepare pnpm@9.15.5 --activate`)
- **Docker Desktop** (for PostgreSQL 16 and Redis 7)

### Setup (PowerShell)

```powershell
# 1. Install workspace dependencies (also runs prisma generate via postinstall)
pnpm install

# 2. Start PostgreSQL (:5433) and Redis (:6379) and wait for healthchecks
pnpm db:up

# 3. Create the API environment file from the template
Copy-Item apps\api\.env.example apps\api\.env

# 4. Generate Prisma client, initialize DB roles, apply migrations, and seed demo workspaces (Acme & Stark)
pnpm db:setup

# 5. Start all dev watchers (shared CJS watcher, NestJS API on :3001, Vite Web on :5173)
pnpm dev
```

Open <http://localhost:5173> in your browser. To stop the Docker services:

```powershell
pnpm db:down
```

---

## Environment Variables

API environment configuration is validated at startup with Zod in [`apps/api/src/config/env.ts`](apps/api/src/config/env.ts). Never commit `.env` files; use [`apps/api/.env.example`](apps/api/.env.example) as the template.

| Variable | Required | Default / Template Purpose |
|---|---|---|
| `PORT` | No | API listen port (`3001` in `.env.example`) |
| `NODE_ENV` | No | `development` \| `production` \| `test` (default `development`) |
| `DATABASE_URL` | **Yes** | Runtime PostgreSQL connection string for the restricted `crm_app` role |
| `MIGRATION_DATABASE_URL` | No | Owner PostgreSQL connection string (`crm_owner`) used by Prisma migrations |
| `POSTGRES_ADMIN_URL` | No | Admin PostgreSQL URL (`postgres`) used by `scripts/init-db.ts` |
| `CRM_OWNER_PASSWORD` | No | Password used when initializing the `crm_owner` role |
| `CRM_APP_PASSWORD` | No | Password used when initializing the `crm_app` role |
| `REDIS_URL` | **Yes** | Redis connection URL (e.g. `redis://localhost:6379`) |
| `CORS_ORIGIN` | No | Allowed frontend origin (default `http://localhost:5173`) |
| `WEB_URL` | No | Frontend base URL (default `http://localhost:5173`) |

`apps/web` requires no `.env` variables in local development; Vite proxies `/api` requests to `http://localhost:3001`.

---

## Database Migration & Prisma Commands

All database commands are defined in the root `package.json` and `apps/api/package.json`:

| Command | Description |
|---|---|
| `pnpm db:up` | Starts PostgreSQL 16 and Redis 7 containers (`docker compose up -d --wait`) |
| `pnpm db:down` | Stops and removes Docker containers |
| `pnpm db:generate` | Generates Prisma Client from `apps/api/prisma/schema.prisma` |
| `pnpm db:init` | Bootstraps `crm_owner` and `crm_app` roles (`tsx scripts/init-db.ts`) |
| `pnpm db:migrate` | Applies pending Prisma migrations (`prisma migrate deploy` as `crm_owner`) |
| `pnpm db:seed` | Seeds demo workspaces (`Acme` and `Stark`) and sample records |
| `pnpm db:setup` | Runs `db:generate && db:init && db:migrate && db:seed` |
| `pnpm --filter @crm/api exec prisma validate` | Validates `schema.prisma` syntax and relations |

---

## Testing & Quality Checks

Run the full monorepo verification suite from the repository root:

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Package-level test suites:
- **`@crm/shared`**: `pnpm --filter @crm/shared test` (Vitest — Zod schema & validation tests)
- **`@crm/api`**: `pnpm --filter @crm/api test` (Jest — unit, E2E, `crm_app` RLS isolation, and DB constraint tests; requires running Postgres & Redis)
- **`@crm/web`**: `pnpm --filter @crm/web test` (Vitest + React Testing Library — component & state integration tests)

---

## Implementation Status & Roadmap

| Phase | Scope | Status |
|---|---|---|
| **Milestone 1** | Monorepo setup, custom session auth, workspaces, RBAC, invitations, people, companies, custom fields, app shell | **Completed** |
| **Phase 2A** | Deals, pipelines, stages, `deal_people`, `deal_stage_history` schema, migrations & `crm_app` RLS tests | **Completed** |
| **Phase 2B** | Pipelines & stages REST API (`GET/POST/PATCH/DELETE`, reorder, archive) | **Completed** |
| **Phase 2C** | Deals REST API (CRUD, stage moves, contact associations, history, optimistic concurrency) | **Completed** |
| **Phase 2D** | Pipeline settings UI (pipeline/stage dialogs, keyboard reordering, archival) | **Completed** |
| **Phase 2E** | Deals Kanban board, drag-and-drop, deal creation, picker loading & accessibility fixes | **Completed** |
| **Phase 2F** | Deal detail pages, inline editing, stage progress bar, loss-reason dialog, contacts, history | **Completed** |
| **Phase 2G.1** | `notes`, `tasks`, `activity_events` Prisma models, PostgreSQL 16 migration, RLS/FK tests & shared Zod schemas | **Completed** |
| **Phase 2G.2** | Notes, Tasks & Unified Activity Timeline backend REST APIs | **In Progress / Not Yet Implemented** |
| **Phase 2G.3** | Notes & Tasks UI panels integrated into Deal, Person, and Company detail pages | **In Progress / Not Yet Implemented** |
| **Phase 2G.4** | Unified Activity Timeline UI & final end-to-end QA | **In Progress / Not Yet Implemented** |

---

## Engineering Principles & Security

- **Zero Raw Tenant Queries**: Application services never query tenant tables directly with an unscoped Prisma client; all tenant reads and writes execute inside `withWorkspace(...)`.
- **Boundary Validation**: Every API payload, query parameter, and cursor is validated against strict Zod schemas from `@crm/shared` (`strict` TypeScript mode, no `any`).
- **Safe Dynamic SQL**: Filter and sort query builders use explicit field whitelists and parameterized queries.
- **Credential & Cookie Hygiene**: Passwords hashed with `argon2id`; session cookies are `httpOnly`, `SameSite=Lax`, and `Secure` in production; `pino` logging redacts cookies, tokens, and credentials.
- **Least-Privilege Append-Only Logs**: Audit tables (`deal_stage_history`, `activity_events`) grant only `SELECT, INSERT` to `crm_app`, preventing application-level tampering.

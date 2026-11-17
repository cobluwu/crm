# CRM

A production-grade, multi-tenant SaaS CRM.

## Prerequisites

- **Node.js 22+**
- **pnpm** (`corepack prepare pnpm@9.15.5 --activate`)
- **Docker Desktop**

## Getting Started (PowerShell)

```powershell
# 1. Install dependencies
pnpm install

# 2. Start Postgres (port 5433) and Redis (port 6379) and wait for healthchecks
pnpm db:up

# 3. Create the API .env file from template
Copy-Item apps\api\.env.example apps\api\.env

# 4. Initialize roles, deploy migrations, and seed demo workspaces (Acme & Stark)
pnpm db:setup

# 5. Start dev servers (API on :3001, Web on :5173)
pnpm dev
```

Open <http://localhost:5173> in your browser to view the System Health status.

## Verification & Checks

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Available Scripts

| Command          | Description                                    |
| ---------------- | ---------------------------------------------- |
| `pnpm dev`       | Starts shared watcher, API, and Web dev servers|
| `pnpm build`     | Builds shared, API, and Web packages           |
| `pnpm lint`      | Runs ESLint across all packages                |
| `pnpm typecheck` | Runs TypeScript type checking across monorepo  |
| `pnpm test`      | Runs unit/integration tests                    |
| `pnpm db:up`     | Starts Postgres and Redis containers (--wait)  |
| `pnpm db:down`   | Stops and removes docker containers            |

## Monorepo Layout

```
apps/api        NestJS REST API (port 3001, prefix /api/v1)
apps/web        React + Vite frontend (port 5173, proxies /api -> :3001)
packages/shared Shared Zod schemas & TypeScript types (CJS build for NestJS)
```

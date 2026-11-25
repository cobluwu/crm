# Milestone 2 Architecture & Engineering Plan — Deals, Sales Pipelines & CRM Expansion

**Status:** Revised Design Proposal (Awaiting Owner Review & Phase 2A Approval)  
**Target Branch:** `main` (current HEAD: `87e0334` + uncommitted Step 1E Phase 2 & `RecordTable` alignment changes)  
**Scope:** Multi-tenant Pipelines & Stages (with probabilities), Currency-Precise Deals (`NUMERIC(18,4)`), Immutable `deal_stage_history`, Deal Associations, Kanban Board, Deal Detail Pages, and Sequenced Expansion through Notes/Tasks/Activity and Saved Views/Dashboard.

---

## 1. Executive Summary

Milestone 1 established the multi-tenant CRM foundation: pnpm/Turborepo monorepo, PostgreSQL 16 with `FORCE ROW LEVEL SECURITY`, strict `crm_owner`/`crm_app` role separation, transaction-local `withWorkspace(...)`, session auth with CSRF and Redis throttling, and People/Companies/Custom Fields management.

This revised Milestone 2 plan resolves all database, financial-precision, lifecycle, UUID-validation, and dependency decisions prior to Phase 2A authorization:

1. **Stage Probabilities & Weighted Forecast:** `pipeline_stages.probability` (`0..100`) is enforced by database `CHECK` constraints (`won = 100`, `lost = 0`, `open = 0..100`) and Zod schemas, dynamically driving weighted pipeline forecasts.
2. **Financial Precision & Multi-Currency Safety:** Deal amounts use PostgreSQL `NUMERIC(18,4)` (`Decimal(18,4)`) paired with uppercase ISO-4217 3-letter `currency` codes. All arithmetic is performed in exact SQL `NUMERIC` (never IEEE-754 floats), validated against currency-specific decimal scales (`0`, `2`, or `3` decimals), and never summed across different currencies.
3. **Immutable Stage Transition Ledger:** `deal_stage_history` records every transition inside the same `withWorkspace` transaction as the deal update, guarded by `SELECT ... FOR UPDATE` + integer `version` optimistic concurrency, stage metadata snapshots, and `crm_app` privileges restricted strictly to `SELECT, INSERT`.
4. **Verified Composite Foreign Keys:** Inspection of Milestone 1 migrations revealed that `companies` has `UNIQUE (workspace_id, id)` and `workspace_members` has `PRIMARY KEY (workspace_id, user_id)`, **but `people` lacks `UNIQUE (workspace_id, id)`**. Phase 2A's migration explicitly adds `people_workspace_id_id_unique` before creating composite FKs on `deal_people`.
5. **Milestone 1 Closeout & Prerequisite Separation:** UUID validation consistency across `record-query.builder.ts`, `prisma/context.ts`, and `common/utils/uuid.ts` is separated into a dedicated prerequisite task (not bundled into the pipeline migration). Browser verification of Step 1E Phase 2 and the `RecordTable` alignment fix remains tracked in a dedicated Milestone 1 Closeout section.

---

## 2. Existing Architecture Assessment

Inspection of the repository confirms:

- **Multi-Tenant RLS Pattern ([context.ts](file:///c:/dev/crm-starter/crm-starter/apps/api/src/prisma/context.ts), [20261118000000_init_milestone_1/migration.sql](file:///c:/dev/crm-starter/crm-starter/apps/api/prisma/migrations/20261118000000_init_milestone_1/migration.sql)):**
  - `crm_owner` owns schema objects and executes migrations; `crm_app` (non-owner, non-superuser, `NOBYPASSRLS`) serves runtime queries.
  - `withWorkspace(prisma, { userId, workspaceId }, fn)` sets transaction-local `app.user_id`, verifies membership via `is_workspace_member(workspace_id, user_id)`, then sets `app.workspace_id`. Unset `app.workspace_id` fails closed via `nullif(current_setting('app.workspace_id', true), '')::uuid`.
- **Existing Composite Constraints Verified from Migrations:**
  - `workspaces(id)` PK; `users(id)` PK.
  - `workspace_members`: `PRIMARY KEY (workspace_id, user_id)` — **verified present**.
  - `companies`: `CONSTRAINT companies_workspace_id_id_unique UNIQUE (workspace_id, id)` — **verified present**; `people` enforces `FOREIGN KEY (workspace_id, company_id) REFERENCES companies (workspace_id, id) ON DELETE SET NULL (company_id)` (PostgreSQL 15+ column-level `SET NULL`).
  - `people`: `id uuid PRIMARY KEY` — **verified that `UNIQUE (workspace_id, id)` does NOT yet exist**.
- **Soft-Delete Association Cleanup ([companies.service.ts](file:///c:/dev/crm-starter/crm-starter/apps/api/src/workspaces/companies/companies.service.ts#L332-L378)):**
  - Soft-deleting a company runs inside `withWorkspace` and explicitly sets `companyId: null` on active `people` in the same transaction; `PeopleService` also filters `deletedAt IS NULL` when hydrating linked companies.
- **No Notes/Activity Backend Exists:** `PersonDetailPage.tsx` and `CompanyDetailPage.tsx` render static UI placeholders; there are no `notes`, `tasks`, or `activities` tables in `schema.prisma`.
- **Uninstalled Stack Items in [AGENTS.md](file:///c:/dev/crm-starter/crm-starter/AGENTS.md):**
  - `apps/web/package.json` includes `@tanstack/react-table` (`8.21.3`), `@tanstack/react-virtual` (`3.14.28`), `@tanstack/react-query`, `cmdk`, `react-hook-form`, `@radix-ui/*`, and `lucide-react`, but **`@dnd-kit/*` and `zustand` are NOT installed**.

---

## 3. Prerequisite: UUID Validation Consistency

Direct inspection shows three conflicting UUID validators in `apps/api`:

| File | Current Regex / Behavior | Versions Accepted |
|---|---|---|
| [record-query.builder.ts](file:///c:/dev/crm-starter/crm-starter/apps/api/src/workspaces/common/record-query.builder.ts#L25-L26) | `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i` | Any RFC 4122/9562 version (`0-9a-f`), standard variant (`89ab`) — **includes UUIDv7** |
| [prisma/context.ts](file:///c:/dev/crm-starter/crm-starter/apps/api/src/prisma/context.ts#L11-L12) | `/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i` | Versions `1–5` only — **rejects UUIDv7** |
| [common/utils/uuid.ts](file:///c:/dev/crm-starter/crm-starter/apps/api/src/common/utils/uuid.ts#L1-L2) | `/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i` | Versions `1–5` only — **rejects UUIDv7** in `WorkspaceMemberGuard` |

- **Analysis:** Existing Postgres rows use `gen_random_uuid()` (UUIDv4), while `record-query.builder.ts` was explicitly loosened in Step 1E Phase 2 to accept UUIDv7 (`018f6e80-8b1e-7b2c-8a3d-4e5f6a7b8c9d`) in filters. If a UUIDv7 ID is passed to `WorkspaceMemberGuard` (`isValidUuid`) or `withWorkspace`/`withUser` (`validateUuid`), it currently throws `BadRequestException` or `Error`. Moreover, Zod's `z.string().uuid()` in `@crm/shared` (`^3.23.8`) validates generic 8-4-4-4-12 hex UUIDs.
- **Proposed Resolution (Separate Prerequisite Task — Before Phase 2A):**
  1. Export one shared canonical `UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i` and `isValidUuid()` from `packages/shared` (or `apps/api/src/common/utils/uuid.ts` imported by `context.ts` and `record-query.builder.ts`) supporting RFC 4122/9562 versions 1–8 including UUIDv7 with standard variant `[89ab]`, while rejecting nil/non-variant malformed strings.
  2. Add unit regression tests in `apps/api/src/common/utils/uuid.spec.ts` and `apps/api/src/prisma/context.spec.ts` verifying UUIDv4, UUIDv7, invalid variant nibble (`0`–`7`, `c`–`f`), and malformed strings.
  3. Keep this strictly separate from the Milestone 2 database migration.

---

## 4. Pipeline Stage Probability & Weighted Metrics

### Probability Rules & Database Constraints
- `pipeline_stages.probability` is `smallint NOT NULL DEFAULT 0` (`Int` in Prisma).
- **Invariants enforced in both Zod (`@crm/shared`) and PostgreSQL `CHECK` constraints:**
  1. Bounds: `CHECK (probability >= 0 AND probability <= 100)`.
  2. Category lock:
     - `stage_type = 'won'` **must** have `probability = 100`: `CHECK (stage_type <> 'won' OR probability = 100)`.
     - `stage_type = 'lost'` **must** have `probability = 0`: `CHECK (stage_type <> 'lost' OR probability = 0)`.
     - `stage_type = 'open'` allows any integer `0..100`.
- **Default Probability Template (for workspace bootstrap / "Sales Pipeline"):**
  - `Lead` (`open`): `10%`
  - `Qualified` (`open`): `25%`
  - `Proposal` (`open`): `50%`
  - `Negotiation` (`open`): `80%`
  - `Closed Won` (`won`): `100%`
  - `Closed Lost` (`lost`): `0%`
- **Impact on Weighted Pipeline Metrics:**
  - Weighted pipeline is computed dynamically from `deal.amount * (stage.probability / 100)` rather than snapshotting `probability` onto `deals`.
  - Editing an `open` stage's probability immediately recalculates weighted pipeline forecasts for all active open deals in that stage, keeping historical `won` (`100%`) and `lost` (`0%`) metrics untouched.

---

## 5. Currency and Financial Precision

### Storage, Validation & Rounding Rules
- **Database Columns on `deals`:**
  - `amount`: `NUMERIC(18, 4)` (nullable; `NULL` = amount TBD, `CHECK (amount IS NULL OR amount >= 0)`). Supports up to 14 integer digits and 4 fractional digits without binary floating-point rounding error.
  - `currency`: `CHAR(3) NOT NULL DEFAULT 'USD'` (`CHECK (currency ~ '^[A-Z]{3}$')`).
- **Zero-, Two-, and Three-Decimal Currencies (ISO 4217):**
  - Maintain a shared `CURRENCY_DECIMALS` lookup in `@crm/shared` (`getCurrencyDecimals(code: string): 0 | 2 | 3`):
    - **0 decimals:** `BIF, CLP, DJF, GNF, ISK, JPY, KMF, KRW, PYG, RWF, UGX, VND, VUV, XAF, XOF, XPF`
    - **3 decimals:** `BHD, IQD, JOD, KWD, LYD, OMR, TND`
    - **2 decimals (default):** All other valid ISO 4217 codes (`USD`, `EUR`, `GBP`, `INR`, `AUD`, `CAD`, `SGD`, `AED`, etc.).
  - **Input Validation:** Accept normalized numeric decimal strings (e.g., `"12500.50"`) or finite numbers in Zod (`createDealSchema` / `updateDealSchema`). Validate that scale does not exceed `getCurrencyDecimals(currency)` (reject `100.5` for `JPY` or `10.123` for `USD` with `400 Bad Request` rather than silently truncating). Store canonically scaled to `NUMERIC(18,4)`.
  - **No Floating-Point Financial Math:**
    - Never use JavaScript `Number` addition/multiplication for totals or probability weighting.
    - Execute `SUM(...)` and `amount * (probability::numeric / 100)` inside PostgreSQL `NUMERIC`, rounding aggregated weighted outputs per currency bucket via `ROUND(SUM(...), currency_decimals)` (`half-away-from-zero` in PG `NUMERIC`), and returning decimal strings (e.g., `"12500.50"`) in API responses formatted with `Intl.NumberFormat` on the frontend.
- **Multi-Currency Aggregation Prohibition:**
  - Amounts always remain in their original currencies.
  - Metrics endpoints **never** sum `USD` + `EUR` + `JPY` into a single combined scalar without an explicit FX conversion rate table (out of scope for Milestone 2). All monetary metrics are returned **grouped by `currency`** (`totalsByCurrency`).

### Metric Definitions, Formulas & Worked Example

Over active deals (`d.deleted_at IS NULL` and `d.pipeline_id = $pipelineId`):

1. **Won Revenue (Actual):** Realized value of closed-won deals.
   $$\text{WonRevenue}_{c} = \text{ROUND}\left(\sum_{d \in \text{won}, \text{currency}=c} d.\text{amount},\; \text{scale}(c)\right)$$
2. **Open Pipeline Value (Unweighted):** Total face value of active open deals.
   $$\text{OpenPipelineValue}_{c} = \text{ROUND}\left(\sum_{d \in \text{open}, \text{currency}=c} d.\text{amount},\; \text{scale}(c)\right)$$
3. **Weighted Pipeline Value (Forecast):** Probability-adjusted expected value of open deals.
   $$\text{WeightedPipelineValue}_{c} = \text{ROUND}\left(\sum_{d \in \text{open}, \text{currency}=c} d.\text{amount} \times \frac{s.\text{probability}}{100},\; \text{scale}(c)\right)$$
4. **Expected Closing Revenue (Forecast):** Open pipeline value (both unweighted and weighted) whose `expected_close_date` falls within the target window `[close_from, close_to]` (defaults to current calendar month in UTC if omitted). Explicitly distinct from Actual Won Revenue.
   $$\text{ExpectedClosingWeighted}_{c} = \text{ROUND}\left(\sum_{\substack{d \in \text{open}, \text{currency}=c \\ d.\text{expected\_close\_date} \in [\text{from}, \text{to}]}} d.\text{amount} \times \frac{s.\text{probability}}{100},\; \text{scale}(c)\right)$$

#### Worked Example (2 Currencies, 4 Deals in Current Month Window)
- Deal A (`USD`): `10,000.00` in `Proposal` (`open`, `50%`), `expected_close_date` in window.
- Deal B (`USD`): `25,000.25` in `Negotiation` (`open`, `80%`), `expected_close_date` next quarter.
- Deal C (`USD`): `15,000.00` in `Closed Won` (`won`, `100%`), `closed_at` in window.
- Deal D (`JPY`): `500,000` in `Lead` (`open`, `10%`), `expected_close_date` in window.
- **Result (`byCurrency`):**
  - **USD (`decimals: 2`):** Won Revenue (actual) = `"15000.00"`; Open Pipeline = `"35000.25"`; Weighted Pipeline (forecast) = `ROUND(10000.00*0.50 + 25000.25*0.80, 2) = ROUND(5000.00 + 20000.20, 2) = "25000.20"`; Expected Closing Weighted (forecast) = `"5000.00"`.
  - **JPY (`decimals: 0`):** Won Revenue = `"0"`; Open Pipeline = `"500000"`; Weighted Pipeline = `"50000"`; Expected Closing Weighted = `"50000"`.
- **Non-monetary counts & conversion rates:** Total Deals = `4`, Open = `3`, Won = `1`, Lost = `0`, Closed Win Rate = `1 / (1 + 0) = 1.0`.

---

## 6. Immutable Deal Stage History Architecture

### Schema & Immutability Controls
`deal_stage_history` captures every stage assignment and transition:
- Columns: `id` (`uuid PK`), `workspace_id` (`uuid NOT NULL`), `deal_id` (`uuid NOT NULL`), `pipeline_id` (`uuid NOT NULL`), `previous_stage_id` (`uuid NULL` on creation), `new_stage_id` (`uuid NOT NULL`), `actor_user_id` (`uuid NOT NULL`), `changed_at` (`timestamptz NOT NULL DEFAULT now()`), `reason` (`text NULL`), `metadata` (`jsonb NULL`).
- **Database Grants:** `REVOKE ALL ON deal_stage_history FROM crm_app; GRANT SELECT, INSERT ON deal_stage_history TO crm_app;` — `crm_app` has **zero `UPDATE` or `DELETE` privileges**. Only `crm_owner` holds ownership privileges (e.g., workspace cascade cleanup).
- **Foreign Keys:**
  - `(workspace_id, deal_id) REFERENCES deals (workspace_id, id) ON DELETE CASCADE`
  - `(workspace_id, pipeline_id) REFERENCES pipelines (workspace_id, id) ON DELETE RESTRICT`
  - `(workspace_id, previous_stage_id) REFERENCES pipeline_stages (workspace_id, id) ON DELETE RESTRICT`
  - `(workspace_id, new_stage_id) REFERENCES pipeline_stages (workspace_id, id) ON DELETE RESTRICT`
  - `actor_user_id REFERENCES users (id) ON DELETE RESTRICT` (preserves actor attribution; if a user leaves workspace, `users` row still exists).

### Transactional Atomicity, Rename/Archive Safety & Concurrency
1. **Single Transaction:** Every `createDeal`, `moveDeal`, `updateDeal` (when `stage_id` changes), or pipeline/stage bulk reassignment runs inside one `withWorkspace(...)` transaction updating `deals` and inserting into `deal_stage_history`.
2. **Rename & Archive Resilience:** Because `pipeline_stages` uses soft deletion (`deleted_at`) and `ON DELETE RESTRICT` blocks physical deletion if referenced by history, `previous_stage_id` and `new_stage_id` remain valid. In addition, each history insert snapshots `{ previousStageName, newStageName, previousStageType, newStageType, previousPipelineName, newPipelineName }` into `metadata`, so historical timelines show both live stage details and point-in-time names even after renames or archiving.
3. **Prevent Duplicate/Invalid Transitions & Concurrent Races:**
   - **No-op guard:** Moving a card within the same `(pipeline_id, stage_id)` updates `position` only and does **not** insert a redundant history row.
   - **Row lock + `version` check:** Stage transitions execute `SELECT id, pipeline_id, stage_id, version, deleted_at FROM deals WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`. If `expected_version` is supplied (required on Kanban drag/move and detail stage bar) and `deal.version !== expected_version`, abort with `409 CONFLICT` (`STALE_VERSION`) so the client rolls back and refetches. Otherwise atomically increment `version = version + 1`, set `stage_entered_at = now()`, set/clear `closed_at` based on `newStage.stageType`, and insert the history row.

```mermaid
sequenceDiagram
  autonumber
  actor U as User (Kanban / Detail)
  participant W as Web Client (React Query)
  participant API as DealsService (withWorkspace)
  participant DB as PostgreSQL (FORCE RLS)

  U->>W: Move Deal to Target Stage
  W->>W: Cancel active queries & apply optimistic stage update
  W->>API: POST /deals/:id/move (to_stage_id, position, expected_version)
  API->>DB: BEGIN + set_config(app.user_id, app.workspace_id)
  DB-->>API: SELECT ... FROM deals FOR UPDATE
  alt version !== expected_version or deal soft-deleted
    API-->>W: 409 CONFLICT (STALE_VERSION) / 404
    W->>W: Rollback optimistic cache + toast + invalidate board
  else active target stage in workspace & pipeline
    API->>DB: UPDATE deals SET stage_id, pipeline_id, closed_at, stage_entered_at, version = version + 1
    API->>DB: INSERT INTO deal_stage_history (previous_stage_id, new_stage_id, actor_user_id, reason, metadata)
    DB-->>API: COMMIT
    API-->>W: 200 DealDetailResponse (new version)
    W->>W: Refresh pipeline metrics & deal history
  end
```

---

## 7. Pipeline and Stage Lifecycle

### A. Pipeline Deletion
- Always **soft delete** (`deleted_at = now()`, `is_default = false`) — physical deletion from API is never exposed.
- **Sole Pipeline Guard:** Cannot delete the last remaining active pipeline in a workspace (`409 CONFLICT` — `LAST_PIPELINE`) so deal creation/Kanban always has a valid destination.
- **Active Deals Guard & Reassignment:** Count non-deleted deals (`deleted_at IS NULL`) referencing `pipelineId` under `FOR UPDATE`.
  - If `activeDealCount > 0` and no reassignment is supplied, return `409 CONFLICT` (`PIPELINE_IN_USE`, `{ activeDealCount }`).
  - If `reassign_to_pipeline_id` and `stage_mappings` (or fallback `default_target_stage_id` in the target active pipeline) are supplied: atomically move all active deals to the target pipeline/mapped stages, update `closed_at`/`stage_entered_at` and increment `version`, insert `deal_stage_history` entries (`reason: 'pipeline_archived_reassignment'`), soft-delete the source pipeline's active stages (`deleted_at = now()`), and soft-delete the source pipeline.
- **Default Pipeline Handoff:** If deleting the `is_default = true` pipeline while other active pipelines remain, either require `new_default_pipeline_id` or promote the oldest remaining active pipeline atomically inside the same transaction.
- **History Preservation:** Archived pipelines and stages remain in their tables with `deleted_at IS NOT NULL`, preserving all historical `deal_stage_history` joins.

### B. Stage Deletion (Archiving)
- Physical deletion is blocked by `ON DELETE RESTRICT` FKs from `deals` and `deal_stage_history`; API performs **soft deletion (`deleted_at = now()`)**.
- **Minimum Stage Guard:** A pipeline must retain at least one active stage (`409 LAST_STAGE`).
- **Reassignment:** If non-deleted deals are in the stage and no active `reassign_to_stage_id` (within the **same pipeline**) is passed, return `409 CONFLICT` (`STAGE_IN_USE`, `{ activeDealCount }`). When supplied, atomically move active deals, update `closed_at`/`stage_entered_at`/`version`, write `deal_stage_history` (`reason: 'stage_archived_reassignment'`), and set `deleted_at = now()` on the stage.
- Archived stages are excluded from Kanban columns and create/move pickers, while historical stage names remain queryable via `deal_stage_history`.

### C. Moving a Deal Between Pipelines
- Supported via `POST /deals/:id/move` (`to_pipeline_id`, `to_stage_id`, `expected_version`, optional `position`, optional `reason`, optional `loss_reason`).
- Changing `pipeline_id` **requires** an explicit `to_stage_id` that is active (`deleted_at IS NULL`) and belongs to `to_pipeline_id` (enforced by composite FK `(workspace_id, pipeline_id, stage_id)` + explicit service check).
- Executes inside one `withWorkspace` transaction with `FOR UPDATE` + `version` check, updating `pipeline_id`, `stage_id`, `closed_at`, `stage_entered_at`, and inserting a `deal_stage_history` row (`previous_stage_id`, `new_stage_id`, `pipeline_id = to_pipeline_id`, `metadata: { previousPipelineId, newPipelineId, previousPipelineName, newPipelineName }`).

### D. Default Pipelines & Concurrency
- Multiple active pipelines per workspace are supported; partial unique index `pipelines_single_default_idx ON pipelines (workspace_id) WHERE is_default = true AND deleted_at IS NULL` enforces **at most one** active default pipeline (it does **not** enforce existence of one).
- **Existing Workspaces:** Phase 2A's migration includes an idempotent SQL backfill inserting `"Sales Pipeline"` (`is_default = true`) + the 6 template stages for every existing workspace that lacks an active pipeline, attributing `created_by` to the earliest `owner` in `workspace_members`.
- **Newly Created Workspaces:** Update `create_workspace(p_name, p_slug)` (`SECURITY DEFINER`) in Phase 2A's migration to set transaction-local `app.workspace_id = v_workspace_id::text`, insert `"Sales Pipeline"` (`is_default = true`) + 6 stages, and reset `app.workspace_id` to `''` before returning — guaranteeing atomic default pipeline initialization with zero timing gap.
- **Concurrent Creation & Default Assignment:** Any endpoint setting `is_default = true` (`POST /pipelines` or `PATCH /pipelines/:id`) first executes `SELECT id FROM pipelines WHERE workspace_id = $1 AND deleted_at IS NULL FOR UPDATE` inside `withWorkspace`, sets `is_default = false` on existing active rows, and then inserts/updates `is_default = true`. Concurrent requests serialize cleanly on the `FOR UPDATE` lock, and `pipelines_single_default_idx` provides a hard database backstop (`P2002` -> `409` if violated). Read fallback (`ORDER BY is_default DESC, created_at ASC LIMIT 1`) handles edge cases cleanly.

---

## 8. Deal Associations

- **Company Association (`1:N`, optional):** **One company per deal** (`deals.company_id` nullable). Fits standard B2B CRM pipelines without multi-company split complexity. Composite FK `(workspace_id, company_id) REFERENCES companies (workspace_id, id) ON DELETE SET NULL (company_id)`.
- **People Associations (`M:N` via `deal_people`):** Multiple contacts per deal, with `is_primary boolean NOT NULL DEFAULT false` and optional `role` text (e.g., `"Champion"`, `"Decision Maker"`).
  - Partial unique index `deal_people_single_primary_idx ON deal_people (workspace_id, deal_id) WHERE is_primary = true` enforces **at most one primary contact per deal**. Setting `is_primary: true` clears any existing primary flag on that deal inside the same `withWorkspace` transaction.
- **Deal Ownership (`deals.owner_id`):** Nullable `uuid` referencing `workspace_members (workspace_id, user_id)` via composite FK `ON DELETE SET NULL (owner_id)`. This guarantees at the PostgreSQL level that a deal can only be owned by an active member of the **same workspace**; removing a member from a workspace automatically nulls `owner_id` on their deals rather than leaving cross-tenant or non-member owners.
- **Soft-Deletion of Associated Records (Consistent with Milestone 1):**
  - When a `Company` is soft-deleted (`CompaniesService.softDelete` / `bulkSoftDelete`), nullify `company_id = NULL` on active `deals` in the same transaction (matching existing `people.company_id` behavior in [companies.service.ts](file:///c:/dev/crm-starter/crm-starter/apps/api/src/workspaces/companies/companies.service.ts#L338-L341)).
  - When a `Person` is soft-deleted (`PeopleService.softDelete` / `bulkSoftDelete`), delete their `deal_people` rows inside the same `withWorkspace` transaction (preventing stale primary flags and contact counts), and filter `deletedAt IS NULL` on hydrated associations.
  - On deal create/update/link, validate all referenced `company_id` and `person_id`s exist in the current workspace with `deleted_at IS NULL` (returning `404`/`400`).
- **Cross-Workspace Prevention:** Enforced redundantly by (1) `WorkspaceMemberGuard`, (2) `withWorkspace` + `FORCE RLS`, (3) composite FKs `(workspace_id, ...)` on `deals` and `deal_people`, and (4) active checks in the service layer.

---

## 9. Kanban Dependencies & Accessibility Strategy

- **Verified Repository State:** `AGENTS.md` mentions `dnd-kit`, **but neither `@dnd-kit/core`, `@dnd-kit/utilities`, nor `@dnd-kit/sortable` is installed** in [apps/web/package.json](file:///c:/dev/crm-starter/crm-starter/apps/web/package.json). Zero dependencies will be installed until explicitly approved.
- **Recommended Option (Approval Requested Before Phase 2E):**
  - Install **`@dnd-kit/core`** and **`@dnd-kit/utilities`** (lightweight, pointer + touch + keyboard sensors, works with scrollable Kanban stage columns and React 18). Within-column card movement uses `@dnd-kit/sortable` or simpler stage-column drop + accessible menu (we recommend `@dnd-kit/core` + `@dnd-kit/utilities` only unless vertical drag reordering inside a column is explicitly requested, keeping bundle size minimal).
- **Alternative (Zero New Dependencies):**
  - Native HTML5 Drag-and-Drop (`draggable`, `onDragStart`, `onDrop`) paired with an accessible stage selector. Downside: fragile touch support, edge-scroll quirks across horizontal Kanban containers, and inconsistent drag-ghost rendering across browsers.
- **Mandatory Keyboard Accessibility (Both Options):**
  - Every `DealCard` includes an accessible **Stage Actions dropdown / `"Move to stage"` menu** (and keyboard shortcuts on focused card + `Space`/`Enter` or `Move to...` submenu) using existing Radix `DropdownMenu` primitives (`components/ui/dropdown-menu.tsx`), allowing full stage transitions and pipeline moves via keyboard alone without mouse dragging.

---

## 10. Revised Database Design Review & ER Diagram

### Revised ER Diagram

```mermaid
erDiagram
  WORKSPACES ||--o{ PIPELINES : "owns"
  WORKSPACES ||--o{ PIPELINE_STAGES : "scopes"
  WORKSPACES ||--o{ DEALS : "scopes"
  WORKSPACES ||--o{ DEAL_PEOPLE : "scopes"
  WORKSPACES ||--o{ DEAL_STAGE_HISTORY : "scopes"
  WORKSPACES ||--o{ WORKSPACE_MEMBERS : "has"
  WORKSPACES ||--o{ COMPANIES : "owns"
  WORKSPACES ||--o{ PEOPLE : "owns"

  PIPELINES ||--o{ PIPELINE_STAGES : "has_stages"
  PIPELINES ||--o{ DEALS : "contains"
  PIPELINE_STAGES ||--o{ DEALS : "current_stage"

  COMPANIES ||--o{ DEALS : "company"
  WORKSPACE_MEMBERS ||--o{ DEALS : "owner"
  USERS ||--o{ DEALS : "created_by"

  DEALS ||--o{ DEAL_PEOPLE : "contacts"
  PEOPLE ||--o{ DEAL_PEOPLE : "deals"

  DEALS ||--o{ DEAL_STAGE_HISTORY : "transitions"
  PIPELINE_STAGES ||--o{ DEAL_STAGE_HISTORY : "previous_stage"
  PIPELINE_STAGES ||--o{ DEAL_STAGE_HISTORY : "new_stage"
  USERS ||--o{ DEAL_STAGE_HISTORY : "actor"
```

### Prerequisite Existing-Table Constraint Fix (Verified Against Migrations)
- **`people`:** Add `ALTER TABLE people ADD CONSTRAINT people_workspace_id_id_unique UNIQUE (workspace_id, id);` (`@@unique([workspaceId, id])` in Prisma) in Phase 2A so `deal_people` can reference `people (workspace_id, id)`.
- **`companies`:** Already has `companies_workspace_id_id_unique UNIQUE (workspace_id, id)` — verified in [20261118000000_init_milestone_1](file:///c:/dev/crm-starter/crm-starter/apps/api/prisma/migrations/20261118000000_init_milestone_1/migration.sql#L87).
- **`workspace_members`:** Already has `PRIMARY KEY (workspace_id, user_id)` — verified in [20261118000000_init_milestone_1](file:///c:/dev/crm-starter/crm-starter/apps/api/prisma/migrations/20261118000000_init_milestone_1/migration.sql#L52).

### Table-by-Table Specification

#### 1. `pipelines`
- **Fields:** `id uuid DEFAULT gen_random_uuid()`, `workspace_id uuid NOT NULL`, `name text NOT NULL`, `description text NULL`, `is_default boolean NOT NULL DEFAULT false`, `created_by uuid NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`, `deleted_at timestamptz NULL`.
- **PK:** `(id)`.
- **FKs:** `workspace_id -> workspaces(id) ON DELETE CASCADE`, `created_by -> users(id) ON DELETE RESTRICT`.
- **Unique Constraints / Partial Unique Indexes:**
  - `CONSTRAINT pipelines_workspace_id_id_unique UNIQUE (workspace_id, id)`
  - `CREATE UNIQUE INDEX pipelines_workspace_name_unique_idx ON pipelines (workspace_id, lower(name)) WHERE deleted_at IS NULL;`
  - `CREATE UNIQUE INDEX pipelines_single_default_idx ON pipelines (workspace_id) WHERE is_default = true AND deleted_at IS NULL;`
- **Checks:** `CHECK (length(trim(name)) BETWEEN 1 AND 120)`.
- **Indexes:** `(workspace_id, deleted_at, created_at)`.
- **Soft Delete:** Sets `deleted_at = now()`, `is_default = false`; requires reassigning active deals if `dealCount > 0`.
- **RLS Policy:** `ENABLE + FORCE ROW LEVEL SECURITY`; `tenant_isolation_policy` (`workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid`).
- **Grants:** `crm_app`: `SELECT, INSERT, UPDATE, DELETE`; `crm_owner`: table owner (all privileges / DDL).

#### 2. `pipeline_stages`
- **Fields:** `id uuid DEFAULT gen_random_uuid()`, `workspace_id uuid NOT NULL`, `pipeline_id uuid NOT NULL`, `name text NOT NULL`, `description text NULL`, `position integer NOT NULL`, `color text NOT NULL DEFAULT 'gray'`, `stage_type pipeline_stage_type NOT NULL DEFAULT 'open'`, `probability smallint NOT NULL DEFAULT 0`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`, `deleted_at timestamptz NULL`.
- **PK:** `(id)`.
- **FKs:** `workspace_id -> workspaces(id) ON DELETE CASCADE`, `(workspace_id, pipeline_id) -> pipelines(workspace_id, id) ON DELETE CASCADE`.
- **Unique Constraints / Partial Unique Indexes:**
  - `CONSTRAINT pipeline_stages_workspace_id_id_unique UNIQUE (workspace_id, id)`
  - `CONSTRAINT pipeline_stages_workspace_pipeline_id_unique UNIQUE (workspace_id, pipeline_id, id)`
  - `CREATE UNIQUE INDEX pipeline_stages_name_unique_idx ON pipeline_stages (workspace_id, pipeline_id, lower(name)) WHERE deleted_at IS NULL;`
- **Checks:**
  - `CHECK (probability >= 0 AND probability <= 100)`
  - `CHECK (stage_type <> 'won' OR probability = 100)`
  - `CHECK (stage_type <> 'lost' OR probability = 0)`
  - `CHECK (position >= 0)`
  - `CHECK (length(trim(name)) BETWEEN 1 AND 100)`
- **Indexes:** `(workspace_id, pipeline_id, deleted_at, position)`.
- **Soft Delete:** Sets `deleted_at = now()`; requires reassigning active deals in stage if `dealCount > 0`; physical delete blocked by `ON DELETE RESTRICT` on `deals` and `deal_stage_history`.
- **RLS Policy:** `ENABLE + FORCE ROW LEVEL SECURITY`; `tenant_isolation_policy` on `workspace_id`.
- **Grants:** `crm_app`: `SELECT, INSERT, UPDATE, DELETE`; `crm_owner`: owner.

#### 3. `deals`
- **Fields:** `id uuid DEFAULT gen_random_uuid()`, `workspace_id uuid NOT NULL`, `pipeline_id uuid NOT NULL`, `stage_id uuid NOT NULL`, `name text NOT NULL`, `amount numeric(18,4) NULL`, `currency char(3) NOT NULL DEFAULT 'USD'`, `expected_close_date date NULL`, `closed_at timestamptz NULL`, `stage_entered_at timestamptz NOT NULL DEFAULT now()`, `description text NULL`, `loss_reason text NULL`, `position integer NOT NULL DEFAULT 0`, `version integer NOT NULL DEFAULT 1`, `company_id uuid NULL`, `owner_id uuid NULL`, `created_by uuid NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`, `deleted_at timestamptz NULL`.
- **PK:** `(id)`.
- **FKs:**
  - `workspace_id -> workspaces(id) ON DELETE CASCADE`
  - `(workspace_id, pipeline_id) -> pipelines(workspace_id, id) ON DELETE RESTRICT`
  - `(workspace_id, pipeline_id, stage_id) -> pipeline_stages(workspace_id, pipeline_id, id) ON DELETE RESTRICT`
  - `(workspace_id, company_id) -> companies(workspace_id, id) ON DELETE SET NULL (company_id)`
  - `(workspace_id, owner_id) -> workspace_members(workspace_id, user_id) ON DELETE SET NULL (owner_id)`
  - `created_by -> users(id) ON DELETE RESTRICT`
- **Unique Constraints:** `CONSTRAINT deals_workspace_id_id_unique UNIQUE (workspace_id, id)`.
- **Checks:**
  - `CHECK (amount IS NULL OR amount >= 0)`
  - `CHECK (currency ~ '^[A-Z]{3}$')`
  - `CHECK (version >= 1)`
  - `CHECK (length(trim(name)) BETWEEN 1 AND 200)`
- **Indexes:**
  - `(workspace_id, pipeline_id, deleted_at, stage_id, position)` — Kanban column queries & sorting
  - `(workspace_id, deleted_at, expected_close_date)` — Expected close forecasts
  - `(workspace_id, deleted_at, closed_at)` — Won/lost reporting
  - `(workspace_id, company_id)` — Company detail page lookup
  - `(workspace_id, owner_id)` — Owner filters
  - `(workspace_id, deleted_at, created_at DESC)` — Table default sort
- **Soft Delete:** Sets `deleted_at = now()`; excluded from list, Kanban, metrics, and search queries.
- **RLS Policy:** `ENABLE + FORCE ROW LEVEL SECURITY`; `tenant_isolation_policy` on `workspace_id`.
- **Grants:** `crm_app`: `SELECT, INSERT, UPDATE, DELETE`; `crm_owner`: owner.

#### 4. `deal_people`
- **Fields:** `workspace_id uuid NOT NULL`, `deal_id uuid NOT NULL`, `person_id uuid NOT NULL`, `is_primary boolean NOT NULL DEFAULT false`, `role text NULL`, `created_by uuid NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`.
- **PK:** `(workspace_id, deal_id, person_id)`.
- **FKs:**
  - `workspace_id -> workspaces(id) ON DELETE CASCADE`
  - `(workspace_id, deal_id) -> deals(workspace_id, id) ON DELETE CASCADE`
  - `(workspace_id, person_id) -> people(workspace_id, id) ON DELETE CASCADE`
  - `created_by -> users(id) ON DELETE RESTRICT`
- **Unique Constraints / Indexes:**
  - `CREATE UNIQUE INDEX deal_people_single_primary_idx ON deal_people (workspace_id, deal_id) WHERE is_primary = true;`
  - `CREATE INDEX deal_people_workspace_person_idx ON deal_people (workspace_id, person_id);`
- **Checks:** `CHECK (role IS NULL OR length(trim(role)) <= 80)`.
- **Soft Delete Behavior:** Join rows are removed when unlinked or when parent `Person` is soft-deleted; when a `Deal` is soft-deleted, queries filter `deal.deleted_at IS NULL`.
- **RLS Policy:** `ENABLE + FORCE ROW LEVEL SECURITY`; `tenant_isolation_policy` on `workspace_id`.
- **Grants:** `crm_app`: `SELECT, INSERT, UPDATE, DELETE`; `crm_owner`: owner.

#### 5. `deal_stage_history`
- **Fields:** `id uuid DEFAULT gen_random_uuid()`, `workspace_id uuid NOT NULL`, `deal_id uuid NOT NULL`, `pipeline_id uuid NOT NULL`, `previous_stage_id uuid NULL`, `new_stage_id uuid NOT NULL`, `actor_user_id uuid NOT NULL`, `changed_at timestamptz NOT NULL DEFAULT now()`, `reason text NULL`, `metadata jsonb NULL`.
- **PK:** `(id)`.
- **FKs:**
  - `workspace_id -> workspaces(id) ON DELETE CASCADE`
  - `(workspace_id, deal_id) -> deals(workspace_id, id) ON DELETE CASCADE`
  - `(workspace_id, pipeline_id) -> pipelines(workspace_id, id) ON DELETE RESTRICT`
  - `(workspace_id, previous_stage_id) -> pipeline_stages(workspace_id, id) ON DELETE RESTRICT`
  - `(workspace_id, new_stage_id) -> pipeline_stages(workspace_id, id) ON DELETE RESTRICT`
  - `actor_user_id -> users(id) ON DELETE RESTRICT`
- **Unique Constraints:** Primary key `(id)` only.
- **Checks:** `CHECK (previous_stage_id IS NULL OR previous_stage_id <> new_stage_id)`.
- **Indexes:**
  - `(workspace_id, deal_id, changed_at DESC)` — Deal detail timeline
  - `(workspace_id, pipeline_id, new_stage_id, changed_at)` — Conversion & stage velocity queries
- **Soft Delete Behavior:** Immutable audit ledger (no `deleted_at`); hidden when parent `deal` is soft-deleted.
- **RLS Policy:** `ENABLE + FORCE ROW LEVEL SECURITY`; `tenant_isolation_policy` on `workspace_id`.
- **Grants:** `crm_app`: **`SELECT, INSERT` ONLY** (no `UPDATE` or `DELETE`); `crm_owner`: owner.

---

## 11. Implementation Sequencing & Phase Specifications

### Sequence Justification
Phases **2A -> 2B -> 2C -> 2D -> 2E -> 2F -> 2G -> 2H** follow strict dependency order: schema & shared contracts first (`2A`), admin pipeline config API (`2B`), deals & immutable history API (`2C`), admin pipeline settings UI (`2D`), Kanban & deal creation UI (`2E`), Deal detail page (`2F`), then cross-record Notes/Tasks/Activity (`2G`) and Saved Views/Dashboard (`2H`). Each phase is independently testable and shippable. (A prerequisite UUID-regex alignment PR should precede Phase 2A.)

---

### Prerequisite 0: UUID Validation Consistency
- **Scope:** Unify UUID regex across `record-query.builder.ts`, `prisma/context.ts`, and `common/utils/uuid.ts` to support RFC 4122/9562 UUIDs including UUIDv7.
- **Files:** `packages/shared` (optional helper) or `apps/api/src/common/utils/uuid.ts`, `apps/api/src/prisma/context.ts`, `apps/api/src/workspaces/common/record-query.builder.ts`.
- **Dependencies:** None.
- **Acceptance Criteria:** UUIDv4 and UUIDv7 pass in guards, `withUser`/`withWorkspace`, and record query filters; malformed/invalid-variant UUIDs return `400` / error.
- **Tests:** Unit tests for `isValidUuid`, `validateUuid`, and filter UUID validation.
- **Completion Conditions:** `pnpm lint`, `pnpm typecheck`, `@crm/api` & `@crm/shared` tests green.

---

### Phase 2A: Database Schema, Migration, RLS and Shared Schemas
- **Scope:** Prisma models + forward-only SQL migration (`people_workspace_id_id_unique`, `pipeline_stage_type`, 5 new tables, composite FKs, `CHECK` constraints, partial unique indexes, `FORCE RLS`, `crm_app` grants, `create_workspace` default pipeline update, existing workspace backfill) + `@crm/shared` Zod schemas (`pipelines.ts`, `deals.ts`, `CURRENCY_DECIMALS`).
- **Files / Modules:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/<ts>_milestone_2_deals_pipelines/migration.sql`, `apps/api/prisma/seed.ts`, `packages/shared/src/schemas/{pipelines.ts,deals.ts,currency.ts}`, `packages/shared/src/index.ts`.
- **Dependencies:** Milestone 1 + Prerequisite 0.
- **Acceptance Criteria:** Migration deploys cleanly on empty and seeded DB; `create_workspace` atomically provisions default pipeline + 6 stages; `NUMERIC(18,4)` and `CURRENCY_DECIMALS` schemas validate 0/2/3-decimal amounts.
- **Unit Tests:** `@crm/shared` Vitest specs for currency precision (JPY 0-dec, USD 2-dec, KWD 3-dec), probability (`won=100`, `lost=0`), and deal/pipeline payload validation.
- **Integration Tests:** Real Postgres constraint tests verifying `people_workspace_id_id_unique`, single default pipeline partial index, `deal_people_single_primary_idx`, `create_workspace` default pipeline creation, and `ON DELETE SET NULL` on `company_id`/`owner_id`.
- **Security Tests:** Extend `tenant-isolation.spec.ts` proving unset `app.workspace_id` returns 0 rows across all 5 tables, cross-workspace FKs fail at SQL level, and `crm_app` receives permission denied on `UPDATE`/`DELETE` to `deal_stage_history`.
- **Completion Conditions:** `pnpm db:migrate` + `pnpm db:seed` + `pnpm lint` + `pnpm typecheck` + shared & API RLS tests pass.

---

### Phase 2B: Pipeline Management & Metrics API
- **Scope:** `PipelinesModule` (`PipelinesController`, `PipelinesService`): pipeline CRUD, default pipeline locking/switching, stage CRUD + reorder, safe pipeline/stage archiving (`409` vs atomic reassignment with history), and SQL-aggregated `GET /pipelines/:id/metrics` (multi-currency buckets, won actual vs weighted & expected-closing forecasts, conversion rates).
- **Files / Modules:** `apps/api/src/workspaces/pipelines/{pipelines.controller.ts,pipelines.service.ts,pipeline-metrics.query.ts}`, `apps/api/src/workspaces/workspaces.module.ts`.
- **Dependencies:** Phase 2A.
- **Acceptance Criteria:** `owner`/`admin` manage pipelines & stages; any member reads pipelines & metrics; metrics match exact `NUMERIC` formulas grouped by currency without float rounding errors.
- **Unit Tests:** Metrics SQL builder & currency rounding unit specs.
- **Integration Tests:** Jest E2E specs for pipeline CRUD, stage reorder, concurrent `is_default` updates, `409` on deleting pipeline/stage with active deals, atomic reassignment preserving `deal_stage_history`, and multi-currency metrics accuracy.
- **Security Tests:** Plain `member` receives `403` on all pipeline/stage write routes; Workspace A token cannot read/modify/delete Workspace B pipelines or reassign deals across workspaces.
- **Completion Conditions:** Jest E2E + unit suites, `lint`, `typecheck`, `build` green.

---

### Phase 2C: Deals API, Associations and Stage History
- **Scope:** `DealsModule` (`DealsController`, `DealsService`, parameterized `deal-query.builder.ts`): Deals CRUD + list/search/filter/sort/pagination + bulk soft delete (max 100), `POST /deals/:id/move` (optimistic `version` lock, `closed_at`/`stage_entered_at`, immutable `deal_stage_history`), `deal_people` link/unlink/primary contact management, `GET /deals/:id/history`, and `CompaniesService`/`PeopleService` soft-delete cleanup hooks for deals.
- **Files / Modules:** `apps/api/src/workspaces/deals/{deals.controller.ts,deals.service.ts,deal-query.builder.ts}`, `apps/api/src/workspaces/companies/companies.service.ts`, `apps/api/src/workspaces/people/people.service.ts`, `apps/api/src/workspaces/workspaces.module.ts`.
- **Dependencies:** Phase 2A + Phase 2B.
- **Acceptance Criteria:** Deals support company (1:N), people (M:N + single primary), workspace-member owner, cross-pipeline moves with required target stage, soft deletion, and immutable history timeline.
- **Unit Tests:** `deal-query.builder` whitelist & injection immunity tests.
- **Integration Tests:** Jest E2E specs for deal CRUD, company/people/owner linking, cross-pipeline move, `closed_at` set/clear lifecycle, concurrent `POST /move` returning `409 STALE_VERSION` with zero duplicate history rows, and soft-delete cleanup when company/person is deleted.
- **Security Tests:** Cross-workspace tests attempting to assign Workspace B `company_id`, `person_id`, `owner_id`, `pipeline_id`, or `stage_id`, plus SQL injection tests in deal search/sort/filters.
- **Completion Conditions:** All `@crm/api` unit + E2E tests, `lint`, `typecheck`, `build` pass.

---

### Phase 2D: Pipeline Management UI
- **Scope:** `PipelineSettingsPage` (`/w/:slug/settings/pipelines`), `Sidebar` link, `PipelineDialog`, `StageEditorList` (reorder up/down, color selector, `open`/`won`/`lost` type, probability `0..100` locked for won/lost), `PipelineDeleteDialog` (reassignment selector when deals exist), and `apiEndpoints.pipelines` / `pipelineStages`.
- **Files / Modules:** `apps/web/src/features/pipelines/*`, `apps/web/src/lib/api-client.ts`, `apps/web/src/app/{router.tsx,layout/Sidebar.tsx}`.
- **Dependencies:** Phase 2B.
- **Acceptance Criteria:** Admins/owners can create/edit/default/delete pipelines and add/edit/reorder/archive stages; members see a read-only view; 409 reassignment prompts show active deal counts and target pickers.
- **Unit / Component Tests:** Vitest tests for member read-only gating, probability lock on `won`/`lost`, and safe deletion reassignment flow.
- **Integration Tests:** Mocked API client path & Zod response schema parsing tests.
- **Security Tests:** UI hides/disables mutations for `member`; direct API calls remain enforced server-side.
- **Completion Conditions:** `@crm/web` tests, `lint`, `typecheck`, `build` pass + browser check.

---

### Phase 2E: Kanban Board, Metrics Bar & Deal Creation
- **Scope:** `DealsPage` (`/w/:slug/deals`) with pipeline switcher, `PipelineMetricsSummary` (Won Actual vs Weighted/Expected Closing Forecast grouped by currency), `DealsKanbanBoard` (per-stage paginated columns with "Load more" for scalability, drag-and-drop via approved `@dnd-kit/core` + accessible keyboard `"Move to stage"` menu), `DealsTableView` (reusing `RecordTable`), `CreateDealDialog`, `Sidebar` + `CommandMenu` (`"Create deal"` + deal search).
- **Files / Modules:** `apps/web/package.json` (if `@dnd-kit` approved), `apps/web/src/features/deals/*`, `apps/web/src/features/command-menu/CommandMenu.tsx`, `apps/web/src/app/{router.tsx,layout/Sidebar.tsx}`, `apps/web/src/lib/api-client.ts`.
- **Dependencies:** Phase 2C + Phase 2D + dependency approval (`@dnd-kit/core`, `@dnd-kit/utilities`).
- **Acceptance Criteria:** Switching pipelines updates columns and metrics; dragging or keyboard-moving a card optimistically moves it and rolls back with toast on `409`/`403`/`500`; multi-currency metrics render separate currency summaries; loading/empty/error states implemented.
- **Unit / Component Tests:** Optimistic move + rollback on `409`, keyboard stage move without mouse, multi-currency metric rendering, and empty/error states.
- **Integration Tests:** Query-key workspace isolation (`['workspace', workspaceId, ...]`) and cache invalidation checks.
- **Security Tests:** Plain-text XSS rendering check on deal names/descriptions; no cross-workspace query key collisions.
- **Completion Conditions:** `@crm/web` tests, `lint`, `typecheck`, `build` pass + Chrome verification (light/dark themes, two workspaces).

---

### Phase 2F: Deal Detail Pages & Cross-Links
- **Scope:** `DealDetailPage` (`/w/:slug/deals/:id`) with top stage progress bar (clickable stage change + `expected_version`), inline-editable deal fields (amount + currency selector respecting 0/2/3 decimals, close date, description, owner selector, `CompanyPicker`), `DealPeoplePicker` (multi-contact add/remove + toggle primary contact), `DealStageHistoryPanel` in the right side panel, and Deals sections on `PersonDetailPage` and `CompanyDetailPage`.
- **Files / Modules:** `apps/web/src/features/deals/{DealDetailPage.tsx,DealPeoplePicker.tsx,DealStageHistoryPanel.tsx}`, `apps/web/src/features/people/PersonDetailPage.tsx`, `apps/web/src/features/companies/CompanyDetailPage.tsx`, `apps/web/src/app/router.tsx`.
- **Dependencies:** Phase 2C + Phase 2E.
- **Acceptance Criteria:** Inline edits save with rollback on error; stage history displays actor, timestamps, point-in-time stage names, and reasons; Person and Company pages link cleanly to associated deals.
- **Unit / Component Tests:** Primary contact toggle, currency precision input validation, stage bar move + version conflict toast, history panel rendering.
- **Integration Tests:** Linked deal list rendering on Company/Person detail views.
- **Security Tests:** Navigating to another workspace's deal ID displays friendly 404/not-found without leaking data.
- **Completion Conditions:** `@crm/web` tests, `lint`, `typecheck`, `build` pass + Chrome verification.

---

### Phase 2G: Notes, Tasks and Activity Timeline
- **Scope:** New RLS-forced tables (`notes`, `tasks`, `activity_events` / unified read model combining `deal_stage_history` + notes + tasks), shared Zod schemas, APIs under `/api/v1/workspaces/:workspaceId/{notes,tasks,activities}`, and replacing the right-side panel placeholders on `PersonDetailPage`, `CompanyDetailPage`, and `DealDetailPage` plus a Workspace Tasks page (`/w/:slug/tasks`).
- **Files / Modules:** New Prisma migration + `notes`/`tasks` modules in `apps/api/src/workspaces/`, `packages/shared`, `apps/web/src/features/{notes,tasks,activity}/`, detail pages.
- **Dependencies:** Phase 2F (recommended after Deals/Detail pages are stable).
- **Acceptance Criteria:** Members can create/edit/delete notes and tasks linked to People, Companies, or Deals; activity timeline merges immutable `deal_stage_history` and notes/tasks chronologically.
- **Unit / Integration / Security Tests:** Shared Zod tests, real Postgres `FORCE RLS` & cross-workspace isolation tests, UI tests for note/task creation and timeline rendering.
- **Completion Conditions:** Full monorepo lint/typecheck/test/build + browser QA.

---

### Phase 2H: Saved Views and Sales Dashboard
- **Scope:** `saved_views` RLS-forced table (personal & workspace-shared filter/sort/column presets for People, Companies, Deals), Dashboard page (`/w/:slug/dashboard`) aggregating server-side sales metrics, pipeline funnel conversion charts, closing-this-month forecast, and open tasks summary.
- **Files / Modules:** New Prisma migration + `saved-views` & `dashboard` modules in `apps/api`, `packages/shared`, `apps/web/src/features/{views,dashboard}/`.
- **Dependencies:** Phase 2E + Phase 2G.
- **Acceptance Criteria:** Users can save, load, and delete filter/column presets per object; Dashboard renders multi-currency metrics, actual vs forecast revenue, and conversion funnels cleanly in light/dark themes.
- **Unit / Integration / Security Tests:** Shared schema tests, SQL dashboard aggregation & RLS tests (user-private vs shared views), UI tests for view persistence and dashboard rendering.
- **Completion Conditions:** Full monorepo lint/typecheck/test/build + end-to-end browser QA.

---

## 12. Milestone 1 Closeout Section

Milestone 1 files were **not modified** during this Milestone 2 design review. Current closeout status:

- **Automated Checks Passed:**
  - After the latest `RecordTable.tsx` column-alignment fix: `pnpm --filter @crm/web test` (**13/13 files, 59/59 tests**, including `column-alignment.test.tsx`), `pnpm lint` (**4/4 tasks**), `pnpm typecheck` (**4/4 tasks**), `pnpm --filter @crm/web build` (**passed**).
  - Prior to the `RecordTable.tsx`-only edit (with Docker Postgres `5433` & Redis `6379` healthy and `pnpm db:setup` green): `pnpm --filter @crm/api test` (**6/6 suites, 93/93 tests**, including `tenant-isolation.spec.ts` and `records-e2e.spec.ts`), `pnpm --filter @crm/shared test` (**2/2 files, 11/11 tests**), and full `pnpm build` (**3/3 tasks**).
- **Browser Checks Still Outstanding:**
  - Automated Chrome DevTools attachment failed with `DevToolsActivePort ENOENT`, so **live browser verification has not been completed** by the agent for Step 1E Phase 2 UI flows (login as `alice@acme.com`, People/Companies tables, inline editing & keyboard grid navigation, `RecordTable` visual header/body column alignment, Person-Company linking, detail pages, bulk delete dialog, Custom Fields settings, Command Menu, light/dark themes, empty workspace signup, and cross-workspace isolation).
- **Uncommitted Working Tree Changes:**
  - `apps/api/src/workspaces/common/record-query.builder.ts` (UUID regex fix), `apps/api/src/workspaces/records-e2e.spec.ts` (UUIDv7 test), `apps/web/package.json`, `pnpm-lock.yaml`, `apps/web/src/app/layout/Sidebar.tsx`, `apps/web/src/app/operational-fixes.test.tsx`, `apps/web/src/app/router.tsx`, `apps/web/src/features/command-menu/CommandMenu.tsx`, `apps/web/src/lib/{api-client.ts,api-client.test.ts,query-client.ts}`, plus untracked `apps/web/src/features/{companies,fields,people,records,settings}/`.
- **Gate Before Formally Closing Milestone 1:**
  1. Complete manual (or re-attached Chrome DevTools) browser verification of all Step 1E Phase 2 flows and the `RecordTable` column-alignment fix at `http://localhost:5173/`.
  2. Re-run `pnpm lint`, `pnpm typecheck`, `npx turbo run test --concurrency=1`, and `pnpm build` once any browser-discovered fixes (if needed) are applied.
  3. Commit and push Step 1E Phase 2 changes (by repo owner).

---

## 13. Open Design Decisions Summary

1. **Approve installing `@dnd-kit/core` and `@dnd-kit/utilities`** (when reaching Phase 2E), or confirm native HTML5 DnD + accessible stage menu only.
2. **Approve deferring Deal `custom_fields`** (`field_object_type` extension) until after Phase 2F (or as a separate Milestone 2.1 step) so Phases 2A–2F ship cleanly.
3. **Approve `people_workspace_id_id_unique`** addition in Phase 2A migration (required for `deal_people` composite FK) and **Prerequisite 0** (unifying `UUID_REGEX` across `context.ts`, `uuid.ts`, and `record-query.builder.ts`).

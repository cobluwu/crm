# Milestone 2 — Phase 2G: Notes, Tasks & Activity Implementation Plan (Revised v2)

**Status:** Revised architectural plan with tightened soft-delete/restore semantics, actor retention policy, strict cursor ordering, and task permission rules — **awaiting explicit authorization for Subphase 2G.1.**

---

## 1. Existing Architecture & Verified Capabilities

All statements in this section reflect verified repository source files as of Phase 2F completion.

### 1.1 Database, RLS & Migration Conventions
- **Roles & connection model (`20261118000000_init_milestone_1`, `apps/api/src/prisma/prisma.service.ts`):**
  - Migrations run as owner (`MIGRATION_DATABASE_URL` / `crm_owner`).
  - Runtime queries execute via `PrismaService` (`DATABASE_URL`) as `crm_app` (non-owner, non-superuser, no `BYPASSRLS`).
- **Tenant isolation (`apps/api/src/prisma/context.ts`):**
  - `withWorkspace(prisma, { userId, workspaceId }, fn)` validates UUIDs, sets `app.user_id`, verifies membership via `is_workspace_member(workspace_id, user_id)`, throws if non-member, and sets `app.workspace_id` transaction-locally (`set_config(..., true)`).
  - Every tenant table (`companies`, `people`, `field_definitions`, `pipelines`, `pipeline_stages`, `deals`, `deal_people`, `deal_stage_history`) has `workspace_id uuid NOT NULL`, `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, and fail-closed policy:
    ```sql
    workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
    ```
  - Composite unique constraints (`@@unique([workspaceId, id])` on `companies`, `people`, `pipelines`, `pipeline_stages`, `deals`) and composite foreign keys `(workspace_id, <fk_id>)` prevent cross-workspace references at the DB layer.
  - Append-only audit tables (`deal_stage_history`) grant only `SELECT, INSERT` to `crm_app` (no `UPDATE` or `DELETE` grants).
  - Soft-delete (`deleted_at timestamptz`) is used on `companies`, `people`, `deals`, `pipelines`, and `pipeline_stages`.
  - `deals` uses `version integer NOT NULL DEFAULT 1` for optimistic locking (`expected_version`).

### 1.2 Backend Controllers, Services & Guards
- **Guards (`apps/api/src/workspaces/guards/`):** `AuthGuard` -> `WorkspaceMemberGuard` (attaches `req.user` and `req.workspaceRole`) -> optional `RolesGuard`.
- **Validation & error envelope:** Zod schemas from `@crm/shared` at controller boundaries; errors shaped `{ "error": { "code", "message", "details?" } }`.
- **Existing Deal History (`DealsService`, `20261125000003_deal_stage_history_cross_pipeline`):** `deal_stage_history` is the authoritative immutable log of stage/pipeline transitions (`deal_created`, `deal_moved`, `pipeline_stage_reassigned`, etc.).

### 1.3 Frontend Architecture
- **Record detail pages:**
  - `DealDetailPage` (`/w/:workspaceSlug/deals/:id`): two-column layout (`md:grid-cols-3`: 2/3 main column + 1/3 right column) with `DealPropertiesCard`, `DealContactsCard`, and `DealStageHistoryPanel`.
  - `PersonDetailPage` (`/w/:workspaceSlug/people/:id`) and `CompanyDetailPage` (`/w/:workspaceSlug/companies/:id`): two-column layout (`md:grid-cols-3`) with 1/3 right-hand placeholder tabs for `"Notes"` and `"Activity"`.
- **Shared primitives & patterns:** `Dialog`, `ConfirmDialog`, `DropdownMenu`, `Badge`, `Button`, `Input`, `Skeleton`, `ToastProvider`, `Tooltip`, `useWorkspaceMembersLookup` (`GET /members` + `"Former workspace member"` fallback), `clearWorkspaceCache(activeWorkspace?.id)`, and `tokens.css` Light/Dark tokens.

---

## 2. Notes Data Model & Lifecycle

### 2.1 Explicit Nullable Composite Foreign Keys on `notes`
A single `notes` table with three nullable record foreign-key columns (`deal_id`, `person_id`, `company_id`) and a database `CHECK` constraint enforcing **exact-one-target** ownership:

```sql
CONSTRAINT notes_single_target_check CHECK (
  ((deal_id IS NOT NULL)::int + (person_id IS NOT NULL)::int + (company_id IS NOT NULL)::int) = 1
)
```

Each target uses a composite foreign key `(workspace_id, <target>_id)` referencing `(workspace_id, id)` on `deals`, `people`, or `companies` with `ON DELETE CASCADE`.

### 2.2 Editor & Deletion Choice
- **Plain text:** `body` (`1..10,000` chars), rendered as plain text with `whitespace-pre-wrap` (zero rich-text dependency, zero XSS risk).
- **Soft delete:** `deleted_at timestamptz` preserves user-authored content and keeps `activity_events.note_id` referentially intact.

---

## 3. Tasks Data Model & Lifecycle

### 3.1 First-Class `tasks` Table with Optional Composite Record Links
- **Core fields:** `id`, `workspace_id`, `title` (`1..200` chars), `description` (`0..5000` chars, nullable), `status` (`'open' | 'completed'`), `priority` (`'low' | 'medium' | 'high' | 'urgent'`), `due_date` (`DATE`, nullable), `due_at` (`TIMESTAMPTZ`, nullable), `completed_at` (`TIMESTAMPTZ`, nullable), `completed_by` (`uuid`, nullable), `version` (`int DEFAULT 1`), `created_by`, `created_at`, `updated_at`, `deleted_at`.
- **Assignee:** `assignee_id` (`uuid`, nullable) with composite FK `(workspace_id, assignee_id) REFERENCES workspace_members(workspace_id, user_id) ON DELETE SET NULL (assignee_id)`.
- **Record associations:** Optional nullable composite FKs `deal_id`, `person_id`, `company_id` (`ON DELETE CASCADE`). Allowing `0`, `1`, or multiple entity FKs supports record-scoped tasks, multi-linked tasks (e.g. Deal + Person), and standalone workspace tasks for a future workspace-wide task list.
- **Due-date & timezone semantics:**
  - `due_date` (`@db.Date`, `YYYY-MM-DD`) avoids timezone day-shifts on date-only tasks.
  - `due_at` (`@db.Timestamptz`) is populated only when a due time is specified (`CHECK (due_at IS NULL OR due_date IS NOT NULL)`).
  - Overdue logic: `status = 'open'` and `(due_at IS NOT NULL AND due_at < now()) OR (due_at IS NULL AND due_date < current_local_date)`.
- **Completion, reopening & concurrency:**
  - `POST /tasks/:id/complete` and `POST /tasks/:id/reopen` require `expected_version`, lock the row (`FOR UPDATE`), enforce valid state transitions (`open -> completed`, `completed -> open`, returning `409 INVALID_STATE_TRANSITION` if already in target state), increment `version`, and emit `task_completed` / `task_reopened` inside the same transaction.
  - `PATCH /tasks/:id` and `DELETE /tasks/:id` also require `expected_version` (`409 STALE_VERSION`).
- **Workspace-wide task list scope (Approved):**
  - The `/w/:workspaceSlug/tasks` UI route is **deferred** from Phase 2G.
  - The filterable `GET /workspaces/:workspaceId/tasks` endpoint (`assignee_id`, `status`, `priority`, `deal_id`, `person_id`, `company_id`, `overdue`, `include_archived_parents`) and `(workspace_id, deleted_at, status, due_date)` indexes are implemented in Phase 2G.

---

## 4. Activity Timeline Architecture & Refinements

### 4.1 Append-Only `activity_events` + Query-Time Merge with `deal_stage_history`
- `deal_stage_history` remains the sole authoritative source for stage transitions; stage changes are **never** duplicated into `activity_events`.
- `DealsService.update` emits an `activity_events` row (`event_type = 'deal_updated'`) inside the same `withWorkspace` transaction **only** when one or more of the 7 approved fields actually change: `name`, `amount`, `currency`, `expected_close_date`, `owner_id`, `company_id`, `loss_reason`. Changes solely to `position` or `description` do **not** emit `deal_updated` events.
- Notes (user-authored, editable/soft-deletable), Tasks (user-authored actionable work items), and Activity Events (system-generated immutable log) remain distinct concepts in separate tables and UI panels.

### 4.2 Refinement 1: Soft-Deleted Parent Records & Restore Semantics
PostgreSQL `ON DELETE CASCADE` runs **only** on physical SQL `DELETE` (e.g. workspace deletion), **not** on application soft deletes (`deleted_at = now()`).

| Scenario | Behavior |
|---|---|
| **Restoring a soft-deleted parent** | Because `notes`, `tasks`, and `activity_events` rows are **never** deleted or mutated when a Deal, Person, or Company is soft-deleted, clearing `deleted_at = NULL` on the parent immediately makes all previously associated notes, tasks, and activity events accessible again with zero data loss or backfill. |
| **Notes whose only parent is soft-deleted** | Preserved intact (`notes.deleted_at` untouched). `GET /notes`, `POST /notes`, `PATCH /notes/:id`, and `DELETE /notes/:id` verify the parent has `deleted_at IS NULL` (`404 Not Found` while parent is soft-deleted) so notes are neither exposed as accessible orphans nor destroyed. |
| **Tasks linked to multiple records when one parent is soft-deleted** | The task remains active (`tasks.deleted_at IS NULL`) and fully accessible on any remaining active linked record (e.g. still visible on an active Person after the Deal is soft-deleted) and in `GET /tasks`. Task link summaries hydrate active parents only (`deal: parent.deletedAt ? null : { id, name }`, plus `archivedLinks: { deal?: boolean, person?: boolean, company?: boolean }`) so UI never renders dead 404 links. `PATCH /tasks/:id` allows editing other fields or clearing a deleted link (`null`), while rejecting newly linking to a soft-deleted record (`400 Bad Request`). |
| **Tasks linked exclusively to a soft-deleted record** | Preserved intact (`tasks.deleted_at IS NULL`). Record-scoped `GET /tasks?deal_id=...` returns `404` while the parent is soft-deleted. Workspace-wide `GET /tasks` includes a `include_archived_parents` query flag (default `false` for future active-only views, `true` for recovery/audit) and re-exposes the task on the parent automatically if the parent is restored. |
| **Hard delete** | Occurs only on workspace cascade deletion; PostgreSQL `ON DELETE CASCADE` removes `notes`, `tasks`, and `activity_events` cleanly. |

### 4.3 Refinement 2: Activity Actor Retention
- Removing a workspace member deletes their `workspace_members` row while leaving `users` intact; deleting a global `users` row sets `activity_events.actor_user_id = NULL` via `ON DELETE SET NULL`.
- **Non-identifying display-name snapshot (`actor_display_name text`):**
  - At event creation, `activity_events.actor_display_name` stores the acting user's display name (`User.name`, **no email or credentials**).
  - **UI/API resolution order:**
    1. If `actorUserId` matches an active member in workspace-scoped `GET /members` -> render live `member.user.name`.
    2. Else if `actorDisplayName` is non-null -> render `<actorDisplayName> (Former member)`.
    3. Else -> render `"Former workspace member"`.
  - Preserves historical readability after workspace removal or user account deletion without retaining unnecessary personal information (email/PII) or leaking cross-workspace member lists.

### 4.4 Refinement 3: Merged Timeline Pagination (Strict Keyset Cursor)
For `GET /activity?entity_type=deal|person|company&entity_id=:uuid&filter=all|stage|notes_tasks&limit=25&cursor=...`:
- **Strict lexicographic total ordering:** `ORDER BY occurred_at DESC, source DESC, id DESC` where `source` is `'activity_event'` or `'stage_history'`.
- **Versioned cursor payload:** Base64url-encoded JSON `{ v: 1, occurredAt: string, source: 'activity_event' | 'stage_history', id: string }`.
  - Validated with strict Zod schema (`activityCursorSchema`, `v: z.literal(1)`, ISO-8601 UTC timestamp, `canonicalUuidSchema`).
  - Malformed base64/JSON, tampered fields, or unsupported `v !== 1` return `400 Bad Request` (`INVALID_CURSOR`).
- **Keyset `UNION ALL` SQL (exact match between predicate and `ORDER BY`):**
  ```sql
  SELECT * FROM (
    SELECT id, 'activity_event'::text AS source, event_type::text AS event_type,
           actor_user_id, actor_display_name, occurred_at, deal_id, person_id,
           company_id, note_id, task_id, metadata
    FROM activity_events
    WHERE workspace_id = $1::uuid AND deal_id = $2::uuid
      AND (
        $3::timestamptz IS NULL
        OR (occurred_at, 'activity_event'::text, id) < ($3::timestamptz, $4::text, $5::uuid)
      )
    UNION ALL
    SELECT id, 'stage_history'::text AS source, COALESCE(reason, 'deal_moved') AS event_type,
           actor_user_id, NULL::text AS actor_display_name, changed_at AS occurred_at,
           deal_id, NULL::uuid AS person_id, NULL::uuid AS company_id,
           NULL::uuid AS note_id, NULL::uuid AS task_id, metadata
    FROM deal_stage_history
    WHERE workspace_id = $1::uuid AND deal_id = $2::uuid
      AND (
        $3::timestamptz IS NULL
        OR (changed_at, 'stage_history'::text, id) < ($3::timestamptz, $4::text, $5::uuid)
      )
  ) merged
  ORDER BY occurred_at DESC, source DESC, id DESC
  LIMIT $6
  ```
  - `$6 = limit + 1` to compute `hasMore` and `nextCursor` from item `limit - 1`.
  - `filter=stage` (Deal): queries `deal_stage_history` only using `(changed_at, 'stage_history'::text, id)` keyset predicate.
  - `filter=notes_tasks` or `entity_type=person|company`: queries `activity_events` only using `(occurred_at, 'activity_event'::text, id)` keyset predicate.

### 4.5 Refinement 4: Authorization & Live Assignee Validation
All endpoints use `AuthGuard` -> `WorkspaceMemberGuard` -> `withWorkspace(prisma, { userId: req.user.id, workspaceId }, tx)`:

| Action | `owner` | `admin` | `member` | Validation & Constraints |
|---|---|---|---|---|
| `GET /notes`, `POST /notes` | Allow | Allow | Allow | Parent Deal/Person/Company must be active (`deleted_at IS NULL`) in same workspace |
| `PATCH /notes/:id`, `DELETE /notes/:id` | Allow | Allow | **Author only** (`createdBy === userId`) | Non-author `member` -> `403 Forbidden`; parent must be active |
| `GET /tasks`, `POST /tasks` | Allow | Allow | Allow | Any member can assign to any active workspace member; `assignee_id` validated against `workspace_members` at creation (`400` if non-member) |
| `PATCH /tasks/:id`, `POST /tasks/:id/complete`, `POST /tasks/:id/reopen` | Allow | Allow | Allow (collaborative CRM model) | **Mutation-time validation:** if `assignee_id` is provided and non-null on `PATCH`, `workspace_members` is verified inside `withWorkspace` (`400` if inactive/removed); requires `expected_version` (`409 STALE_VERSION`) |
| `DELETE /tasks/:id` | Allow | Allow | **Creator or Assignee only** | Other `member` -> `403 Forbidden`; requires `expected_version` (`409 STALE_VERSION`) |
| `GET /activity` | Allow | Allow | Allow | Read-only; parent must be active (`deleted_at IS NULL`) |

---

## 5. Proposed Prisma Models & Relationships

```prisma
enum TaskStatus {
  open
  completed

  @@map("task_status")
}

enum TaskPriority {
  low
  medium
  high
  urgent

  @@map("task_priority")
}

enum ActivityEventType {
  note_created
  task_created
  task_completed
  task_reopened
  deal_updated

  @@map("activity_event_type")
}

model Note {
  id          String    @id @default(uuid()) @db.Uuid
  workspaceId String    @map("workspace_id") @db.Uuid
  dealId      String?   @map("deal_id") @db.Uuid
  personId    String?   @map("person_id") @db.Uuid
  companyId   String?   @map("company_id") @db.Uuid
  body        String
  createdBy   String    @map("created_by") @db.Uuid
  createdAt   DateTime  @default(now()) @map("created_at") @db.Timestamptz
  updatedAt   DateTime  @default(now()) @updatedAt @map("updated_at") @db.Timestamptz
  deletedAt   DateTime? @map("deleted_at") @db.Timestamptz

  workspace      Workspace       @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  deal           Deal?           @relation(fields: [workspaceId, dealId], references: [workspaceId, id], onDelete: Cascade)
  person         Person?         @relation(fields: [workspaceId, personId], references: [workspaceId, id], onDelete: Cascade)
  company        Company?        @relation(fields: [workspaceId, companyId], references: [workspaceId, id], onDelete: Cascade)
  creator        User            @relation("NoteCreatedBy", fields: [createdBy], references: [id])
  activityEvents ActivityEvent[]

  @@unique([workspaceId, id])
  @@index([workspaceId, dealId, deletedAt, createdAt(sort: Desc)])
  @@index([workspaceId, personId, deletedAt, createdAt(sort: Desc)])
  @@index([workspaceId, companyId, deletedAt, createdAt(sort: Desc)])
  @@map("notes")
}

model Task {
  id          String       @id @default(uuid()) @db.Uuid
  workspaceId String       @map("workspace_id") @db.Uuid
  title       String
  description String?
  status      TaskStatus   @default(open)
  priority    TaskPriority @default(medium)
  dueDate     DateTime?    @map("due_date") @db.Date
  dueAt       DateTime?    @map("due_at") @db.Timestamptz
  completedAt DateTime?    @map("completed_at") @db.Timestamptz
  completedBy String?      @map("completed_by") @db.Uuid
  assigneeId  String?      @map("assignee_id") @db.Uuid
  dealId      String?      @map("deal_id") @db.Uuid
  personId    String?      @map("person_id") @db.Uuid
  companyId   String?      @map("company_id") @db.Uuid
  version     Int          @default(1)
  createdBy   String       @map("created_by") @db.Uuid
  createdAt   DateTime     @default(now()) @map("created_at") @db.Timestamptz
  updatedAt   DateTime     @default(now()) @updatedAt @map("updated_at") @db.Timestamptz
  deletedAt   DateTime?    @map("deleted_at") @db.Timestamptz

  workspace      Workspace        @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  assignee       WorkspaceMember? @relation("TaskAssignee", fields: [workspaceId, assigneeId], references: [workspaceId, userId], onDelete: SetNull)
  deal           Deal?            @relation(fields: [workspaceId, dealId], references: [workspaceId, id], onDelete: Cascade)
  person         Person?          @relation(fields: [workspaceId, personId], references: [workspaceId, id], onDelete: Cascade)
  company        Company?         @relation(fields: [workspaceId, companyId], references: [workspaceId, id], onDelete: Cascade)
  creator        User             @relation("TaskCreatedBy", fields: [createdBy], references: [id])
  completer      User?            @relation("TaskCompletedBy", fields: [completedBy], references: [id], onDelete: SetNull)
  activityEvents ActivityEvent[]

  @@unique([workspaceId, id])
  @@index([workspaceId, deletedAt, status, dueDate])
  @@index([workspaceId, assigneeId, deletedAt, status, dueDate])
  @@index([workspaceId, dealId, deletedAt, status, createdAt(sort: Desc)])
  @@index([workspaceId, personId, deletedAt, status, createdAt(sort: Desc)])
  @@index([workspaceId, companyId, deletedAt, status, createdAt(sort: Desc)])
  @@map("tasks")
}

model ActivityEvent {
  id               String            @id @default(uuid()) @db.Uuid
  workspaceId      String            @map("workspace_id") @db.Uuid
  eventType        ActivityEventType @map("event_type")
  actorUserId      String?           @map("actor_user_id") @db.Uuid
  actorDisplayName String?           @map("actor_display_name")
  dealId           String?           @map("deal_id") @db.Uuid
  personId         String?           @map("person_id") @db.Uuid
  companyId        String?           @map("company_id") @db.Uuid
  noteId           String?           @map("note_id") @db.Uuid
  taskId           String?           @map("task_id") @db.Uuid
  occurredAt       DateTime          @default(now()) @map("occurred_at") @db.Timestamptz
  metadata         Json?

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  actor     User?     @relation("ActivityActor", fields: [actorUserId], references: [id], onDelete: SetNull)
  deal      Deal?     @relation(fields: [workspaceId, dealId], references: [workspaceId, id], onDelete: Cascade)
  person    Person?   @relation(fields: [workspaceId, personId], references: [workspaceId, id], onDelete: Cascade)
  company   Company?  @relation(fields: [workspaceId, companyId], references: [workspaceId, id], onDelete: Cascade)
  note      Note?     @relation(fields: [workspaceId, noteId], references: [workspaceId, id], onDelete: SetNull)
  task      Task?     @relation(fields: [workspaceId, taskId], references: [workspaceId, id], onDelete: SetNull)

  @@index([workspaceId, dealId, occurredAt(sort: Desc), id(sort: Desc)])
  @@index([workspaceId, personId, occurredAt(sort: Desc), id(sort: Desc)])
  @@index([workspaceId, companyId, occurredAt(sort: Desc), id(sort: Desc)])
  @@map("activity_events")
}
```

SQL `CHECK` constraints in migration:
- `notes_single_target_check`: `((deal_id IS NOT NULL)::int + (person_id IS NOT NULL)::int + (company_id IS NOT NULL)::int) = 1`
- `notes_body_length_check`: `length(trim(body)) BETWEEN 1 AND 10000`
- `tasks_title_length_check`: `length(trim(title)) BETWEEN 1 AND 200`
- `tasks_version_positive_check`: `version >= 1`
- `tasks_due_at_requires_date_check`: `due_at IS NULL OR due_date IS NOT NULL`
- `tasks_completed_consistency_check`: `(status = 'completed') = (completed_at IS NOT NULL)`

---

## 6. RLS Policies & Role/Grant Requirements

```sql
REVOKE ALL ON notes, tasks, activity_events FROM PUBLIC;
REVOKE ALL ON notes, tasks, activity_events FROM crm_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON notes TO crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON tasks TO crm_app;
GRANT SELECT, INSERT ON activity_events TO crm_app; -- append-only

ALTER TABLE notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE notes FORCE ROW LEVEL SECURITY;

ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks FORCE ROW LEVEL SECURITY;

ALTER TABLE activity_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_events FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_policy ON notes
  FOR ALL
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY tenant_isolation_policy ON tasks
  FOR ALL
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY tenant_isolation_policy ON activity_events
  FOR ALL
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
```

---

## 7. Backend API Endpoint Contracts

All endpoints sit under `/api/v1/workspaces/:workspaceId` (`AuthGuard` + `WorkspaceMemberGuard`). Errors use `{ error: { code, message, details? } }`.

### 7.1 Notes
- `GET /notes?deal_id=...&person_id=...&company_id=...&limit=25&offset=0` -> `PaginatedResponse<NoteResponse>` (`createdAt DESC`). Requires exactly one target ID; verifies target `deleted_at IS NULL` (`404` otherwise).
- `POST /notes` -> `{ deal_id?, person_id?, company_id?, body }` -> `201 NoteResponse`. Atomically creates note + `activity_events(note_created)`.
- `PATCH /notes/:id` -> `{ body }` -> `200 NoteResponse` (`403` if non-author `member`).
- `DELETE /notes/:id` -> `{ success: true }` (soft-delete; `403` if non-author `member`).

### 7.2 Tasks
- `GET /tasks?deal_id=...&person_id=...&company_id=...&assignee_id=...&status=open|completed&priority=...&overdue=true|false&include_archived_parents=false&limit=25&offset=0` -> `PaginatedResponse<TaskResponse>` (`status ASC, dueDate ASC NULLS LAST, createdAt DESC`).
- `POST /tasks` -> `{ title, description?, priority?, due_date?, due_at?, assignee_id?, deal_id?, person_id?, company_id? }` -> `201 TaskResponse`. Validates active linked records + `assignee_id` in `workspace_members`; atomically creates task + `activity_events(task_created)`.
- `PATCH /tasks/:id` -> `{ ..., expected_version }` -> `200 TaskResponse` (`409 STALE_VERSION`; validates `assignee_id` in `workspace_members` at mutation time).
- `POST /tasks/:id/complete` -> `{ expected_version }` -> `200 TaskResponse` (`409 STALE_VERSION` or `409 INVALID_STATE_TRANSITION`). Atomically marks completed + inserts `activity_events(task_completed)`.
- `POST /tasks/:id/reopen` -> `{ expected_version }` -> `200 TaskResponse`. Atomically reopens + inserts `activity_events(task_reopened)`.
- `DELETE /tasks/:id` -> `{ expected_version }` -> `{ success: true }` (soft-delete; `403` if non-creator/non-assignee `member`; `409 STALE_VERSION`).

### 7.3 Unified Activity Timeline
- `GET /activity?entity_type=deal|person|company&entity_id=:uuid&filter=all|stage|notes_tasks&limit=25&cursor=:base64`
  - Returns `{ data: ActivityTimelineItem[], nextCursor: string | null, hasMore: boolean }`.
  - `GET /deals/:id/history` remains intact for backwards compatibility.

---

## 8. Shared Zod Schema Design (`packages/shared/src/schemas/`)

- `notes.ts`: `createNoteSchema` (exact-one-target `.superRefine`), `updateNoteSchema`, `listNotesQuerySchema`, `noteResponseSchema`.
- `tasks.ts`: `taskStatusSchema`, `taskPrioritySchema`, `createTaskSchema` (`due_at` requires `due_date`), `updateTaskSchema` (`expected_version`), `taskVersionActionSchema`, `listTasksQuerySchema`, `taskResponseSchema`.
- `activity.ts`: `activityEntityTypeSchema`, `activityFilterSchema`, `activityEventTypeSchema`, `activityCursorSchema` (`v: z.literal(1)`), `listActivityQuerySchema`, `activityTimelineItemSchema`, `activityTimelinePageSchema`.
- Exported from `packages/shared/src/index.ts`.

---

## 9. Frontend Component Architecture

Consistent layout across `DealDetailPage`, `PersonDetailPage`, and `CompanyDetailPage` (`grid-cols-1 md:grid-cols-3 gap-6`, stacking cleanly on narrow screens):
- **Main Column (`md:col-span-2`):**
  - Existing record properties/contacts/people cards.
  - `RecordTasksPanel` + `TaskDialog` (open-first list, complete/reopen toggle, priority & overdue badges, assignee display, create/edit/delete with `expected_version`).
  - `RecordNotesPanel` (inline add textarea, chronological notes, inline edit & `ConfirmDialog` delete gated to author/admin/owner).
- **Side Column (`md:col-span-1`):**
  - `RecordActivityTimeline` with `All` and `Stage Changes` filter pills (on Deals; `All` on People/Companies), distinct event badges for notes, tasks, stage transitions, and `deal_updated` property diffs, actor lookup via `GET /members` + `actorDisplayName` fallback, and `"Load more"` cursor pagination.

---

## 10. Query, Pagination & Cache Strategy

- **Query keys (`workspaceId`-scoped):**
  - `['workspace', workspaceId, 'notes', entityType, entityId]`
  - `['workspace', workspaceId, 'tasks', entityType, entityId]`
  - `['workspace', workspaceId, 'activity', entityType, entityId, filter]`
- **Invalidation:** Note/Task mutations invalidate the corresponding entity notes/tasks query and `['workspace', workspaceId, 'activity', entityType, entityId]`. `useDealDetailMutations` (`updateDeal`, `moveDealStage`) additionally invalidates `['workspace', workspaceId, 'activity', 'deal', dealId]`.
- **Pagination:** Default `limit=20` with incremental `"Load more"` cursor/offset pagination (never fetches all activity records at once).

---

## 11. Concurrency & Transactional Behavior

- **Tasks:** Row-level `FOR UPDATE` + `expected_version` check on `PATCH`, `complete`, `reopen`, `DELETE` (`409 STALE_VERSION`); frontend serializes per-task mutations (`enqueueTask`) and refreshes on `409`.
- **Transaction boundaries:** Note creation, Task creation/completion/reopening, and tracked `DealsService.update` changes emit `activity_events` inside the **same `withWorkspace` Prisma transaction** — rolled-back mutations never emit phantom activity events.
- **Draft state reset:** `RecordNotesPanel`, `RecordTasksPanel`, and `RecordActivityTimeline` reset local transient state on `[workspaceId, entityId]` change (never on ordinary refetches of the same record).

---

## 12. Deletion & Retention Semantics

- Soft-deleting a Note or Task sets `deleted_at = now()`; `activity_events` retains snapshot metadata (`noteSnippet`, `taskTitle`) so the immutable timeline remains intact.
- Soft-deleting a Deal, Person, or Company preserves associated `notes` and `tasks` rows in DB (preventing data loss and enabling clean restore), hides soft-deleted parent notes/scoped queries with `404`, and keeps multi-linked/workspace tasks intact.
- `activity_events` and `deal_stage_history` are append-only (`SELECT, INSERT` only for `crm_app`).

---

## 13. Testing Strategy

- **Backend (Jest):**
  - RLS & cross-workspace isolation (`crm_app` without `BYPASSRLS`) for `notes`, `tasks`, and `activity_events`.
  - Soft-delete & restore checks (`404` on notes/activity for soft-deleted parent; multi-linked tasks preserved when one parent is soft-deleted; parent restore re-exposes notes/tasks).
  - Authorization tests (non-author `member` `403` on note edit/delete; non-creator/non-assignee `member` `403` on task delete; mutation-time `assignee_id` validation `400` on both `POST` and `PATCH`).
  - Concurrent task updates/complete/reopen (`409 STALE_VERSION` + `INVALID_STATE_TRANSITION`).
  - Merged `UNION ALL` timeline keyset cursor pagination with identical `occurred_at` timestamps across both `activity_events` and `deal_stage_history` spanning page boundaries, plus malformed/tampered/unsupported-version cursor (`400`) and `deal_updated` inclusion/exclusion (`position`/`description` excluded).
- **Frontend (Vitest + RTL):**
  - `RecordNotesPanel`, `RecordTasksPanel`, `TaskDialog`, `RecordActivityTimeline` unit/integration tests across Deal, Person, and Company pages (draft reset on entity change, optimistic complete/reopen + `409` recovery, `"Load more"` pagination, XSS plain-text rendering, actor fallback).
- **Live Chrome QA:** Verify Deal, Person, and Company pages in Light & Dark themes, reload persistence, and workspace isolation.

---

## 14. Exact Files to Modify or Create

- **DB & Shared:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/<timestamp>_phase_2g_notes_tasks_activity/migration.sql`, `packages/shared/src/schemas/{notes,tasks,activity}.ts`, `packages/shared/src/index.ts`.
- **Backend:** `apps/api/src/workspaces/{notes,tasks,activity}/*` (controllers, services, specs), `apps/api/src/workspaces/deals/deals.service.ts`, `apps/api/src/workspaces/workspaces.module.ts`.
- **Frontend:** `apps/web/src/lib/api-client.ts`, `apps/web/src/features/activity/{use-notes.ts,use-tasks.ts,use-activity.ts,RecordNotesPanel.tsx,RecordTasksPanel.tsx,TaskDialog.tsx,RecordActivityTimeline.tsx,record-activity.test.tsx}`, `apps/web/src/features/deals/{use-deal-detail.ts,DealDetailPage.tsx}`, `apps/web/src/features/people/PersonDetailPage.tsx`, `apps/web/src/features/companies/CompanyDetailPage.tsx`.

---

## 15. Risks & Assumptions

## 16. Findings & Resolutions

### Finding 1 – Composite Foreign Keys (TaskAssignee, ActivityEvent.note, ActivityEvent.task)
- **Evidence**: Prisma schema lines 185‑200 define `TaskAssignee` via `assignee_id` with composite FK `(workspace_id, assignee_id)` referencing `workspace_members`. `ActivityEvent` fields `note_id` and `task_id` have composite FKs `(workspace_id, note_id)` / `(workspace_id, task_id)` referencing `notes` / `tasks`. (`apps/api/prisma/schema.prisma` lines 185‑210).
- **Problem**: Prisma cannot express `ON DELETE SET NULL` for the `workspace_id` part of a composite FK; generated migrations only set `ON DELETE CASCADE` on the whole composite key, which would delete the child when a workspace is removed – undesirable.
- **Solution**: Keep the composite FK for referential integrity, but add a **custom SQL migration** that alters the constraint to `ON DELETE SET NULL` **only for the user‑id column**, leaving `workspace_id` untouched (the row remains because workspace deletion is handled by a cascade on the workspace table itself). Example:
  ```sql
  ALTER TABLE tasks DROP CONSTRAINT tasks_workspace_id_assignee_id_fkey;
  ALTER TABLE tasks ADD CONSTRAINT tasks_fk_workspace_assignee
    FOREIGN KEY (workspace_id, assignee_id)
    REFERENCES workspace_members(workspace_id, user_id)
    ON DELETE SET NULL ON UPDATE CASCADE;
  ```
- **Prisma limitation**: Prisma cannot generate this alteration automatically; we document the need for a hand‑written migration and note that `prisma migrate diff` will show the constraint removal and re‑addition.
- **Verification**: Jest test creates a workspace, a member, a task assigned to that member; deletes the member via API; expects task.assignee_id becomes `null` while `workspace_id` stays. Also verifies that deleting the workspace (hard delete) cascades task deletion as intended.

### Finding 2 – `deal_stage_history` Schema & UNION ALL Query

**Evidence — actual column set verified against migration SQL:**

The table is created in `apps/api/prisma/migrations/20261125000000_milestone_2_deals_pipelines/migration.sql` (lines 154–186) and structurally modified by `20261125000003_deal_stage_history_cross_pipeline/migration.sql`. Final authoritative column set after all four Phase 2A migrations:

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | `uuid` | NOT NULL | PK |
| `workspace_id` | `uuid` | NOT NULL | FK → `workspaces` ON DELETE CASCADE |
| `deal_id` | `uuid` | NOT NULL | Composite FK → `deals(workspace_id, id)` ON DELETE CASCADE |
| `previous_pipeline_id` | `uuid` | NULL | Added by migration 3; nullable on first move |
| `new_pipeline_id` | `uuid` | NOT NULL | Added by migration 3 |
| `previous_stage_id` | `uuid` | NULL | Null on first stage assignment |
| `new_stage_id` | `uuid` | NOT NULL | |
| `actor_user_id` | `uuid` | NOT NULL | FK → `users(id)` ON DELETE RESTRICT — always present |
| `changed_at` | `timestamptz` | NOT NULL | Timestamp of the transition |
| `reason` | `text` | NULL | Optional free-text written by DealsService |
| `metadata` | `jsonb` | NULL | Arbitrary structured metadata |

`pipeline_id` (original single-pipeline column) was **dropped** by migration 3 and replaced with `previous_pipeline_id` / `new_pipeline_id`.

**Previous plan error (now corrected):** The prior revision incorrectly claimed `actor_user_id` and `reason` did not exist and replaced all event types with the constant `'deal_moved'`. Both columns exist and must be used accurately.

**Corrected event-type mapping:** `reason` stores a free-text value written by `DealsService` (e.g. `'deal_created'`, `'stage_move'`, `'pipeline_reassigned'`). When `reason IS NULL`, fall back to `'deal_moved'`. Values must not be manufactured — they must reflect actual stored data.

**Actor resolution for stage-history rows:** `actor_user_id` is always non-null (FK ON DELETE RESTRICT). No display-name snapshot is stored in `deal_stage_history`. UI resolution: (1) look up `actorUserId` in workspace-scoped `GET /members`; (2) if not an active member, render `'Former workspace member'`.

**Corrected UNION ALL query (replaces the query in section 4.5):**

```sql
SELECT * FROM (
  SELECT
    id, 'activity_event'::text AS source, event_type::text AS event_type,
    actor_user_id, actor_display_name, occurred_at,
    deal_id, person_id, company_id, note_id, task_id, metadata
  FROM activity_events
  WHERE workspace_id = $1::uuid AND deal_id = $2::uuid
    AND ($3::timestamptz IS NULL
         OR (occurred_at, 'activity_event'::text, id) < ($3::timestamptz, $4::text, $5::uuid))
  UNION ALL
  SELECT
    id, 'stage_history'::text AS source,
    COALESCE(reason, 'deal_moved') AS event_type,
    actor_user_id,
    NULL::text AS actor_display_name,
    changed_at AS occurred_at,
    deal_id,
    NULL::uuid AS person_id, NULL::uuid AS company_id,
    NULL::uuid AS note_id,  NULL::uuid AS task_id,
    metadata
  FROM deal_stage_history
  WHERE workspace_id = $1::uuid AND deal_id = $2::uuid
    AND ($3::timestamptz IS NULL
         OR (changed_at, 'stage_history'::text, id) < ($3::timestamptz, $4::text, $5::uuid))
) merged
ORDER BY occurred_at DESC, source DESC, id DESC
LIMIT $6;
```

**Verification:**
1. Integration test: insert two `deal_stage_history` rows with identical `changed_at` and different `reason` values; assert timeline returns both with correct `event_type` (not both `'deal_moved'`).
2. Insert one row with `reason = NULL`; assert `event_type` falls back to `'deal_moved'`.
3. Keyset pagination test: rows spanning a page boundary with identical `changed_at`; verify deterministic ordering and no duplicates.


### Finding 3 – Timezone Semantics for Task Due Dates
- **Evidence**: No `workspace.timezone` field exists (search in repo returns none). `Task` model defines `due_date @db.Date` and optional `due_at @db.Timestamptz`.
- **Policy**: Store date‑only tasks in `due_date` (no timezone). For time‑specific tasks, use `due_at` with UTC timestamps. Overdue logic performed in backend using `now() AT TIME ZONE 'UTC'` compared to `due_at` or `due_date` cast to UTC midnight.
- **API Contract**: `GET /tasks` returns `dueDate: string` in `YYYY‑MM‑DD` format and `dueAt?: string` ISO‑8601 UTC.
- **Verification**: Jest test creates a task with `due_date` yesterday (UTC) and asserts it appears in `GET /tasks?overdue=true`; creates another with tomorrow and asserts it is excluded.

### Finding 4 – Creator Deletion & Actor Retention
- **Evidence**: `Note.createdBy` and `Task.createdBy` defined in Prisma schema (lines 192‑193, 192‑194) with FK to global `users` table `ON DELETE SET NULL`.
- **Problem**: UI would lose the display name after user deletion.
- **Solution**: Add nullable `creator_display_name text` columns to `notes` and `tasks` (migration `add_creator_display_name.sql`). Populate on creation from `User.name`. Retain this snapshot after user deletion; UI falls back to it when `createdBy` is null.
- **Migration Impact**: Add columns, back‑fill via a one‑off script (out of scope for Phase 2G).
- **Verification**: Jest test deletes a user, fetches a note, expects `createdBy` null but `creatorDisplayName` still contains the original name.

### Finding 5 – Indexes & Task Transition Constraints
- **Evidence**: Existing indexes on `activity_events` cover `workspace_id, note_id, task_id` partially; no dedicated index for `task_id`.
- **Solution**:
  1. Add composite indexes:
     ```sql
     CREATE INDEX activity_events_task_idx ON activity_events (workspace_id, task_id, occurred_at DESC);
     CREATE INDEX activity_events_note_idx ON activity_events (workspace_id, note_id, occurred_at DESC);
     ```
  2. Add columns `completed_at timestamptz` and `completed_by uuid` if not present (they are defined in the model at line 62‑63).
  3. Add check constraint enforcing state‑column consistency:
     ```sql
     ALTER TABLE tasks ADD CONSTRAINT tasks_status_consistency CHECK (
       (status = 'completed') = (completed_at IS NOT NULL)
     );
     ```
- **Verification**: Jest test attempts to set `status='completed'` without `completed_at` → expects 400/constraint error; completes a task and checks `activity_events` contains `task_completed` entry.

---


- **Existing Phase 2F tests (`deal-detail.test.tsx`):** `DealDetailPage` tests assert `aside[aria-label="Deal stage history"]` and stage-history rendering; `RecordActivityTimeline` must preserve accessible landmarks and `Stage Changes` filter compatibility so existing Phase 2F tests pass without weakening assertions.
- **Raw SQL keyset `UNION ALL`:** `ActivityService` uses parameterized `tx.$queryRaw` inside `withWorkspace`; strict Zod validation of cursor fields and entity IDs prevents SQL injection or type-cast errors.

---

## 16. Recommended Implementation Sequence

1. **Subphase 2G.1 — Database & Shared Schemas:** Prisma schema + migration (`notes`, `tasks`, `activity_events`, composite FKs, constraints, indexes, `FORCE RLS`, `crm_app` grants) + Zod schemas in `@crm/shared`.
2. **Subphase 2G.2 — Backend API & Security/Concurrency Tests:** `Notes`, `Tasks`, `Activity` controllers/services + `DealsService.update` `deal_updated` emission + Jest RLS/auth/concurrency/keyset pagination tests.
3. **Subphase 2G.3 — Frontend Notes & Tasks UI:** `RecordNotesPanel`, `RecordTasksPanel`, `TaskDialog`, hooks, and integration into `DealDetailPage`, `PersonDetailPage`, `CompanyDetailPage` + Vitest tests.
4. **Subphase 2G.4 — Frontend Activity Timeline & Live Verification:** `RecordActivityTimeline` (`All | Stage Changes` + `"Load more"` cursor pagination) integrated into all 3 record pages + Vitest tests + full `lint`/`typecheck`/`test`/`build` + live Chrome QA.

---

## 17. Explicit Scope Boundaries & Acceptance Criteria

- **Out of scope:** `/w/:workspaceSlug/tasks` UI route, rich-text editors, file attachments, `@mentions`, email/calendar sync, Saved Views/Dashboards (Phase 2H).
- **Acceptance criteria:** All 3 tables protected by `withWorkspace`, `FORCE RLS`, and composite FKs; Notes & Tasks CRUD + authorization + `expected_version` concurrency verified; unified keyset-paginated Activity timeline verified without duplicating `deal_stage_history`; all package tests, lint, typecheck, build, and live Chrome QA pass.

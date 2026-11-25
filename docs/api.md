# API Reference — Milestone 1 (Step 1C)

Base URL: `/api/v1`

All state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) require the CSRF header:
```http
X-Requested-With: crm
```
Authentication is established via an `httpOnly`, `SameSite=Lax` cookie named `crm_session`.

---

## 1. Authentication (`/api/v1/auth`)

| Method | Endpoint | Required Role / Auth | Rate Limited | Description |
|---|---|---|:---:|---|
| `POST` | `/api/v1/auth/register` | Public | Yes (IP) | Registers a new user and creates their first workspace as `owner` atomically. |
| `POST` | `/api/v1/auth/login` | Public | Yes (IP + Email) | Verifies credentials with constant-time dummy verification. Returns session cookie. |
| `POST` | `/api/v1/auth/logout` | Authenticated | No | Deletes current session from database and clears the session cookie. |
| `GET` | `/api/v1/auth/me` | Authenticated | No | Returns the authenticated user and their active workspace memberships. |

### Register Request Body
```json
{
  "email": "user@example.com",
  "password": "Password123!",
  "name": "Jane Doe",
  "workspaceName": "Acme Corp"
}
```

### Login Request Body
```json
{
  "email": "user@example.com",
  "password": "Password123!"
}
```

---

## 2. Workspaces (`/api/v1/workspaces`)

| Method | Endpoint | Required Role / Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/workspaces` | Authenticated | Lists all workspaces the current user belongs to. |
| `POST` | `/api/v1/workspaces` | Authenticated | Creates a new workspace with an auto-generated unique slug. User becomes `owner`. |
| `GET` | `/api/v1/workspaces/:workspaceId` | Workspace Member | Retrieves details of a specific workspace. |
| `PATCH` | `/api/v1/workspaces/:workspaceId` | Workspace `admin` or `owner` | Renames the workspace (`name` only). |
| `DELETE` | `/api/v1/workspaces/:workspaceId` | Workspace `owner` only | Deletes the workspace and cascades deletion to all members and data. |

### Create Workspace Request Body
```json
{
  "name": "Stark Industries"
}
```

### Update Workspace Request Body
```json
{
  "name": "Stark Industries Global"
}
```

---

## 3. Workspace Members (`/api/v1/workspaces/:workspaceId/members`)

| Method | Endpoint | Required Role / Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/workspaces/:workspaceId/members` | Workspace Member | Lists all members of the workspace. |
| `PATCH` | `/api/v1/workspaces/:workspaceId/members/:userId` | Workspace `admin` or `owner` | Updates a member's role (`admin`, `member`, or `owner`). Only `owner` can grant or demote `owner`. |
| `DELETE` | `/api/v1/workspaces/:workspaceId/members/:userId` | Workspace `admin` or `owner` | Removes a member. Admin cannot remove an owner. Last owner cannot be removed. |
| `POST` | `/api/v1/workspaces/:workspaceId/members/leave` | Workspace Member | Current user leaves the workspace. Last remaining owner cannot leave. |

### Update Member Role Request Body
```json
{
  "role": "admin"
}
```

---

## 4. Invitations (`/api/v1/workspaces/:workspaceId/invitations` & `/api/v1/invitations`)

| Method | Endpoint | Required Role / Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/workspaces/:workspaceId/invitations` | Workspace `admin` or `owner` | Generates a 7-day invitation with a cryptographically secure token and returns the invite link. |
| `GET` | `/api/v1/workspaces/:workspaceId/invitations` | Workspace `admin` or `owner` | Lists active, unaccepted, unexpired invitations for the workspace. |
| `DELETE` | `/api/v1/workspaces/:workspaceId/invitations/:invitationId` | Workspace `admin` or `owner` | Revokes an active invitation. |
| `POST` | `/api/v1/invitations/accept` | Authenticated | Accepts an invitation. Logged-in user's email must match the invitation's email. |

### Create Invitation Request Body
```json
{
  "email": "teammate@example.com",
  "role": "member"
}
```

---

## 5. Field Definitions (`/api/v1/workspaces/:workspaceId/field-definitions`)

| Method | Endpoint | Required Role / Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/workspaces/:workspaceId/field-definitions` | Workspace Member | Lists custom field definitions for the workspace. Supports query params `object=person\|company` and `include_archived=true`. |
| `GET` | `/api/v1/workspaces/:workspaceId/field-definitions/:id` | Workspace Member | Retrieves details of a single custom field definition. |
| `POST` | `/api/v1/workspaces/:workspaceId/field-definitions` | Workspace `admin` or `owner` | Creates a new custom field definition. Key is reserved permanently (archiving retains reservation). Max 100 active custom fields per object. |
| `PATCH` | `/api/v1/workspaces/:workspaceId/field-definitions/:id` | Workspace `admin` or `owner` | Updates label, options, or position. Changing `type` is only allowed if no records contain data for this key (returns 409 otherwise). |
| `DELETE` | `/api/v1/workspaces/:workspaceId/field-definitions/:id` | Workspace `admin` or `owner` | Archives the custom field definition (`archived_at = now()`). Data in existing records is retained but hidden from active schema. |
| `POST` | `/api/v1/workspaces/:workspaceId/field-definitions/reorder` | Workspace `admin` or `owner` | Atomically updates display positions for custom fields. |

### Create Field Definition Request Body
```json
{
  "object": "person",
  "key": "lead_score",
  "label": "Lead Score",
  "type": "number",
  "position": 0
}
```

### Reorder Field Definitions Request Body
```json
{
  "object": "person",
  "ids": ["field-uuid-1", "field-uuid-2"]
}
```

---

## 6. Companies (`/api/v1/workspaces/:workspaceId/companies`)

| Method | Endpoint | Required Role / Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/workspaces/:workspaceId/companies` | Workspace Member | Lists companies with pagination (`limit`, `offset`), `search` (ILIKE), `sort_by`, `sort_order`, and `filters` (JSON array of `FilterItem`). |
| `GET` | `/api/v1/workspaces/:workspaceId/companies/:id` | Workspace Member | Retrieves details of a single company, including `peopleCount`. Returns 404 if soft-deleted. |
| `POST` | `/api/v1/workspaces/:workspaceId/companies` | Workspace Member | Creates a company. Validates unique name (case-insensitive) and active custom fields. |
| `PATCH` | `/api/v1/workspaces/:workspaceId/companies/:id` | Workspace Member | Updates company attributes and custom fields. |
| `DELETE` | `/api/v1/workspaces/:workspaceId/companies/:id` | Workspace Member | Soft-deletes company (`deleted_at = now()`) and nullifies `company_id` on its linked people in the same transaction. |
| `POST` | `/api/v1/workspaces/:workspaceId/companies/bulk-delete` | Workspace Member | Bulk soft-deletes up to 100 companies by ID and nullifies their linked people's `company_id`. Silently ignores alien/non-existent IDs. Returns `{ deleted: n }`. |

### Create Company Request Body
```json
{
  "name": "Stark Industries",
  "domain": "stark.com",
  "industry": "Defense",
  "employees": 5000,
  "city": "New York",
  "country": "USA",
  "custom_fields": {
    "annual_revenue": { "amount": 1000000000, "currency": "USD" }
  }
}
```

---

## 7. People (`/api/v1/workspaces/:workspaceId/people`)

| Method | Endpoint | Required Role / Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/workspaces/:workspaceId/people` | Workspace Member | Lists people with pagination (`limit`, `offset`), `search` (ILIKE), `sort_by`, `sort_order`, and `filters`. Returns linked company summary. |
| `GET` | `/api/v1/workspaces/:workspaceId/people/:id` | Workspace Member | Retrieves details of a single person and their linked company. Returns 404 if soft-deleted. |
| `POST` | `/api/v1/workspaces/:workspaceId/people` | Workspace Member | Creates a person. Enforces unique email per workspace (case-insensitive), verifies `company_id` belongs to the same workspace and is not soft-deleted, and validates custom fields. |
| `PATCH` | `/api/v1/workspaces/:workspaceId/people/:id` | Workspace Member | Updates person attributes. Verifies `company_id` if changed. |
| `DELETE` | `/api/v1/workspaces/:workspaceId/people/:id` | Workspace Member | Soft-deletes person (`deleted_at = now()`). |
| `POST` | `/api/v1/workspaces/:workspaceId/people/bulk-delete` | Workspace Member | Bulk soft-deletes up to 100 people by ID. Silently ignores alien/non-existent IDs. Returns `{ deleted: n }`. |

### Create Person Request Body
```json
{
  "first_name": "Tony",
  "last_name": "Stark",
  "email": "tony@stark.com",
  "phone": "+1-212-555-0199",
  "job_title": "CEO",
  "city": "New York",
  "company_id": "company-uuid-here",
  "custom_fields": {
    "lead_score": 95
  }
}
```

### List Query Parameters
- `limit`: Integer between 1 and 100 (default: 25).
- `offset`: Non-negative integer (default: 0).
- `search`: String up to 100 chars; searches `name` and `domain` (companies) or `first_name`, `last_name`, and `email` (people).
- `sort_by`: Whitelisted core column or active custom field key (default: `created_at`).
- `sort_order`: `'asc'` or `'desc'` (default: `'desc'`).
- `filters`: JSON-encoded string of `FilterItem[]`:
  ```json
  [
    { "field": "email", "op": "contains", "value": "stark.com" },
    { "field": "lead_score", "op": "gt", "value": 50 }
  ]
  ```
  Supported operators: `eq`, `neq`, `contains`, `gt`, `lt`, `in`, `is_empty`, `is_not_empty`.


### Accept Invitation Request Body
```json
{
  "token": "4a71d8..."
}
```

---

## 8. Pipelines & Stages (`/api/v1/workspaces/:workspaceId/pipelines`)

| Method | Endpoint | Required Role / Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/workspaces/:workspaceId/pipelines` | Workspace Member | Lists active pipelines (default first) with active stages ordered by sparse `position`, `stagesUpdatedAt`, and active `dealCount`. |
| `POST` | `/api/v1/workspaces/:workspaceId/pipelines` | Workspace `admin` or `owner` | Creates a pipeline (`is_default` optional; seeds 6 default stages with 1024-step sparse positions if `stages` omitted). |
| `GET` | `/api/v1/workspaces/:workspaceId/pipelines/:id` | Workspace Member | Retrieves a single active pipeline with ordered active stages, `stagesUpdatedAt`, and `dealCount`. |
| `PATCH` | `/api/v1/workspaces/:workspaceId/pipelines/:id` | Workspace `admin` or `owner` | Updates `name`, `description`, or `is_default: true`. Requires `expected_updated_at` (`pipeline.updatedAt`) optimistic concurrency token (`409` on mismatch). |
| `POST` | `/api/v1/workspaces/:workspaceId/pipelines/:id/default` | Workspace `admin` or `owner` | Atomically sets the pipeline as workspace default under row locks (`200`). Supports optional `expected_updated_at`. |
| `DELETE` | `/api/v1/workspaces/:workspaceId/pipelines/:id` | Workspace `admin` or `owner` | Archives pipeline (`deleted_at = now()`). Blocks archiving the sole active pipeline (`409 LAST_PIPELINE`). Requires reassignment when active deals exist (`409 PIPELINE_IN_USE` unless reassigned atomically with `deal_stage_history`). Promotes `new_default_pipeline_id` or oldest remaining pipeline if archiving default. Supports optional `expected_updated_at`. |
| `POST` | `/api/v1/workspaces/:workspaceId/pipelines/:pipelineId/stages` | Workspace `admin` or `owner` | Creates a stage using sparse 1024 positioning (rebalancing transactionally when gaps are exhausted). Enforces `won = 100`, `lost = 0`, `open = 0..100`. |
| `PATCH` | `/api/v1/workspaces/:workspaceId/pipelines/:pipelineId/stages/:stageId` | Workspace `admin` or `owner` | Updates stage attributes (`name`, `description`, `color`, `stage_type`, `probability`). Requires `expected_updated_at` (`stage.updatedAt`). Blocks `stage_type` change while active deals exist (`409`). |
| `POST` | `/api/v1/workspaces/:workspaceId/pipelines/:pipelineId/stages/reorder` | Workspace `admin` or `owner` | Atomically reorders all active stages in the pipeline using fresh 1024-step sparse positions (`200`). Requires `expected_updated_at` (`pipeline.stagesUpdatedAt`). |
| `DELETE` | `/api/v1/workspaces/:workspaceId/pipelines/:pipelineId/stages/:stageId` | Workspace `admin` or `owner` | Archives stage (`deleted_at = now()`). Blocks last remaining active stage (`409 LAST_STAGE`). Requires same-pipeline active `reassign_to_stage_id` when active deals exist, atomically moving deals and writing `deal_stage_history`. Supports optional `expected_updated_at`. |

### Create Pipeline Request Body
```json
{
  "name": "Enterprise Sales",
  "description": "High-ACV multi-stakeholder deals",
  "is_default": false,
  "stages": [
    { "name": "Discovery", "color": "blue", "stage_type": "open", "probability": 15 },
    { "name": "Closed Won", "color": "green", "stage_type": "won" },
    { "name": "Closed Lost", "color": "red", "stage_type": "lost" }
  ]
}
```

### Archive Pipeline With Deal Reassignment Request Body
```json
{
  "reassign_to_pipeline_id": "target-pipeline-uuid",
  "default_target_stage_id": "fallback-target-stage-uuid",
  "stage_mappings": {
    "source-stage-uuid": "specific-target-stage-uuid"
  },
  "new_default_pipeline_id": "replacement-default-pipeline-uuid"
}
```

---

## 9. Deals (`/api/v1/workspaces/:workspaceId/deals`)

| Method | Endpoint | Required Role / Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/workspaces/:workspaceId/deals` | Workspace Member | Lists active deals with pagination (`limit`, `offset`), `search`, whitelisted `sort_by`/`sort_order`, `filters` (`FilterItem[]`, max 25 combined filters), and convenience filters (`pipeline_id`, `stage_id`, `owner_id`, `company_id`, `expected_close_from`, `expected_close_to`). Returns hydrated pipeline, stage, company, owner, and contact summaries. |
| `POST` | `/api/v1/workspaces/:workspaceId/deals` | Workspace Member | Creates a deal (defaults to workspace's active default pipeline and first stage when omitted), enforces ISO-4217 currency precision, validates workspace associations, allocates sparse destination `position`, sets `closedAt` if created directly in `won`/`lost`, and records initial immutable `deal_stage_history` atomically. |
| `GET` | `/api/v1/workspaces/:workspaceId/deals/:id` | Workspace Member | Retrieves a single active deal with hydrated pipeline, stage, company, owner, and contacts (`404` if soft-deleted or outside workspace). |
| `PATCH` | `/api/v1/workspaces/:workspaceId/deals/:id` | Workspace Member | Updates deal properties and optional associations; requires `expected_version` (`409 STALE_VERSION`); skips DB write/version bump on true no-op; validates currency scale on amount/currency changes; increments `version` and records `deal_stage_history` when pipeline or stage changes. |
| `POST` | `/api/v1/workspaces/:workspaceId/deals/:id/move` | Workspace Member | Atomically moves a deal to another stage or pipeline (`200`). Requires `expected_version` (`409 STALE_VERSION`), updates `position`, `closedAt`, `stageEnteredAt`, increments `version`, and records immutable `deal_stage_history` on stage/pipeline changes (reorders within same stage without redundant history). |
| `DELETE` | `/api/v1/workspaces/:workspaceId/deals/:id` | Workspace Member | Soft-deletes a deal (`deleted_at = now()`), requiring `expected_version` (`409 STALE_VERSION`), while preserving `deal_stage_history`. |
| `POST` | `/api/v1/workspaces/:workspaceId/deals/bulk-delete` | Workspace Member | Bulk soft-deletes up to 100 deals by ID within the workspace (`201`, consistent with `/people/bulk-delete` and `/companies/bulk-delete`), ignoring alien/already-deleted IDs. Returns `{ deleted: n }`. |
| `GET` | `/api/v1/workspaces/:workspaceId/deals/:id/history` | Workspace Member | Returns immutable `deal_stage_history` timeline (`changedAt DESC`) for an active deal. |
| `POST` | `/api/v1/workspaces/:workspaceId/deals/:id/contacts` | Workspace Member | Links an active workspace `person_id` to the deal (`201`). Enforces at most one `is_primary = true` contact per deal inside the transaction. |
| `PATCH` | `/api/v1/workspaces/:workspaceId/deals/:id/contacts/:personId` | Workspace Member | Updates contact `role` or `is_primary` status atomically (clearing any prior primary contact when promoted). |
| `DELETE` | `/api/v1/workspaces/:workspaceId/deals/:id/contacts/:personId` | Workspace Member | Unlinks a contact from the deal. |

### Create Deal Request Body
```json
{
  "name": "Acme Annual Platform",
  "amount": "50000.25",
  "currency": "USD",
  "expected_close_date": "2026-12-31",
  "company_id": "company-uuid",
  "person_ids": ["person-uuid-1", "person-uuid-2"],
  "primary_person_id": "person-uuid-1"
}
```

### Move Deal Request Body
```json
{
  "to_pipeline_id": "target-pipeline-uuid",
  "to_stage_id": "target-stage-uuid",
  "expected_version": 1,
  "position": 0,
  "reason": "Contract signed"
}
```

---

## 10. Standard Error Format

All error responses strictly follow the standard shape:
```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "Only workspace owners can grant, demote, or remove the owner role",
    "details": {}
  }
}
```
Common codes: `BAD_REQUEST` (400), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `TOO_MANY_REQUESTS` (429), `INTERNAL_ERROR` (500).

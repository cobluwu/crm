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

## 5. Standard Error Format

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

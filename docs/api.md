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

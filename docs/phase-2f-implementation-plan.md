# Phase 2F Implementation Plan (Revised) — Deal Detail Pages

> **Status:** Approved Scope Decisions Applied — Ready for Final Review & Implementation Authorization  
> **Scope Guardrails:** Frontend-only Phase 2F (`DealDetailPage`, Kanban-to-detail navigation, editable deal properties, `deal_people` contacts, immutable `deal_stage_history`, soft delete, reactive deal-name breadcrumb). No backend, schema, migration, RLS, dependency, `PersonDetailPage`, `CompanyDetailPage`, Phase 2G, or Phase 2H changes.

---

## 1. Current Architecture & Verified API Contracts

All contracts below are verified directly against existing source files in `apps/api`, `packages/shared`, and `apps/web`.

### 1.1 Authorization & Tenant Isolation
- **Guards:** Deals, Pipelines, People, Companies, and Members controllers enforce `AuthGuard` -> `WorkspaceMemberGuard` ([workspace-member.guard.ts](file:///c:/dev/crm-starter/crm-starter/apps/api/src/workspaces/guards/workspace-member.guard.ts)) on `:workspaceId`. Any active workspace member (`owner`, `admin`, `member`) can read and mutate deals, stage moves, and deal contact links; frontend does not invent extra role locks on deal mutations.
- **Database Isolation:** Services execute within `withWorkspace(this.prisma, { userId, workspaceId }, ...)` enforcing PostgreSQL `FORCE ROW LEVEL SECURITY` alongside composite FKs and explicit `workspace_id` filters.
- **Error Format:** API errors follow `{ error: { code, message, details? } }`, mapped to `ApiClientError(status, code, message, details)` in [api-client.ts](file:///c:/dev/crm-starter/crm-starter/apps/web/src/lib/api-client.ts).

### 1.2 Verified Endpoints, Schemas & Response Shapes

| Operation | Method & Path | Auth | Request Schema (`@crm/shared`) | Response Shape | Verified Behavior |
|---|---|---|---|---|---|
| **Get Deal** | `GET /api/v1/workspaces/:workspaceId/deals/:id` | Workspace Member | Param `:id` (UUID) | `DealResponse` ([deals.ts](file:///c:/dev/crm-starter/crm-starter/packages/shared/src/schemas/deals.ts#L260-L286)) | Returns hydrated `pipeline`, `stage`, active `company` (`null` if deleted), `owner`, `contacts` (`isPrimary DESC, createdAt ASC, personId ASC`), decimal string `amount`, `currency`, `expectedCloseDate` (`YYYY-MM-DD \| null`), `closedAt`, `stageEnteredAt`, `lossReason`, `version`, `createdAt`, `updatedAt`. Returns `404` if soft-deleted or in another workspace. |
| **Update Deal** | `PATCH /api/v1/workspaces/:workspaceId/deals/:id` | Workspace Member | `updateDealSchema` ([deals.ts](file:///c:/dev/crm-starter/crm-starter/packages/shared/src/schemas/deals.ts#L72-L125)) | `DealResponse` | Supports `name?`, `pipeline_id?`, `stage_id?` (required if `pipeline_id` set), `amount?`, `currency?`, `expected_close_date?`, `description?`, `loss_reason?`, `company_id?`, `owner_id?`, `position?`, **`expected_version` (required `int >= 1`)**. Re-validates currency scale (`normalizeMonetaryAmount`) when `amount` or `currency` changes; skips DB write/version bump on true no-op; records `deal_stage_history` (`reason: 'deal_updated'`) on pipeline/stage change; rejects stale versions with `409 CONFLICT` (`details.reason = 'STALE_VERSION'`). |
| **Move Deal Stage** | `POST /api/v1/workspaces/:workspaceId/deals/:id/move` (`200 OK`) | Workspace Member | `moveDealSchema` ([deals.ts](file:///c:/dev/crm-starter/crm-starter/packages/shared/src/schemas/deals.ts#L127-L138)) | `DealResponse` | Fields: `to_stage_id` (required UUID), `to_pipeline_id?`, `position?`, **`expected_version` (required `int >= 1`)**, `reason?`, `loss_reason?`. Row-locks deal `FOR UPDATE`, rejects stale version (`409 STALE_VERSION`), updates `closedAt` & `stageEnteredAt` by target `stage_type`, records `deal_stage_history` (`reason ?? 'deal_moved'`), increments `version` once. |
| **Soft-Delete Deal** | `DELETE /api/v1/workspaces/:workspaceId/deals/:id` | Workspace Member | `deleteDealSchema` ([deals.ts](file:///c:/dev/crm-starter/crm-starter/packages/shared/src/schemas/deals.ts#L159-L164)) | `{ success: true }` | Requires JSON body `{ expected_version }`. Rejects stale version (`409 STALE_VERSION`). Sets `deletedAt = now()`, increments `version`, preserves `deal_stage_history`. Frontend sends via `api.delete(url, { body: JSON.stringify({ expected_version }) })` (`apiRequest` automatically sets `Content-Type: application/json`). |
| **Get Stage History** | `GET /api/v1/workspaces/:workspaceId/deals/:id/history` | Workspace Member | Param `:id` (UUID) | `DealStageHistoryResponse[]` ([deals.ts](file:///c:/dev/crm-starter/crm-starter/packages/shared/src/schemas/deals.ts#L288-L303)) | Ordered `changedAt DESC, id DESC`. Returns `previousPipelineId`, `newPipelineId`, `previousStageId`, `newStageId`, `previousStageType?`, `newStageType?`, `actorUserId`, `changedAt`, `reason`, and `metadata` (`previousPipelineName`, `newPipelineName`, `previousStageName`, `newStageName`, `previousStageType`, `newStageType`). Returns `404` if deal soft-deleted or outside workspace. |
| **Add Deal Contact** | `POST /api/v1/workspaces/:workspaceId/deals/:id/contacts` (`201`) | Workspace Member | `addDealPersonSchema` ([deals.ts](file:///c:/dev/crm-starter/crm-starter/packages/shared/src/schemas/deals.ts#L140-L148)) | `DealContactSummary` ([deals.ts](file:///c:/dev/crm-starter/crm-starter/packages/shared/src/schemas/deals.ts#L220-L228)) | `{ person_id, is_primary = false, role? }`. Validates active workspace person; `409` if already linked; atomically clears sibling `is_primary` when `is_primary = true`. **Does not accept or increment `deal.version`.** |
| **Update Deal Contact** | `PATCH /api/v1/workspaces/:workspaceId/deals/:id/contacts/:personId` | Workspace Member | `updateDealPersonSchema` ([deals.ts](file:///c:/dev/crm-starter/crm-starter/packages/shared/src/schemas/deals.ts#L150-L157)) | `DealContactSummary` | `{ is_primary?, role? }`. Atomically clears sibling `is_primary` flags when `is_primary === true`. Returns `404` if deal or link missing. **Does not accept or increment `deal.version`.** |
| **Remove Deal Contact** | `DELETE /api/v1/workspaces/:workspaceId/deals/:id/contacts/:personId` | Workspace Member | Params `:id`, `:personId` | `{ success: true }` | Deletes `deal_people` row (`404` if deal/link missing). Leaves remaining contacts' `isPrimary` unchanged (backend permits 0 primary contacts). **Does not accept or increment `deal.version`.** |
| **Workspace Members** | `GET /api/v1/workspaces/:workspaceId/members` | Workspace Member | — | `MemberResponse[]` ([members.ts](file:///c:/dev/crm-starter/crm-starter/packages/shared/src/schemas/members.ts)) | Populates `Owner` selector and resolves `actorUserId -> member.user.name` in Stage History. |
| **Pipelines / Companies / People** | `GET /pipelines`, `GET /companies`, `GET /people` | Workspace Member | Existing query schemas | `PipelineResponse[]`, `PaginatedResponse<...>` | Populates stage progress bar, cross-pipeline selector, `CompanyPicker`, and `PersonPicker`. |

### 1.3 Verified Frontend Baseline
- **Existing Kanban & Pickers:** [DealsPage.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/deals/DealsPage.tsx), [DealCard.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/deals/DealCard.tsx), [PersonPicker.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/deals/PersonPicker.tsx), [CompanyPicker.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/records/CompanyPicker.tsx), [use-deals.ts](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/deals/use-deals.ts), and [deal-formatters.ts](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/deals/deal-formatters.ts).
- **Important Constraint on `InlineCell`:** [InlineCell.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/records/InlineCell.tsx#L5-L8) uses `number` (`CurrencyValue`) for currency fields. `DealDetailPage` must **not** pass deal amount/currency through `InlineCell` currency mode; it uses a dedicated `DealAmountField` backed by string decimal editing, `normalizeMonetaryAmount`, and `formatDealCurrency`.

---

## 2. Proposed Frontend Architecture & Component Breakdown

The page is designed as a structured CRM record matching [PersonDetailPage.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/people/PersonDetailPage.tsx) and [CompanyDetailPage.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/companies/CompanyDetailPage.tsx) without any Phase 2G Notes/Tasks placeholders or giant monolithic forms.

### 2.1 Component Ownership & Boundaries

| Component | File | Ownership & Responsibilities |
|---|---|---|
| **`DealDetailPage`** | `apps/web/src/features/deals/DealDetailPage.tsx` | Top-level container for `/w/:workspaceSlug/deals/:id`. Owns route params (`id`), workspace reset (`useEffect` on `workspace.id`), data queries (`useDealDetail`, `useDealHistory`, `usePipelines`, workspace members), stale-conflict banner state, `ConfirmDialog` for soft delete, `LossReasonDialog` trigger state, and 2-column layout composition (`DealStageProgressBar` -> left column `DealPropertiesCard` + `DealContactsCard` -> right column `DealStageHistoryPanel`). |
| **`DealStageProgressBar`** | `apps/web/src/features/deals/DealStageProgressBar.tsx` | Renders ordered stages of the deal's active pipeline with stage color tokens ([stage-colors.ts](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/pipelines/stage-colors.ts)), probability `%`, completed/active `aria-current="step"` states, and cross-pipeline selector (`Move to another pipeline` popover/dialog). Triggers direct move for `open`/`won` stages or opens `LossReasonDialog` when entering a `lost` stage. |
| **`LossReasonDialog`** | `apps/web/src/features/deals/LossReasonDialog.tsx` | Focused Radix `Dialog` displayed **only** when transitioning a deal into a `stageType === 'lost'` stage. Provides an optional `loss_reason` text input/textarea (`max 500` chars per `moveDealSchema`) with explicit `"Skip & mark lost"` and `"Save & mark lost"` actions. Never blocks transition when left blank. |
| **`DealPropertiesCard`** | `apps/web/src/features/deals/DealPropertiesCard.tsx` | Structured CRM property grid (click/Enter contextual inline edit with client no-op checks) for: `DealAmountField` (paired `amount` + `currency`), `expected_close_date`, `owner_id`, `company_id` (`CompanyPicker` + clickable link to `/w/:slug/companies/:companyId`), read-only pipeline/stage summary, contextual `loss_reason` editor (editable when deal is closed lost or previously recorded), `description`, and read-only `createdAt`, `updatedAt`, `stageEnteredAt`, `closedAt`, and `v{version}` metadata. |
| **`DealAmountField`** | `apps/web/src/features/deals/DealAmountField.tsx` | Paired compound editor for `amount` (text string, `inputMode="decimal"`) + `currency` (`SUPPORTED_CURRENCIES` select). Read mode renders `formatDealCurrency(deal.amount, deal.currency)` + ISO currency badge; edit mode validates together via `normalizeMonetaryAmount(draftAmount, draftCurrency)` (`@crm/shared`) and commits one `PATCH` only if normalized amount or currency changed. Zero `Number()` / `parseFloat()` conversions. |
| **`DealContactsCard`** | `apps/web/src/features/deals/DealContactsCard.tsx` | Relationships panel managing `deal_people`. Lists `deal.contacts` (primary first, `Primary` badge, clickable link to `/w/:slug/people/:personId`, email, contextual `role` inline edit up to 80 chars, `"Set primary"` button, `"Remove"` button). Includes inline `"Add contact"` controls reusing `PersonPicker` (highlighting/excluding already-linked people), optional `role`, and primary checkbox. Keeps all contact mutations completely separate from `deal.version`. |
| **`DealStageHistoryPanel`** | `apps/web/src/features/deals/DealStageHistoryPanel.tsx` | Right-column immutable timeline (`changedAt DESC`). Resolves `actorUserId` against workspace members (`"Former workspace member"` fallback), renders point-in-time stage/pipeline names from `metadata` (with `"Deal created"` vs `"Moved"` / `"Updated"` indicators), transition `reason`, and formatted `<time>` timestamps. Zero edit/delete controls. Handles its own loading/empty/error states cleanly. |
| **`use-deal-detail.ts`** | `apps/web/src/features/deals/use-deal-detail.ts` | Encapsulates detail query, history query, workspace members query, serialized `PATCH`/`move`/`delete` mutations (`expected_version` queue), and `addContact` / `updateContact` / `removeContact` mutations + cache reconciliation. |

---

## 3. Route & Breadcrumb Behavior

1. **Route Registration ([router.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/app/router.tsx)):**
   - Add child route under `/w/:workspaceSlug`:
     ```tsx
     {
       path: 'deals/:id',
       element: <DealDetailPage />,
     }
     ```
2. **Kanban Card Navigation ([DealCard.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/deals/DealCard.tsx), [DealStageColumn.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/deals/DealStageColumn.tsx)):**
   - Keep `@dnd-kit/core` attributes/listeners strictly on `<button data-deal-drag-handle>` (preserving mouse drag, keyboard drag, and zero nested-interactive controls).
   - Wrap deal title inside `<h3>` with `<Link to={`/w/${workspaceSlug}/deals/${deal.id}`}>` (plain text when `isOverlay === true`).
   - Add `"View details"` as the first item in `"Deal actions for ..."` `DropdownMenu` navigating to `/w/${workspaceSlug}/deals/${deal.id}`.
   - Inside `DealDetailPage` header, provide a clear `"Back to Deals"` `<Link to={`/w/${workspace.slug}/deals`}>` return path.
3. **Topbar Breadcrumbs ([Topbar.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/app/layout/Topbar.tsx)):**
   - Detect `/w/:slug/deals/:dealId` pathname pattern cleanly:
     - Render `"Deals"` crumb as `<Link to={`/w/${workspace.slug}/deals`}>Deals</Link>` (navigable back to the board).
     - Subscribe reactively to the deal detail cache in `Topbar`:
       ```ts
       useQuery<DealResponse>({
         queryKey: dealDetailQueryKey(workspace.id, dealId ?? ''),
         enabled: false,
       })
       ```
       - When cached `deal?.name` is present, display **`deal.name`** as the final breadcrumb segment (updating live whenever `deal.name` is edited on `DealDetailPage` via `setQueryData` or refetch).
       - While loading or if missing (`404`), display `"Deal"` — **never** the raw 36-character UUID.

---

## 4. Data-Fetching & Cache Strategy

### 4.1 Workspace-Scoped Query Keys
All keys prefix with `['workspace', workspaceId, ...]` so [workspace-context.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/workspaces/workspace-context.tsx)'s `clearWorkspaceCache()` evicts everything on workspace switch and [use-pipelines.ts](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/pipelines/use-pipelines.ts)'s `['workspace', workspaceId, 'deals']` invalidations keep deal details in sync if pipelines/stages change:
- Deal detail: `['workspace', workspaceId, 'deals', 'detail', dealId]` (`dealDetailQueryKey`)
- Deal history: `['workspace', workspaceId, 'deals', 'detail', dealId, 'history']` (`dealHistoryQueryKey`)
- Workspace members: `['workspace', workspaceId, 'members']` (`workspaceMembersQueryKey`)
- Pipelines: `['workspace', workspaceId, 'pipelines']` (existing `pipelinesQueryKey`)

### 4.2 Queries & Caching Rules
1. **`useDealDetail(workspaceId, dealId)`:**
   - Calls `api.get(apiEndpoints.deals.get(workspaceId, dealId), { schema: dealResponseSchema })`.
   - `retry: (failureCount, err) => !(err instanceof ApiClientError && (err.status === 400 || err.status === 403 || err.status === 404)) && failureCount < 2` so invalid UUIDs, cross-workspace deals, or deleted deals resolve immediately to the Not Found / Forbidden UI.
2. **`useDealHistory(workspaceId, dealId, enabled)`:**
   - Calls `api.get(apiEndpoints.deals.history(workspaceId, dealId), { schema: z.array(dealStageHistoryResponseSchema) })`.
   - `enabled: Boolean(workspaceId && dealId && enabled)` (only fetches once deal exists, preventing spurious `404`s on deleted deals).
3. **History Actor Lookup (`useWorkspaceMembers(workspaceId)`):**
   - Query key `['workspace', workspaceId, 'members']`, `staleTime: 60_000`.
   - `DealStageHistoryPanel` builds a `Map<string, MemberResponse>` (`userId -> member`) and displays `member.user.name` (or `"Former workspace member"` when `actorUserId` is absent from active members).
4. **API Endpoint Additions ([api-client.ts](file:///c:/dev/crm-starter/crm-starter/apps/web/src/lib/api-client.ts)):**
   - Add to `apiEndpoints.deals`:
     - `history: (workspaceId: string, id: string) => '/workspaces/${workspaceId}/deals/${id}/history'`
     - `updateContact: (workspaceId: string, id: string, personId: string) => '/workspaces/${workspaceId}/deals/${id}/contacts/${personId}'`
     - `removeContact: (workspaceId: string, id: string, personId: string) => '/workspaces/${workspaceId}/deals/${id}/contacts/${personId}'`

---

## 5. Mutation, Version Handling & Optimistic-Update Strategy

### 5.1 Versioned Mutations (`PATCH`, `move`, `DELETE`) & Serialization
- **Serialized Version Queue:** Maintain a per-hook promise chain (`versionedQueueRef`) on `DealDetailPage` for `PATCH /deals/:id`, `POST /deals/:id/move`, and `DELETE /deals/:id`. Each queued mutation reads the **latest** `queryClient.getQueryData<DealResponse>(dealDetailQueryKey)?.version` right before executing — preventing back-to-back field edits (e.g., blur Name -> immediately change Close Date) from sending stale `expected_version`.
- **Never Optimistically Bump `deal.version`:** Only authoritative server `DealResponse` updates `deal.version`.

### 5.2 Property Edits (`PATCH /deals/:id`)
1. **No-Op Guard:** Normalize drafts (`name.trim()`, `expectedCloseDate || null`, `normalizeMonetaryAmount(amount, currency)`, `companyId ?? null`, `ownerId ?? null`, `description.trim() || null`, `lossReason.trim() || null`) and compare to current cached `DealResponse`. Return immediately with zero network requests if unchanged.
2. **Optimistic Preview + Reconciliation:** Apply temporary field preview in `dealDetailQueryKey` (`onMutate`), roll back to snapshot on error, and on `onSuccess(updatedDeal)`:
   - Set `dealDetailQueryKey` to `updatedDeal` (updates `Topbar` breadcrumb immediately if `name` changed).
   - Reconcile `updatedDeal` in place in matching Kanban stage query caches (`['workspace', workspaceId, 'deals', 'stage']`) and invalidate `['workspace', workspaceId, 'deals', 'stage']`.
   - If `stageId` or `pipelineId` changed via `PATCH`, invalidate `dealHistoryQueryKey` and `['workspace', workspaceId, 'pipelines']`.

### 5.3 Stage Transitions (`POST /deals/:id/move`) & Lost-Stage Flow
1. Clicking a stage in `DealStageProgressBar`:
   - If `targetStage.id === deal.stageId && targetStage.pipelineId === deal.pipelineId`, no-op.
   - If `targetStage.stageType === 'lost'`, open `LossReasonDialog` (`"Move to <Stage Name>"`). Submitting with optional `loss_reason` (or clicking `"Skip & mark lost"`, passing `loss_reason: null` / omitted when blank so existing behavior is preserved) executes `moveDeal`.
   - If `targetStage.stageType` is `'open'` or `'won'`, execute `moveDeal` immediately without a modal.
2. Optimistically preview `stageId`, `stage`, `pipelineId`, and `closedAt` on `dealDetailQueryKey` while disabling stage buttons (`isPending`), rolling back on error.
3. On `onSuccess(movedDeal)`:
   - Update `dealDetailQueryKey` with authoritative `movedDeal` (`version`, `closedAt`, `stageEnteredAt`, `lossReason`, `stage`, `pipeline`).
   - Invalidate `dealHistoryQueryKey(workspaceId, dealId)` so the new transition appears at the top of Stage History.
   - Invalidate `['workspace', workspaceId, 'deals', 'stage']` and `['workspace', workspaceId, 'pipelines']` so Kanban board columns & counts reflect the move.

### 5.4 Contact Association Mutations (`deal_people` — Decoupled from `deal.version`)
- **Explicit Separation:** Contact endpoints (`POST/PATCH/DELETE /deals/:id/contacts...`) do **not** read or increment `deal.version`, so they do not pass `expected_version` and do not enter the `versionedQueueRef` lock (nor overwrite `deal.version` in cache).
- **`useAddDealContact` (`POST /deals/:id/contacts`):** Sends `{ person_id, is_primary, role }`. On success, updates `dealDetailQueryKey`'s `contacts` list (clearing other `isPrimary` flags if `newContact.isPrimary === true`, sorting primary first) and invalidates `['workspace', workspaceId, 'deals', 'stage']`. Surfaces friendly `409` error if contact is already linked.
- **`useUpdateDealContact` (`PATCH /deals/:id/contacts/:personId`):** Supports changing `is_primary: true` or editing `role`. Optimistically updates `dealDetailQueryKey.contacts` (setting `isPrimary: false` on siblings when promoting a primary contact), rolls back on error, reconciles returned `DealContactSummary`, and invalidates stage caches.
- **`useRemoveDealContact` (`DELETE /deals/:id/contacts/:personId`):** Optimistically filters out `personId` from `dealDetailQueryKey.contacts` without altering sibling `isPrimary` flags (matching backend), rolls back on error, and invalidates stage caches.

### 5.5 Deal Soft Deletion (`DELETE /deals/:id`)
- Triggered from Header `"Delete deal"` -> `ConfirmDialog` (`variant="danger"`).
- Executes `api.delete(apiEndpoints.deals.delete(workspaceId, dealId), { body: JSON.stringify({ expected_version: currentDeal.version }) })`.
- On success: `queryClient.removeQueries({ queryKey: dealDetailQueryKey(workspaceId, dealId) })`, invalidate `['workspace', workspaceId, 'deals']` and `['workspace', workspaceId, 'pipelines']`, show success toast (`"Deal deleted"`), and navigate to `/w/${workspace.slug}/deals`.

---

## 6. Concurrency & Stale-Version Recovery

- **Trigger:** Any `PATCH /deals/:id`, `POST /deals/:id/move`, or `DELETE /deals/:id` returning HTTP `409` with `details.reason === 'STALE_VERSION'`.
- **Recovery UX (`StaleDealBanner`):**
  1. Immediately roll back optimistic UI preview to pre-mutation cache state.
  2. Set `staleConflictMessage` in `DealDetailPage` (`role="alert"`) banner above the record details: *"This deal was modified concurrently. Refresh to load the latest version before saving or deleting."* + Toast notification.
  3. On `DELETE /deals/:id` `409 STALE_VERSION`: close `ConfirmDialog`, refresh `dealDetailQueryKey` (`await refetchDeal()`), and surface the stale-conflict banner instructing the user to review updated fields and retry deletion.
  4. Provide `"Reload latest deal"` CTA on `StaleDealBanner` that refetches both `dealDetailQueryKey` and `dealHistoryQueryKey`, syncs field editors to the latest server `version`, and clears the banner.
- **Background Refetch Preservation:** `isFetching && !isLoading` never replaces mounted editors or panels with skeletons; active inline editing states preserve local draft until committed/cancelled or explicitly reloaded after a `409`.

---

## 7. Loading, Error, Empty, Deleted & Not-Found States

| State | UI Behavior |
|---|---|
| **Initial Loading (`isLoading`)** | Header + Stage Bar + 2-column `Skeleton` placeholders matching final layout. |
| **Background Refetch (`isFetching && !isLoading`)** | Existing content preserved; only explicit `"Refresh"` button spins cleanly. |
| **Not Found / Soft-Deleted (`400` / `404` on `GET /deals/:id`)** | Dedicated empty view: `"Deal not found"`, *"This deal may have been deleted or does not exist in this workspace."*, and `<Link to="/w/${workspace.slug}/deals">Back to Deals</Link>`. `useDealHistory` remains disabled (`enabled: false`). |
| **Forbidden / Cross-Workspace** | `WorkspaceProvider` renders `"Workspace Not Found"` for unauthorized slugs; `403` from API shows clear `role="alert"` permission message + `"Back to Deals"` link without leaking data. |
| **Network / `500` Deal Fetch Error** | `role="alert"` error banner with `"Retry"` button calling `refetch()`. |
| **Empty Contacts** | `DealContactsCard` shows `"No contacts linked to this deal yet."` + `"Add contact"` CTA. |
| **Stage History Loading / Error / Empty** | Independent `Skeleton` rows while fetching; independent `role="alert"` + `"Retry"` button on error (does not break deal overview/editing); `"No stage transitions recorded."` empty state if 0 rows. |
| **Workspace Switch Reset** | `useEffect(..., [workspace.id])` resets open dialogs (`deleteOpen`, `lossReasonTarget`, add-contact state, `staleConflictMessage`) cleanly. |

---

## 8. Accessibility & Responsive Design Considerations

- **Structured Responsive Layout:** `max-w-5xl` container; `DealStageProgressBar` uses horizontal `overflow-x-auto` with shrink-proof stage pills on smaller viewports; main body switches cleanly from 1-column stack (`grid-cols-1`) on mobile to 2-column (`md:grid-cols-3`: `md:col-span-2` details/contacts + `md:col-span-1` history) on desktop.
- **Keyboard Operability:**
  - All property triggers, inline editors (`Enter` save, `Escape` cancel), `DealStageProgressBar` buttons (`aria-current="step"` on active stage), `DealContactsCard` actions, and `LossReasonDialog` / `ConfirmDialog` follow native button/input semantics with `focus-visible:ring-2 focus-visible:ring-accent` and minimum `24×24px` interactive targets.
- **Contrast & Themes:** Strictly reuses [tokens.css](file:///c:/dev/crm-starter/crm-starter/apps/web/src/styles/tokens.css) semantic variables plus `dark:text-content-muted` on muted captions/timestamps so dark-mode contrast stays `>= 4.5:1` and light mode matches existing detail pages.
- **Plain-Text XSS Rendering:** Render `deal.name`, `description`, `lossReason`, contact `role`, history stage names, and actor names strictly as React JSX text nodes.

---

## 9. Test Plan & Specific Regression Scenarios

Add **`apps/web/src/features/deals/deal-detail.test.tsx`** and extend **`deals-board.test.tsx`**:

1. **Kanban-to-Detail Navigation & Reactive Breadcrumb:**
   - Clicking a deal title `<Link>` (and `"View details"` dropdown item) on `DealCard` navigates to `/w/:slug/deals/:id` without starting `@dnd-kit` drag.
   - `Topbar` displays navigable `Deals` breadcrumb + `deal.name` (never raw UUID), and updates live when `deal.name` is edited.
2. **Deal Overview & Contextual Inline Editing:**
   - Displays all overview properties (`name`, exact formatted string currency, `expectedCloseDate`, `owner`, `company`, `pipeline`, `stage`, `Open`/`Won`/`Lost` status, timestamps).
   - Editing `name`, `expected_close_date`, `owner_id`, `company_id`, `description` sends `PATCH /deals/:id` with exact `expected_version`.
   - Client no-op guard fires **zero** `PATCH` requests when unchanged values are committed.
3. **Exact Monetary String Precision (`DealAmountField`):**
   - Rejects excess precision on currency mismatch (`"100.50"` + changing `USD -> JPY` blocked client-side until fixed), allows updating `amount` + `currency` atomically in one `PATCH`, and preserves 14-integer-digit strings (`"99999999999999.99"`) and `BHD` (3) / `CLF` (4) decimals without `Number` rounding.
4. **Stage Progress Bar & Optional Loss Reason Transition:**
   - Clicking an `open` / `won` stage immediately fires `POST /deals/:id/move` `{ to_stage_id, expected_version }`, updates `version`, status, and invalidates `history` + Kanban caches.
   - Clicking a `lost` stage opens `LossReasonDialog`; verifies both submitting optional `loss_reason` AND `"Skip & mark lost"` call `POST /deals/:id/move` cleanly.
5. **Concurrency Serialization & `409 STALE_VERSION` Recovery:**
   - Rapid back-to-back field edits serialize cleanly using refreshed `deal.version`.
   - `409 STALE_VERSION` on `PATCH`, `move`, and `DELETE` rolls back preview, displays `role="alert"` stale banner, refreshes record (`Reload latest deal`), and succeeds on retry with updated `expected_version`.
6. **Contact Associations (`deal_people`):**
   - Renders contacts with `Primary` badge and link to `/w/:slug/people/:personId`.
   - Adding existing contact (`POST /deals/:id/contacts`), promoting primary (`PATCH /deals/:id/contacts/:personId` `{ is_primary: true }`), updating `role`, and removing contact (`DELETE /deals/:id/contacts/:personId`) work independently without modifying `deal.version` and invalidate board caches.
7. **Immutable Stage History & Actor Resolution:**
   - Renders transitions newest-first (`changedAt DESC`) with point-in-time stage names from `metadata`, transition `reason`, `<time>` timestamps, active actor lookup via `GET /members`, `"Former workspace member"` fallback for departed user IDs, and **zero** edit/delete UI controls.
   - Tests independent history loading/empty/error + Retry states.
8. **Soft Delete, Not-Found, Deleted Deal, Cross-Workspace Isolation & XSS:**
   - Confirming `"Delete deal"` sends `DELETE /deals/:id` with body `{ expected_version }`, invalidates deals & pipelines caches, and navigates to `/w/:slug/deals`.
   - `404` renders `"Deal not found"` + `"Back to Deals"` without firing `GET /history`.
   - `WorkspaceProvider` switch evicts alpha deal detail/history caches and resets open dialogs.
   - Plain-text XSS payloads in `name`, `description`, `lossReason`, and contact `role` render without DOM script/img injection.

---

## 10. Final File List

### Files to Create
- `apps/web/src/features/deals/use-deal-detail.ts`
- `apps/web/src/features/deals/DealDetailPage.tsx`
- `apps/web/src/features/deals/DealStageProgressBar.tsx`
- `apps/web/src/features/deals/LossReasonDialog.tsx`
- `apps/web/src/features/deals/DealAmountField.tsx`
- `apps/web/src/features/deals/DealPropertiesCard.tsx`
- `apps/web/src/features/deals/DealContactsCard.tsx`
- `apps/web/src/features/deals/DealStageHistoryPanel.tsx`
- `apps/web/src/features/deals/deal-detail.test.tsx`

### Files to Modify
- [api-client.ts](file:///c:/dev/crm-starter/crm-starter/apps/web/src/lib/api-client.ts) (`deals.history`, `deals.updateContact`, `deals.removeContact`)
- [router.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/app/router.tsx) (`deals/:id` child route)
- [DealCard.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/deals/DealCard.tsx) (title `<Link>` + `"View details"` dropdown action)
- [DealStageColumn.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/deals/DealStageColumn.tsx) (pass `workspaceSlug` to `DealCard`)
- [Topbar.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/app/layout/Topbar.tsx) (navigable `Deals` breadcrumb + reactive deal-name final crumb)
- [deals-board.test.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/deals/deals-board.test.tsx) (card detail-navigation tests)

*(Explicitly NOT modified: `PersonDetailPage.tsx`, `CompanyDetailPage.tsx`, `apps/api/**`, `packages/shared/**`, Prisma schemas/migrations, or `package.json` dependencies.)*

---

## 11. Implementation Sequence

1. **API Registry & Hooks:** Add `history`, `updateContact`, and `removeContact` to [api-client.ts](file:///c:/dev/crm-starter/crm-starter/apps/web/src/lib/api-client.ts); implement `use-deal-detail.ts` (workspace-scoped queries, serialized `expected_version` queue for `PATCH`/`move`/`DELETE`, separate `deal_people` mutations, and member lookup cache).
2. **Focused Subcomponents:** Build `DealStageProgressBar.tsx`, `LossReasonDialog.tsx`, `DealAmountField.tsx`, `DealPropertiesCard.tsx`, `DealContactsCard.tsx`, and `DealStageHistoryPanel.tsx` reusing existing UI primitives and Tailwind tokens.
3. **Record Page Composition:** Build `DealDetailPage.tsx` integrating overview header, status/delete confirmation, `StaleDealBanner` recovery, 2-column layout, not-found/error/loading states, and workspace-switch reset.
4. **Routing, Card Links & Breadcrumb:** Add `deals/:id` to [router.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/app/router.tsx), wire `<Link>` + `"View details"` in [DealCard.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/features/deals/DealCard.tsx), and implement reactive deal-name breadcrumb in [Topbar.tsx](file:///c:/dev/crm-starter/crm-starter/apps/web/src/app/layout/Topbar.tsx).
5. **Testing & Verification:** Add `deal-detail.test.tsx` + update `deals-board.test.tsx`; run `pnpm --filter @crm/web test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and live Chrome verification across light/dark themes and workspace switching.

---

## 12. Acceptance Criteria

Phase 2F is complete only when all criteria hold true:
- Clicking any deal card title or `"View details"` opens `/w/:workspaceSlug/deals/:id`, displaying overview, editable properties, contacts, stage progress bar, and immutable stage history cleanly in light and dark themes.
- `Topbar` displays `<Workspace> / Deals / <Deal Name>` with a navigable `Deals` link and updates live when the deal name changes (never displaying raw UUIDs).
- Inline property edits skip unchanged no-ops, preserve exact string decimal monetary values (`0/2/3/4` decimals, 14 integer digits, zero `Number`/`parseFloat` coercion), and serialize `expected_version`.
- Transitioning into a `lost` stage prompts optional `loss_reason` (skippable) via `LossReasonDialog`; transitioning between other stages submits immediately.
- Contact add/promote-primary/role/remove actions work via `deal_people` endpoints without breaking `deal.version` and sync back to Kanban card summaries.
- Stage history is read-only (`changedAt DESC`), maps `actorUserId` via `GET /members` with `"Former workspace member"` fallback, and displays snapshot stage names.
- Soft deletion requires `ConfirmDialog` + `expected_version`, handles `STALE_VERSION` cleanly, invalidates deal/pipeline caches, and returns to `/w/:workspaceSlug/deals`.
- Cross-workspace switching evicts caches with zero data leakage; deleted/non-existent/alien deals show the friendly Not Found state.
- `@crm/web` Vitest suite, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and live Chrome DevTools QA pass with zero console or network errors.

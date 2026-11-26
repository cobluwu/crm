import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import {
  DealContactSummary,
  DealResponse,
  DealStageHistoryResponse,
  MemberResponse,
  PipelineResponse,
} from '@crm/shared';
import { ToastProvider } from '../../components/ui/toast';
import { queryClient as singletonQueryClient } from '../../lib/query-client';
import { Topbar } from '../../app/layout/Topbar';
import * as AuthContext from '../auth/auth-context';
import * as WorkspaceContext from '../workspaces/workspace-context';
import { WorkspaceProvider } from '../workspaces/workspace-context';
import { DealDetailPage } from './DealDetailPage';
import {
  dealDetailQueryKey,
  useDealDetailMutations,
} from './use-deal-detail';

const WS_A = '11111111-1111-4111-8111-111111111111';
const WS_B = '22222222-2222-4222-8222-222222222222';
const USER_ALICE = '33333333-3333-4333-8333-333333333331';
const USER_BOB = '33333333-3333-4333-8333-333333333332';
const USER_FORMER = '33333333-3333-4333-8333-333333333399';
const PERSON_JANE = '44444444-4444-4444-8444-444444444441';
const PERSON_SAM = '44444444-4444-4444-8444-444444444442';
const COMPANY_1 = '55555555-5555-4555-8555-555555555551';

const PIPE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const STAGE_LEAD = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const STAGE_PROPOSAL = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
const STAGE_WON = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
const STAGE_LOST = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc4';

const DEAL_ID = '99999999-9999-4999-8999-000000000001';
const DEAL_B_ID = '99999999-9999-4999-8999-000000000002';

const T1 = '2026-11-25T01:00:00.000Z';
const T2 = '2026-11-25T02:00:00.000Z';

function makePipelines(): PipelineResponse[] {
  return [
    {
      id: PIPE_A,
      workspaceId: WS_A,
      name: 'Sales Pipeline',
      description: 'Core revenue pipeline',
      isDefault: true,
      createdBy: USER_ALICE,
      createdAt: T1,
      updatedAt: T1,
      stagesUpdatedAt: T1,
      dealCount: 1,
      stages: [
        {
          id: STAGE_LEAD,
          workspaceId: WS_A,
          pipelineId: PIPE_A,
          name: 'Lead',
          description: null,
          position: 1024,
          color: 'blue',
          stageType: 'open',
          probability: 10,
          createdAt: T1,
          updatedAt: T1,
        },
        {
          id: STAGE_PROPOSAL,
          workspaceId: WS_A,
          pipelineId: PIPE_A,
          name: 'Proposal',
          description: null,
          position: 2048,
          color: 'purple',
          stageType: 'open',
          probability: 50,
          createdAt: T1,
          updatedAt: T1,
        },
        {
          id: STAGE_WON,
          workspaceId: WS_A,
          pipelineId: PIPE_A,
          name: 'Closed Won',
          description: null,
          position: 3072,
          color: 'green',
          stageType: 'won',
          probability: 100,
          createdAt: T1,
          updatedAt: T1,
        },
        {
          id: STAGE_LOST,
          workspaceId: WS_A,
          pipelineId: PIPE_A,
          name: 'Closed Lost',
          description: null,
          position: 4096,
          color: 'red',
          stageType: 'lost',
          probability: 0,
          createdAt: T1,
          updatedAt: T1,
        },
      ],
    },
  ];
}

function makeMembers(): MemberResponse[] {
  return [
    {
      userId: USER_ALICE,
      workspaceId: WS_A,
      role: 'owner',
      createdAt: T1,
      user: { id: USER_ALICE, name: 'Alice Owner', email: 'alice@acme.com' },
    },
    {
      userId: USER_BOB,
      workspaceId: WS_A,
      role: 'member',
      createdAt: T1,
      user: { id: USER_BOB, name: 'Bob Rep', email: 'bob@acme.com' },
    },
  ];
}

function makeDeal(overrides: Partial<DealResponse> = {}): DealResponse {
  return {
    id: DEAL_ID,
    workspaceId: WS_A,
    pipelineId: PIPE_A,
    stageId: STAGE_LEAD,
    name: 'Acme Platform Renewal',
    amount: '25000.00',
    currency: 'USD',
    expectedCloseDate: '2026-12-31',
    closedAt: null,
    stageEnteredAt: T1,
    description: 'Annual enterprise contract',
    lossReason: null,
    position: 1024,
    version: 1,
    companyId: COMPANY_1,
    ownerId: USER_ALICE,
    createdBy: USER_ALICE,
    createdAt: T1,
    updatedAt: T1,
    pipeline: { id: PIPE_A, name: 'Sales Pipeline' },
    stage: {
      id: STAGE_LEAD,
      name: 'Lead',
      stageType: 'open',
      probability: 10,
      color: 'blue',
      position: 1024,
    },
    company: { id: COMPANY_1, name: 'Acme Corp', domain: 'acme.com' },
    owner: { userId: USER_ALICE, name: 'Alice Owner', email: 'alice@acme.com' },
    contacts: [
      {
        personId: PERSON_JANE,
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@acme.com',
        isPrimary: true,
        role: 'Champion',
      },
    ],
    ...overrides,
  };
}

function makeHistory(): DealStageHistoryResponse[] {
  return [
    {
      id: '77777777-7777-4777-8777-000000000002',
      workspaceId: WS_A,
      dealId: DEAL_ID,
      previousPipelineId: PIPE_A,
      newPipelineId: PIPE_A,
      previousStageId: STAGE_LEAD,
      newStageId: STAGE_PROPOSAL,
      previousStageType: 'open',
      newStageType: 'open',
      actorUserId: USER_FORMER,
      changedAt: T2,
      reason: 'deal_moved',
      metadata: {
        previousPipelineName: 'Sales Pipeline',
        newPipelineName: 'Sales Pipeline',
        previousStageName: 'Lead',
        newStageName: 'Proposal',
        previousStageType: 'open',
        newStageType: 'open',
      },
    },
    {
      id: '77777777-7777-4777-8777-000000000001',
      workspaceId: WS_A,
      dealId: DEAL_ID,
      previousPipelineId: null,
      newPipelineId: PIPE_A,
      previousStageId: null,
      newStageId: STAGE_LEAD,
      previousStageType: null,
      newStageType: 'open',
      actorUserId: USER_ALICE,
      changedAt: T1,
      reason: 'deal_created',
      metadata: {
        newPipelineName: 'Sales Pipeline',
        newStageName: 'Lead',
        newStageType: 'open',
      },
    },
  ];
}

function createJsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function makeTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

describe('DealDetailPage (Phase 2F)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function renderDetailRoute(
    dealId = DEAL_ID,
    qc = makeTestQueryClient(),
    options: { withTopbar?: boolean } = {},
  ) {
    vi.spyOn(WorkspaceContext, 'useActiveWorkspace').mockReturnValue({
      workspace: { id: WS_A, name: 'Acme Alpha', slug: 'alpha', role: 'member' },
      role: 'member',
      isOwner: false,
      isAdmin: false,
      isMember: true,
    });

    return {
      qc,
      ...render(
        <QueryClientProvider client={qc}>
          <ToastProvider>
            <MemoryRouter initialEntries={[`/w/alpha/deals/${dealId}`]}>
              <Routes>
                <Route
                  path="/w/:workspaceSlug/deals/:id"
                  element={
                    <>
                      {options.withTopbar && (
                        <Topbar
                          collapsed={false}
                          onToggleCollapse={vi.fn()}
                          onOpenCommandMenu={vi.fn()}
                        />
                      )}
                      <DealDetailPage />
                    </>
                  }
                />
                <Route
                  path="/w/:workspaceSlug/deals"
                  element={<div data-testid="deals-board-route">Deals Board</div>}
                />
              </Routes>
            </MemoryRouter>
          </ToastProvider>
        </QueryClientProvider>,
      ),
    };
  }

  it('handles loading skeletons, 500 error recovery with retry, and 404 not-found without calling history', async () => {
    let dealFetchCount = 0;
    let historyCalls = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = String(url);
      if (u.endsWith(`/deals/${DEAL_ID}/history`)) {
        historyCalls += 1;
        return createJsonResponse([]);
      }
      if (u.endsWith(`/deals/${DEAL_ID}`)) {
        dealFetchCount += 1;
        if (dealFetchCount === 1) {
          return createJsonResponse(
            { error: { code: 'INTERNAL_ERROR', message: 'Database temporarily busy' } },
            500,
          );
        }
        return createJsonResponse(
          { error: { code: 'NOT_FOUND', message: 'Deal not found' } },
          404,
        );
      }
      if (u.includes('/pipelines')) return createJsonResponse(makePipelines());
      if (u.includes('/members')) return createJsonResponse(makeMembers());
      return createJsonResponse([], 200);
    });

    renderDetailRoute();
    expect(screen.getByLabelText('Loading deal details')).toBeInTheDocument();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Database temporarily busy');

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('Deal not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to deals/i })).toHaveAttribute(
      'href',
      '/w/alpha/deals',
    );
    expect(historyCalls).toBe(0);
  });

  it('prevents no-op PATCH requests, updates reactive Topbar breadcrumb on rename, and preserves exact monetary precision', async () => {
    let serverDeal = makeDeal({
      amount: '99999999999999.99',
      currency: 'USD',
    });
    const patchPayloads: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const method = init?.method ?? 'GET';
      const u = String(url);
      if (method === 'GET' && u.endsWith(`/deals/${DEAL_ID}`)) {
        return createJsonResponse(serverDeal);
      }
      if (method === 'GET' && u.endsWith(`/deals/${DEAL_ID}/history`)) {
        return createJsonResponse(makeHistory());
      }
      if (method === 'GET' && u.includes('/pipelines')) {
        return createJsonResponse(makePipelines());
      }
      if (method === 'GET' && u.includes('/members')) {
        return createJsonResponse(makeMembers());
      }
      if (method === 'GET' && u.includes('/activity?')) {
        return createJsonResponse({
          data: [
            {
              id: '77777777-7777-4777-8777-000000000002',
              source: 'stage_history',
              eventType: 'deal_moved',
              actorUserId: USER_ALICE,
              actorDisplayName: 'Alice Owner',
              occurredAt: T2,
              dealId: DEAL_ID,
              personId: null,
              companyId: null,
              noteId: null,
              taskId: null,
              metadata: { previousStageName: 'Lead', newStageName: 'Qualified' },
            },
            {
              id: '77777777-7777-4777-8777-000000000001',
              source: 'stage_history',
              eventType: 'deal_created',
              actorUserId: USER_FORMER,
              actorDisplayName: 'Former workspace member',
              occurredAt: T1,
              dealId: DEAL_ID,
              personId: null,
              companyId: null,
              noteId: null,
              taskId: null,
              metadata: { newStageName: 'Lead' },
            },
          ],
          nextCursor: null,
          hasMore: false,
        });
      }
      if (method === 'PATCH' && u.endsWith(`/deals/${DEAL_ID}`)) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        patchPayloads.push(body);
        serverDeal = makeDeal({
          ...serverDeal,
          name:
            typeof body['name'] === 'string' ? body['name'] : serverDeal.name,
          amount:
            body['amount'] !== undefined
              ? (body['amount'] as string | null)
              : serverDeal.amount,
          currency:
            typeof body['currency'] === 'string'
              ? body['currency']
              : serverDeal.currency,
          version: serverDeal.version + 1,
          updatedAt: T2,
        });
        return createJsonResponse(serverDeal);
      }
      return createJsonResponse({}, 404);
    });

    renderDetailRoute(DEAL_ID, makeTestQueryClient(), { withTopbar: true });

    // Topbar renders navigable Deals link + deal name (never raw UUID)
    const breadcrumbNav = await screen.findByRole('navigation', {
      name: 'Breadcrumb',
    });
    expect(
      within(breadcrumbNav).getByRole('link', { name: 'Deals' }),
    ).toHaveAttribute('href', '/w/alpha/deals');
    expect(
      await within(breadcrumbNav).findByText('Acme Platform Renewal'),
    ).toBeInTheDocument();
    expect(within(breadcrumbNav).queryByText(DEAL_ID)).not.toBeInTheDocument();

    // 14-integer-digit amount displays exact .99 without float rounding
    expect(screen.getByText('$99,999,999,999,999.99')).toBeInTheDocument();

    // No-op name commit sends 0 PATCH requests
    fireEvent.click(screen.getByRole('button', { name: 'Edit deal name' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(patchPayloads).toHaveLength(0);

    // Real rename updates server + reactive Topbar breadcrumb immediately
    fireEvent.click(screen.getByRole('button', { name: 'Edit deal name' }));
    fireEvent.change(screen.getByLabelText('Deal name'), {
      target: { value: 'Acme Platform Expansion' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(patchPayloads).toHaveLength(1);
    });
    expect(patchPayloads[0]).toEqual({
      name: 'Acme Platform Expansion',
      expected_version: 1,
    });
    expect(
      within(breadcrumbNav).getByText('Acme Platform Expansion'),
    ).toBeInTheDocument();

    // No-op amount commit sends 0 extra PATCHes; invalid USD->JPY fractional precision blocks before fetch
    fireEvent.click(
      screen.getByRole('button', { name: 'Edit amount and currency' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(patchPayloads).toHaveLength(1);

    fireEvent.click(
      screen.getByRole('button', { name: 'Edit amount and currency' }),
    );
    fireEvent.change(screen.getByLabelText('Deal currency'), {
      target: { value: 'JPY' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText(/JPY supports at most 0 decimal places/i),
    ).toBeInTheDocument();
    expect(patchPayloads).toHaveLength(1);

    // Fix to BHD 3 decimals with 14 integer digits -> submits single PATCH with expected_version 2
    fireEvent.change(screen.getByLabelText('Deal currency'), {
      target: { value: 'BHD' },
    });
    fireEvent.change(screen.getByLabelText('Deal amount'), {
      target: { value: '99999999999999.125' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(patchPayloads).toHaveLength(2);
    });
    expect(patchPayloads[1]).toEqual({
      amount: '99999999999999.125',
      currency: 'BHD',
      expected_version: 2,
    });
    expect(
      await screen.findByText(/99,999,999,999,999\.125/),
    ).toBeInTheDocument();
  });

  it('serializes concurrent property/stage mutations using latest confirmed deal.version and recovers cleanly from 409 STALE_VERSION', async () => {
    let serverDeal = makeDeal({ version: 1 });
    const sentVersions: Array<{ kind: string; expected_version: number }> = [];
    let resolveFirstPatch!: (res: Response) => void;
    let firstPatchDone = false;
    let failNextWithStale = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const method = init?.method ?? 'GET';
      const u = String(url);
      if (method === 'GET' && u.endsWith(`/deals/${DEAL_ID}`)) {
        return createJsonResponse(serverDeal);
      }
      if (method === 'GET' && u.endsWith(`/deals/${DEAL_ID}/history`)) {
        return createJsonResponse(makeHistory());
      }
      if (method === 'GET' && u.includes('/pipelines')) {
        return createJsonResponse(makePipelines());
      }
      if (method === 'GET' && u.includes('/members')) {
        return createJsonResponse(makeMembers());
      }
      if (method === 'GET' && u.includes('/activity?')) {
        return createJsonResponse({
          data: [
            {
              id: '77777777-7777-4777-8777-000000000002',
              source: 'stage_history',
              eventType: 'deal_moved',
              actorUserId: USER_ALICE,
              actorDisplayName: 'Alice Owner',
              occurredAt: T2,
              dealId: DEAL_ID,
              personId: null,
              companyId: null,
              noteId: null,
              taskId: null,
              metadata: { previousStageName: 'Lead', newStageName: 'Qualified' },
            },
            {
              id: '77777777-7777-4777-8777-000000000001',
              source: 'stage_history',
              eventType: 'deal_created',
              actorUserId: USER_FORMER,
              actorDisplayName: 'Former workspace member',
              occurredAt: T1,
              dealId: DEAL_ID,
              personId: null,
              companyId: null,
              noteId: null,
              taskId: null,
              metadata: { newStageName: 'Lead' },
            },
          ],
          nextCursor: null,
          hasMore: false,
        });
      }
      if (method === 'PATCH' && u.endsWith(`/deals/${DEAL_ID}`)) {
        const body = JSON.parse(String(init?.body)) as {
          name?: string;
          owner_id?: string | null;
          expected_version: number;
        };
        sentVersions.push({
          kind: body.name ? 'patch-name' : 'patch-owner',
          expected_version: body.expected_version,
        });

        if (!firstPatchDone) {
          firstPatchDone = true;
          return new Promise<Response>((resolve) => {
            resolveFirstPatch = resolve;
          });
        }

        if (failNextWithStale) {
          serverDeal = makeDeal({
            ...serverDeal,
            name: 'Updated Elsewhere',
            version: 5,
          });
          return createJsonResponse(
            {
              error: {
                code: 'CONFLICT',
                message: 'Deal was modified concurrently',
                details: { reason: 'STALE_VERSION' },
              },
            },
            409,
          );
        }

        serverDeal = makeDeal({
          ...serverDeal,
          ownerId: body.owner_id ?? null,
          version: serverDeal.version + 1,
        });
        return createJsonResponse(serverDeal);
      }
      return createJsonResponse({}, 404);
    });

    renderDetailRoute();
    expect(await screen.findByText('Acme Platform Renewal')).toBeInTheDocument();

    // Start mutation #1 (name edit) — remains pending
    fireEvent.click(screen.getByRole('button', { name: 'Edit deal name' }));
    fireEvent.change(screen.getByLabelText('Deal name'), {
      target: { value: 'Concurrent Name v2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(sentVersions).toHaveLength(1);
    });

    // Trigger mutation #2 (owner select) while mutation #1 is still in flight
    fireEvent.change(screen.getByLabelText('Owner'), {
      target: { value: USER_BOB },
    });

    // Mutation #2 MUST wait in queue and not send expected_version: 1 concurrently
    expect(sentVersions).toHaveLength(1);

    // Resolve mutation #1 with version 2 -> mutation #2 immediately runs with expected_version: 2!
    serverDeal = makeDeal({
      ...serverDeal,
      name: 'Concurrent Name v2',
      version: 2,
    });
    resolveFirstPatch(createJsonResponse(serverDeal));

    await waitFor(() => {
      expect(sentVersions).toEqual([
        { kind: 'patch-name', expected_version: 1 },
        { kind: 'patch-owner', expected_version: 2 },
      ]);
    });

    // Now force next PATCH to hit 409 STALE_VERSION -> shows banner & reloads version 5
    failNextWithStale = true;
    fireEvent.change(screen.getByLabelText('Owner'), {
      target: { value: '' },
    });

    const staleAlert = await screen.findByRole('alert');
    expect(staleAlert).toHaveTextContent(/modified concurrently/i);

    failNextWithStale = false;
    fireEvent.click(
      within(staleAlert).getByRole('button', { name: /reload latest deal/i }),
    );
    expect(await screen.findByText('Updated Elsewhere')).toBeInTheDocument();
    expect(screen.getByText('v5')).toBeInTheDocument();
  });

  it('handles Won transition immediately and Lost transition via LossReasonDialog (optional & skip)', async () => {
    let serverDeal = makeDeal();
    const movePayloads: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const method = init?.method ?? 'GET';
      const u = String(url);
      if (method === 'GET' && u.endsWith(`/deals/${DEAL_ID}`)) {
        return createJsonResponse(serverDeal);
      }
      if (method === 'GET' && u.endsWith(`/deals/${DEAL_ID}/history`)) {
        return createJsonResponse(makeHistory());
      }
      if (method === 'GET' && u.includes('/pipelines')) {
        return createJsonResponse(makePipelines());
      }
      if (method === 'GET' && u.includes('/members')) {
        return createJsonResponse(makeMembers());
      }
      if (method === 'GET' && u.includes('/activity?')) {
        return createJsonResponse({
          data: [
            {
              id: '77777777-7777-4777-8777-000000000002',
              source: 'stage_history',
              eventType: 'deal_moved',
              actorUserId: USER_ALICE,
              actorDisplayName: 'Alice Owner',
              occurredAt: T2,
              dealId: DEAL_ID,
              personId: null,
              companyId: null,
              noteId: null,
              taskId: null,
              metadata: { previousStageName: 'Lead', newStageName: 'Qualified' },
            },
            {
              id: '77777777-7777-4777-8777-000000000001',
              source: 'stage_history',
              eventType: 'deal_created',
              actorUserId: USER_FORMER,
              actorDisplayName: 'Former workspace member',
              occurredAt: T1,
              dealId: DEAL_ID,
              personId: null,
              companyId: null,
              noteId: null,
              taskId: null,
              metadata: { newStageName: 'Lead' },
            },
          ],
          nextCursor: null,
          hasMore: false,
        });
      }
      if (method === 'POST' && u.endsWith(`/deals/${DEAL_ID}/move`)) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        movePayloads.push(body);
        const stage = makePipelines()[0]!.stages!.find(
          (s) => s.id === body['to_stage_id'],
        )!;
        serverDeal = makeDeal({
          ...serverDeal,
          stageId: stage.id,
          stage: {
            id: stage.id,
            name: stage.name,
            stageType: stage.stageType,
            probability: stage.probability,
            color: stage.color,
            position: stage.position,
          },
          closedAt: stage.stageType === 'open' ? null : T2,
          lossReason:
            body['loss_reason'] !== undefined
              ? (body['loss_reason'] as string | null)
              : serverDeal.lossReason,
          version: serverDeal.version + 1,
        });
        return createJsonResponse(serverDeal);
      }
      return createJsonResponse({}, 404);
    });

    renderDetailRoute();
    expect(await screen.findByText('Acme Platform Renewal')).toBeInTheDocument();

    // Move directly to Closed Won (no dialog)
    fireEvent.click(screen.getByRole('button', { name: /closed won/i }));
    await waitFor(() => {
      expect(movePayloads).toHaveLength(1);
    });
    expect(movePayloads[0]).toEqual({
      to_stage_id: STAGE_WON,
      expected_version: 1,
    });
    expect(screen.getByText('Won')).toBeInTheDocument();

    // Move to Closed Lost -> opens LossReasonDialog; test "Skip & mark lost"
    fireEvent.click(screen.getByRole('button', { name: /closed lost/i }));
    const lossDialog = await screen.findByRole('dialog');
    fireEvent.click(
      within(lossDialog).getByRole('button', { name: /skip & mark lost/i }),
    );
    await waitFor(() => {
      expect(movePayloads).toHaveLength(2);
    });
    expect(movePayloads[1]).toEqual({
      to_stage_id: STAGE_LOST,
      expected_version: 2,
    });
    expect(screen.getByText('Lost')).toBeInTheDocument();

    // Move back Open -> then Lost with explicit reason
    fireEvent.click(screen.getByRole('button', { name: /^proposal/i }));
    await waitFor(() => {
      expect(movePayloads).toHaveLength(3);
    });

    fireEvent.click(screen.getByRole('button', { name: /closed lost/i }));
    const lossDialog2 = await screen.findByRole('dialog');
    fireEvent.change(within(lossDialog2).getByLabelText(/loss reason/i), {
      target: { value: 'Budget cut for Q4' },
    });
    fireEvent.click(
      within(lossDialog2).getByRole('button', { name: /save & mark lost/i }),
    );
    await waitFor(() => {
      expect(movePayloads).toHaveLength(4);
    });
    expect(movePayloads[3]).toEqual({
      to_stage_id: STAGE_LOST,
      expected_version: 4,
      loss_reason: 'Budget cut for Q4',
    });
    expect(await screen.findByText('Budget cut for Q4')).toBeInTheDocument();
  });

  it('manages contacts (add, promote primary, remove) without altering deal.version and renders read-only history with former-member fallback', async () => {
    let serverDeal = makeDeal({ version: 3 });
    const patchPayloads: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const method = init?.method ?? 'GET';
      const u = String(url);
      if (method === 'GET' && u.endsWith(`/deals/${DEAL_ID}`)) {
        return createJsonResponse(serverDeal);
      }
      if (method === 'GET' && u.endsWith(`/deals/${DEAL_ID}/history`)) {
        return createJsonResponse(makeHistory());
      }
      if (method === 'GET' && u.includes('/pipelines')) {
        return createJsonResponse(makePipelines());
      }
      if (method === 'GET' && u.includes('/members')) {
        return createJsonResponse(makeMembers());
      }
      if (method === 'GET' && u.includes('/activity?')) {
        return createJsonResponse({
          data: [
            {
              id: '77777777-7777-4777-8777-000000000002',
              source: 'stage_history',
              eventType: 'deal_moved',
              actorUserId: USER_ALICE,
              actorDisplayName: 'Alice Owner',
              occurredAt: T2,
              dealId: DEAL_ID,
              personId: null,
              companyId: null,
              noteId: null,
              taskId: null,
              metadata: { previousStageName: 'Lead', newStageName: 'Qualified' },
            },
            {
              id: '77777777-7777-4777-8777-000000000001',
              source: 'stage_history',
              eventType: 'deal_created',
              actorUserId: USER_FORMER,
              actorDisplayName: 'Former workspace member',
              occurredAt: T1,
              dealId: DEAL_ID,
              personId: null,
              companyId: null,
              noteId: null,
              taskId: null,
              metadata: { newStageName: 'Lead' },
            },
          ],
          nextCursor: null,
          hasMore: false,
        });
      }
      if (method === 'GET' && u.includes('/people')) {
        return createJsonResponse({
          data: [
            {
              id: PERSON_SAM,
              workspaceId: WS_A,
              firstName: 'Sam',
              lastName: 'Buyer',
              email: 'sam@acme.com',
              phone: null,
              jobTitle: null,
              city: null,
              companyId: COMPANY_1,
              customFields: {},
              createdBy: USER_ALICE,
              createdAt: T1,
              updatedAt: T1,
              company: null,
            },
          ],
          total: 1,
          limit: 20,
          offset: 0,
        });
      }
      if (method === 'POST' && u.endsWith(`/deals/${DEAL_ID}/contacts`)) {
        const body = JSON.parse(String(init?.body)) as {
          person_id: string;
          is_primary?: boolean;
          role?: string | null;
        };
        const created: DealContactSummary = {
          personId: body.person_id,
          firstName: 'Sam',
          lastName: 'Buyer',
          email: 'sam@acme.com',
          isPrimary: Boolean(body.is_primary),
          role: body.role ?? null,
        };
        serverDeal = makeDeal({
          ...serverDeal,
          contacts: [...(serverDeal.contacts ?? []), created],
        });
        return createJsonResponse(created, 201);
      }
      if (
        method === 'PATCH' &&
        u.endsWith(`/deals/${DEAL_ID}/contacts/${PERSON_SAM}`)
      ) {
        const updated: DealContactSummary = {
          personId: PERSON_SAM,
          firstName: 'Sam',
          lastName: 'Buyer',
          email: 'sam@acme.com',
          isPrimary: true,
          role: 'Signer',
        };
        serverDeal = makeDeal({
          ...serverDeal,
          contacts: (serverDeal.contacts ?? []).map((c) =>
            c.personId === PERSON_SAM
              ? updated
              : { ...c, isPrimary: false },
          ),
        });
        return createJsonResponse(updated);
      }
      if (
        method === 'DELETE' &&
        u.endsWith(`/deals/${DEAL_ID}/contacts/${PERSON_JANE}`)
      ) {
        serverDeal = makeDeal({
          ...serverDeal,
          contacts: (serverDeal.contacts ?? []).filter(
            (c) => c.personId !== PERSON_JANE,
          ),
        });
        return createJsonResponse({ success: true });
      }
      if (method === 'PATCH' && u.endsWith(`/deals/${DEAL_ID}`)) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        patchPayloads.push(body);
        serverDeal = makeDeal({
          ...serverDeal,
          name: String(body['name']),
          version: serverDeal.version + 1,
        });
        return createJsonResponse(serverDeal);
      }
      return createJsonResponse({}, 404);
    });

    const { container } = renderDetailRoute();
    expect(await screen.findByText('Jane Doe')).toBeInTheDocument();

    // Immutable history checks: Alice resolved, USER_FORMER falls back to "Former workspace member", 0 edit/delete buttons inside aside
    const historyAside = screen.getByRole('complementary', {
      name: 'Activity timeline',
    });
    expect(await within(historyAside).findByText('Alice Owner')).toBeInTheDocument();
    expect(
      within(historyAside).getByText('Former workspace member'),
    ).toBeInTheDocument();
    expect(within(historyAside).queryAllByRole('button')).toHaveLength(0);

    // Link Sam Buyer
    fireEvent.click(screen.getByRole('button', { name: /add contact/i }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Select primary contact' }),
    );
    fireEvent.click(await screen.findByText('Sam Buyer'));
    fireEvent.change(screen.getByLabelText(/role \(optional\)/i), {
      target: { value: 'Signer' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Link contact' }));

    expect(
      await screen.findByRole('link', { name: 'Sam Buyer' }),
    ).toBeInTheDocument();

    // Promote Sam Buyer to Primary & remove Jane Doe
    fireEvent.click(
      screen.getByRole('button', { name: 'Set Sam Buyer as primary contact' }),
    );
    await waitFor(() => {
      const samRow = container.querySelector(
        `[data-deal-contact-id="${PERSON_SAM}"]`,
      ) as HTMLElement;
      expect(within(samRow).getByText('Primary')).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Remove Jane Doe from deal' }),
    );
    await waitFor(() => {
      expect(screen.queryByText('Jane Doe')).not.toBeInTheDocument();
    });

    // Deal version remained 3 across contact operations; subsequent PATCH still sends expected_version: 3
    expect(screen.getByText('v3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit deal name' }));
    fireEvent.change(screen.getByLabelText('Deal name'), {
      target: { value: 'Post-Contact Rename' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(patchPayloads).toHaveLength(1);
    });
    expect(patchPayloads[0]).toEqual({
      name: 'Post-Contact Rename',
      expected_version: 3,
    });
  });

  it('soft-deletes deal with expected_version and handles STALE_VERSION on delete', async () => {
    let deleteAttempts = 0;
    let deleteBody: unknown;
    const serverDealA = makeDeal({ version: 2 });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const method = init?.method ?? 'GET';
      const u = String(url);
      if (u.includes(`/workspaces/${WS_A}/deals/${DEAL_ID}/history`)) {
        return createJsonResponse(makeHistory());
      }
      if (u.includes('/activity?')) {
        return createJsonResponse({ data: [], nextCursor: null, hasMore: false });
      }
      if (
        method === 'GET' &&
        u.includes(`/workspaces/${WS_A}/deals/${DEAL_ID}`)
      ) {
        return createJsonResponse(
          deleteAttempts > 0 ? { ...serverDealA, version: 4 } : serverDealA,
        );
      }
      if (method === 'DELETE' && u.endsWith(`/deals/${DEAL_ID}`)) {
        deleteAttempts += 1;
        deleteBody = JSON.parse(String(init?.body));
        if (deleteAttempts === 1) {
          return createJsonResponse(
            {
              error: {
                code: 'CONFLICT',
                message: 'Deal was modified concurrently',
                details: { reason: 'STALE_VERSION' },
              },
            },
            409,
          );
        }
        return createJsonResponse({ success: true });
      }
      if (u.includes('/pipelines')) return createJsonResponse(makePipelines());
      if (u.includes('/members')) return createJsonResponse(makeMembers());
      return createJsonResponse([], 200);
    });

    renderDetailRoute(DEAL_ID, makeTestQueryClient());
    expect(await screen.findByText('Acme Platform Renewal')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete deal' }));
    const confirm1 = await screen.findByRole('dialog');
    fireEvent.click(
      within(confirm1).getByRole('button', { name: 'Delete deal' }),
    );

    const staleBanner = await screen.findByRole('alert');
    expect(staleBanner).toHaveTextContent(/modified concurrently/i);
    expect(await screen.findByText('v4')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete deal' }));
    const confirm2 = await screen.findByRole('dialog');
    fireEvent.click(
      within(confirm2).getByRole('button', { name: 'Delete deal' }),
    );
    expect(await screen.findByTestId('deals-board-route')).toBeInTheDocument();
    expect(deleteBody).toEqual({ expected_version: 4 });
  });

  it('isolates workspace caches when switching workspaces', async () => {
    const serverDealA = makeDeal({ version: 2 });
    const serverDealB = makeDeal({
      id: DEAL_B_ID,
      workspaceId: WS_B,
      name: 'Beta Only Deal',
    });

    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { id: USER_ALICE, email: 'alice@acme.com', name: 'Alice Owner' },
      workspaces: [
        { id: WS_A, name: 'Alpha WS', slug: 'alpha', role: 'owner' },
        { id: WS_B, name: 'Beta WS', slug: 'beta', role: 'owner' },
      ],
      isAuthenticated: true,
      isLoading: false,
      error: null,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      refetch: vi.fn(),
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes(`/workspaces/${WS_A}/deals/${DEAL_ID}/history`)) {
        return createJsonResponse(makeHistory());
      }
      if (u.includes('/activity?')) {
        return createJsonResponse({ data: [], nextCursor: null, hasMore: false });
      }
      if (u.includes(`/workspaces/${WS_B}/deals/${DEAL_B_ID}/history`)) {
        return createJsonResponse([]);
      }
      if (u.includes(`/workspaces/${WS_A}/deals/${DEAL_ID}`)) {
        return createJsonResponse(serverDealA);
      }
      if (u.includes(`/workspaces/${WS_B}/deals/${DEAL_B_ID}`)) {
        return createJsonResponse(serverDealB);
      }
      if (u.includes('/pipelines')) return createJsonResponse(makePipelines());
      if (u.includes('/members')) return createJsonResponse(makeMembers());
      return createJsonResponse([], 200);
    });

    singletonQueryClient.clear();
    function SwitchHarness() {
      const navigate = useNavigate();
      return (
        <div>
          <button
            type="button"
            data-testid="switch-to-beta-deal"
            onClick={() => navigate(`/w/beta/deals/${DEAL_B_ID}`)}
          >
            Switch
          </button>
          <DealDetailPage />
        </div>
      );
    }

    render(
      <QueryClientProvider client={singletonQueryClient}>
        <ToastProvider>
          <MemoryRouter initialEntries={[`/w/alpha/deals/${DEAL_ID}`]}>
            <Routes>
              <Route
                path="/w/:workspaceSlug/deals/:id"
                element={
                  <WorkspaceProvider>
                    <SwitchHarness />
                  </WorkspaceProvider>
                }
              />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Acme Platform Renewal')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('switch-to-beta-deal'));
    expect(await screen.findByText('Beta Only Deal')).toBeInTheDocument();
    expect(screen.queryByText('Acme Platform Renewal')).not.toBeInTheDocument();
    expect(
      singletonQueryClient.getQueryData(['workspace', WS_A, 'deals', 'detail', DEAL_ID]),
    ).toBeUndefined();
    singletonQueryClient.clear();
  });

  it('renders XSS payloads strictly as plain text across properties, contacts, and history', async () => {
    const xss = '<script>window.__xssDeal=1</script><img src=x onerror=alert(1)>';
    const xssDeal = makeDeal({
      name: xss,
      description: xss,
      lossReason: xss,
      contacts: [
        {
          personId: PERSON_JANE,
          firstName: xss,
          lastName: null,
          email: null,
          isPrimary: true,
          role: xss,
        },
      ],
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = String(url);
      if (u.endsWith(`/deals/${DEAL_ID}`)) return createJsonResponse(xssDeal);
      if (u.endsWith(`/deals/${DEAL_ID}/history`)) {
        return createJsonResponse([
          {
            ...makeHistory()[0]!,
            reason: xss,
            metadata: {
              previousStageName: xss,
              newStageName: 'Proposal',
            },
          },
        ]);
      }
      if (u.includes('/pipelines')) return createJsonResponse(makePipelines());
      if (u.includes('/members')) return createJsonResponse(makeMembers());
      return createJsonResponse([], 200);
    });

    const { container } = renderDetailRoute();
    expect(await screen.findByRole('heading', { name: xss })).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
  });

  it('recovers queue after failure, blocks queued mutations after deleteDeal, and keeps different deals/workspaces independent', async () => {
    const qc = makeTestQueryClient();
    const dealA1 = makeDeal({ id: DEAL_ID, workspaceId: WS_A, name: 'Deal A1', version: 1 });
    const dealA2 = makeDeal({ id: DEAL_B_ID, workspaceId: WS_A, name: 'Deal A2', version: 1 });
    const dealB1 = makeDeal({ id: DEAL_ID, workspaceId: WS_B, name: 'Deal B1', version: 1 });

    qc.setQueryData(dealDetailQueryKey(WS_A, DEAL_ID), dealA1);
    qc.setQueryData(dealDetailQueryKey(WS_A, DEAL_B_ID), dealA2);
    qc.setQueryData(dealDetailQueryKey(WS_B, DEAL_ID), dealB1);

    let resolvePendingA1!: (res: Response) => void;
    let firstA1Patch = true;
    let resolveDeleteA1!: (res: Response) => void;
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const u = String(url);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url: u, method, body });

      if (method === 'PATCH' && u.includes(`/workspaces/${WS_A}/deals/${DEAL_ID}`)) {
        if (firstA1Patch) {
          firstA1Patch = false;
          return new Promise<Response>((resolve) => {
            resolvePendingA1 = resolve;
          });
        }
        return createJsonResponse({ ...dealA1, name: String(body?.name ?? 'Recovered'), version: 2 });
      }
      if (method === 'PATCH' && u.includes(`/workspaces/${WS_A}/deals/${DEAL_B_ID}`)) {
        return createJsonResponse({ ...dealA2, name: String(body?.name), version: 2 });
      }
      if (method === 'PATCH' && u.includes(`/workspaces/${WS_B}/deals/${DEAL_ID}`)) {
        return createJsonResponse({ ...dealB1, name: String(body?.name), version: 2 });
      }
      if (method === 'DELETE' && u.includes(`/workspaces/${WS_A}/deals/${DEAL_ID}`)) {
        return new Promise<Response>((resolve) => {
          resolveDeleteA1 = resolve;
        });
      }
      return createJsonResponse({}, 404);
    });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    );

    const { result: hookA1 } = renderHook(
      () => useDealDetailMutations({ workspaceId: WS_A, dealId: DEAL_ID }),
      { wrapper },
    );
    const { result: hookA2 } = renderHook(
      () => useDealDetailMutations({ workspaceId: WS_A, dealId: DEAL_B_ID }),
      { wrapper },
    );
    const { result: hookB1 } = renderHook(
      () => useDealDetailMutations({ workspaceId: WS_B, dealId: DEAL_ID }),
      { wrapper },
    );

    // 1. Start failing PATCH on A1 while A2 & B1 mutate independently without waiting
    let failedA1!: Promise<unknown>;
    let recoveredA1!: Promise<DealResponse>;
    await act(async () => {
      failedA1 = hookA1.current.updateDeal({ name: 'Should Fail' }).catch((e) => e);
      recoveredA1 = hookA1.current.updateDeal({ name: 'After Failure' });
    });

    await act(async () => {
      const [resA2, resB1] = await Promise.all([
        hookA2.current.updateDeal({ name: 'A2 Fast' }),
        hookB1.current.updateDeal({ name: 'B1 Fast' }),
      ]);
      expect(resA2.name).toBe('A2 Fast');
      expect(resB1.name).toBe('B1 Fast');
    });

    // Fail first A1 PATCH with 500 -> second queued A1 PATCH still executes with expected_version: 1
    resolvePendingA1(
      createJsonResponse({ error: { code: 'INTERNAL_ERROR', message: 'Boom' } }, 500),
    );
    const errA1 = await failedA1;
    expect(errA1).toBeInstanceOf(Error);
    const okA1 = await recoveredA1;
    expect(okA1.version).toBe(2);
    expect(okA1.name).toBe('After Failure');

    // 2. Delete A1 then queue a PATCH behind it -> PATCH must abort before hitting fetch
    const callsBeforeDelete = calls.length;
    let deletePromise!: Promise<unknown>;
    let postDeletePatch!: Promise<unknown>;
    await act(async () => {
      deletePromise = hookA1.current.deleteDeal();
      postDeletePatch = hookA1.current.updateDeal({ name: 'Zombie Update' }).catch((e) => e);
    });
    resolveDeleteA1(createJsonResponse({ success: true }));
    await deletePromise;
    const zombieErr = await postDeletePatch;
    expect((zombieErr as Error).message).toMatch(/deleted/i);
    expect(
      calls.slice(callsBeforeDelete).filter((c) => c.method === 'PATCH'),
    ).toHaveLength(0);
  });

  it('ignores delayed old-workspace responses during rapid workspace switching', async () => {
    let resolveAlphaDeal!: (res: Response) => void;
    const alphaDeal = makeDeal({ id: DEAL_ID, workspaceId: WS_A, name: 'Alpha Delayed Deal' });
    const betaDeal = makeDeal({ id: DEAL_B_ID, workspaceId: WS_B, name: 'Beta Fresh Deal' });

    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { id: USER_ALICE, email: 'alice@acme.com', name: 'Alice Owner' },
      workspaces: [
        { id: WS_A, name: 'Alpha WS', slug: 'alpha', role: 'owner' },
        { id: WS_B, name: 'Beta WS', slug: 'beta', role: 'owner' },
      ],
      isAuthenticated: true,
      isLoading: false,
      error: null,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      refetch: vi.fn(),
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes(`/workspaces/${WS_A}/deals/${DEAL_ID}`) && !u.endsWith('/history')) {
        return new Promise<Response>((resolve) => {
          resolveAlphaDeal = resolve;
        });
      }
      if (u.includes(`/workspaces/${WS_B}/deals/${DEAL_B_ID}`) && !u.endsWith('/history')) {
        return createJsonResponse(betaDeal);
      }
      if (u.includes('/pipelines')) return createJsonResponse(makePipelines());
      if (u.includes('/members')) return createJsonResponse(makeMembers());
      return createJsonResponse([], 200);
    });

    singletonQueryClient.clear();
    function RapidSwitchHarness() {
      const navigate = useNavigate();
      return (
        <div>
          <button
            type="button"
            data-testid="go-beta"
            onClick={() => navigate(`/w/beta/deals/${DEAL_B_ID}`)}
          >
            Beta
          </button>
          <DealDetailPage />
        </div>
      );
    }

    render(
      <QueryClientProvider client={singletonQueryClient}>
        <ToastProvider>
          <MemoryRouter initialEntries={[`/w/alpha/deals/${DEAL_ID}`]}>
            <Routes>
              <Route
                path="/w/:workspaceSlug/deals/:id"
                element={
                  <WorkspaceProvider>
                    <RapidSwitchHarness />
                  </WorkspaceProvider>
                }
              />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    );

    // Switch immediately while Alpha is still in-flight
    fireEvent.click(screen.getByTestId('go-beta'));
    expect(await screen.findByText('Beta Fresh Deal')).toBeInTheDocument();

    // Now resolve delayed Alpha response -> must NOT overwrite Beta UI or cache
    await act(async () => {
      resolveAlphaDeal(createJsonResponse(alphaDeal));
    });
    expect(screen.getByText('Beta Fresh Deal')).toBeInTheDocument();
    expect(screen.queryByText('Alpha Delayed Deal')).not.toBeInTheDocument();
    expect(
      singletonQueryClient.getQueryData<DealResponse>(
        dealDetailQueryKey(WS_B, DEAL_B_ID),
      )?.name,
    ).toBe('Beta Fresh Deal');
    singletonQueryClient.clear();
  });

  it('preserves concurrent deal property updates when a contact mutation fails and serializes primary contact changes', async () => {
    const qc = makeTestQueryClient();
    const initialDeal = makeDeal({
      version: 1,
      name: 'Original Name',
      contacts: [
        {
          personId: PERSON_JANE,
          firstName: 'Jane',
          lastName: 'Doe',
          email: 'jane@acme.com',
          isPrimary: true,
          role: 'Champion',
        },
        {
          personId: PERSON_SAM,
          firstName: 'Sam',
          lastName: 'Buyer',
          email: 'sam@acme.com',
          isPrimary: false,
          role: 'Signer',
        },
      ],
    });
    qc.setQueryData(dealDetailQueryKey(WS_A, DEAL_ID), initialDeal);

    let resolveContactFail!: (res: Response) => void;
    let firstContactPatch = true;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const u = String(url);
      const method = init?.method ?? 'GET';
      if (method === 'PATCH' && u.endsWith(`/deals/${DEAL_ID}`)) {
        const body = JSON.parse(String(init?.body)) as { name: string };
        return createJsonResponse({
          ...initialDeal,
          name: body.name,
          version: 2,
        });
      }
      if (method === 'PATCH' && u.includes(`/deals/${DEAL_ID}/contacts/`)) {
        if (firstContactPatch) {
          firstContactPatch = false;
          return new Promise<Response>((resolve) => {
            resolveContactFail = resolve;
          });
        }
        return createJsonResponse({
          personId: PERSON_SAM,
          firstName: 'Sam',
          lastName: 'Buyer',
          email: 'sam@acme.com',
          isPrimary: true,
          role: 'Signer',
        });
      }
      if (method === 'GET' && u.endsWith(`/deals/${DEAL_ID}`)) {
        return createJsonResponse({ ...initialDeal, name: 'Concurrent Rename', version: 2 });
      }
      return createJsonResponse({}, 404);
    });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    );

    const { result } = renderHook(
      () => useDealDetailMutations({ workspaceId: WS_A, dealId: DEAL_ID }),
      { wrapper },
    );

    // Start Set Primary on Sam (optimistically Sam=primary, Jane=false), then concurrently rename deal
    let failContactPromise!: Promise<unknown>;
    await act(async () => {
      failContactPromise = result.current
        .updateContact({ personId: PERSON_SAM, input: { is_primary: true } })
        .catch((e) => e);
      await result.current.updateDeal({ name: 'Concurrent Rename' });
    });

    // Now fail contact update -> rollback restores Jane=primary without overwriting Concurrent Rename or v2!
    await act(async () => {
      resolveContactFail(
        createJsonResponse(
          { error: { code: 'INTERNAL_ERROR', message: 'Contact update failed' } },
          500,
        ),
      );
      await failContactPromise;
    });

    const afterRollback = qc.getQueryData<DealResponse>(dealDetailQueryKey(WS_A, DEAL_ID))!;
    expect(afterRollback.name).toBe('Concurrent Rename');
    expect(afterRollback.version).toBe(2);
    expect(afterRollback.contacts?.filter((c) => c.isPrimary)).toHaveLength(1);
    expect(afterRollback.contacts?.find((c) => c.isPrimary)?.personId).toBe(PERSON_JANE);

    // Subsequent primary promotion succeeds with exactly 1 primary contact (Sam) and leaves version at 2
    await act(async () => {
      await result.current.updateContact({
        personId: PERSON_SAM,
        input: { is_primary: true },
      });
    });

    const afterSuccess = qc.getQueryData<DealResponse>(dealDetailQueryKey(WS_A, DEAL_ID))!;
    expect(afterSuccess.version).toBe(2);
    expect(afterSuccess.contacts?.filter((c) => c.isPrimary)).toHaveLength(1);
    expect(afterSuccess.contacts?.find((c) => c.isPrimary)?.personId).toBe(PERSON_SAM);
  });

  it('resets local property and add-contact drafts when navigating between deals in the same workspace, but preserves drafts on same-deal refetch', async () => {
    const dealA = makeDeal({
      id: DEAL_ID,
      name: 'Deal Alpha',
      description: 'Alpha description',
    });
    const dealB = makeDeal({
      id: DEAL_B_ID,
      name: 'Deal Beta',
      description: 'Beta description',
      contacts: [],
    });

    vi.spyOn(WorkspaceContext, 'useActiveWorkspace').mockReturnValue({
      workspace: { id: WS_A, name: 'Acme Alpha', slug: 'alpha', role: 'member' },
      role: 'member',
      isOwner: false,
      isAdmin: false,
      isMember: true,
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = String(url);
      if (u.endsWith(`/deals/${DEAL_ID}`)) return createJsonResponse(dealA);
      if (u.endsWith(`/deals/${DEAL_B_ID}`)) return createJsonResponse(dealB);
      if (u.includes('/history')) return createJsonResponse([]);
      if (u.includes('/pipelines')) return createJsonResponse(makePipelines());
      if (u.includes('/members')) return createJsonResponse(makeMembers());
      return createJsonResponse([], 200);
    });

    function SameWorkspaceNavHarness() {
      const navigate = useNavigate();
      return (
        <div>
          <button
            type="button"
            data-testid="nav-to-deal-b"
            onClick={() => navigate(`/w/alpha/deals/${DEAL_B_ID}`)}
          >
            Go Deal B
          </button>
          <DealDetailPage />
        </div>
      );
    }

    render(
      <QueryClientProvider client={makeTestQueryClient()}>
        <ToastProvider>
          <MemoryRouter initialEntries={[`/w/alpha/deals/${DEAL_ID}`]}>
            <Routes>
              <Route
                path="/w/:workspaceSlug/deals/:id"
                element={<SameWorkspaceNavHarness />}
              />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Deal Alpha')).toBeInTheDocument();

    // 1. Begin editing description and opening add-contact form on Deal A
    fireEvent.click(
      screen.getByRole('button', { name: 'Edit deal description' }),
    );
    const descInput = screen.getByLabelText('Deal description');
    fireEvent.change(descInput, { target: { value: 'Unfinished Deal A draft' } });

    fireEvent.click(screen.getByRole('button', { name: /add contact/i }));
    const roleInput = screen.getByLabelText(/role \(optional\)/i);
    fireEvent.change(roleInput, { target: { value: 'Draft Role A' } });

    // 2. Normal refetch of Deal A must NOT discard active drafts
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(screen.getByLabelText('Deal description')).toHaveValue(
        'Unfinished Deal A draft',
      );
      expect(screen.getByLabelText(/role \(optional\)/i)).toHaveValue(
        'Draft Role A',
      );
    });

    // 3. Navigate to Deal B in the same workspace -> drafts and open forms reset cleanly
    fireEvent.click(screen.getByTestId('nav-to-deal-b'));
    expect(await screen.findByText('Deal Beta')).toBeInTheDocument();
    expect(screen.queryByLabelText('Deal description')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/role \(optional\)/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Unfinished Deal A draft')).not.toBeInTheDocument();
    expect(screen.getByText('Beta description')).toBeInTheDocument();
  });
});

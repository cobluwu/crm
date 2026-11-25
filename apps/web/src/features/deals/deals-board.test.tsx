import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { DealResponse, PipelineResponse } from '@crm/shared';
import { ToastProvider } from '../../components/ui/toast';
import { queryClient as singletonQueryClient } from '../../lib/query-client';
import * as AuthContext from '../auth/auth-context';
import * as WorkspaceContext from '../workspaces/workspace-context';
import { WorkspaceProvider } from '../workspaces/workspace-context';
import { CompanyPicker } from '../records/CompanyPicker';
import { PersonPicker } from './PersonPicker';
import { DealsPage } from './DealsPage';
import { DEAL_COLUMN_PAGE_SIZE } from './use-deals';

const WS_A = '11111111-1111-4111-8111-111111111111';
const WS_B = '22222222-2222-4222-8222-222222222222';
const USER_1 = '33333333-3333-4333-8333-333333333333';
const PERSON_1 = '44444444-4444-4444-8444-444444444441';
const COMPANY_1 = '55555555-5555-4555-8555-555555555551';

const PIPE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const PIPE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

const STAGE_LEAD = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const STAGE_QUALIFIED = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
const STAGE_NEGOTIATION = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
const STAGE_WON = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc4';
const STAGE_B_1 = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';

const T1 = '2026-11-25T01:00:00.000Z';

function makeDealUuid(index: number): string {
  const hex = index.toString(16).padStart(12, '0');
  return `99999999-9999-4999-8999-${hex}`;
}

function makePipelines(): { wsA: PipelineResponse[]; wsB: PipelineResponse[] } {
  return {
    wsA: [
      {
        id: PIPE_A,
        workspaceId: WS_A,
        name: 'Sales Pipeline',
        description: 'Core B2B revenue funnel',
        isDefault: true,
        createdBy: USER_1,
        createdAt: T1,
        updatedAt: T1,
        stagesUpdatedAt: T1,
        dealCount: 3,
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
            id: STAGE_QUALIFIED,
            workspaceId: WS_A,
            pipelineId: PIPE_A,
            name: 'Qualified',
            description: null,
            position: 2048,
            color: 'indigo',
            stageType: 'open',
            probability: 25,
            createdAt: T1,
            updatedAt: T1,
          },
          {
            id: STAGE_NEGOTIATION,
            workspaceId: WS_A,
            pipelineId: PIPE_A,
            name: 'Negotiation',
            description: null,
            position: 3072,
            color: 'amber',
            stageType: 'open',
            probability: 80,
            createdAt: T1,
            updatedAt: T1,
          },
          {
            id: STAGE_WON,
            workspaceId: WS_A,
            pipelineId: PIPE_A,
            name: 'Closed Won',
            description: null,
            position: 4096,
            color: 'green',
            stageType: 'won',
            probability: 100,
            createdAt: T1,
            updatedAt: T1,
          },
        ],
      },
    ],
    wsB: [
      {
        id: PIPE_B,
        workspaceId: WS_B,
        name: 'Beta Funnel',
        description: null,
        isDefault: true,
        createdBy: USER_1,
        createdAt: T1,
        updatedAt: T1,
        stagesUpdatedAt: T1,
        dealCount: 1,
        stages: [
          {
            id: STAGE_B_1,
            workspaceId: WS_B,
            pipelineId: PIPE_B,
            name: 'Beta Discovery',
            description: null,
            position: 1024,
            color: 'purple',
            stageType: 'open',
            probability: 20,
            createdAt: T1,
            updatedAt: T1,
          },
        ],
      },
    ],
  };
}

function makeDeal(
  id: string,
  name: string,
  stageId: string,
  opts: Partial<DealResponse> = {},
): DealResponse {
  return {
    id,
    workspaceId: opts.workspaceId ?? WS_A,
    pipelineId: opts.pipelineId ?? PIPE_A,
    stageId,
    name,
    amount: opts.amount !== undefined ? opts.amount : '10000.00',
    currency: opts.currency ?? 'USD',
    expectedCloseDate: opts.expectedCloseDate ?? '2026-12-31',
    closedAt: opts.closedAt ?? null,
    stageEnteredAt: opts.stageEnteredAt ?? T1,
    description: opts.description ?? null,
    lossReason: opts.lossReason ?? null,
    position: opts.position ?? 1024,
    version: opts.version ?? 1,
    companyId: opts.companyId ?? null,
    ownerId: opts.ownerId ?? null,
    createdBy: USER_1,
    createdAt: T1,
    updatedAt: T1,
    pipeline: opts.pipeline ?? { id: PIPE_A, name: 'Sales Pipeline' },
    stage: opts.stage ?? {
      id: stageId,
      name: 'Lead',
      stageType: 'open',
      probability: 10,
      color: 'blue',
      position: 1024,
    },
    company: opts.company ?? null,
    owner: opts.owner ?? null,
    contacts: opts.contacts ?? [],
  };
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

function openDealStageMenu(dealName: string) {
  const trigger = screen.getByRole('button', {
    name: `Deal actions for ${dealName}`,
  });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  fireEvent.click(trigger);
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
}

describe('DealsPage & Kanban Board (Phase 2E)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function renderDealsPage(
    role: 'owner' | 'admin' | 'member' = 'member',
    qc = makeTestQueryClient(),
  ) {
    vi.spyOn(WorkspaceContext, 'useActiveWorkspace').mockReturnValue({
      workspace: { id: WS_A, name: 'Acme Alpha', slug: 'alpha', role },
      role,
      isOwner: role === 'owner',
      isAdmin: role === 'owner' || role === 'admin',
      isMember: true,
    });

    return {
      qc,
      ...render(
        <QueryClientProvider client={qc}>
          <ToastProvider>
            <MemoryRouter>
              <DealsPage />
            </MemoryRouter>
          </ToastProvider>
        </QueryClientProvider>,
      ),
    };
  }

  it('shows loading skeletons, error recovery with retry, and empty state', async () => {
    let attempt = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).includes('/pipelines')) {
        attempt += 1;
        if (attempt === 1) {
          return createJsonResponse(
            { error: { code: 'INTERNAL_ERROR', message: 'Pipelines unavailable' } },
            500,
          );
        }
        return createJsonResponse([]);
      }
      return createJsonResponse({ data: [], total: 0, limit: 25, offset: 0 });
    });

    renderDealsPage('admin');
    expect(screen.getByLabelText('Loading deals board')).toBeInTheDocument();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Pipelines unavailable');

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(
      await screen.findByText('No pipelines configured'),
    ).toBeInTheDocument();
  });

  it('supports moving a deal from a full 50-deal first page and reconciles multi-page boundaries without duplicates or skipped records', async () => {
    const pipelines = makePipelines();
    const leadDeals: DealResponse[] = Array.from({ length: 50 }, (_, idx) =>
      makeDeal(makeDealUuid(idx + 1), `Lead Deal ${idx + 1}`, STAGE_LEAD, {
        position: (idx + 1) * 1024,
      }),
    );
    const qualifiedDeals: DealResponse[] = [];
    let leadRefetchCountAfterMove = 0;
    let movedOnServer = false;

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url, init) => {
        const method = init?.method ?? 'GET';
        const urlStr = String(url);

        if (method === 'GET' && urlStr.includes('/pipelines')) {
          return createJsonResponse(pipelines.wsA);
        }

        if (method === 'GET' && urlStr.includes('/deals')) {
          const parsedUrl = new URL(urlStr, 'http://localhost');
          const stageId = parsedUrl.searchParams.get('stage_id');
          const offset = Number(parsedUrl.searchParams.get('offset') ?? '0');
          const limit = Number(
            parsedUrl.searchParams.get('limit') ?? String(DEAL_COLUMN_PAGE_SIZE),
          );

          if (stageId === STAGE_LEAD) {
            if (movedOnServer) {
              leadRefetchCountAfterMove += 1;
            }
            const slice = leadDeals.slice(offset, offset + limit);
            return createJsonResponse({
              data: slice,
              total: leadDeals.length,
              limit,
              offset,
            });
          }

          if (stageId === STAGE_QUALIFIED) {
            return createJsonResponse({
              data: qualifiedDeals.slice(offset, offset + limit),
              total: qualifiedDeals.length,
              limit,
              offset,
            });
          }

          return createJsonResponse({ data: [], total: 0, limit, offset });
        }

        if (method === 'POST' && urlStr.endsWith('/move')) {
          const body = JSON.parse(String(init?.body)) as {
            to_stage_id: string;
            expected_version: number;
          };
          expect(body.expected_version).toBe(1);
          const idx = leadDeals.findIndex((d) =>
            urlStr.includes(`/deals/${d.id}/move`),
          );
          const [moved] = leadDeals.splice(idx, 1);
          const updated: DealResponse = {
            ...moved!,
            stageId: body.to_stage_id,
            version: moved!.version + 1,
            position: 1024,
            stage: {
              id: STAGE_QUALIFIED,
              name: 'Qualified',
              stageType: 'open',
              probability: 25,
              color: 'indigo',
              position: 2048,
            },
          };
          qualifiedDeals.push(updated);
          movedOnServer = true;
          return createJsonResponse(updated);
        }

        return createJsonResponse({}, 404);
      });

    const { container } = renderDealsPage('member');

    // Initial Page 1 shows 25 loaded deals while column badge shows full server total 50
    expect(await screen.findByText('Lead Deal 1')).toBeInTheDocument();
    expect(screen.getByTestId(`stage-count-${STAGE_LEAD}`)).toHaveTextContent(
      '50',
    );
    expect(screen.queryByText('Lead Deal 26')).not.toBeInTheDocument();

    // Load page 2 -> shows Lead Deal 26..50 while keeping total = 50 (never incrementing)
    fireEvent.click(
      screen.getByRole('button', { name: /load more \(25 remaining\)/i }),
    );
    expect(await screen.findByText('Lead Deal 26')).toBeInTheDocument();
    expect(screen.getByText('Lead Deal 50')).toBeInTheDocument();
    expect(screen.getByTestId(`stage-count-${STAGE_LEAD}`)).toHaveTextContent(
      '50',
    );

    // Move Lead Deal 1 from Lead -> Qualified via accessible stage menu
    openDealStageMenu('Lead Deal 1');
    const menuItem = await screen.findByRole('menuitem', {
      name: /qualified/i,
    });
    fireEvent.click(menuItem);

    // Wait for settlement & multi-page server reconciliation (Page 1 & Page 2 refetched cleanly)
    await waitFor(() => {
      expect(leadRefetchCountAfterMove).toBeGreaterThanOrEqual(2);
    });
    await waitFor(() => {
      expect(screen.getByTestId(`stage-count-${STAGE_LEAD}`)).toHaveTextContent(
        '49',
      );
      expect(
        screen.getByTestId(`stage-count-${STAGE_QUALIFIED}`),
      ).toHaveTextContent('1');
    });

    // Lead Deal 2..50 are all present without duplicates or omitted Deal 26 at page boundary
    const leadColumn = container.querySelector(
      `[data-stage-column-id="${STAGE_LEAD}"]`,
    )!;
    const leadCardIds = Array.from(
      leadColumn.querySelectorAll('[data-deal-id]'),
    ).map((el) => el.getAttribute('data-deal-id'));
    expect(leadCardIds).toHaveLength(49);
    expect(new Set(leadCardIds).size).toBe(49);
    expect(within(leadColumn as HTMLElement).getByText('Lead Deal 26')).toBeInTheDocument();
    expect(within(leadColumn as HTMLElement).queryByText('Lead Deal 1')).not.toBeInTheDocument();

    const qualifiedColumn = container.querySelector(
      `[data-stage-column-id="${STAGE_QUALIFIED}"]`,
    )!;
    expect(
      within(qualifiedColumn as HTMLElement).getByText('Lead Deal 1'),
    ).toBeInTheDocument();
    expect(
      fetchSpy.mock.calls.some(([u]) => String(u).endsWith('/move')),
    ).toBe(true);
  });

  it('handles moving a deal into a column with multiple loaded pages (50 -> 51) cleanly', async () => {
    const pipelines = makePipelines();
    const qualifiedDeals: DealResponse[] = Array.from({ length: 50 }, (_, i) =>
      makeDeal(makeDealUuid(i + 100), `Qualified Deal ${i + 1}`, STAGE_QUALIFIED, {
        position: (i + 1) * 1024,
      }),
    );
    const incomingDeal = makeDeal(makeDealUuid(1), 'Inbound Lead Deal', STAGE_LEAD, {
      position: 1024,
    });
    const leadDeals: DealResponse[] = [incomingDeal];
    let settledQualifiedRefetches = 0;
    let moved = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const method = init?.method ?? 'GET';
      const urlStr = String(url);

      if (method === 'GET' && urlStr.includes('/pipelines')) {
        return createJsonResponse(pipelines.wsA);
      }
      if (method === 'GET' && urlStr.includes('/deals')) {
        const parsedUrl = new URL(urlStr, 'http://localhost');
        const stageId = parsedUrl.searchParams.get('stage_id');
        const offset = Number(parsedUrl.searchParams.get('offset') ?? '0');
        const limit = Number(
          parsedUrl.searchParams.get('limit') ?? String(DEAL_COLUMN_PAGE_SIZE),
        );

        if (stageId === STAGE_LEAD) {
          return createJsonResponse({
            data: leadDeals.slice(offset, offset + limit),
            total: leadDeals.length,
            limit,
            offset,
          });
        }
        if (stageId === STAGE_QUALIFIED) {
          if (moved) {
            settledQualifiedRefetches += 1;
          }
          return createJsonResponse({
            data: qualifiedDeals.slice(offset, offset + limit),
            total: qualifiedDeals.length,
            limit,
            offset,
          });
        }
        return createJsonResponse({ data: [], total: 0, limit, offset });
      }

      if (method === 'POST' && urlStr.endsWith('/move')) {
        leadDeals.splice(0, 1);
        const movedDeal: DealResponse = {
          ...incomingDeal,
          stageId: STAGE_QUALIFIED,
          version: 2,
          position: 51 * 1024,
          stage: {
            id: STAGE_QUALIFIED,
            name: 'Qualified',
            stageType: 'open',
            probability: 25,
            color: 'indigo',
            position: 2048,
          },
        };
        qualifiedDeals.push(movedDeal);
        moved = true;
        return createJsonResponse(movedDeal);
      }

      return createJsonResponse({}, 404);
    });

    const { container } = renderDealsPage('member');
    expect(await screen.findByText('Inbound Lead Deal')).toBeInTheDocument();

    // Load page 2 on Qualified (all 50 loaded)
    const qualifiedCol = container.querySelector(
      `[data-stage-column-id="${STAGE_QUALIFIED}"]`,
    ) as HTMLElement;
    fireEvent.click(
      within(qualifiedCol).getByRole('button', {
        name: /load more \(25 remaining\)/i,
      }),
    );
    expect(await within(qualifiedCol).findByText('Qualified Deal 50')).toBeInTheDocument();

    // Move Inbound Lead Deal into Qualified
    openDealStageMenu('Inbound Lead Deal');
    fireEvent.click(
      await screen.findByRole('menuitem', { name: /qualified/i }),
    );

    await waitFor(() => {
      expect(settledQualifiedRefetches).toBeGreaterThanOrEqual(2);
    });

    // Server reconciliation restores authoritative pages (1..50 in first 2 pages, total 51, Load more for 51st)
    await waitFor(() => {
      expect(
        screen.getByTestId(`stage-count-${STAGE_QUALIFIED}`),
      ).toHaveTextContent('51');
      expect(
        within(qualifiedCol).getByRole('button', {
          name: /load more \(1 remaining\)/i,
        }),
      ).toBeInTheDocument();
    });

    const qualifiedIds = Array.from(
      qualifiedCol.querySelectorAll('[data-deal-id]'),
    ).map((el) => el.getAttribute('data-deal-id'));
    expect(new Set(qualifiedIds).size).toBe(qualifiedIds.length);
  });

  it('preserves concurrent successful move B when concurrent move A fails from the same source column without flashing stale counts', async () => {
    const pipelines = makePipelines();
    const dealA = makeDeal(makeDealUuid(1), 'Deal Alpha', STAGE_LEAD, {
      position: 1024,
    });
    const dealB = makeDeal(makeDealUuid(2), 'Deal Beta', STAGE_LEAD, {
      position: 2048,
    });
    const dealC = makeDeal(makeDealUuid(3), 'Deal Gamma', STAGE_LEAD, {
      position: 3072,
    });

    const leadServer = [dealA, dealB, dealC];
    const qualifiedServer: DealResponse[] = [];
    const negotiationServer: DealResponse[] = [];

    let resolveMoveA!: (res: Response) => void;
    let resolveMoveB!: (res: Response) => void;
    const moveAPromise = new Promise<Response>((r) => {
      resolveMoveA = r;
    });
    const moveBPromise = new Promise<Response>((r) => {
      resolveMoveB = r;
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const method = init?.method ?? 'GET';
      const urlStr = String(url);

      if (method === 'GET' && urlStr.includes('/pipelines')) {
        return createJsonResponse(pipelines.wsA);
      }

      if (method === 'GET' && urlStr.includes('/deals')) {
        const parsedUrl = new URL(urlStr, 'http://localhost');
        const stageId = parsedUrl.searchParams.get('stage_id');
        if (stageId === STAGE_LEAD) {
          return createJsonResponse({
            data: leadServer,
            total: leadServer.length,
            limit: 25,
            offset: 0,
          });
        }
        if (stageId === STAGE_QUALIFIED) {
          return createJsonResponse({
            data: qualifiedServer,
            total: qualifiedServer.length,
            limit: 25,
            offset: 0,
          });
        }
        if (stageId === STAGE_NEGOTIATION) {
          return createJsonResponse({
            data: negotiationServer,
            total: negotiationServer.length,
            limit: 25,
            offset: 0,
          });
        }
        return createJsonResponse({ data: [], total: 0, limit: 25, offset: 0 });
      }

      if (method === 'POST' && urlStr.includes(`/deals/${dealA.id}/move`)) {
        return moveAPromise;
      }
      if (method === 'POST' && urlStr.includes(`/deals/${dealB.id}/move`)) {
        return moveBPromise;
      }

      return createJsonResponse({}, 404);
    });

    const { container } = renderDealsPage('member');
    expect(await screen.findByText('Deal Alpha')).toBeInTheDocument();
    expect(screen.getByText('Deal Beta')).toBeInTheDocument();
    expect(screen.getByText('Deal Gamma')).toBeInTheDocument();
    expect(screen.getByTestId(`stage-count-${STAGE_LEAD}`)).toHaveTextContent(
      '3',
    );

    // 1. Start Move A: Deal Alpha (Lead -> Negotiation)
    openDealStageMenu('Deal Alpha');
    fireEvent.click(
      await screen.findByRole('menuitem', { name: /negotiation/i }),
    );

    // 2. Concurrently start Move B: Deal Beta (Lead -> Qualified)
    openDealStageMenu('Deal Beta');
    fireEvent.click(
      await screen.findByRole('menuitem', { name: /qualified/i }),
    );

    // Both moves active optimistically: Lead=1, Qualified=1, Negotiation=1
    await waitFor(() => {
      expect(screen.getByTestId(`stage-count-${STAGE_LEAD}`)).toHaveTextContent(
        '1',
      );
      expect(
        screen.getByTestId(`stage-count-${STAGE_QUALIFIED}`),
      ).toHaveTextContent('1');
      expect(
        screen.getByTestId(`stage-count-${STAGE_NEGOTIATION}`),
      ).toHaveTextContent('1');
    });

    // 3. Deal Beta SUCCEEDS while Deal Alpha is still in flight
    const idxB = leadServer.findIndex((d) => d.id === dealB.id);
    leadServer.splice(idxB, 1);
    const updatedB: DealResponse = {
      ...dealB,
      stageId: STAGE_QUALIFIED,
      version: 2,
      stage: {
        id: STAGE_QUALIFIED,
        name: 'Qualified',
        stageType: 'open',
        probability: 25,
        color: 'indigo',
        position: 2048,
      },
    };
    qualifiedServer.push(updatedB);
    resolveMoveB(createJsonResponse(updatedB));

    // While Deal Alpha is STILL in flight, Lead must NOT flash stale pre-move count (2) or resurrect Deal Beta
    await waitFor(() => {
      expect(screen.getByTestId(`stage-count-${STAGE_LEAD}`)).toHaveTextContent(
        '1',
      );
    });

    // 4. Deal Alpha FAILS with 409 STALE_VERSION
    resolveMoveA(
      createJsonResponse(
        {
          error: {
            code: 'CONFLICT',
            message: 'Deal was modified concurrently; refresh and retry',
            details: { reason: 'STALE_VERSION' },
          },
        },
        409,
      ),
    );

    // Toast notifies conflict
    expect(
      await screen.findByText(/modified concurrently/i),
    ).toBeInTheDocument();

    // Final authoritative state:
    // - Deal Alpha & Deal Gamma remain in Lead (total = 2)
    // - Deal Beta stays in Qualified (total = 1), NEVER overwritten by Alpha's rollback
    // - Negotiation is empty (total = 0)
    await waitFor(() => {
      expect(screen.getByTestId(`stage-count-${STAGE_LEAD}`)).toHaveTextContent(
        '2',
      );
      expect(
        screen.getByTestId(`stage-count-${STAGE_QUALIFIED}`),
      ).toHaveTextContent('1');
      expect(
        screen.getByTestId(`stage-count-${STAGE_NEGOTIATION}`),
      ).toHaveTextContent('0');
    });

    const leadCol = container.querySelector(
      `[data-stage-column-id="${STAGE_LEAD}"]`,
    ) as HTMLElement;
    const qualifiedCol = container.querySelector(
      `[data-stage-column-id="${STAGE_QUALIFIED}"]`,
    ) as HTMLElement;
    expect(within(leadCol).getByText('Deal Alpha')).toBeInTheDocument();
    expect(within(leadCol).getByText('Deal Gamma')).toBeInTheDocument();
    expect(within(leadCol).queryByText('Deal Beta')).not.toBeInTheDocument();
    expect(within(qualifiedCol).getByText('Deal Beta')).toBeInTheDocument();
  });

  it('creates a deal with atomic contact association via POST /deals and enforces currency precision', async () => {
    const pipelines = makePipelines();
    const createdPayloads: unknown[] = [];
    const leadDeals: DealResponse[] = [];

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url, init) => {
        const method = init?.method ?? 'GET';
        const urlStr = String(url);

        if (method === 'GET' && urlStr.includes('/pipelines')) {
          return createJsonResponse(pipelines.wsA);
        }
        if (method === 'GET' && urlStr.includes('/members')) {
          return createJsonResponse([
            {
              userId: USER_1,
              workspaceId: WS_A,
              role: 'owner',
              createdAt: T1,
              user: { id: USER_1, name: 'Alice Owner', email: 'alice@test.com' },
            },
          ]);
        }
        if (method === 'GET' && urlStr.includes('/people')) {
          return createJsonResponse({
            data: [
              {
                id: PERSON_1,
                workspaceId: WS_A,
                firstName: 'Jane',
                lastName: 'Doe',
                email: 'jane@acme.com',
                phone: null,
                jobTitle: null,
                city: null,
                companyId: COMPANY_1,
                customFields: {},
                createdBy: USER_1,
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
        if (method === 'GET' && urlStr.includes('/companies')) {
          return createJsonResponse({
            data: [],
            total: 0,
            limit: 20,
            offset: 0,
          });
        }
        if (method === 'GET' && urlStr.includes('/deals')) {
          const parsedUrl = new URL(urlStr, 'http://localhost');
          const stageId = parsedUrl.searchParams.get('stage_id');
          if (stageId === STAGE_LEAD) {
            return createJsonResponse({
              data: leadDeals,
              total: leadDeals.length,
              limit: 25,
              offset: 0,
            });
          }
          return createJsonResponse({ data: [], total: 0, limit: 25, offset: 0 });
        }
        if (method === 'POST' && urlStr.endsWith('/deals')) {
          const body = JSON.parse(String(init?.body));
          createdPayloads.push(body);
          const created = makeDeal(makeDealUuid(555), body.name, STAGE_LEAD, {
            amount: '25000',
            currency: 'JPY',
            contacts: [
              {
                personId: PERSON_1,
                firstName: 'Jane',
                lastName: 'Doe',
                email: 'jane@acme.com',
                isPrimary: true,
                role: null,
              },
            ],
          });
          leadDeals.push(created);
          return createJsonResponse(created, 201);
        }

        return createJsonResponse({}, 404);
      });

    renderDealsPage('owner');
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /new deal/i }),
      ).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', { name: /new deal/i }));
    const dialog = await screen.findByRole('dialog');

    fireEvent.change(within(dialog).getByLabelText(/deal name/i), {
      target: { value: 'Tokyo Expansion' },
    });
    fireEvent.change(within(dialog).getByLabelText(/currency/i), {
      target: { value: 'JPY' },
    });
    fireEvent.change(within(dialog).getByLabelText(/^amount$/i), {
      target: { value: '25000.5' },
    });

    // Rejects fractional JPY precision before network call
    fireEvent.click(
      within(dialog).getByRole('button', { name: /create deal/i }),
    );
    expect(
      await within(dialog).findByText(/JPY supports at most 0 decimal places/i),
    ).toBeInTheDocument();
    expect(createdPayloads).toHaveLength(0);

    // Fix JPY amount & pick existing contact Jane Doe atomically
    fireEvent.change(within(dialog).getByLabelText(/^amount$/i), {
      target: { value: '25000' },
    });
    fireEvent.click(
      within(dialog).getByRole('button', { name: /select primary contact/i }),
    );
    fireEvent.click(await within(dialog).findByText('Jane Doe'));

    fireEvent.click(
      within(dialog).getByRole('button', { name: /create deal/i }),
    );

    await waitFor(() => {
      expect(createdPayloads).toHaveLength(1);
    });

    expect(createdPayloads[0]).toMatchObject({
      name: 'Tokyo Expansion',
      pipeline_id: PIPE_A,
      stage_id: STAGE_LEAD,
      amount: '25000',
      currency: 'JPY',
      person_ids: [PERSON_1],
      primary_person_id: PERSON_1,
    });

    // Must NOT issue a second POST /deals/:id/contacts request on initial creation
    expect(
      fetchSpy.mock.calls.some(([u]) => String(u).includes('/contacts')),
    ).toBe(false);

    expect(await screen.findByText('Tokyo Expansion')).toBeInTheDocument();
    expect(screen.getByText('Jane Doe')).toBeInTheDocument();
  });

  it('updates stage counts accurately on board search, renders deal names as plain text (XSS safe), and isolates workspace caches', async () => {
    const pipelines = makePipelines();
    const xssName = '<script>window.__xss=1</script>Acme <img src=x onerror=alert(1)>';
    const xssDeal = makeDeal(makeDealUuid(1), xssName, STAGE_LEAD, {
      company: { id: COMPANY_1, name: '<b>EvilCo</b>', domain: null },
    });
    const otherDeal = makeDeal(makeDealUuid(2), 'Clean Enterprise Deal', STAGE_LEAD);
    const betaDeal = makeDeal(makeDealUuid(3), 'Beta Workspace Secret Deal', STAGE_B_1, {
      workspaceId: WS_B,
      pipelineId: PIPE_B,
      pipeline: { id: PIPE_B, name: 'Beta Funnel' },
      stage: {
        id: STAGE_B_1,
        name: 'Beta Discovery',
        stageType: 'open',
        probability: 20,
        color: 'purple',
        position: 1024,
      },
    });

    singletonQueryClient.clear();

    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: { id: USER_1, email: 'owner@test.com', name: 'Owner' },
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
      const urlStr = String(url);
      if (urlStr.includes(`/workspaces/${WS_A}/pipelines`)) {
        return createJsonResponse(pipelines.wsA);
      }
      if (urlStr.includes(`/workspaces/${WS_B}/pipelines`)) {
        return createJsonResponse(pipelines.wsB);
      }
      if (urlStr.includes(`/workspaces/${WS_A}/deals`)) {
        const parsed = new URL(urlStr, 'http://localhost');
        const stageId = parsed.searchParams.get('stage_id');
        const search = (parsed.searchParams.get('search') ?? '').toLowerCase();
        if (stageId === STAGE_LEAD) {
          const all = [xssDeal, otherDeal].filter((d) =>
            !search ? true : d.name.toLowerCase().includes(search),
          );
          return createJsonResponse({
            data: all,
            total: all.length,
            limit: 25,
            offset: 0,
          });
        }
        return createJsonResponse({ data: [], total: 0, limit: 25, offset: 0 });
      }
      if (urlStr.includes(`/workspaces/${WS_B}/deals`)) {
        const parsed = new URL(urlStr, 'http://localhost');
        const stageId = parsed.searchParams.get('stage_id');
        if (stageId === STAGE_B_1) {
          return createJsonResponse({
            data: [betaDeal],
            total: 1,
            limit: 25,
            offset: 0,
          });
        }
        return createJsonResponse({ data: [], total: 0, limit: 25, offset: 0 });
      }
      return createJsonResponse([], 200);
    });

    function SwitchHarness() {
      const navigate = useNavigate();
      return (
        <div>
          <button
            type="button"
            data-testid="switch-ws-beta"
            onClick={() => navigate('/w/beta/deals')}
          >
            Switch
          </button>
          <DealsPage />
        </div>
      );
    }

    const { container } = render(
      <QueryClientProvider client={singletonQueryClient}>
        <ToastProvider>
          <MemoryRouter initialEntries={['/w/alpha/deals']}>
            <Routes>
              <Route
                path="/w/:workspaceSlug/deals"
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

    expect(await screen.findByText(xssName)).toBeInTheDocument();
    expect(screen.getByText('<b>EvilCo</b>')).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByTestId(`stage-count-${STAGE_LEAD}`)).toHaveTextContent(
      '2',
    );

    // Search filters server total cleanly to 1
    fireEvent.change(screen.getByLabelText('Search deals on board'), {
      target: { value: 'Clean Enterprise' },
    });
    await waitFor(() => {
      expect(screen.getByTestId(`stage-count-${STAGE_LEAD}`)).toHaveTextContent(
        '1',
      );
    });
    expect(screen.queryByText(xssName)).not.toBeInTheDocument();

    // Switch workspace -> evicts Alpha deals/pipelines cache, renders only Beta
    fireEvent.click(screen.getByTestId('switch-ws-beta'));
    expect(
      await screen.findByText('Beta Workspace Secret Deal'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Clean Enterprise Deal')).not.toBeInTheDocument();
    expect(
      singletonQueryClient.getQueryData(['workspace', WS_A, 'pipelines']),
    ).toBeUndefined();
    singletonQueryClient.clear();
  });

  it('moves a deal between stage columns via @dnd-kit/core keyboard drag-and-drop', async () => {
    const pipelines = makePipelines();
    const dragDeal = makeDeal(makeDealUuid(77), 'Draggable Deal', STAGE_LEAD);
    const leadServer = [dragDeal];
    const qualifiedServer: DealResponse[] = [];

    const originalGetRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      const colId = this.getAttribute('data-stage-column-id');
      if (colId === STAGE_LEAD) {
        return {
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          right: 280,
          bottom: 500,
          width: 280,
          height: 500,
          toJSON: () => ({}),
        } as DOMRect;
      }
      if (colId === STAGE_QUALIFIED) {
        return {
          x: 300,
          y: 0,
          left: 300,
          top: 0,
          right: 580,
          bottom: 500,
          width: 280,
          height: 500,
          toJSON: () => ({}),
        } as DOMRect;
      }
      if (colId === STAGE_NEGOTIATION) {
        return {
          x: 600,
          y: 0,
          left: 600,
          top: 0,
          right: 880,
          bottom: 500,
          width: 280,
          height: 500,
          toJSON: () => ({}),
        } as DOMRect;
      }
      if (colId === STAGE_WON) {
        return {
          x: 900,
          y: 0,
          left: 900,
          top: 0,
          right: 1180,
          bottom: 500,
          width: 280,
          height: 500,
          toJSON: () => ({}),
        } as DOMRect;
      }
      if (this.getAttribute('data-deal-id') === dragDeal.id) {
        return {
          x: 8,
          y: 50,
          left: 8,
          top: 50,
          right: 272,
          bottom: 130,
          width: 264,
          height: 80,
          toJSON: () => ({}),
        } as DOMRect;
      }
      return originalGetRect.call(this);
    };

    try {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async (url, init) => {
          const method = init?.method ?? 'GET';
          const urlStr = String(url);
          if (method === 'GET' && urlStr.includes('/pipelines')) {
            return createJsonResponse(pipelines.wsA);
          }
          if (method === 'GET' && urlStr.includes('/deals')) {
            const parsedUrl = new URL(urlStr, 'http://localhost');
            const stageId = parsedUrl.searchParams.get('stage_id');
            if (stageId === STAGE_LEAD) {
              return createJsonResponse({
                data: leadServer,
                total: leadServer.length,
                limit: 25,
                offset: 0,
              });
            }
            if (stageId === STAGE_QUALIFIED) {
              return createJsonResponse({
                data: qualifiedServer,
                total: qualifiedServer.length,
                limit: 25,
                offset: 0,
              });
            }
            return createJsonResponse({ data: [], total: 0, limit: 25, offset: 0 });
          }
          if (method === 'POST' && urlStr.endsWith('/move')) {
            const body = JSON.parse(String(init?.body)) as {
              to_stage_id: string;
            };
            leadServer.splice(0, 1);
            const updated: DealResponse = {
              ...dragDeal,
              stageId: body.to_stage_id,
              version: 2,
              stage: {
                id: body.to_stage_id,
                name: 'Qualified',
                stageType: 'open',
                probability: 25,
                color: 'indigo',
                position: 2048,
              },
            };
            qualifiedServer.push(updated);
            return createJsonResponse(updated);
          }
          return createJsonResponse({}, 404);
        });

      const { container } = renderDealsPage('member');
      expect(await screen.findByText('Draggable Deal')).toBeInTheDocument();

      const cardEl = container.querySelector(
        `[data-deal-id="${dragDeal.id}"]`,
      ) as HTMLElement;
      const handleEl = container.querySelector(
        `[data-deal-drag-handle="${dragDeal.id}"]`,
      ) as HTMLElement;
      const actionsBtn = screen.getByRole('button', {
        name: 'Deal actions for Draggable Deal',
      });

      // Outer article must not carry interactive role/tabindex; action trigger stays outside drag handle
      expect(cardEl).not.toHaveAttribute('role', 'button');
      expect(cardEl).not.toHaveAttribute('tabindex');
      expect(handleEl).toBeInTheDocument();
      expect(handleEl.contains(actionsBtn)).toBe(false);
      expect(actionsBtn.className).toContain('h-7');
      expect(actionsBtn.className).toContain('w-7');

      handleEl.focus();
      fireEvent.keyDown(handleEl, { key: ' ', code: 'Space' });

      await waitFor(() => {
        expect(handleEl).toHaveAttribute('aria-pressed', 'true');
      });

      // Single ArrowRight keypress moves cleanly to the adjacent Qualified column
      fireEvent.keyDown(document, { key: 'ArrowRight', code: 'ArrowRight' });
      fireEvent.keyDown(document, { key: ' ', code: 'Space' });

      await waitFor(() => {
        const moveCalls = fetchSpy.mock.calls.filter(([u]) =>
          String(u).endsWith('/move'),
        );
        expect(moveCalls).toHaveLength(1);
        expect(JSON.parse(String(moveCalls[0]![1]!.body))).toEqual({
          to_stage_id: STAGE_QUALIFIED,
          expected_version: 1,
        });
      });

      await waitFor(() => {
        expect(screen.getByTestId(`stage-count-${STAGE_LEAD}`)).toHaveTextContent(
          '0',
        );
        expect(
          screen.getByTestId(`stage-count-${STAGE_QUALIFIED}`),
        ).toHaveTextContent('1');
      });
    } finally {
      Element.prototype.getBoundingClientRect = originalGetRect;
    }
  });

  it('exposes pipeline/search form attributes and dark-mode contrast classes on probability labels', async () => {
    const pipelines = makePipelines();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).includes('/pipelines')) {
        return createJsonResponse(pipelines.wsA);
      }
      return createJsonResponse({ data: [], total: 0, limit: 25, offset: 0 });
    });

    renderDealsPage('member');

    const pipelineSelect = await screen.findByLabelText('Select pipeline');
    expect(pipelineSelect).toHaveAttribute('id', 'deals-pipeline-select');
    expect(pipelineSelect).toHaveAttribute('name', 'pipelineId');

    const searchInput = screen.getByLabelText('Search deals on board');
    expect(searchInput).toHaveAttribute('id', 'deals-board-search');
    expect(searchInput).toHaveAttribute('name', 'dealSearch');

    const probBadge = screen.getByTestId(`stage-probability-${STAGE_LEAD}`);
    expect(probBadge).toHaveTextContent('10%');
    expect(probBadge.className).toContain('text-content-faint');
    expect(probBadge.className).toContain('dark:text-content-muted');
  });

  it('shows loading indicator immediately in CompanyPicker & PersonPicker without premature empty state, distinguishes API errors, and guards against stale search races', async () => {
    let resolveInitialCompanies!: (res: Response) => void;
    let resolveInitialPeople!: (res: Response) => void;
    let resolveSearchA!: (res: Response) => void;
    let resolveSearchB!: (res: Response) => void;

    let companyCall = 0;
    let personCall = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const urlStr = String(url);
      if (urlStr.includes('/companies')) {
        companyCall += 1;
        if (companyCall === 1) {
          return new Promise<Response>((r) => {
            resolveInitialCompanies = r;
          });
        }
        if (urlStr.includes('search=Beta')) {
          return new Promise<Response>((r) => {
            resolveSearchB = r;
          });
        }
        if (urlStr.includes('search=Alpha')) {
          return new Promise<Response>((r) => {
            resolveSearchA = r;
          });
        }
        return createJsonResponse({ data: [], total: 0, limit: 20, offset: 0 });
      }

      if (urlStr.includes('/people')) {
        personCall += 1;
        if (personCall === 1) {
          return new Promise<Response>((r) => {
            resolveInitialPeople = r;
          });
        }
        return createJsonResponse(
          { error: { code: 'INTERNAL_ERROR', message: 'People service unavailable' } },
          500,
        );
      }

      return createJsonResponse({ data: [], total: 0, limit: 20, offset: 0 });
    });

    render(
      <div>
        <CompanyPicker workspaceId={WS_A} value={null} onChange={vi.fn()} />
        <PersonPicker workspaceId={WS_A} value={null} onChange={vi.fn()} />
      </div>,
    );

    // Opening CompanyPicker must immediately show loading and NOT "No companies found"
    fireEvent.click(screen.getByText('Select company...'));
    expect(screen.getByText('Loading companies...')).toBeInTheDocument();
    expect(screen.queryByText('No companies found')).not.toBeInTheDocument();

    // Opening PersonPicker must immediately show loading and NOT "No contacts found"
    fireEvent.click(screen.getByRole('button', { name: 'Select primary contact' }));
    expect(screen.getByText('Loading contacts...')).toBeInTheDocument();
    expect(screen.queryByText('No contacts found')).not.toBeInTheDocument();

    // Wait for 0ms initial fetch timers to invoke fetch, then resolve with genuine empty results
    await waitFor(() => {
      expect(resolveInitialCompanies).toBeTypeOf('function');
      expect(resolveInitialPeople).toBeTypeOf('function');
    });
    resolveInitialCompanies(
      createJsonResponse({ data: [], total: 0, limit: 20, offset: 0 }),
    );
    resolveInitialPeople(
      createJsonResponse({ data: [], total: 0, limit: 20, offset: 0 }),
    );
    expect(await screen.findByText('No companies found')).toBeInTheDocument();
    expect(await screen.findByText('No contacts found')).toBeInTheDocument();

    // Trigger stale race in CompanyPicker: search "Alpha" then "Beta"; "Beta" settles first, stale "Alpha" must not overwrite "Beta"
    const companySearch = screen.getByPlaceholderText('Search companies...');
    fireEvent.change(companySearch, { target: { value: 'Alpha' } });
    await waitFor(() => {
      expect(resolveSearchA).toBeTypeOf('function');
    });

    fireEvent.change(companySearch, { target: { value: 'Beta' } });
    await waitFor(() => {
      expect(resolveSearchB).toBeTypeOf('function');
    });

    resolveSearchB(
      createJsonResponse({
        data: [
          {
            id: COMPANY_1,
            workspaceId: WS_A,
            name: 'Beta Winner Co',
            domain: 'beta.example',
            industry: null,
            employees: null,
            city: null,
            country: null,
            customFields: {},
            createdBy: USER_1,
            createdAt: T1,
            updatedAt: T1,
          },
        ],
        total: 1,
        limit: 20,
        offset: 0,
      }),
    );
    expect(await screen.findByText('Beta Winner Co')).toBeInTheDocument();

    resolveSearchA(
      createJsonResponse({
        data: [
          {
            id: '55555555-5555-4555-8555-555555555552',
            workspaceId: WS_A,
            name: 'Stale Alpha Co',
            domain: null,
            industry: null,
            employees: null,
            city: null,
            country: null,
            customFields: {},
            createdBy: USER_1,
            createdAt: T1,
            updatedAt: T1,
          },
        ],
        total: 1,
        limit: 20,
        offset: 0,
      }),
    );
    // Stale Alpha response must remain ignored
    expect(screen.getByText('Beta Winner Co')).toBeInTheDocument();
    expect(screen.queryByText('Stale Alpha Co')).not.toBeInTheDocument();

    // PersonPicker search failure renders distinct error alert instead of "No contacts found"
    fireEvent.change(screen.getByPlaceholderText('Search people...'), {
      target: { value: 'Jane' },
    });
    const personAlert = await screen.findByRole('alert');
    expect(personAlert).toHaveTextContent('People service unavailable');
    expect(screen.queryByText('No contacts found')).not.toBeInTheDocument();
  });

  it('links deal card title and View details menu item to DealDetailPage without nesting interactive roles', async () => {
    const pipelines = makePipelines();
    const deal = makeDeal(makeDealUuid(42), 'Navigable Deal', STAGE_LEAD);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const urlStr = String(url);
      if (urlStr.includes('/pipelines')) {
        return createJsonResponse(pipelines.wsA);
      }
      if (urlStr.includes(`stage_id=${STAGE_LEAD}`)) {
        return createJsonResponse({ data: [deal], total: 1, limit: 25, offset: 0 });
      }
      return createJsonResponse({ data: [], total: 0, limit: 25, offset: 0 });
    });

    renderDealsPage('member');

    const titleLink = await screen.findByRole('link', { name: 'Navigable Deal' });
    expect(titleLink).toHaveAttribute('href', `/w/alpha/deals/${deal.id}`);

    openDealStageMenu('Navigable Deal');
    expect(
      await screen.findByRole('menuitem', { name: /view details/i }),
    ).toBeInTheDocument();
  });
});

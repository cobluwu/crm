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
import { MemoryRouter } from 'react-router-dom';
import { DashboardSummaryResponse, PipelineResponse } from '@crm/shared';
import { ToastProvider } from '../../components/ui/toast';
import * as AuthContext from '../auth/auth-context';
import * as WorkspaceContext from '../workspaces/workspace-context';
import { DashboardPage } from './DashboardPage';
import { getUtcPresetRange } from './dashboard-dates';
import { Sidebar } from '../../app/layout/Sidebar';

const WS_A = '11111111-1111-4111-8111-111111111111';
const WS_B = '11111111-1111-4111-8111-111111111112';
const USER_1 = '33333333-3333-4333-8333-333333333331';
const PIPE_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const PIPE_2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const STAGE_1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const STAGE_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const STAGE_3 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3';
const T1 = '2026-11-26T10:00:00.000Z';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makePipelines(workspaceId = WS_A): PipelineResponse[] {
  return [
    {
      id: PIPE_1,
      workspaceId,
      name: 'Sales Pipeline',
      description: null,
      isDefault: true,
      createdBy: USER_1,
      createdAt: T1,
      updatedAt: T1,
      stages: [
        {
          id: STAGE_1,
          workspaceId,
          pipelineId: PIPE_1,
          name: 'Lead',
          description: null,
          position: 1024,
          color: 'blue',
          stageType: 'open',
          probability: 25,
          createdAt: T1,
          updatedAt: T1,
        },
        {
          id: STAGE_2,
          workspaceId,
          pipelineId: PIPE_1,
          name: 'Empty Stage',
          description: null,
          position: 2048,
          color: 'gray',
          stageType: 'open',
          probability: 50,
          createdAt: T1,
          updatedAt: T1,
        },
        {
          id: STAGE_3,
          workspaceId,
          pipelineId: PIPE_1,
          name: 'Closed Won',
          description: null,
          position: 3072,
          color: 'green',
          stageType: 'won',
          probability: 100,
          createdAt: T1,
          updatedAt: T1,
        },
      ],
    },
    {
      id: PIPE_2,
      workspaceId,
      name: 'Enterprise Pipeline',
      description: null,
      isDefault: false,
      createdBy: USER_1,
      createdAt: T1,
      updatedAt: T1,
      stages: [],
    },
  ];
}

function makeSummary(
  overrides: Partial<DashboardSummaryResponse> = {},
): DashboardSummaryResponse {
  return {
    period: { closeFrom: '2026-11-01', closeTo: '2026-11-30' },
    pipelineId: null,
    openPipeline: {
      dealCount: 4,
      unpricedDealCount: 1,
      totalsByCurrency: [
        {
          currency: 'CLF',
          dealCount: 1,
          unpricedDealCount: 0,
          totalAmount: '100.1234',
          weightedAmount: '33.040722',
        },
        {
          currency: 'EUR',
          dealCount: 1,
          unpricedDealCount: 0,
          totalAmount: '250.50',
          weightedAmount: '125.25',
        },
        {
          currency: 'USD',
          dealCount: 2,
          unpricedDealCount: 1,
          totalAmount: '1000.00',
          weightedAmount: '250.00',
        },
      ],
    },
    expectedClosing: {
      dealCount: 2,
      unpricedDealCount: 0,
      totalsByCurrency: [
        {
          currency: 'USD',
          dealCount: 2,
          unpricedDealCount: 0,
          totalAmount: '500.00',
          weightedAmount: '125.00',
        },
      ],
    },
    wonRevenue: {
      dealCount: 2,
      unpricedDealCount: 0,
      totalsByCurrency: [
        {
          currency: 'EUR',
          dealCount: 1,
          unpricedDealCount: 0,
          totalAmount: '300.00',
        },
        {
          currency: 'USD',
          dealCount: 1,
          unpricedDealCount: 0,
          totalAmount: '1550.25',
        },
      ],
    },
    pipelines: [
      {
        id: PIPE_1,
        name: 'Sales Pipeline',
        isDefault: true,
        stages: [
          {
            id: STAGE_1,
            name: 'Lead',
            stageType: 'open',
            probability: 25,
            position: 1024,
            dealCount: 3,
            unpricedDealCount: 1,
            totalsByCurrency: [
              {
                currency: 'EUR',
                dealCount: 1,
                unpricedDealCount: 0,
                totalAmount: '250.50',
              },
              {
                currency: 'USD',
                dealCount: 2,
                unpricedDealCount: 1,
                totalAmount: '1000.00',
              },
            ],
          },
          {
            id: STAGE_2,
            name: 'Empty Stage',
            stageType: 'open',
            probability: 50,
            position: 2048,
            dealCount: 0,
            unpricedDealCount: 0,
            totalsByCurrency: [],
          },
          {
            id: STAGE_3,
            name: 'Closed Won',
            stageType: 'won',
            probability: 100,
            position: 3072,
            dealCount: 2,
            unpricedDealCount: 0,
            totalsByCurrency: [
              {
                currency: 'USD',
                dealCount: 2,
                unpricedDealCount: 0,
                totalAmount: '1550.25',
              },
            ],
          },
        ],
      },
    ],
    ...overrides,
  };
}

function setupContexts(workspaceId = WS_A, slug = 'ws-a', name = 'Workspace A') {
  vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
    user: { id: USER_1, email: 'user@example.com', name: 'Test User' },
    workspaces: [
      { id: WS_A, name: 'Workspace A', slug: 'ws-a', role: 'owner' },
      { id: WS_B, name: 'Workspace B', slug: 'ws-b', role: 'owner' },
    ],
    isAuthenticated: true,
    isLoading: false,
    error: null,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    refetch: vi.fn(),
  });

  vi.spyOn(WorkspaceContext, 'useActiveWorkspace').mockReturnValue({
    workspace: { id: workspaceId, name, slug, role: 'owner' },
    role: 'owner',
    isOwner: true,
    isAdmin: true,
    isMember: false,
  });
}

function renderWithClient(ui: React.ReactElement, client?: QueryClient) {
  const qc =
    client ??
    new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
  return {
    qc,
    ...render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <MemoryRouter>{ui}</MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    ),
  };
}

describe('Phase 2H.5 — Dashboard Frontend', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setupContexts();
  });

  it('computes UTC preset date ranges accurately including year rollover', () => {
    const decDate = new Date(Date.UTC(2026, 11, 15)); // 2026-12-15
    expect(getUtcPresetRange('this_month', decDate)).toEqual({
      closeFrom: '2026-12-01',
      closeTo: '2026-12-31',
    });
    expect(getUtcPresetRange('next_month', decDate)).toEqual({
      closeFrom: '2027-01-01',
      closeTo: '2027-01-31',
    });
    expect(getUtcPresetRange('this_quarter', decDate)).toEqual({
      closeFrom: '2026-10-01',
      closeTo: '2026-12-31',
    });
  });

  it('renders KPI cards with separated currencies, exact decimals, unpriced counts, and empty stages', async () => {
    const summary = makeSummary();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/pipelines')) return jsonResponse(makePipelines());
      if (url.includes('/dashboard/summary')) return jsonResponse(summary);
      return jsonResponse({}, 404);
    });

    renderWithClient(<DashboardPage />);

    const openCard = await screen.findByLabelText('Open Pipeline');
    expect(within(openCard).getByText('$1,000.00')).toBeInTheDocument();
    expect(within(openCard).getByText('€250.50')).toBeInTheDocument();
    expect(within(openCard).getByText('CLF 100.1234')).toBeInTheDocument();
    expect(within(openCard).getByText('4 deals (1 unpriced)')).toBeInTheDocument();

    const weightedCard = screen.getByLabelText('Weighted Pipeline');
    expect(within(weightedCard).getByText('$250.00')).toBeInTheDocument();
    expect(within(weightedCard).getByText('CLF 33.040722')).toBeInTheDocument();

    const expectedCard = screen.getByLabelText('Expected Closing');
    expect(within(expectedCard).getByText('$500.00')).toBeInTheDocument();
    expect(within(expectedCard).getByText('Weighted: $125.00')).toBeInTheDocument();

    const wonCard = screen.getByLabelText('Won Revenue');
    expect(within(wonCard).getByText('$1,550.25')).toBeInTheDocument();
    expect(within(wonCard).getByText('€300.00')).toBeInTheDocument();

    // Stage Value Breakdown chart separates currencies and switches cleanly
    const currencySelect = screen.getByLabelText('Chart currency');
    expect(currencySelect).toHaveValue('EUR');
    const valueSection = screen.getByLabelText('Stage value breakdown');
    expect(within(valueSection).getByText('€250.50')).toBeInTheDocument();

    fireEvent.change(currencySelect, { target: { value: 'USD' } });
    expect(within(valueSection).getByText('$1,000.00')).toBeInTheDocument();
    expect(within(valueSection).getByText('$1,550.25')).toBeInTheDocument();

    // Empty stage in summary table displays 0 deals and —
    const tableSection = screen.getByLabelText('Pipeline and stage breakdown');
    expect(within(tableSection).getByText('Empty Stage')).toBeInTheDocument();
    expect(within(tableSection).getByText('—')).toBeInTheDocument();
  });

  it('updates query parameters on date preset, custom range validation, pipeline selection, and workspace switch', async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);
      if (url.includes('/pipelines')) {
        const wsId = url.includes(WS_B) ? WS_B : WS_A;
        return jsonResponse(makePipelines(wsId));
      }
      if (url.includes('/dashboard/summary')) {
        return jsonResponse(makeSummary());
      }
      return jsonResponse({}, 404);
    });

    const { qc, rerender } = renderWithClient(<DashboardPage />);
    await screen.findByLabelText('Open Pipeline');

    // Switch to Next Month preset
    fireEvent.click(screen.getByRole('button', { name: 'Next Month' }));
    const nextMonth = getUtcPresetRange('next_month');
    await waitFor(() => {
      expect(
        requestedUrls.some(
          (u) =>
            u.includes(`close_from=${nextMonth.closeFrom}`) &&
            u.includes(`close_to=${nextMonth.closeTo}`),
        ),
      ).toBe(true);
    });

    // Switch to Custom and test invalid range rejection
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    const fromInput = screen.getByLabelText('Close from date');
    const toInput = screen.getByLabelText('Close to date');

    fireEvent.change(fromInput, { target: { value: '2026-11-25' } });
    const countBeforeInvalid = requestedUrls.length;
    fireEvent.change(toInput, { target: { value: '2026-11-10' } });

    expect(
      screen.getByText('End date cannot be earlier than start date.'),
    ).toBeInTheDocument();
    expect(requestedUrls.length).toBe(countBeforeInvalid);

    // Fix custom range
    fireEvent.change(toInput, { target: { value: '2026-11-28' } });
    await waitFor(() => {
      expect(
        requestedUrls.some(
          (u) =>
            u.includes('close_from=2026-11-25') &&
            u.includes('close_to=2026-11-28'),
        ),
      ).toBe(true);
    });

    // Select individual pipeline
    const pipelineSelect = screen.getByLabelText('Pipeline filter');
    await waitFor(() => {
      expect(
        within(pipelineSelect).getByText('Sales Pipeline'),
      ).toBeInTheDocument();
    });
    fireEvent.change(pipelineSelect, { target: { value: PIPE_1 } });
    await waitFor(() => {
      expect(
        requestedUrls.some((u) => u.includes(`pipeline_id=${PIPE_1}`)),
      ).toBe(true);
    });

    // Switch workspace -> resets pipeline_id and queries Workspace B
    setupContexts(WS_B, 'ws-b', 'Workspace B');
    rerender(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <MemoryRouter>
            <DashboardPage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(
        requestedUrls.some(
          (u) =>
            u.includes(`/workspaces/${WS_B}/dashboard/summary`) &&
            !u.includes('pipeline_id='),
        ),
      ).toBe(true);
    });
  });

  it('handles loading, API error retry, empty deals state, and Sidebar Dashboard navigation', async () => {
    let failNext = true;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/pipelines')) return jsonResponse(makePipelines());
      if (url.includes('/dashboard/summary')) {
        if (failNext) {
          return jsonResponse(
            { error: { code: 'INTERNAL_ERROR', message: 'Database unavailable' } },
            500,
          );
        }
        return jsonResponse(
          makeSummary({
            openPipeline: {
              dealCount: 0,
              unpricedDealCount: 0,
              totalsByCurrency: [],
            },
            expectedClosing: {
              dealCount: 0,
              unpricedDealCount: 0,
              totalsByCurrency: [],
            },
            wonRevenue: {
              dealCount: 0,
              unpricedDealCount: 0,
              totalsByCurrency: [],
            },
            pipelines: [
              {
                id: PIPE_1,
                name: 'Sales Pipeline',
                isDefault: true,
                stages: [
                  {
                    id: STAGE_1,
                    name: 'Lead',
                    stageType: 'open',
                    probability: 25,
                    position: 1024,
                    dealCount: 0,
                    unpricedDealCount: 0,
                    totalsByCurrency: [],
                  },
                ],
              },
            ],
          }),
        );
      }
      return jsonResponse({}, 404);
    });

    renderWithClient(<DashboardPage />);

    // Loading state appears immediately
    expect(screen.getByLabelText('Loading KPI summary')).toBeInTheDocument();

    // Error state appears with Retry button
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Unable to load dashboard analytics.');

    failNext = false;
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));

    // Empty state appears when workspace has 0 deals
    expect(await screen.findByText('No deal analytics yet')).toBeInTheDocument();

    // Sidebar contains Dashboard nav link
    renderWithClient(<Sidebar collapsed={false} onToggleCollapse={vi.fn()} />);
    const dashLink = screen.getByRole('link', { name: 'Dashboard' });
    expect(dashLink).toHaveAttribute('href', '/w/ws-a/dashboard');
  });
});

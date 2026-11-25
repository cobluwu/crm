import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom';
import { PipelineResponse } from '@crm/shared';
import { ToastProvider } from '../../components/ui/toast';
import { queryClient as singletonQueryClient } from '../../lib/query-client';
import { PipelineSettingsPage } from './PipelineSettingsPage';
import { WorkspaceProvider } from '../workspaces/workspace-context';
import * as AuthContext from '../auth/auth-context';
import * as WorkspaceContext from '../workspaces/workspace-context';

const WS_A = '11111111-1111-4111-8111-111111111111';
const WS_B = '22222222-2222-4222-8222-222222222222';
const USER_1 = '33333333-3333-4333-8333-333333333333';

const PIPE_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const PIPE_2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const PIPE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

const STAGE_1 = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const STAGE_2 = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
const STAGE_3 = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
const STAGE_4 = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc4';
const STAGE_2_1 = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
const STAGE_B_1 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';

const T1 = '2026-11-25T01:00:00.000Z';
const T2 = '2026-11-25T02:00:00.000Z';

function makeFixtures(): { wsA: PipelineResponse[]; wsB: PipelineResponse[] } {
  return {
    wsA: [
      {
        id: PIPE_1,
        workspaceId: WS_A,
        name: 'Sales Pipeline',
        description: 'Primary B2B revenue funnel',
        isDefault: true,
        createdBy: USER_1,
        createdAt: T1,
        updatedAt: T1,
        stagesUpdatedAt: T1,
        dealCount: 2,
        stages: [
          {
            id: STAGE_1,
            workspaceId: WS_A,
            pipelineId: PIPE_1,
            name: 'Lead',
            description: 'Initial inbound',
            position: 1024,
            color: 'blue',
            stageType: 'open',
            probability: 10,
            createdAt: T1,
            updatedAt: T1,
          },
          {
            id: STAGE_2,
            workspaceId: WS_A,
            pipelineId: PIPE_1,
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
            id: STAGE_3,
            workspaceId: WS_A,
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
          {
            id: STAGE_4,
            workspaceId: WS_A,
            pipelineId: PIPE_1,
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
      {
        id: PIPE_2,
        workspaceId: WS_A,
        name: 'Partnerships',
        description: null,
        isDefault: false,
        createdBy: USER_1,
        createdAt: T1,
        updatedAt: T1,
        stagesUpdatedAt: T1,
        dealCount: 0,
        stages: [
          {
            id: STAGE_2_1,
            workspaceId: WS_A,
            pipelineId: PIPE_2,
            name: 'Partner Intake',
            description: null,
            position: 1024,
            color: 'teal',
            stageType: 'open',
            probability: 20,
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
        name: 'Beta Only Pipeline',
        description: 'Isolated Beta pipeline',
        isDefault: true,
        createdBy: USER_1,
        createdAt: T1,
        updatedAt: T1,
        stagesUpdatedAt: T1,
        dealCount: 0,
        stages: [
          {
            id: STAGE_B_1,
            workspaceId: WS_B,
            pipelineId: PIPE_B,
            name: 'Beta Discovery',
            description: null,
            position: 1024,
            color: 'indigo',
            stageType: 'open',
            probability: 15,
            createdAt: T1,
            updatedAt: T1,
          },
        ],
      },
    ],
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

describe('PipelineSettingsPage (Phase 2D)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function renderWithWorkspaceRole(
    role: 'owner' | 'admin' | 'member',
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
            <PipelineSettingsPage />
          </ToastProvider>
        </QueryClientProvider>,
      ),
    };
  }

  it('renders read-only view for plain members without mutation controls', async () => {
    const fixtures = makeFixtures();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonResponse(fixtures.wsA));

    renderWithWorkspaceRole('member');

    expect(await screen.findByText('Lead')).toBeInTheDocument();
    expect(screen.getByText(/view-only access/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /new pipeline/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add stage/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit pipeline/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /archive pipeline/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /move stage lead up/i })).not.toBeInTheDocument();
  });

  it('shows empty state and error recovery with retry', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        createJsonResponse(
          { error: { code: 'INTERNAL_ERROR', message: 'Database unavailable' } },
          500,
        ),
      )
      .mockResolvedValueOnce(createJsonResponse([]));

    renderWithWorkspaceRole('admin');

    expect(await screen.findByText('Database unavailable')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    expect(await screen.findByText('No pipelines found')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('creates a pipeline with custom stages, locks won/lost probability, and prevents duplicate submission', async () => {
    const fixtures = makeFixtures();
    let resolveCreate!: (res: Response) => void;
    const createPromise = new Promise<Response>((resolve) => {
      resolveCreate = resolve;
    });

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url, init) => {
        const method = init?.method ?? 'GET';
        if (method === 'GET' && String(url).endsWith(`/workspaces/${WS_A}/pipelines`)) {
          return createJsonResponse(fixtures.wsA);
        }
        if (method === 'POST' && String(url).endsWith(`/workspaces/${WS_A}/pipelines`)) {
          return createPromise;
        }
        return createJsonResponse({}, 404);
      });

    const { qc } = renderWithWorkspaceRole('owner');
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    expect(
      await screen.findByRole('heading', { name: 'Sales Pipeline' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /new pipeline/i }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/pipeline name/i), {
      target: { value: 'Enterprise Track' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /customize stages/i }));

    // Check Won (5th template row) and Lost (6th template row) probabilities are locked
    const wonProbInput = within(dialog).getByLabelText('Stage 5 probability') as HTMLInputElement;
    const lostProbInput = within(dialog).getByLabelText('Stage 6 probability') as HTMLInputElement;
    expect(wonProbInput).toBeDisabled();
    expect(wonProbInput.value).toBe('100');
    expect(lostProbInput).toBeDisabled();
    expect(lostProbInput.value).toBe('0');

    // Submit form twice while pending -> only 1 POST issued
    const submitBtn = within(dialog).getByRole('button', { name: /create pipeline/i });
    fireEvent.click(submitBtn);
    expect(submitBtn).toBeDisabled();
    fireEvent.click(submitBtn);

    await waitFor(() => {
      const postCalls = fetchSpy.mock.calls.filter(([, i]) => i?.method === 'POST');
      expect(postCalls).toHaveLength(1);
    });

    const createdPayload: PipelineResponse = {
      ...fixtures.wsA[1]!,
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
      name: 'Enterprise Track',
    };
    fixtures.wsA.push(createdPayload);
    resolveCreate(createJsonResponse(createdPayload, 201));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['workspace', WS_A, 'pipelines'],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['workspace', WS_A, 'deals'],
    });
  });

  it('enforces won/lost probability locking in StageDialog and surfaces STAGE_HAS_ACTIVE_DEALS conflict', async () => {
    const fixtures = makeFixtures();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const method = init?.method ?? 'GET';
      if (method === 'GET') {
        return createJsonResponse(fixtures.wsA);
      }
      if (method === 'PATCH' && String(url).includes(`/stages/${STAGE_1}`)) {
        return createJsonResponse(
          {
            error: {
              code: 'CONFLICT',
              message:
                'Cannot change stage type while stage contains active deals; reassign or move deals first',
              details: { reason: 'STAGE_HAS_ACTIVE_DEALS', activeDealCount: 2 },
            },
          },
          409,
        );
      }
      return createJsonResponse({}, 404);
    });

    renderWithWorkspaceRole('admin');
    expect(await screen.findByText('Lead')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /edit stage lead/i }));
    const dialog = await screen.findByRole('dialog');

    const probInput = within(dialog).getByLabelText(/probability/i) as HTMLInputElement;
    expect(probInput).not.toBeDisabled();
    expect(probInput.value).toBe('10');

    // Change stage type to Won -> locks probability to 100
    fireEvent.change(within(dialog).getByLabelText(/stage type/i), {
      target: { value: 'won' },
    });
    expect(probInput).toBeDisabled();
    expect(probInput.value).toBe('100');

    // Change stage type to Lost -> locks probability to 0
    fireEvent.change(within(dialog).getByLabelText(/stage type/i), {
      target: { value: 'lost' },
    });
    expect(probInput).toBeDisabled();
    expect(probInput.value).toBe('0');

    // Submitting type change on stage with deals surfaces 409 message with active deal count
    fireEvent.click(within(dialog).getByRole('button', { name: /save changes/i }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      /2 active deals in this stage/i,
    );
  });

  it('supports keyboard-accessible stage reordering and handles stale-version reorder conflict recovery', async () => {
    const fixtures = makeFixtures();
    let reorderAttempt = 0;

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url, init) => {
        const method = init?.method ?? 'GET';
        if (method === 'GET') {
          return createJsonResponse(fixtures.wsA);
        }
        if (method === 'POST' && String(url).endsWith('/stages/reorder')) {
          reorderAttempt += 1;
          if (reorderAttempt === 1) {
            // Update fixture timestamp as if another admin edited a stage concurrently
            fixtures.wsA[0]!.stagesUpdatedAt = T2;
            return createJsonResponse(
              {
                error: {
                  code: 'CONFLICT',
                  message: 'Pipeline stages changed concurrently; refresh and retry',
                  details: { reason: 'STALE_VERSION' },
                },
              },
              409,
            );
          }
          return createJsonResponse([
            fixtures.wsA[0]!.stages![1]!,
            fixtures.wsA[0]!.stages![0]!,
            fixtures.wsA[0]!.stages![2]!,
            fixtures.wsA[0]!.stages![3]!,
          ]);
        }
        return createJsonResponse({}, 404);
      });

    renderWithWorkspaceRole('owner');
    expect(await screen.findByText('Lead')).toBeInTheDocument();

    const moveLeadUp = screen.getByRole('button', { name: /move stage lead up/i });
    const moveLeadDown = screen.getByRole('button', { name: /move stage lead down/i });
    const moveLostDown = screen.getByRole('button', {
      name: /move stage closed lost down/i,
    });
    expect(moveLeadUp).toBeDisabled();
    expect(moveLostDown).toBeDisabled();
    expect(moveLeadDown).not.toBeDisabled();

    // First attempt triggers 409 STALE_VERSION banner
    fireEvent.click(moveLeadDown);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/changed concurrently/i);

    // Click Refresh pipelines -> fetches T2 timestamp and clears banner
    fireEvent.click(within(alert).getByRole('button', { name: /refresh pipelines/i }));
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    // Retry move down -> uses refreshed stagesUpdatedAt (T2) and succeeds
    fireEvent.click(screen.getByRole('button', { name: /move stage lead down/i }));
    await waitFor(() => {
      const reorderCalls = fetchSpy.mock.calls.filter(([u]) =>
        String(u).endsWith('/stages/reorder'),
      );
      expect(reorderCalls).toHaveLength(2);
      const secondBody = JSON.parse(String(reorderCalls[1]![1]!.body));
      expect(secondBody).toEqual({
        ids: [STAGE_2, STAGE_1, STAGE_3, STAGE_4],
        expected_updated_at: T2,
      });
    });
  });

  it('optimistically reorders stages, blocks conflicting reorders while pending, and restores server order on failure', async () => {
    const fixtures = makeFixtures();
    let resolveReorder!: (res: Response) => void;
    const reorderPromise = new Promise<Response>((resolve) => {
      resolveReorder = resolve;
    });

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url, init) => {
        const method = init?.method ?? 'GET';
        if (method === 'GET') {
          return createJsonResponse(fixtures.wsA);
        }
        if (method === 'POST' && String(url).endsWith('/stages/reorder')) {
          return reorderPromise;
        }
        return createJsonResponse({}, 404);
      });

    const { container } = renderWithWorkspaceRole('owner');
    expect(await screen.findByText('Lead')).toBeInTheDocument();

    const getRenderedStageOrder = () =>
      Array.from(container.querySelectorAll('[data-stage-id]')).map((el) =>
        el.getAttribute('data-stage-id'),
      );

    expect(getRenderedStageOrder()).toEqual([STAGE_1, STAGE_2, STAGE_3, STAGE_4]);

    // Move Lead down while request remains pending
    fireEvent.click(screen.getByRole('button', { name: /move stage lead down/i }));

    await waitFor(() => {
      expect(getRenderedStageOrder()).toEqual([STAGE_2, STAGE_1, STAGE_3, STAGE_4]);
    });

    // Other reorder buttons are disabled while reorder is pending; clicking them does not fire a second POST
    const moveWonUp = screen.getByRole('button', { name: /move stage closed won up/i });
    expect(moveWonUp).toBeDisabled();
    fireEvent.click(moveWonUp);
    expect(
      fetchSpy.mock.calls.filter(([u]) => String(u).endsWith('/stages/reorder')),
    ).toHaveLength(1);

    // Server rejects reorder -> previous server-confirmed order is restored and error is shown
    resolveReorder(
      createJsonResponse(
        { error: { code: 'INTERNAL_ERROR', message: 'Reorder failed on server' } },
        500,
      ),
    );

    await waitFor(() => {
      expect(getRenderedStageOrder()).toEqual([STAGE_1, STAGE_2, STAGE_3, STAGE_4]);
    });
    expect(await screen.findByText('Reorder failed on server')).toBeInTheDocument();
  });

  it('keeps existing content and avoids Refresh spinner or global dimming during mutations and background refetches', async () => {
    const fixtures = makeFixtures();
    let getCount = 0;
    let resolveBackgroundGet!: (res: Response) => void;
    let resolveSetDefault!: (res: Response) => void;
    let resolveManualGet!: (res: Response) => void;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const method = init?.method ?? 'GET';
      if (method === 'GET' && String(url).endsWith(`/workspaces/${WS_A}/pipelines`)) {
        getCount += 1;
        if (getCount === 1) {
          return createJsonResponse(fixtures.wsA);
        }
        if (getCount === 2) {
          return new Promise<Response>((resolve) => {
            resolveBackgroundGet = resolve;
          });
        }
        return new Promise<Response>((resolve) => {
          resolveManualGet = resolve;
        });
      }
      if (method === 'POST' && String(url).endsWith(`/pipelines/${PIPE_2}/default`)) {
        return new Promise<Response>((resolve) => {
          resolveSetDefault = resolve;
        });
      }
      return createJsonResponse({}, 404);
    });

    const { container } = renderWithWorkspaceRole('owner');
    expect(
      await screen.findByRole('heading', { name: 'Sales Pipeline' }),
    ).toBeInTheDocument();

    const refreshBtn = screen.getByRole('button', { name: /^refresh$/i });
    const newPipelineBtn = screen.getByRole('button', { name: /new pipeline/i });
    const addStageBtn = screen.getByRole('button', { name: /add stage/i });
    const setDefaultBtn = screen.getByRole('button', { name: /set default/i });

    // Start Set default mutation: ONLY Set default disables; unrelated controls and Refresh stay idle
    fireEvent.click(setDefaultBtn);
    await waitFor(() => {
      expect(setDefaultBtn).toBeDisabled();
    });
    expect(newPipelineBtn).not.toBeDisabled();
    expect(addStageBtn).not.toBeDisabled();
    expect(refreshBtn).not.toBeDisabled();
    expect(refreshBtn.querySelector('.animate-spin')).toBeNull();
    expect(container.querySelector('.animate-pulse')).toBeNull();

    // Mutation resolves -> background GET starts, yet page keeps content without skeletons or Refresh spinner
    const updatedDefault = {
      ...fixtures.wsA[1]!,
      isDefault: true,
      updatedAt: T2,
    };
    fixtures.wsA[0]!.isDefault = false;
    fixtures.wsA[1] = updatedDefault;
    resolveSetDefault(createJsonResponse(updatedDefault));

    await waitFor(() => {
      expect(getCount).toBe(2);
    });
    expect(screen.getByText('Lead')).toBeInTheDocument();
    expect(container.querySelector('.animate-pulse')).toBeNull();
    expect(refreshBtn).not.toBeDisabled();
    expect(refreshBtn.querySelector('.animate-spin')).toBeNull();

    resolveBackgroundGet(createJsonResponse(fixtures.wsA));

    // Clicking Refresh manually spins ONLY the Refresh button while preserving page content
    await waitFor(() => {
      expect(getCount).toBe(2);
    });
    fireEvent.click(refreshBtn);
    await waitFor(() => {
      expect(getCount).toBe(3);
    });
    expect(refreshBtn).toBeDisabled();
    expect(refreshBtn.querySelector('.animate-spin')).not.toBeNull();
    expect(container.querySelector('.animate-pulse')).toBeNull();
    expect(screen.getByText('Lead')).toBeInTheDocument();

    resolveManualGet(createJsonResponse(fixtures.wsA));
    await waitFor(() => {
      expect(refreshBtn).not.toBeDisabled();
    });
    expect(refreshBtn.querySelector('.animate-spin')).toBeNull();
  });

  it('handles STAGE_IN_USE and STALE_VERSION recovery during stage archival and invalidates pipeline + deal detail queries', async () => {
    const fixtures = makeFixtures();
    let archiveAttempts = 0;

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url, init) => {
        const method = init?.method ?? 'GET';
        if (method === 'GET') {
          return createJsonResponse(fixtures.wsA);
        }
        if (method === 'DELETE' && String(url).endsWith(`/stages/${STAGE_2}`)) {
          archiveAttempts += 1;
          if (archiveAttempts === 1) {
            fixtures.wsA[0]!.stages![1]!.updatedAt = T2;
            return createJsonResponse(
              {
                error: {
                  code: 'CONFLICT',
                  message: 'Stage was modified concurrently; refresh and retry',
                  details: { reason: 'STALE_VERSION' },
                },
              },
              409,
            );
          }
          if (archiveAttempts === 2) {
            return createJsonResponse(
              {
                error: {
                  code: 'CONFLICT',
                  message: 'Stage has active deals',
                  details: { reason: 'STAGE_IN_USE', activeDealCount: 3 },
                },
              },
              409,
            );
          }
          return createJsonResponse({
            success: true,
            id: STAGE_2,
            archivedAt: T2,
            movedDeals: 3,
          });
        }
        return createJsonResponse({}, 404);
      });

    const qc = makeTestQueryClient();
    qc.setQueryData(['workspace', WS_A, 'deals', 'deal-detail-1'], { id: 'deal-detail-1' });
    qc.setQueryData(['workspace', WS_A, 'pipelines', PIPE_1], fixtures.wsA[0]);
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    renderWithWorkspaceRole('owner', qc);
    expect(await screen.findByText('Proposal')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /archive stage proposal/i }));
    const dialog = await screen.findByRole('dialog');

    // Attempt 1: hits STALE_VERSION -> click Refresh stage data
    fireEvent.click(within(dialog).getByRole('button', { name: /archive stage/i }));
    expect(await within(dialog).findByText(/modified concurrently/i)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /refresh stage data/i }));
    await waitFor(() => {
      expect(within(dialog).queryByText(/modified concurrently/i)).not.toBeInTheDocument();
    });

    // Attempt 2: hits STAGE_IN_USE (3 active deals) -> auto-preselects target stage & prompts user
    fireEvent.click(within(dialog).getByRole('button', { name: /archive stage/i }));
    expect(
      await within(dialog).findByText(/This stage currently has 3 active deals/i),
    ).toBeInTheDocument();

    const targetSelect = within(dialog).getByLabelText(/reassign 3 active deals to/i);
    fireEvent.change(targetSelect, { target: { value: STAGE_1 } });

    // Attempt 3: succeeds with updated timestamp T2 and reassign_to_stage_id
    fireEvent.click(within(dialog).getByRole('button', { name: /archive stage/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    const deleteCalls = fetchSpy.mock.calls.filter(([, i]) => i?.method === 'DELETE');
    expect(deleteCalls).toHaveLength(3);
    const finalBody = JSON.parse(String(deleteCalls[2]![1]!.body));
    expect(finalBody).toEqual({
      expected_updated_at: T2,
      reassign_to_stage_id: STAGE_1,
    });

    // Both pipeline and deal queries (including detail keys) are invalidated
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['workspace', WS_A, 'pipelines'],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['workspace', WS_A, 'deals'],
    });
  });

  it('handles PIPELINE_IN_USE and STALE_VERSION recovery during default pipeline archival with stage mappings', async () => {
    const fixtures = makeFixtures();
    // Pretend dealCount was cached as 0, then concurrent deal arrives -> PIPELINE_IN_USE 409
    fixtures.wsA[0]!.dealCount = 0;
    let attempt = 0;

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url, init) => {
        const method = init?.method ?? 'GET';
        if (method === 'GET') {
          return createJsonResponse(fixtures.wsA);
        }
        if (method === 'DELETE' && String(url).endsWith(`/workspaces/${WS_A}/pipelines/${PIPE_1}`)) {
          attempt += 1;
          if (attempt === 1) {
            fixtures.wsA[0]!.updatedAt = T2;
            return createJsonResponse(
              {
                error: {
                  code: 'CONFLICT',
                  message: 'Pipeline was modified concurrently; refresh and retry',
                  details: { reason: 'STALE_VERSION' },
                },
              },
              409,
            );
          }
          if (attempt === 2) {
            return createJsonResponse(
              {
                error: {
                  code: 'CONFLICT',
                  message: 'Pipeline in use',
                  details: { reason: 'PIPELINE_IN_USE', activeDealCount: 4 },
                },
              },
              409,
            );
          }
          return createJsonResponse({
            success: true,
            id: PIPE_1,
            archivedAt: T2,
            movedDeals: 4,
            newDefaultPipelineId: PIPE_2,
          });
        }
        return createJsonResponse({}, 404);
      });

    const qc = makeTestQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    renderWithWorkspaceRole('owner', qc);

    expect(
      await screen.findByRole('heading', { name: 'Sales Pipeline' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /archive pipeline sales pipeline/i }));

    const dialog = await screen.findByRole('dialog');
    // Default pipeline handoff selector is visible
    expect(within(dialog).getByLabelText(/new workspace default pipeline/i)).toBeInTheDocument();

    // Attempt 1: hits STALE_VERSION -> refresh
    fireEvent.click(within(dialog).getByRole('button', { name: /archive pipeline/i }));
    expect(await within(dialog).findByText(/modified concurrently/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /refresh pipeline data/i }));
    await waitFor(() => {
      expect(within(dialog).queryByText(/modified concurrently/i)).not.toBeInTheDocument();
    });

    // Attempt 2: hits PIPELINE_IN_USE (4 active deals) -> reassignment fields appear
    fireEvent.click(within(dialog).getByRole('button', { name: /archive pipeline/i }));
    expect(
      await within(dialog).findByText(/This pipeline has 4 active deals/i),
    ).toBeInTheDocument();

    // Configure per-stage mapping override
    fireEvent.click(
      within(dialog).getByRole('button', {
        name: /map individual source stages/i,
      }),
    );
    fireEvent.change(
      within(dialog).getByLabelText(/map stage lead to target stage/i),
      { target: { value: STAGE_2_1 } },
    );

    // Attempt 3: succeeds cleanly with reassignment + mapping + new default + refreshed T2
    fireEvent.click(within(dialog).getByRole('button', { name: /archive pipeline/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    const deleteCalls = fetchSpy.mock.calls.filter(([, i]) => i?.method === 'DELETE');
    expect(deleteCalls).toHaveLength(3);
    const payload = JSON.parse(String(deleteCalls[2]![1]!.body));
    expect(payload).toEqual({
      expected_updated_at: T2,
      new_default_pipeline_id: PIPE_2,
      reassign_to_pipeline_id: PIPE_2,
      default_target_stage_id: STAGE_2_1,
      stage_mappings: { [STAGE_1]: STAGE_2_1 },
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['workspace', WS_A, 'pipelines'],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['workspace', WS_A, 'deals'],
    });
  });

  it('edits pipeline with expected_updated_at and recovers from STALE_VERSION, and sets default pipeline', async () => {
    const fixtures = makeFixtures();
    let patchAttempts = 0;

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url, init) => {
        const method = init?.method ?? 'GET';
        if (method === 'GET') {
          return createJsonResponse(fixtures.wsA);
        }
        if (method === 'PATCH' && String(url).endsWith(`/pipelines/${PIPE_2}`)) {
          patchAttempts += 1;
          if (patchAttempts === 1) {
            fixtures.wsA[1]!.updatedAt = T2;
            return createJsonResponse(
              {
                error: {
                  code: 'CONFLICT',
                  message: 'Pipeline was modified concurrently; refresh and retry',
                  details: { reason: 'STALE_VERSION' },
                },
              },
              409,
            );
          }
          const updated = { ...fixtures.wsA[1]!, name: 'Partnerships v2', updatedAt: T2 };
          fixtures.wsA[1] = updated;
          return createJsonResponse(updated);
        }
        if (method === 'POST' && String(url).endsWith(`/pipelines/${PIPE_2}/default`)) {
          const updated = { ...fixtures.wsA[1]!, isDefault: true, updatedAt: T2 };
          fixtures.wsA[0] = { ...fixtures.wsA[0]!, isDefault: false };
          fixtures.wsA[1] = updated;
          return createJsonResponse(updated);
        }
        return createJsonResponse({}, 404);
      });

    renderWithWorkspaceRole('admin');
    expect(await screen.findByText('Partnerships')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /edit pipeline partnerships/i }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/pipeline name/i), {
      target: { value: 'Partnerships v2' },
    });

    // Attempt 1 hits STALE_VERSION -> refresh preserves typed name and picks up T2
    fireEvent.click(within(dialog).getByRole('button', { name: /save changes/i }));
    expect(await within(dialog).findByText(/modified concurrently/i)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /refresh pipeline data/i }));
    await waitFor(() => {
      expect(within(dialog).queryByText(/modified concurrently/i)).not.toBeInTheDocument();
    });
    expect(
      (within(dialog).getByLabelText(/pipeline name/i) as HTMLInputElement).value,
    ).toBe('Partnerships v2');

    // Attempt 2 succeeds with T2
    fireEvent.click(within(dialog).getByRole('button', { name: /save changes/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    const patchCalls = fetchSpy.mock.calls.filter(([, i]) => i?.method === 'PATCH');
    expect(patchCalls).toHaveLength(2);
    expect(JSON.parse(String(patchCalls[1]![1]!.body))).toEqual({
      name: 'Partnerships v2',
      description: null,
      expected_updated_at: T2,
    });

    // Set Partnerships as default
    fireEvent.click(screen.getByRole('button', { name: /set default/i }));
    await waitFor(() => {
      const defaultCalls = fetchSpy.mock.calls.filter(([u]) =>
        String(u).endsWith(`/pipelines/${PIPE_2}/default`),
      );
      expect(defaultCalls).toHaveLength(1);
      expect(JSON.parse(String(defaultCalls[0]![1]!.body))).toEqual({
        expected_updated_at: T2,
      });
    });
  });

  it('does not expose stale cached pipeline data or open dialogs when switching workspaces', async () => {
    vi.restoreAllMocks();
    singletonQueryClient.clear();
    const fixtures = makeFixtures();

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
      if (String(url).includes(`/workspaces/${WS_A}/pipelines`)) {
        return createJsonResponse(fixtures.wsA);
      }
      if (String(url).includes(`/workspaces/${WS_B}/pipelines`)) {
        return createJsonResponse(fixtures.wsB);
      }
      return createJsonResponse([], 200);
    });

    function SwitchWorkspaceHarness() {
      const navigate = useNavigate();
      return (
        <div>
          <button
            type="button"
            data-testid="switch-to-beta"
            onClick={() => navigate('/w/beta/settings/pipelines')}
          >
            Switch to Beta
          </button>
          <PipelineSettingsPage />
        </div>
      );
    }

    render(
      <QueryClientProvider client={singletonQueryClient}>
        <ToastProvider>
          <MemoryRouter initialEntries={['/w/alpha/settings/pipelines']}>
            <Routes>
              <Route
                path="/w/:workspaceSlug/settings/pipelines"
                element={
                  <WorkspaceProvider>
                    <SwitchWorkspaceHarness />
                  </WorkspaceProvider>
                }
              />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Sales Pipeline' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Partnerships')).toBeInTheDocument();

    // Open an edit dialog on Alpha before switching workspaces
    fireEvent.click(screen.getByRole('button', { name: /edit pipeline sales pipeline/i }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    // Switch to Beta workspace while Alpha's dialog is still open
    fireEvent.click(screen.getByTestId('switch-to-beta'));

    expect(
      await screen.findByRole('heading', { name: 'Beta Only Pipeline' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Beta Discovery')).toBeInTheDocument();

    // Alpha pipelines and open Alpha dialog must NOT be shown in Beta
    expect(screen.queryByText('Sales Pipeline')).not.toBeInTheDocument();
    expect(screen.queryByText('Partnerships')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // Workspace Alpha's cache is evicted by WorkspaceProvider.clearWorkspaceCache
    expect(singletonQueryClient.getQueryData(['workspace', WS_A, 'pipelines'])).toBeUndefined();
    singletonQueryClient.clear();
  });

  function setupFlipTestDomMocks() {
    const ROW_HEIGHT = 52;
    const originalAnimateDesc = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'animate',
    );
    const originalOffsetTopDesc = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'offsetTop',
    );
    const originalOffsetParentDesc = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'offsetParent',
    );

    const animatedCalls: Array<{
      stageId: string;
      keyframes: Keyframe[] | PropertyIndexedKeyframes | null;
      options: number | KeyframeAnimationOptions | undefined;
      cancel: ReturnType<typeof vi.fn>;
    }> = [];

    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
      configurable: true,
      get() {
        const el = this as HTMLElement;
        return el.hasAttribute('data-stage-id') ? el.parentElement : null;
      },
    });

    Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
      configurable: true,
      get() {
        const el = this as HTMLElement;
        if (!el.hasAttribute('data-stage-id') || !el.parentElement) {
          return 0;
        }
        const siblings = Array.from(el.parentElement.children);
        const idx = siblings.indexOf(el);
        return Math.max(0, idx) * ROW_HEIGHT;
      },
    });

    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: vi.fn(function (
        this: HTMLElement,
        keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
        options?: number | KeyframeAnimationOptions,
      ) {
        const cancel = vi.fn(() => {
          anim.playState = 'idle';
          if (anim.oncancel) {
            anim.oncancel(new Event('cancel') as AnimationPlaybackEvent);
          }
        });
        const anim = {
          playState: 'running',
          cancel,
          onfinish: null as ((ev: AnimationPlaybackEvent) => unknown) | null,
          oncancel: null as ((ev: AnimationPlaybackEvent) => unknown) | null,
        };
        const stageId = this.getAttribute('data-stage-id') ?? '';
        animatedCalls.push({ stageId, keyframes, options, cancel });
        return anim as unknown as Animation;
      }),
    });

    const restore = () => {
      if (originalAnimateDesc) {
        Object.defineProperty(HTMLElement.prototype, 'animate', originalAnimateDesc);
      } else {
        delete (HTMLElement.prototype as { animate?: unknown }).animate;
      }
      if (originalOffsetTopDesc) {
        Object.defineProperty(HTMLElement.prototype, 'offsetTop', originalOffsetTopDesc);
      } else {
        delete (HTMLElement.prototype as { offsetTop?: unknown }).offsetTop;
      }
      if (originalOffsetParentDesc) {
        Object.defineProperty(
          HTMLElement.prototype,
          'offsetParent',
          originalOffsetParentDesc,
        );
      } else {
        delete (HTMLElement.prototype as { offsetParent?: unknown }).offsetParent;
      }
    };

    return { animatedCalls, restore, rowHeight: ROW_HEIGHT };
  }

  it('animates only Won and Lost when swapped and keeps unrelated stage rows completely stationary', async () => {
    const flip = setupFlipTestDomMocks();
    try {
      const fixtures = makeFixtures();
      let backgroundGets = 0;

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        const method = init?.method ?? 'GET';
        if (method === 'GET') {
          backgroundGets += 1;
          return createJsonResponse(fixtures.wsA);
        }
        if (method === 'POST' && String(url).endsWith('/stages/reorder')) {
          const body = JSON.parse(String(init?.body)) as { ids: string[] };
          const current = fixtures.wsA[0]!.stages!;
          const byId = new Map(current.map((s) => [s.id, s]));
          const reordered = body.ids.map((id, i) => ({
            ...byId.get(id)!,
            position: (i + 1) * 1024,
            updatedAt: T2,
          }));
          fixtures.wsA[0] = {
            ...fixtures.wsA[0]!,
            stagesUpdatedAt: T2,
            stages: reordered,
          };
          return createJsonResponse(reordered);
        }
        return createJsonResponse({}, 404);
      });

      const { container } = renderWithWorkspaceRole('owner');
      expect(await screen.findByText('Lead')).toBeInTheDocument();

      const getOrder = () =>
        Array.from(container.querySelectorAll('[data-stage-id]')).map((el) =>
          el.getAttribute('data-stage-id'),
        );

      expect(getOrder()).toEqual([STAGE_1, STAGE_2, STAGE_3, STAGE_4]);
      expect(flip.animatedCalls).toHaveLength(0);

      // Swap Closed Won (STAGE_3) and Closed Lost (STAGE_4)
      fireEvent.click(screen.getByRole('button', { name: /move stage closed won down/i }));

      await waitFor(() => {
        expect(getOrder()).toEqual([STAGE_1, STAGE_2, STAGE_4, STAGE_3]);
      });
      // Wait for post-reorder invalidation refetch to settle cleanly
      await waitFor(() => {
        expect(backgroundGets).toBeGreaterThanOrEqual(2);
      });

      // ONLY STAGE_3 and STAGE_4 animated, once each; Lead (STAGE_1) and Proposal (STAGE_2) never moved
      const callsByStage = new Map<string, typeof flip.animatedCalls>();
      for (const call of flip.animatedCalls) {
        const list = callsByStage.get(call.stageId) ?? [];
        list.push(call);
        callsByStage.set(call.stageId, list);
      }

      expect(callsByStage.get(STAGE_1)).toBeUndefined();
      expect(callsByStage.get(STAGE_2)).toBeUndefined();
      expect(callsByStage.get(STAGE_3)).toHaveLength(1);
      expect(callsByStage.get(STAGE_4)).toHaveLength(1);
      expect(callsByStage.get(STAGE_3)![0]!.keyframes).toEqual([
        { transform: `translateY(${-flip.rowHeight}px)` },
        { transform: 'translateY(0)' },
      ]);
      expect(callsByStage.get(STAGE_4)![0]!.keyframes).toEqual([
        { transform: `translateY(${flip.rowHeight}px)` },
        { transform: 'translateY(0)' },
      ]);
      expect(callsByStage.get(STAGE_3)![0]!.options).toEqual({
        duration: 220,
        easing: 'cubic-bezier(0.2, 0, 0, 1)',
      });
    } finally {
      flip.restore();
    }
  });

  it('handles adjacent swaps, multi-row consecutive reorders, and keeps boundary focus cleanly without jitter', async () => {
    const flip = setupFlipTestDomMocks();
    try {
      const fixtures = makeFixtures();
      let reorderStep = 0;

      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async (url, init) => {
          const method = init?.method ?? 'GET';
          if (method === 'GET') {
            return createJsonResponse(fixtures.wsA);
          }
          if (method === 'POST' && String(url).endsWith('/stages/reorder')) {
            reorderStep += 1;
            const nextTs = `2026-11-25T0${reorderStep + 1}:00:00.000Z`;
            const body = JSON.parse(String(init?.body)) as { ids: string[] };
            const current = fixtures.wsA[0]!.stages!;
            const byId = new Map(current.map((s) => [s.id, s]));
            const reordered = body.ids.map((id, i) => ({
              ...byId.get(id)!,
              position: (i + 1) * 1024,
              updatedAt: nextTs,
            }));
            fixtures.wsA[0] = {
              ...fixtures.wsA[0]!,
              stagesUpdatedAt: nextTs,
              stages: reordered,
            };
            return createJsonResponse(reordered);
          }
          return createJsonResponse({}, 404);
        });

      const { container } = renderWithWorkspaceRole('owner');
      expect(await screen.findByText('Lead')).toBeInTheDocument();

      const getOrder = () =>
        Array.from(container.querySelectorAll('[data-stage-id]')).map((el) =>
          el.getAttribute('data-stage-id'),
        );

      // Step 1: Swap adjacent top pair Lead (STAGE_1) -> Proposal (STAGE_2)
      flip.animatedCalls.length = 0;
      fireEvent.click(screen.getByRole('button', { name: /move stage lead down/i }));
      await waitFor(() => {
        expect(getOrder()).toEqual([STAGE_2, STAGE_1, STAGE_3, STAGE_4]);
      });
      await waitFor(() => {
        expect(
          screen.getByRole('button', { name: /move stage lead down/i }),
        ).not.toBeDisabled();
      });
      expect(flip.animatedCalls.map((c) => c.stageId).sort()).toEqual([
        STAGE_1,
        STAGE_2,
      ]);

      // Step 2: Move Lead across Closed Won (now index 1 -> 2)
      flip.animatedCalls.length = 0;
      fireEvent.click(screen.getByRole('button', { name: /move stage lead down/i }));
      await waitFor(() => {
        expect(getOrder()).toEqual([STAGE_2, STAGE_3, STAGE_1, STAGE_4]);
      });
      await waitFor(() => {
        expect(
          screen.getByRole('button', { name: /move stage lead down/i }),
        ).not.toBeDisabled();
      });
      expect(flip.animatedCalls.map((c) => c.stageId).sort()).toEqual([
        STAGE_1,
        STAGE_3,
      ]);

      // Step 3: Move Lead down to bottom boundary (index 2 -> 3)
      flip.animatedCalls.length = 0;
      fireEvent.click(screen.getByRole('button', { name: /move stage lead down/i }));
      await waitFor(() => {
        expect(getOrder()).toEqual([STAGE_2, STAGE_3, STAGE_4, STAGE_1]);
      });
      // At bottom boundary, Move Up button takes focus cleanly once reordering settles
      await waitFor(() => {
        const upBtn = screen.getByRole('button', { name: /move stage lead up/i });
        expect(upBtn).not.toBeDisabled();
        expect(document.activeElement).toBe(upBtn);
      });
      expect(flip.animatedCalls.map((c) => c.stageId).sort()).toEqual([
        STAGE_1,
        STAGE_4,
      ]);

      const reorderBodies = fetchSpy.mock.calls
        .filter(([u]) => String(u).endsWith('/stages/reorder'))
        .map(([, init]) => JSON.parse(String(init?.body)));
      expect(reorderBodies).toEqual([
        { ids: [STAGE_2, STAGE_1, STAGE_3, STAGE_4], expected_updated_at: T1 },
        {
          ids: [STAGE_2, STAGE_3, STAGE_1, STAGE_4],
          expected_updated_at: '2026-11-25T02:00:00.000Z',
        },
        {
          ids: [STAGE_2, STAGE_3, STAGE_4, STAGE_1],
          expected_updated_at: '2026-11-25T03:00:00.000Z',
        },
      ]);
    } finally {
      flip.restore();
    }
  });

  it('cancels optimistic animations cleanly and skips unrelated rows on failed reorder rollback and reduced motion', async () => {
    const flip = setupFlipTestDomMocks();
    try {
      const fixtures = makeFixtures();
      let resolveReorder!: (res: Response) => void;
      const pendingReorder = new Promise<Response>((resolve) => {
        resolveReorder = resolve;
      });

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        const method = init?.method ?? 'GET';
        if (method === 'GET') {
          return createJsonResponse(fixtures.wsA);
        }
        if (method === 'POST' && String(url).endsWith('/stages/reorder')) {
          return pendingReorder;
        }
        return createJsonResponse({}, 404);
      });

      const { container } = renderWithWorkspaceRole('owner');
      expect(await screen.findByText('Lead')).toBeInTheDocument();

      const getOrder = () =>
        Array.from(container.querySelectorAll('[data-stage-id]')).map((el) =>
          el.getAttribute('data-stage-id'),
        );

      // Optimistic swap of Won and Lost while server call is in flight
      fireEvent.click(screen.getByRole('button', { name: /move stage closed won down/i }));
      await waitFor(() => {
        expect(getOrder()).toEqual([STAGE_1, STAGE_2, STAGE_4, STAGE_3]);
      });

      expect(flip.animatedCalls).toHaveLength(2);
      const firstTwoCancels = flip.animatedCalls.map((c) => c.cancel);
      expect(flip.animatedCalls.map((c) => c.stageId).sort()).toEqual([
        STAGE_3,
        STAGE_4,
      ]);

      // Reject on server -> rolls back and cancels the in-flight optimistic animations
      resolveReorder(
        createJsonResponse(
          { error: { code: 'INTERNAL_ERROR', message: 'Rollback animation test error' } },
          500,
        ),
      );

      await waitFor(() => {
        expect(getOrder()).toEqual([STAGE_1, STAGE_2, STAGE_3, STAGE_4]);
      });
      expect(await screen.findByText('Rollback animation test error')).toBeInTheDocument();

      // In-flight animations for STAGE_3 & STAGE_4 cancelled cleanly before animating back
      expect(firstTwoCancels[0]).toHaveBeenCalledTimes(1);
      expect(firstTwoCancels[1]).toHaveBeenCalledTimes(1);
      // Unrelated Lead & Proposal rows still never animated across optimistic move OR rollback
      expect(
        flip.animatedCalls.filter(
          (c) => c.stageId === STAGE_1 || c.stageId === STAGE_2,
        ),
      ).toHaveLength(0);
      expect(flip.animatedCalls).toHaveLength(4);
    } finally {
      flip.restore();
    }

    // Respects prefers-reduced-motion: reduce (skips calling element.animate)
    const flipReduced = setupFlipTestDomMocks();
    try {
      const fixtures = makeFixtures();
      vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        const method = init?.method ?? 'GET';
        if (method === 'GET') {
          return createJsonResponse(fixtures.wsA);
        }
        if (method === 'POST' && String(url).endsWith('/stages/reorder')) {
          return createJsonResponse([
            fixtures.wsA[0]!.stages![1]!,
            fixtures.wsA[0]!.stages![0]!,
            fixtures.wsA[0]!.stages![2]!,
            fixtures.wsA[0]!.stages![3]!,
          ]);
        }
        return createJsonResponse({}, 404);
      });

      const qc = makeTestQueryClient();
      renderWithWorkspaceRole('owner', qc);
      expect(await screen.findByText('Lead')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /move stage lead down/i }));
      await waitFor(() => {
        expect(
          screen.getByRole('button', { name: /move stage lead down/i }),
        ).not.toBeDisabled();
      });
      expect(flipReduced.animatedCalls).toHaveLength(0);
    } finally {
      flipReduced.restore();
    }
  });
});

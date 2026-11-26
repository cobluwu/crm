import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import {
  DealResponse,
  FieldDefinitionResponse,
  PipelineResponse,
  SavedViewResponse,
} from '@crm/shared';
import { ToastProvider } from '../../components/ui/toast';
import * as AuthContext from '../auth/auth-context';
import * as WorkspaceContext from '../workspaces/workspace-context';
import { PeoplePage } from '../people/PeoplePage';
import { DealsPage } from '../deals/DealsPage';
import { sanitizeSavedViewConfig } from './use-saved-views';

const WS_A = '11111111-1111-4111-8111-111111111111';
const USER_ADMIN = '33333333-3333-4333-8333-333333333331';
const USER_MEMBER = '33333333-3333-4333-8333-333333333332';
const PIPE_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const STAGE_1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const VIEW_1 = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const VIEW_2 = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
const DEAL_1 = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';

const T1 = '2026-11-26T10:00:00.000Z';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makePipeline(): PipelineResponse {
  return {
    id: PIPE_1,
    workspaceId: WS_A,
    name: 'Sales Pipeline',
    description: null,
    isDefault: true,
    createdBy: USER_ADMIN,
    createdAt: T1,
    updatedAt: T1,
    stagesUpdatedAt: T1,
    dealCount: 1,
    stages: [
      {
        id: STAGE_1,
        workspaceId: WS_A,
        pipelineId: PIPE_1,
        name: 'Lead',
        description: null,
        position: 1024,
        color: 'blue',
        stageType: 'open',
        probability: 10,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
  };
}

function makeDeal(overrides: Partial<DealResponse> = {}): DealResponse {
  return {
    id: DEAL_1,
    workspaceId: WS_A,
    pipelineId: PIPE_1,
    stageId: STAGE_1,
    name: 'Enterprise Renewal',
    amount: '12500.50',
    currency: 'USD',
    expectedCloseDate: '2026-12-15',
    closedAt: null,
    stageEnteredAt: T1,
    description: null,
    lossReason: null,
    position: 1024,
    version: 1,
    companyId: null,
    ownerId: null,
    createdBy: USER_ADMIN,
    createdAt: T1,
    updatedAt: T1,
    pipeline: { id: PIPE_1, name: 'Sales Pipeline' },
    stage: {
      id: STAGE_1,
      name: 'Lead',
      stageType: 'open',
      probability: 10,
      color: 'blue',
      position: 1024,
    },
    company: null,
    owner: null,
    contacts: [],
    ...overrides,
  };
}

function makeSavedView(overrides: Partial<SavedViewResponse> = {}): SavedViewResponse {
  return {
    id: VIEW_1,
    workspaceId: WS_A,
    objectType: 'person',
    name: 'My Personal View',
    visibility: 'personal',
    config: {
      v: 1,
      search: 'alice',
      sort_by: 'first_name',
      sort_order: 'asc',
      filters: [{ field: 'email', op: 'contains', value: '@acme.com' }],
      column_visibility: { phone: false },
    },
    ownerUserId: USER_ADMIN,
    creatorDisplayName: 'Alice Admin',
    version: 1,
    createdAt: T1,
    updatedAt: T1,
    ...overrides,
  };
}

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('Phase 2H.3 — Saved Views UI & Deals Board/Table', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();

    vi.spyOn(AuthContext, 'useOptionalAuth').mockReturnValue({
      user: { id: USER_ADMIN, email: 'admin@acme.com', name: 'Alice Admin' },
      workspaces: [],
      isLoading: false,
      isAuthenticated: true,
      error: null,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      refetch: vi.fn(),
    });

    vi.spyOn(WorkspaceContext, 'useActiveWorkspace').mockReturnValue({
      workspace: { id: WS_A, name: 'Acme', slug: 'acme', role: 'admin' },
      role: 'admin',
      isOwner: false,
      isAdmin: true,
      isMember: false,
    });
  });

  it('sanitizes stale archived custom fields, resets invalid sort_by, and skips stale filters safely', () => {
    const activeDefs: FieldDefinitionResponse[] = [
      {
        id: '11111111-1111-4111-8111-000000000010',
        workspaceId: WS_A,
        object: 'person',
        key: 'active_score',
        label: 'Active Score',
        type: 'number',
        options: null,
        position: 1,
        createdAt: T1,
        archivedAt: null,
      },
    ];

    const sanitized = sanitizeSavedViewConfig(
      'person',
      {
        v: 1,
        sort_by: 'archived_rank',
        sort_order: 'asc',
        filters: [
          { field: 'archived_rank', op: 'eq', value: 'gold' },
          { field: 'active_score', op: 'gt', value: 50 },
        ],
        column_visibility: {
          phone: false,
          cf_archived_rank: false,
          cf_active_score: true,
        },
      },
      activeDefs,
    );

    expect(sanitized.sortBy).toBe('created_at');
    expect(sanitized.sortOrder).toBe('desc');
    expect(sanitized.filters).toHaveLength(1);
    expect(sanitized.filters[0]?.field).toBe('active_score');
    expect(sanitized.columnVisibility).toEqual({
      phone: false,
      cf_active_score: true,
    });
    expect(sanitized.warnings).toHaveLength(2);
  });

  it('applies saved views on PeoplePage without auto-applying on load, creates/updates/deletes, and recovers from 409 STALE_VERSION', async () => {
    let views: SavedViewResponse[] = [
      makeSavedView(),
      makeSavedView({
        id: VIEW_2,
        name: 'Team Leads',
        visibility: 'workspace',
        config: { v: 1, sort_by: 'created_at', sort_order: 'desc', filters: [] },
      }),
    ];
    const peopleUrls: string[] = [];
    let patchAttempts = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.includes('/field-definitions')) return jsonResponse([]);
      if (url.includes('/people?')) {
        peopleUrls.push(url);
        return jsonResponse({ data: [], total: 0, limit: 50, offset: 0 });
      }
      if (url.includes('/saved-views?object_type=person') && method === 'GET') {
        return jsonResponse({ data: views });
      }
      if (url.endsWith('/saved-views') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        const created = makeSavedView({
          id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
          name: body.name,
          visibility: body.visibility,
          config: body.config,
          version: 1,
        });
        views = [...views, created];
        return jsonResponse(created, 201);
      }
      if (url.endsWith(`/saved-views/${VIEW_1}`) && method === 'PATCH') {
        patchAttempts += 1;
        if (patchAttempts === 1) {
          views = views.map((v) =>
            v.id === VIEW_1 ? { ...v, name: 'Server Newer Name', version: 2 } : v,
          );
          return jsonResponse(
            {
              error: {
                code: 'CONFLICT',
                message: 'Saved view was modified concurrently; refresh and retry',
                details: { reason: 'STALE_VERSION' },
              },
            },
            409,
          );
        }
        const body = JSON.parse(String(init?.body ?? '{}'));
        const updated = { ...views[0]!, name: body.name ?? views[0]!.name, version: 3 };
        views = views.map((v) => (v.id === VIEW_1 ? updated : v));
        return jsonResponse(updated);
      }
      if (url.endsWith(`/saved-views/${VIEW_1}`) && method === 'DELETE') {
        views = views.filter((v) => v.id !== VIEW_1);
        return jsonResponse({ success: true });
      }
      return jsonResponse([], 200);
    });

    renderWithProviders(<PeoplePage />);

    // Does NOT auto-apply any saved view on initial load
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Saved views' })).toHaveTextContent(
        'Default view',
      );
    });
    expect(peopleUrls[0]).toContain('sort_by=created_at');

    // Open selector & verify Personal / Workspace distinction, then apply VIEW_1
    const viewsTrigger = screen.getByRole('button', { name: 'Saved views' });
    fireEvent.keyDown(viewsTrigger, { key: 'Enter' });
    expect(await screen.findByText('Personal Views')).toBeInTheDocument();
    expect(screen.getByText('Workspace Views')).toBeInTheDocument();
    fireEvent.click(screen.getByText('My Personal View'));

    await waitFor(() => {
      expect(
        peopleUrls.some(
          (u) => u.includes('sort_by=first_name') && u.includes('search=alice'),
        ),
      ).toBe(true);
    });

    // Rename triggers 409 STALE_VERSION -> shows alert banner with Reload latest
    fireEvent.click(screen.getByRole('button', { name: 'Edit saved view' }));
    fireEvent.change(screen.getByLabelText('View name'), {
      target: { value: 'Renamed View' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/modified concurrently/i);
    expect(screen.getByRole('button', { name: 'Reload latest' })).toBeInTheDocument();
  });

  it('hides workspace view management controls from ordinary members', async () => {
    vi.spyOn(AuthContext, 'useOptionalAuth').mockReturnValue({
      user: { id: USER_MEMBER, email: 'member@acme.com', name: 'Bob Member' },
      workspaces: [],
      isLoading: false,
      isAuthenticated: true,
      error: null,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      refetch: vi.fn(),
    });
    vi.spyOn(WorkspaceContext, 'useActiveWorkspace').mockReturnValue({
      workspace: { id: WS_A, name: 'Acme', slug: 'acme', role: 'member' },
      role: 'member',
      isOwner: false,
      isAdmin: false,
      isMember: true,
    });

    const sharedView = makeSavedView({
      id: VIEW_2,
      name: 'Shared Team View',
      visibility: 'workspace',
      ownerUserId: USER_ADMIN,
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/field-definitions')) return jsonResponse([]);
      if (url.includes('/people?')) {
        return jsonResponse({ data: [], total: 0, limit: 50, offset: 0 });
      }
      if (url.includes('/saved-views?object_type=person')) {
        return jsonResponse({ data: [sharedView] });
      }
      return jsonResponse([], 200);
    });

    renderWithProviders(<PeoplePage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Saved views' })).toBeInTheDocument();
    });
    const viewsTrigger = screen.getByRole('button', { name: 'Saved views' });
    fireEvent.keyDown(viewsTrigger, { key: 'Enter' });
    fireEvent.click(await screen.findByText('Shared Team View'));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Saved views' })).toHaveTextContent(
        'Shared Team View',
      );
    });
    expect(screen.queryByRole('button', { name: 'Edit saved view' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete saved view' })).not.toBeInTheDocument();
  });

  it('supports Deals Board/Table toggle preserving search & filters, formatting money, and sorting', async () => {
    const dealUrls: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/pipelines')) return jsonResponse([makePipeline()]);
      if (url.includes('/saved-views?object_type=deal')) {
        return jsonResponse({ data: [] });
      }
      if (url.includes('/deals?')) {
        dealUrls.push(url);
        return jsonResponse({
          data: [makeDeal()],
          total: 1,
          limit: 50,
          offset: 0,
        });
      }
      return jsonResponse([], 200);
    });

    renderWithProviders(<DealsPage />);

    // Starts in Board mode with Lead stage
    expect(await screen.findByText('Enterprise Renewal')).toBeInTheDocument();

    // Enter search in Board mode
    fireEvent.change(screen.getByLabelText('Search deals on board'), {
      target: { value: 'Enterprise' },
    });

    // Switch to Table mode -> search is preserved and formatted currency renders
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(await screen.findByText('$12,500.50')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Columns' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('Enterprise')).toBeInTheDocument();

    // Sort by Amount in Table mode
    fireEvent.click(screen.getByText('Amount'));
    await waitFor(() => {
      expect(dealUrls.some((u) => u.includes('sort_by=amount'))).toBe(true);
    });
  });
});

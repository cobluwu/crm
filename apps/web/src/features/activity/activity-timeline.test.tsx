import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import {
  ActivityTimelineItem,
  ActivityTimelinePage,
  CompanyResponse,
  MemberResponse,
  PersonResponse,
} from '@crm/shared';
import { ToastProvider } from '../../components/ui/toast';
import * as AuthContext from '../auth/auth-context';
import * as WorkspaceContext from '../workspaces/workspace-context';
import { PersonDetailPage } from '../people/PersonDetailPage';
import { CompanyDetailPage } from '../companies/CompanyDetailPage';
import { RecordActivityTimeline } from './RecordActivityTimeline';

const WS_A = '11111111-1111-4111-8111-111111111111';
const WS_B = '22222222-2222-4222-8222-222222222222';
const DEAL_1 = '99999999-9999-4999-8999-000000000001';
const PERSON_1 = '88888888-8888-4888-8888-000000000001';
const COMPANY_1 = '77777777-7777-4777-8777-000000000001';
const USER_ALICE = '33333333-3333-4333-8333-333333333331';
const USER_BOB = '33333333-3333-4333-8333-333333333332';

const T1 = '2026-11-25T10:00:00.000Z';
const T2 = '2026-11-25T11:00:00.000Z';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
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

function makeTimelineItem(
  overrides: Partial<ActivityTimelineItem> = {},
): ActivityTimelineItem {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001',
    source: 'activity_event',
    eventType: 'note_created',
    actorUserId: USER_ALICE,
    actorDisplayName: 'Alice Owner',
    occurredAt: T1,
    dealId: DEAL_1,
    personId: null,
    companyId: null,
    noteId: 'bbbbbbbb-bbbb-4bbb-8bbb-000000000001',
    taskId: null,
    metadata: { noteSnippet: 'Called customer about renewal' },
    ...overrides,
  };
}

function createTestClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function renderWithProviders(ui: React.ReactElement, client = createTestClient()) {
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>,
  );
}

describe('RecordActivityTimeline', () => {
  beforeEach(() => {
    vi.restoreAllMocks();

    vi.spyOn(AuthContext, 'useOptionalAuth').mockReturnValue({
      user: {
        id: USER_ALICE,
        email: 'alice@acme.com',
        name: 'Alice Owner',
      },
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
      workspace: {
        id: WS_A,
        name: 'Alpha Workspace',
        slug: 'alpha',
        role: 'owner',
      },
      role: 'owner',
      isOwner: true,
      isAdmin: true,
      isMember: false,
    });
  });

  it('renders all deal timeline event types with human-readable deal_updated metadata and no raw JSON', async () => {
    const dealEvents: ActivityTimelineItem[] = [
      makeTimelineItem({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001',
        source: 'stage_history',
        eventType: 'deal_moved',
        actorUserId: USER_ALICE,
        actorDisplayName: 'Alice Owner',
        occurredAt: '2026-11-25T15:00:00.000Z',
        noteId: null,
        metadata: {
          previousStageName: 'Qualified',
          newStageName: 'Proposal',
        },
      }),
      makeTimelineItem({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002',
        source: 'activity_event',
        eventType: 'deal_updated',
        actorUserId: USER_BOB,
        actorDisplayName: 'Bob Rep',
        occurredAt: '2026-11-25T14:00:00.000Z',
        noteId: null,
        metadata: {
          changes: {
            amount: { from: '1000.00', to: '2500.00' },
            owner_id: { from: null, to: USER_BOB },
            expected_close_date: { from: '2026-12-01', to: '2026-12-15' },
          },
        },
      }),
      makeTimelineItem({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000003',
        source: 'activity_event',
        eventType: 'note_created',
        occurredAt: '2026-11-25T13:00:00.000Z',
        metadata: { noteSnippet: 'Shared pricing deck' },
      }),
      makeTimelineItem({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000004',
        source: 'activity_event',
        eventType: 'task_created',
        occurredAt: '2026-11-25T12:00:00.000Z',
        noteId: null,
        taskId: 'cccccccc-cccc-4ccc-8ccc-000000000001',
        metadata: { taskTitle: 'Follow up with CFO' },
      }),
      makeTimelineItem({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000005',
        source: 'activity_event',
        eventType: 'task_completed',
        occurredAt: '2026-11-25T11:00:00.000Z',
        noteId: null,
        taskId: 'cccccccc-cccc-4ccc-8ccc-000000000001',
        metadata: { taskTitle: 'Follow up with CFO' },
      }),
      makeTimelineItem({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000006',
        source: 'activity_event',
        eventType: 'task_reopened',
        occurredAt: '2026-11-25T10:30:00.000Z',
        noteId: null,
        taskId: 'cccccccc-cccc-4ccc-8ccc-000000000001',
        metadata: { taskTitle: 'Follow up with CFO' },
      }),
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/members')) return jsonResponse(makeMembers());
      if (url.includes('/activity?')) {
        expect(url).toContain('limit=20');
        expect(url).toContain('filter=all');
        return jsonResponse({
          data: dealEvents,
          nextCursor: null,
          hasMore: false,
        } satisfies ActivityTimelinePage);
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWithProviders(
      <RecordActivityTimeline
        workspaceId={WS_A}
        entityType="deal"
        entityId={DEAL_1}
      />,
    );

    expect(screen.getByLabelText('Loading activity timeline')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Qualified')).toBeInTheDocument();
    });
    expect(screen.getByText('Proposal')).toBeInTheDocument();
    expect(screen.getByText('Updated deal')).toBeInTheDocument();
    expect(screen.getByText('Amount:')).toBeInTheDocument();
    expect(screen.getByText('1000.00')).toBeInTheDocument();
    expect(screen.getByText('2500.00')).toBeInTheDocument();
    expect(screen.getByText('Owner:')).toBeInTheDocument();
    expect(screen.getByText('Unassigned')).toBeInTheDocument();
    expect(screen.getByText('Expected close date:')).toBeInTheDocument();
    expect(screen.getByText('2026-12-01')).toBeInTheDocument();
    expect(screen.getByText('2026-12-15')).toBeInTheDocument();

    expect(screen.getByText('Added a note')).toBeInTheDocument();
    expect(screen.getByText('Shared pricing deck')).toBeInTheDocument();
    expect(screen.getByText('Created task')).toBeInTheDocument();
    expect(screen.getByText('Completed task')).toBeInTheDocument();
    expect(screen.getByText('Reopened task')).toBeInTheDocument();

    // Never renders raw JSON metadata
    expect(screen.queryByText(/"changes"/)).not.toBeInTheDocument();
    expect(screen.queryByText(/"noteSnippet"/)).not.toBeInTheDocument();
  });

  it('supports Stage and Notes & Tasks filters on Deal timeline and hides Stage filter for Person and Company', async () => {
    const requestedUrls: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);
      if (url.includes('/members')) return jsonResponse(makeMembers());
      if (url.includes('/activity?')) {
        if (url.includes('filter=stage')) {
          return jsonResponse({
            data: [
              makeTimelineItem({
                id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000010',
                source: 'stage_history',
                eventType: 'deal_created',
                metadata: { newStageName: 'Lead' },
              }),
            ],
            nextCursor: null,
            hasMore: false,
          });
        }
        if (url.includes('filter=notes_tasks')) {
          return jsonResponse({
            data: [
              makeTimelineItem({
                id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000011',
                eventType: 'note_created',
                metadata: { noteSnippet: 'Filtered note' },
              }),
            ],
            nextCursor: null,
            hasMore: false,
          });
        }
        return jsonResponse({
          data: [makeTimelineItem()],
          nextCursor: null,
          hasMore: false,
        });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    const { rerender } = renderWithProviders(
      <RecordActivityTimeline
        workspaceId={WS_A}
        entityType="deal"
        entityId={DEAL_1}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Added a note')).toBeInTheDocument();
    });

    expect(screen.getByRole('tab', { name: 'All' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Stage' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Notes & Tasks' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Stage' }));
    await waitFor(() => {
      expect(screen.getByText('Lead')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Notes & Tasks' }));
    await waitFor(() => {
      expect(screen.getByText('Filtered note')).toBeInTheDocument();
    });

    expect(requestedUrls.some((u) => u.includes('filter=stage'))).toBe(true);
    expect(requestedUrls.some((u) => u.includes('filter=notes_tasks'))).toBe(true);

    // Person timeline must not expose Stage filter and resets filter to all
    rerender(
      <QueryClientProvider client={createTestClient()}>
        <ToastProvider>
          <RecordActivityTimeline
            workspaceId={WS_A}
            entityType="person"
            entityId={PERSON_1}
          />
        </ToastProvider>
      </QueryClientProvider>,
    );

    expect(screen.queryByRole('tab', { name: 'Stage' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('tab', { name: 'Notes & Tasks' })).toBeInTheDocument();

    // Company timeline must not expose Stage filter
    rerender(
      <QueryClientProvider client={createTestClient()}>
        <ToastProvider>
          <RecordActivityTimeline
            workspaceId={WS_A}
            entityType="company"
            entityId={COMPANY_1}
          />
        </ToastProvider>
      </QueryClientProvider>,
    );

    expect(screen.queryByRole('tab', { name: 'Stage' })).not.toBeInTheDocument();
  });

  it('paginates with cursor without refetching page 1 and deduplicates overlapping items', async () => {
    const page1Calls: string[] = [];
    const page2Calls: string[] = [];

    const item1 = makeTimelineItem({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001',
      metadata: { noteSnippet: 'First page note' },
    });
    const item2 = makeTimelineItem({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002',
      metadata: { noteSnippet: 'Second page note' },
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/members')) return jsonResponse(makeMembers());
      if (url.includes('/activity?')) {
        if (url.includes('cursor=cursor-page-2')) {
          page2Calls.push(url);
          return jsonResponse({
            // Intentionally include item1 to verify client-side deduplication
            data: [item1, item2],
            nextCursor: null,
            hasMore: false,
          } satisfies ActivityTimelinePage);
        }
        page1Calls.push(url);
        return jsonResponse({
          data: [item1],
          nextCursor: 'cursor-page-2',
          hasMore: true,
        } satisfies ActivityTimelinePage);
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWithProviders(
      <RecordActivityTimeline
        workspaceId={WS_A}
        entityType="person"
        entityId={PERSON_1}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('First page note')).toBeInTheDocument();
    });

    expect(page1Calls).toHaveLength(1);
    const loadMoreBtn = screen.getByRole('button', { name: 'Load more' });
    fireEvent.click(loadMoreBtn);

    await waitFor(() => {
      expect(screen.getByText('Second page note')).toBeInTheDocument();
    });

    expect(page2Calls).toHaveLength(1);
    expect(page1Calls).toHaveLength(1);
    expect(screen.getAllByText('First page note')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('handles error recovery with Retry, empty state, and workspace switching isolation', async () => {
    let failFirst = true;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/members')) return jsonResponse(makeMembers());
      if (url.includes(`/workspaces/${WS_A}/activity?`)) {
        if (failFirst) {
          failFirst = false;
          return jsonResponse(
            { error: { code: 'INTERNAL_ERROR', message: 'Timeline unavailable' } },
            500,
          );
        }
        return jsonResponse({
          data: [
            makeTimelineItem({
              metadata: { noteSnippet: 'Alpha workspace event' },
            }),
          ],
          nextCursor: null,
          hasMore: false,
        });
      }
      if (url.includes(`/workspaces/${WS_B}/activity?`)) {
        return jsonResponse({
          data: [],
          nextCursor: null,
          hasMore: false,
        });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    const client = createTestClient();
    const { rerender } = renderWithProviders(
      <RecordActivityTimeline
        workspaceId={WS_A}
        entityType="deal"
        entityId={DEAL_1}
      />,
      client,
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Timeline unavailable');

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    await waitFor(() => {
      expect(screen.getByText('Alpha workspace event')).toBeInTheDocument();
    });

    // Switch to workspace B -> no stale Alpha workspace event, shows empty state
    rerender(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <RecordActivityTimeline
            workspaceId={WS_B}
            entityType="deal"
            entityId={DEAL_1}
          />
        </ToastProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('No activity recorded yet.')).toBeInTheDocument();
    });
    expect(screen.queryByText('Alpha workspace event')).not.toBeInTheDocument();
  });

  it('integrates RecordActivityTimeline with Notes and Tasks on PersonDetailPage and CompanyDetailPage', async () => {
    const person: PersonResponse = {
      id: PERSON_1,
      workspaceId: WS_A,
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@acme.com',
      phone: null,
      jobTitle: 'VP Sales',
      city: null,
      companyId: null,
      company: null,
      customFields: {},
      createdBy: USER_ALICE,
      createdAt: T1,
      updatedAt: T2,
    };

    const company: CompanyResponse = {
      id: COMPANY_1,
      workspaceId: WS_A,
      name: 'Acme Corp',
      domain: 'acme.com',
      industry: 'SaaS',
      employees: 75,
      city: null,
      country: null,
      customFields: {},
      createdBy: USER_ALICE,
      createdAt: T1,
      updatedAt: T2,
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes(`/people/${PERSON_1}`)) return jsonResponse(person);
      if (url.includes(`/companies/${COMPANY_1}`)) return jsonResponse(company);
      if (url.includes('/field-definitions')) return jsonResponse([]);
      if (url.includes('/members')) return jsonResponse(makeMembers());
      if (url.includes('/notes?')) {
        return jsonResponse({ data: [], total: 0, limit: 20, offset: 0 });
      }
      if (url.includes('/tasks?')) {
        return jsonResponse({ data: [], total: 0, limit: 20, offset: 0 });
      }
      if (url.includes('/people?')) {
        return jsonResponse({ data: [], total: 0, limit: 20, offset: 0 });
      }
      if (url.includes('/activity?')) {
        return jsonResponse({
          data: [
            makeTimelineItem({
              personId: url.includes('entity_type=person') ? PERSON_1 : null,
              companyId: url.includes('entity_type=company') ? COMPANY_1 : null,
              dealId: null,
              metadata: {
                noteSnippet: url.includes('entity_type=person')
                  ? 'Person timeline note'
                  : 'Company timeline note',
              },
            }),
          ],
          nextCursor: null,
          hasMore: false,
        });
      }
      return jsonResponse([], 200);
    });

    const { unmount } = render(
      <QueryClientProvider client={createTestClient()}>
        <ToastProvider>
          <MemoryRouter initialEntries={[`/w/alpha/people/${PERSON_1}`]}>
            <Routes>
              <Route
                path="/w/:slug/people/:id"
                element={<PersonDetailPage />}
              />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Person timeline note')).toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: 'Tasks' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Notes' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Stage' })).not.toBeInTheDocument();
    unmount();

    render(
      <QueryClientProvider client={createTestClient()}>
        <ToastProvider>
          <MemoryRouter initialEntries={[`/w/alpha/companies/${COMPANY_1}`]}>
            <Routes>
              <Route
                path="/w/:slug/companies/:id"
                element={<CompanyDetailPage />}
              />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Company timeline note')).toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: 'Tasks' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Notes' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Stage' })).not.toBeInTheDocument();
  });
});

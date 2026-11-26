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
import { MemberResponse, NoteResponse, TaskResponse } from '@crm/shared';
import { ToastProvider } from '../../components/ui/toast';
import * as AuthContext from '../auth/auth-context';
import * as WorkspaceContext from '../workspaces/workspace-context';
import { RecordNotesPanel } from './RecordNotesPanel';
import { RecordTasksPanel } from './RecordTasksPanel';
import { useTaskMutations, useTasks } from './use-tasks';

const WS_A = '11111111-1111-4111-8111-111111111111';
const WS_B = '22222222-2222-4222-8222-222222222222';
const DEAL_1 = '99999999-9999-4999-8999-000000000001';
const USER_ALICE = '33333333-3333-4333-8333-333333333331';
const USER_BOB = '33333333-3333-4333-8333-333333333332';
const USER_CAROL = '33333333-3333-4333-8333-333333333333';
const NOTE_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const NOTE_2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const TASK_1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const TASK_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';

const T1 = '2026-11-25T10:00:00.000Z';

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

function makeNote(overrides: Partial<NoteResponse> = {}): NoteResponse {
  return {
    id: NOTE_1,
    workspaceId: WS_A,
    dealId: DEAL_1,
    personId: null,
    companyId: null,
    body: 'Initial note body',
    createdBy: USER_ALICE,
    creatorDisplayName: 'Alice Owner',
    createdAt: T1,
    updatedAt: T1,
    ...overrides,
  };
}

function makeTask(overrides: Partial<TaskResponse> = {}): TaskResponse {
  return {
    id: TASK_1,
    workspaceId: WS_A,
    title: 'Send proposal',
    description: 'Include enterprise SLA',
    status: 'open',
    priority: 'high',
    dueDate: '2020-01-01',
    dueAt: null,
    completedAt: null,
    completedBy: null,
    completedByDisplayName: null,
    assigneeId: USER_BOB,
    dealId: DEAL_1,
    personId: null,
    companyId: null,
    version: 1,
    createdBy: USER_ALICE,
    creatorDisplayName: 'Alice Owner',
    createdAt: T1,
    updatedAt: T1,
    ...overrides,
  };
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function mockUserContext(
  userId: string,
  name: string,
  role: 'owner' | 'admin' | 'member',
  workspaceId = WS_A,
) {
  vi.spyOn(AuthContext, 'useOptionalAuth').mockReturnValue({
    user: { id: userId, email: `${name.toLowerCase()}@acme.com`, name },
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
    workspace: { id: workspaceId, name: 'Workspace', slug: 'ws', role },
    role,
    isOwner: role === 'owner',
    isAdmin: role === 'admin',
    isMember: role === 'member',
  });
}

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return {
    qc,
    ...render(
      <QueryClientProvider client={qc}>
        <ToastProvider>{ui}</ToastProvider>
      </QueryClientProvider>,
    ),
  };
}

describe('Phase 2G.3 — Notes & Tasks UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockUserContext(USER_BOB, 'Bob Rep', 'member', WS_A);
  });

  it('creates, inline-edits, and deletes a note via ConfirmDialog with scoped invalidation', async () => {
    let notes: NoteResponse[] = [];
    const calls: Array<{ method: string; url: string; body?: unknown }> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, body });

      if (url.includes('/members')) return jsonResponse(makeMembers());
      if (url.includes('/notes') && method === 'GET') {
        return jsonResponse({ data: notes, total: notes.length, limit: 20, offset: 0 });
      }
      if (url.endsWith('/notes') && method === 'POST') {
        const created = makeNote({
          id: NOTE_1,
          createdBy: USER_BOB,
          creatorDisplayName: 'Bob Rep',
          body: body.body,
        });
        notes = [created];
        return jsonResponse(created, 201);
      }
      if (url.endsWith(`/notes/${NOTE_1}`) && method === 'PATCH') {
        notes = [{ ...notes[0]!, body: body.body, updatedAt: '2026-11-25T11:00:00.000Z' }];
        return jsonResponse(notes[0]);
      }
      if (url.endsWith(`/notes/${NOTE_1}`) && method === 'DELETE') {
        notes = [];
        return jsonResponse({ success: true });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    const { qc } = renderWithProviders(
      <RecordNotesPanel workspaceId={WS_A} entityType="deal" entityId={DEAL_1} />,
    );
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    fireEvent.change(screen.getByLabelText('Add a note'), {
      target: { value: 'Buyer asked for SOC2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Edit note' })).toBeInTheDocument();
    });
    expect(screen.getByText('Buyer asked for SOC2')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      deal_id: DEAL_1,
      body: 'Buyer asked for SOC2',
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['workspace', WS_A, 'notes', 'deal', DEAL_1],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['workspace', WS_A, 'activity', 'deal', DEAL_1],
    });

    fireEvent.click(screen.getByRole('button', { name: 'Edit note' }));
    fireEvent.change(screen.getByLabelText('Edit note body'), {
      target: { value: 'Buyer asked for SOC2 + ISO27001' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(screen.getByText('Buyer asked for SOC2 + ISO27001')).toBeInTheDocument();
    });
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
      body: 'Buyer asked for SOC2 + ISO27001',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Delete note' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete note', hidden: false }));

    await waitFor(() => {
      expect(screen.getByText('No notes yet.')).toBeInTheDocument();
    });
    expect(calls.some((c) => c.method === 'DELETE' && c.url.endsWith(`/notes/${NOTE_1}`))).toBe(true);
  });

  it('renders plain-text notes (XSS safe), enforces member vs admin/owner permissions, and resolves former members', async () => {
    const xssPayload = '<script>alert("xss")</script>';
    const notes: NoteResponse[] = [
      makeNote({ id: NOTE_1, createdBy: USER_BOB, creatorDisplayName: 'Bob Rep', body: xssPayload }),
      makeNote({
        id: NOTE_2,
        createdBy: null,
        creatorDisplayName: 'Departed User',
        body: 'Historical note',
      }),
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/members')) return jsonResponse(makeMembers());
      return jsonResponse({ data: notes, total: 2, limit: 20, offset: 0 });
    });

    const { rerender, qc } = renderWithProviders(
      <RecordNotesPanel workspaceId={WS_A} entityType="deal" entityId={DEAL_1} />,
    );

    await waitFor(() => {
      expect(screen.getByText(xssPayload)).toBeInTheDocument();
    });
    expect(screen.getByText('Departed User (Former member)')).toBeInTheDocument();

    let articles = screen.getAllByRole('article');
    expect(within(articles[0]!).getByRole('button', { name: 'Edit note' })).toBeInTheDocument();
    expect(within(articles[1]!).queryByRole('button', { name: 'Edit note' })).toBeNull();

    mockUserContext(USER_CAROL, 'Carol Admin', 'admin', WS_A);
    rerender(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <RecordNotesPanel workspaceId={WS_A} entityType="deal" entityId={DEAL_1} />
        </ToastProvider>
      </QueryClientProvider>,
    );
    articles = screen.getAllByRole('article');
    expect(within(articles[1]!).getByRole('button', { name: 'Delete note' })).toBeInTheDocument();
  });

  it('awaits authoritative refetch on 409 STALE_VERSION before running the next queued task mutation', async () => {
    let serverTask = makeTask({ id: TASK_1, version: 1, title: 'Original' });
    let completeReject!: (res: Response) => void;
    const seenVersions: number[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      if (url.includes('/members')) return jsonResponse(makeMembers());
      if (url.includes('/tasks?') && method === 'GET') {
        return jsonResponse({ data: [serverTask], total: 1, limit: 20, offset: 0 });
      }
      if (url.endsWith('/complete') && method === 'POST') {
        const parsed = JSON.parse(String(init?.body ?? '{}'));
        seenVersions.push(parsed.expected_version);
        serverTask = { ...serverTask, version: 5, title: 'Updated externally' };
        return new Promise<Response>((resolve) => {
          completeReject = resolve;
        });
      }
      if (url.endsWith(`/tasks/${TASK_1}`) && method === 'PATCH') {
        const parsed = JSON.parse(String(init?.body ?? '{}'));
        seenVersions.push(parsed.expected_version);
        serverTask = { ...serverTask, title: parsed.title, version: 6 };
        return jsonResponse(serverTask);
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    );

    const { result } = renderHook(
      () => ({
        tasks: useTasks(WS_A, 'deal', DEAL_1),
        mutations: useTaskMutations(WS_A, 'deal', DEAL_1),
      }),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.tasks.tasks).toHaveLength(1);
    });

    let p1!: Promise<unknown>;
    let p2!: Promise<unknown>;
    act(() => {
      p1 = result.current.mutations.completeTask(serverTask).catch((e) => e);
      p2 = result.current.mutations.updateTask(serverTask, { title: 'Queued title' });
    });

    await waitFor(() => {
      expect(typeof completeReject).toBe('function');
    });

    completeReject(
      jsonResponse(
        {
          error: {
            code: 'CONFLICT',
            message: 'Task was modified concurrently',
            details: { reason: 'STALE_VERSION' },
          },
        },
        409,
      ),
    );

    await p1;
    const updated = await p2;
    expect((updated as TaskResponse).version).toBe(6);
    expect(seenVersions).toEqual([1, 5]);
  });

  it('aborts queued task mutations when 409 refetch finds task deleted and cleans up queue for fresh actions', async () => {
    const serverTask = makeTask({ id: TASK_1, version: 1, title: 'Original' });
    let completeResolve!: (res: Response) => void;
    let refetchEmpty = false;
    let patchCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      if (url.includes('/members')) return jsonResponse(makeMembers());
      if (url.includes('/tasks?') && method === 'GET') {
        return jsonResponse({
          data: refetchEmpty ? [] : [serverTask],
          total: refetchEmpty ? 0 : 1,
          limit: 20,
          offset: 0,
        });
      }
      if (url.endsWith('/complete') && method === 'POST') {
        refetchEmpty = true;
        return new Promise<Response>((resolve) => {
          completeResolve = resolve;
        });
      }
      if (url.endsWith(`/tasks/${TASK_1}`) && method === 'PATCH') {
        patchCount += 1;
        return jsonResponse({ ...serverTask, version: 2 });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    );

    const { result } = renderHook(
      () => ({
        tasks: useTasks(WS_A, 'deal', DEAL_1),
        mutations: useTaskMutations(WS_A, 'deal', DEAL_1),
      }),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.tasks.tasks).toHaveLength(1);
    });

    let p1!: Promise<unknown>;
    let p2!: Promise<unknown>;
    act(() => {
      p1 = result.current.mutations.completeTask(serverTask).catch((e) => e);
      p2 = result.current.mutations.updateTask(serverTask, { title: 'Should abort' }).catch((e) => e);
    });

    await waitFor(() => {
      expect(typeof completeResolve).toBe('function');
    });

    completeResolve(
      jsonResponse(
        {
          error: {
            code: 'CONFLICT',
            message: 'Stale',
            details: { reason: 'STALE_VERSION' },
          },
        },
        409,
      ),
    );

    await p1;
    const err2 = await p2;
    expect(err2).toBeInstanceOf(Error);
    expect((err2 as Error).message).toBe(
      'Task no longer exists or could not be refreshed.',
    );
    expect(patchCount).toBe(0);

    // After queue settles and cleans up, a fresh user action can run in a new queue
    await waitFor(async () => {
      const fresh = await result.current.mutations.updateTask(serverTask, {
        title: 'Fresh action',
      });
      expect(fresh.version).toBe(2);
    });
    expect(patchCount).toBe(1);
  });

  it('preserves exact due_at UTC timestamp when editing an unchanged deadline across timezones', async () => {
    const crossDateDueAt = '2026-12-16T02:30:00.000Z';
    const existingTask = makeTask({
      id: TASK_1,
      title: 'Existing deadline task',
      dueDate: '2026-12-15',
      dueAt: crossDateDueAt,
      version: 3,
    });
    const patchBodies: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      if (url.includes('/members')) return jsonResponse(makeMembers());
      if (url.includes('/tasks?') && method === 'GET') {
        return jsonResponse({ data: [existingTask], total: 1, limit: 20, offset: 0 });
      }
      if (url.endsWith(`/tasks/${TASK_1}`) && method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        patchBodies.push(body);
        return jsonResponse({ ...existingTask, title: String(body.title), version: 4 });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderWithProviders(
      <RecordTasksPanel workspaceId={WS_A} entityType="deal" entityId={DEAL_1} />,
    );

    await waitFor(() => {
      expect(screen.getByText('Existing deadline task')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Edit task Existing deadline task' }));
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Renamed task' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(patchBodies).toHaveLength(1);
    });
    expect(patchBodies[0]?.due_date).toBe('2026-12-15');
    expect(patchBodies[0]?.due_at).toBe(crossDateDueAt);
    expect(patchBodies[0]?.expected_version).toBe(3);

    // Changing only due_date preserves existing local time and recomputes UTC due_at
    fireEvent.click(screen.getByRole('button', { name: 'Edit task Renamed task' }));
    fireEvent.change(screen.getByLabelText('Due date'), {
      target: { value: '2026-12-20' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(patchBodies).toHaveLength(2);
    });
    const origLocal = new Date(crossDateDueAt);
    const expectedAfterDateChange = new Date(
      2026,
      11,
      20,
      origLocal.getHours(),
      origLocal.getMinutes(),
      0,
      0,
    ).toISOString();
    expect(patchBodies[1]?.due_date).toBe('2026-12-20');
    expect(patchBodies[1]?.due_at).toBe(expectedAfterDateChange);
  });

  it('validates TaskDialog, enforces task delete permissions, and sends expected_version in DELETE body', async () => {
    let tasks: TaskResponse[] = [
      makeTask({ id: TASK_1, title: 'Own task', createdBy: USER_BOB, assigneeId: USER_ALICE, version: 4 }),
      makeTask({ id: TASK_2, title: 'Others task', createdBy: USER_ALICE, assigneeId: USER_CAROL, version: 1 }),
    ];
    let deleteBody: unknown;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      if (url.includes('/members')) return jsonResponse(makeMembers());
      if (url.includes('/tasks?') && method === 'GET') {
        return jsonResponse({ data: tasks, total: tasks.length, limit: 20, offset: 0 });
      }
      if (url.endsWith(`/tasks/${TASK_1}`) && method === 'DELETE') {
        deleteBody = JSON.parse(String(init?.body ?? '{}'));
        tasks = tasks.filter((t) => t.id !== TASK_1);
        return jsonResponse({ success: true });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    const { rerender, qc } = renderWithProviders(
      <RecordTasksPanel workspaceId={WS_A} entityType="deal" entityId={DEAL_1} />,
    );

    await waitFor(() => {
      expect(screen.getByText('Own task')).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: 'Delete task Own task' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete task Others task' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Add task' }));
    expect(screen.getByLabelText('Due time (optional)')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }));
    expect(screen.getByText('Task title is required')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: 'Delete task Own task' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete task' }));
    await waitFor(() => {
      expect(deleteBody).toEqual({ expected_version: 4 });
    });

    mockUserContext(USER_ALICE, 'Alice Owner', 'owner', WS_A);
    rerender(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <RecordTasksPanel workspaceId={WS_A} entityType="deal" entityId={DEAL_1} />
        </ToastProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByRole('button', { name: 'Delete task Others task' })).toBeInTheDocument();
  });

  it('isolates workspace caches and resets drafts when switching workspaces', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/members')) return jsonResponse(makeMembers());
      if (url.includes(WS_A)) {
        return jsonResponse({
          data: [makeNote({ workspaceId: WS_A, body: 'Secret Note WS A' })],
          total: 1,
          limit: 20,
          offset: 0,
        });
      }
      return jsonResponse({ data: [], total: 0, limit: 20, offset: 0 });
    });

    const { rerender, qc } = renderWithProviders(
      <RecordNotesPanel workspaceId={WS_A} entityType="deal" entityId={DEAL_1} />,
    );

    await waitFor(() => {
      expect(screen.getByText('Secret Note WS A')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Add a note'), {
      target: { value: 'Draft in WS A' },
    });

    mockUserContext(USER_BOB, 'Bob Rep', 'member', WS_B);
    rerender(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <RecordNotesPanel workspaceId={WS_B} entityType="deal" entityId={DEAL_1} />
        </ToastProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('No notes yet.')).toBeInTheDocument();
    });
    expect(screen.queryByText('Secret Note WS A')).toBeNull();
    expect((screen.getByLabelText('Add a note') as HTMLTextAreaElement).value).toBe('');
  });
});

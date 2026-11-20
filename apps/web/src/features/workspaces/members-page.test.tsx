import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MembersPage } from './MembersPage';
import { api, ApiClientError } from '../../lib/api-client';
import type { MemberResponse } from '@crm/shared';

const mockShowToast = vi.fn();

vi.mock('../../components/ui/toast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

vi.mock('./workspace-context', () => ({
  useActiveWorkspace: () => ({
    workspace: { id: 'ws-1', name: 'Acme Corp', slug: 'acme', role: 'owner' },
    role: 'owner',
    isOwner: true,
    isAdmin: true,
    isMember: false,
  }),
}));

vi.mock('../auth/auth-context', () => ({
  useAuth: () => ({
    user: { id: 'user-1', name: 'Alice Owner', email: 'alice@example.com' },
    refetch: vi.fn().mockResolvedValue({}),
  }),
}));

const mockMembers: MemberResponse[] = [
  {
    userId: 'user-1',
    workspaceId: 'ws-1',
    role: 'owner',
    createdAt: new Date().toISOString(),
    user: {
      id: 'user-1',
      name: 'Alice Owner',
      email: 'alice@example.com',
    },
  },
  {
    userId: 'user-2',
    workspaceId: 'ws-1',
    role: 'member',
    createdAt: new Date().toISOString(),
    user: {
      id: 'user-2',
      name: 'Bob Member',
      email: 'bob@example.com',
    },
  },
];

function renderMembersPage() {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <MembersPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('MembersPage Component', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockShowToast.mockClear();

    // Default mock for api.get (members and invitations)
    vi.spyOn(api, 'get').mockImplementation(async <T,>(path: string): Promise<T> => {
      if (path.includes('/members')) {
        return mockMembers as unknown as T;
      }
      if (path.includes('/invitations')) {
        return [] as unknown as T;
      }
      return [] as unknown as T;
    });
  });

  it('renders workspace members list correctly', async () => {
    renderMembersPage();

    expect(await screen.findByText('Alice Owner')).toBeTruthy();
    expect(screen.getByText('alice@example.com')).toBeTruthy();
    expect(screen.getByText('Bob Member')).toBeTruthy();
    expect(screen.getByText('bob@example.com')).toBeTruthy();
  });

  it('successfully updates a member role to admin without calling /role suffix', async () => {
    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({
      userId: 'user-2',
      workspaceId: 'ws-1',
      role: 'admin',
      createdAt: new Date().toISOString(),
      user: {
        id: 'user-2',
        name: 'Bob Member',
        email: 'bob@example.com',
      },
    } as unknown as MemberResponse);

    renderMembersPage();

    // Bob has role 'member'. Alice (owner) can change Bob's role.
    const bobRow = (await screen.findByText('Bob Member')).closest('tr')!;
    const roleButton = bobRow.querySelector('button')!;
    expect(roleButton).toBeTruthy();

    fireEvent.pointerDown(roleButton, { button: 0, ctrlKey: false });
    fireEvent.click(roleButton);
    fireEvent.keyDown(roleButton, { key: 'ArrowDown' });

    // Dropdown items are rendered
    const adminOption = await screen.findByText(/Admin \(manage members and settings\)/i);
    expect(adminOption).toBeTruthy();

    fireEvent.click(adminOption);

    // Must call PATCH /workspaces/ws-1/members/user-2 (NO "/role" SUFFIX)
    await waitFor(() => {
      expect(patchSpy).toHaveBeenCalledTimes(1);
      expect(patchSpy).toHaveBeenCalledWith('/workspaces/ws-1/members/user-2', {
        role: 'admin',
      });
    });

    // Toast is shown
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Member role updated', 'success');
    });
  });

  it('displays friendly message when demoting sole owner fails with 400', async () => {
    vi.spyOn(api, 'patch').mockRejectedValue(
      new ApiClientError(
        400,
        'BAD_REQUEST',
        'Cannot demote or remove the last remaining owner of a workspace.',
      ),
    );

    renderMembersPage();

    const bobRow = (await screen.findByText('Bob Member')).closest('tr')!;
    const roleButton = bobRow.querySelector('button')!;
    fireEvent.pointerDown(roleButton, { button: 0, ctrlKey: false });
    fireEvent.click(roleButton);
    fireEvent.keyDown(roleButton, { key: 'ArrowDown' });

    const adminOption = await screen.findByText(/Admin \(manage members and settings\)/i);
    fireEvent.click(adminOption);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(
        'The last remaining owner cannot be demoted. Transfer ownership first.',
        'error',
      );
    });
  });

  it('displays friendly error message on 404 or unknown error without leaking raw routing strings', async () => {
    vi.spyOn(api, 'patch').mockRejectedValue(
      new ApiClientError(404, 'NOT_FOUND', 'The requested resource was not found.'),
    );

    renderMembersPage();

    const bobRow = (await screen.findByText('Bob Member')).closest('tr')!;
    const roleButton = bobRow.querySelector('button')!;
    fireEvent.pointerDown(roleButton, { button: 0, ctrlKey: false });
    fireEvent.click(roleButton);
    fireEvent.keyDown(roleButton, { key: 'ArrowDown' });

    const memberOption = await screen.findByText(/Member \(view and edit data\)/i);
    fireEvent.click(memberOption);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(
        "Couldn't update the role. The member or workspace was not found.",
        'error',
      );
    });
  });

  it('disables role dropdown trigger while mutation is in flight to prevent double click', async () => {
    let resolvePatch!: (value: unknown) => void;
    const patchPromise = new Promise((resolve) => {
      resolvePatch = resolve;
    });
    vi.spyOn(api, 'patch').mockReturnValue(patchPromise as Promise<never>);

    renderMembersPage();

    const bobRow = (await screen.findByText('Bob Member')).closest('tr')!;
    const roleButton = bobRow.querySelector('button')!;
    fireEvent.pointerDown(roleButton, { button: 0, ctrlKey: false });
    fireEvent.click(roleButton);
    fireEvent.keyDown(roleButton, { key: 'ArrowDown' });

    const adminOption = await screen.findByText(/Admin \(manage members and settings\)/i);
    fireEvent.click(adminOption);

    // During mutation, role button should be disabled
    await waitFor(() => {
      expect(roleButton.hasAttribute('disabled')).toBe(true);
    });

    // Resolve mutation
    resolvePatch({
      userId: 'user-2',
      workspaceId: 'ws-1',
      role: 'admin',
      createdAt: new Date().toISOString(),
      user: {
        id: 'user-2',
        name: 'Bob Member',
        email: 'bob@example.com',
      },
    });

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Member role updated', 'success');
    });
  });
});

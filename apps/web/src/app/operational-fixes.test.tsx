/**
 * Regression tests for two critical operational fixes:
 *
 * 1. Zero-workspace infinite redirect loop — authenticated user with no
 *    workspaces must land on NoWorkspacePage, not bounce between / and /register.
 *
 * 2. CommandMenu ESC key — the Escape key must close the command menu.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '../components/ui/toast';
import { AuthProvider } from '../features/auth/auth-context';
import { NoWorkspacePage } from '../features/auth/NoWorkspacePage';
import { CommandMenu } from '../features/command-menu/CommandMenu';

// ─── Shared mocks (must appear before any import that uses them) ──────────────

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => mockNavigate };
});

// CommandMenu depends on useActiveWorkspace
vi.mock('../features/workspaces/workspace-context', () => ({
  useActiveWorkspace: () => ({
    workspace: { id: 'ws-1', name: 'Acme', slug: 'acme', role: 'owner' },
    role: 'owner',
    isOwner: true,
    isAdmin: true,
    isMember: false,
  }),
}));

// CommandMenu depends on useTheme
vi.mock('../lib/theme', () => ({
  useTheme: () => ({ theme: 'system', setTheme: vi.fn() }),
}));

// CommandMenu opens CreateWorkspaceDialog
vi.mock('../features/workspaces/CreateWorkspaceDialog', () => ({
  CreateWorkspaceDialog: ({ open }: { open: boolean }) =>
    open ? <div data-testid="create-ws-dialog" /> : null,
}));

// cmdk requires ResizeObserver in jsdom environment
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// NoWorkspacePage opens CreateWorkspaceDialog too — same mock works for both.

// ─── 1. Zero-workspace state ──────────────────────────────────────────────────

describe('NoWorkspacePage — authenticated user with no workspaces', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockNavigate.mockClear();
  });

  function renderNoWorkspacePage() {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        user: { id: 'user-1', name: 'Alice', email: 'alice@example.com' },
        workspaces: [],
      }),
    } as Response);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    return render(
      <QueryClientProvider client={qc}>
        <AuthProvider>
          <MemoryRouter initialEntries={['/no-workspace']}>
            <Routes>
              <Route path="/no-workspace" element={<NoWorkspacePage />} />
              <Route path="/register" element={<div>Register Page</div>} />
              <Route path="/" element={<div>Root Page</div>} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>,
    );
  }

  it('renders the zero-workspace onboarding page without infinite redirect', async () => {
    renderNoWorkspacePage();

    expect(await screen.findByText('No Workspace Yet')).toBeTruthy();
    // The old loop bounced to /register — that must NOT be rendered
    expect(screen.queryByText('Register Page')).toBeNull();
  });

  it('shows "Create a workspace" and "Sign out" buttons', async () => {
    renderNoWorkspacePage();

    expect(await screen.findByRole('button', { name: /create a workspace/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /sign out/i })).toBeTruthy();
  });

  it('opens CreateWorkspaceDialog when "Create a workspace" is clicked', async () => {
    renderNoWorkspacePage();

    const btn = await screen.findByRole('button', { name: /create a workspace/i });
    fireEvent.click(btn);

    expect(screen.getByTestId('create-ws-dialog')).toBeTruthy();
  });

  it('signs the user out and navigates to /login', async () => {
    renderNoWorkspacePage();

    const signOutBtn = await screen.findByRole('button', { name: /sign out/i });
    fireEvent.click(signOutBtn);

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/login', { replace: true });
    });
  });
});

// ─── 2. CommandMenu ESC key ───────────────────────────────────────────────────

// Mock useAuth for CommandMenu tests (CommandMenu calls useAuth to get logout)
vi.mock('../features/auth/auth-context', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/auth/auth-context')>();
  return {
    ...actual,
    useAuth: () => ({
      user: { id: 'user-1', name: 'Alice', email: 'alice@example.com' },
      workspaces: [{ id: 'ws-1', name: 'Acme', slug: 'acme', role: 'owner' }],
      isAuthenticated: true,
      isLoading: false,
      logout: vi.fn(),
      login: vi.fn(),
      register: vi.fn(),
      refetch: vi.fn(),
      error: null,
    }),
  };
});

describe('CommandMenu — ESC key handling', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
  });

  function renderMenu(open: boolean, onOpenChange: (o: boolean) => void) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <MemoryRouter>
            <CommandMenu open={open} onOpenChange={onOpenChange} />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    );
  }

  it('calls onOpenChange(false) when Escape is pressed while menu is open', () => {
    const onOpenChange = vi.fn();
    renderMenu(true, onOpenChange);

    expect(screen.getByPlaceholderText('Type a command or search records...')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('does NOT call onOpenChange(false) for Escape when menu is closed', () => {
    const onOpenChange = vi.fn();
    renderMenu(false, onOpenChange);

    fireEvent.keyDown(document, { key: 'Escape' });

    // The menu returns null when closed so the listener is registered but
    // the Escape branch requires open===true — it must not fire
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('opens the menu on Cmd+K when it is closed', () => {
    const onOpenChange = vi.fn();
    renderMenu(false, onOpenChange);

    fireEvent.keyDown(document, { key: 'k', metaKey: true });

    expect(onOpenChange).toHaveBeenCalledWith(true);
  });

  it('closes the menu on Ctrl+K when it is open', () => {
    const onOpenChange = vi.fn();
    renderMenu(true, onOpenChange);

    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

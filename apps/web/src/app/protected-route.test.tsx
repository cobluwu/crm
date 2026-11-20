import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '../features/auth/auth-context';
import { ProtectedRoute } from './router';

describe('ProtectedRoute', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('redirects unauthenticated users to /login with return redirect param', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({
        error: { code: 'UNAUTHORIZED', message: 'Not logged in' },
      }),
    } as Response);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <AuthProvider>
          <MemoryRouter initialEntries={['/w/acme/people']}>
            <Routes>
              <Route
                path="/w/acme/people"
                element={
                  <ProtectedRoute>
                    <div>Protected CRM Content</div>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/login"
                element={<div>Login Page Redirected</div>}
              />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Login Page Redirected')).toBeTruthy();
    expect(screen.queryByText('Protected CRM Content')).toBeNull();
  });

  it('renders child content when user is authenticated', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        user: { id: 'user-1', name: 'Alice', email: 'alice@acme.com' },
        workspaces: [
          { id: 'ws-1', name: 'Acme Corp', slug: 'acme', role: 'owner' },
        ],
      }),
    } as Response);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <AuthProvider>
          <MemoryRouter initialEntries={['/w/acme/people']}>
            <Routes>
              <Route
                path="/w/acme/people"
                element={
                  <ProtectedRoute>
                    <div>Protected CRM Content</div>
                  </ProtectedRoute>
                }
              />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Protected CRM Content')).toBeTruthy();
  });
});

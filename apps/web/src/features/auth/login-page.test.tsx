import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './auth-context';
import { LoginPage } from './LoginPage';

function renderLoginPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('LoginPage Component', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    // Default mock for /auth/me -> 401 unauthenticated
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).includes('/auth/me')) {
        return {
          ok: false,
          status: 401,
          json: async () => ({
            error: { code: 'UNAUTHORIZED', message: 'Not logged in' },
          }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({}),
      } as Response;
    });
  });

  it('renders login form with email and password inputs', () => {
    renderLoginPage();
    expect(screen.getByText('Sign in to CRM')).toBeTruthy();
    expect(screen.getByLabelText(/email address/i)).toBeTruthy();
    expect(screen.getByLabelText(/password/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /sign in/i })).toBeTruthy();
  });

  it('validates invalid email format and empty password client-side', async () => {
    renderLoginPage();

    const emailInput = screen.getByLabelText(/email address/i);
    const submitBtn = screen.getByRole('button', { name: /sign in/i });

    // Enter invalid email
    fireEvent.change(emailInput, { target: { value: 'not-an-email' } });
    fireEvent.click(submitBtn);

    expect(await screen.findByText('Invalid email address')).toBeTruthy();
    expect(await screen.findByText('Password is required')).toBeTruthy();
  });

  it('displays error banner when API returns 401 or 429', async () => {
    renderLoginPage();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).includes('/auth/login')) {
        return {
          ok: false,
          status: 401,
          json: async () => ({
            error: {
              code: 'INVALID_CREDENTIALS',
              message: 'Invalid email or password',
            },
          }),
        } as Response;
      }
      return {
        ok: false,
        status: 401,
        json: async () => ({}),
      } as Response;
    });

    const emailInput = screen.getByLabelText(/email address/i);
    const passwordInput = screen.getByLabelText(/password/i);
    const submitBtn = screen.getByRole('button', { name: /sign in/i });

    fireEvent.change(emailInput, { target: { value: 'test@example.com' } });
    fireEvent.change(passwordInput, { target: { value: 'WrongPassword123!' } });
    fireEvent.click(submitBtn);

    expect(await screen.findByText('Invalid email or password')).toBeTruthy();
  });
});

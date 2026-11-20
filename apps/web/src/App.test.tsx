import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import App from './App';

describe('App Root', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders loading or redirects to login for unauthenticated visitor', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      }),
    } as Response);

    render(<App />);
    expect(await screen.findByText('Sign in to CRM')).toBeTruthy();
  });
});

import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { HealthPage } from './HealthPage';

function createWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

describe('HealthPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows loading state initially', () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
    render(<HealthPage />, { wrapper: createWrapper() });
    expect(document.querySelector('.animate-pulse')).toBeTruthy();
  });

  it('shows healthy status when API returns ok', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'ok',
        database: 'connected',
        redis: 'connected',
        timestamp: new Date().toISOString(),
      }),
    } as Response);

    render(<HealthPage />, { wrapper: createWrapper() });
    expect(await screen.findByText('Overall')).toBeTruthy();
    expect(await screen.findAllByText('Healthy')).toHaveLength(3);
  });

  it('shows degraded status when a service is down', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({
        status: 'degraded',
        database: 'connected',
        redis: 'disconnected',
        timestamp: new Date().toISOString(),
      }),
    } as Response);

    render(<HealthPage />, { wrapper: createWrapper() });
    expect(await screen.findByText('Overall')).toBeTruthy();
    expect(await screen.findAllByText('Degraded')).toHaveLength(2);
  });

  it('shows unreachable state when fetch fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network error'));

    render(<HealthPage />, { wrapper: createWrapper() });
    expect(await screen.findByText('API Gateway')).toBeTruthy();
    expect(await screen.findByText('Unreachable')).toBeTruthy();
  });
});

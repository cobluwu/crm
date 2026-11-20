import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { healthResponseSchema } from '@crm/shared';

type BadgeStatus = 'healthy' | 'degraded' | 'unreachable';

function StatusBadge({ label, status }: { label: string; status: BadgeStatus }) {
  const colors: Record<BadgeStatus, string> = {
    healthy: 'var(--color-success)',
    degraded: '#eab308',
    unreachable: 'var(--color-danger)',
  };

  return (
    <div className="flex items-center justify-between gap-6 py-1">
      <span className="text-sm text-content-muted font-medium">{label}</span>
      <span
        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-semibold"
        style={{ color: colors[status], backgroundColor: 'var(--color-bg)' }}
      >
        <span
          className="inline-block w-2 h-2 rounded-full"
          style={{ backgroundColor: colors[status] }}
        />
        {status.charAt(0).toUpperCase() + status.slice(1)}
      </span>
    </div>
  );
}

export function HealthPage() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['health'],
    queryFn: async () => {
      const res = await fetch('/api/v1/health');
      if (!res.ok && res.status !== 503) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json: unknown = await res.json();
      return healthResponseSchema.parse(json);
    },
    refetchInterval: 15_000,
  });

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface">
        <div className="p-8 rounded-lg bg-surface-subtle border border-stroke min-w-[320px]">
          <h1 className="text-base font-semibold mb-4 text-content">System Health</h1>
          <div className="animate-pulse space-y-3">
            <div className="h-6 w-full rounded bg-surface border border-stroke" />
            <div className="h-6 w-full rounded bg-surface border border-stroke" />
            <div className="h-6 w-full rounded bg-surface border border-stroke" />
          </div>
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface">
        <div className="p-8 rounded-lg bg-surface-subtle border border-stroke text-center min-w-[320px]">
          <h1 className="text-base font-semibold mb-4 text-content">System Health</h1>
          <StatusBadge label="API Gateway" status="unreachable" />
          <p className="mt-4 text-xs text-content-faint">
            Could not connect to API server at /api/v1/health
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-surface">
      <div className="p-8 rounded-lg bg-surface-subtle border border-stroke min-w-[320px] shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-base font-semibold text-content">System Health</h1>
          <span className="text-[11px] text-content-faint px-2 py-0.5 rounded border border-stroke bg-surface">
            Step 1A
          </span>
        </div>
        <div className="space-y-1 divide-y divide-stroke">
          <StatusBadge
            label="Overall"
            status={data?.status === 'ok' ? 'healthy' : 'degraded'}
          />
          <StatusBadge
            label="Postgres DB"
            status={data?.database === 'connected' ? 'healthy' : 'degraded'}
          />
          <StatusBadge
            label="Redis Cache"
            status={data?.redis === 'connected' ? 'healthy' : 'degraded'}
          />
        </div>
        {data?.timestamp && (
          <div className="mt-5 pt-3 border-t border-stroke text-[11px] text-content-faint flex justify-between">
            <span>Last checked:</span>
            <span>{new Date(data.timestamp).toLocaleTimeString()}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export default HealthPage;

import { useQuery } from '@tanstack/react-query';
import {
  DashboardSummaryResponse,
  dashboardSummaryResponseSchema,
} from '@crm/shared';
import { api, apiEndpoints } from '../../lib/api-client';

export function dashboardSummaryQueryKey(
  workspaceId: string,
  pipelineId: string | null,
  closeFrom: string,
  closeTo: string,
) {
  return [
    'workspaces',
    workspaceId,
    'dashboard',
    'summary',
    { pipelineId: pipelineId ?? 'all', closeFrom, closeTo },
  ] as const;
}

export function useDashboardSummary(params: {
  workspaceId: string;
  pipelineId: string | null;
  closeFrom: string;
  closeTo: string;
  enabled?: boolean;
}) {
  const {
    workspaceId,
    pipelineId,
    closeFrom,
    closeTo,
    enabled = true,
  } = params;

  return useQuery<DashboardSummaryResponse>({
    queryKey: dashboardSummaryQueryKey(
      workspaceId,
      pipelineId,
      closeFrom,
      closeTo,
    ),
    queryFn: () =>
      api.get(
        apiEndpoints.dashboard.summary(workspaceId, {
          pipelineId,
          closeFrom,
          closeTo,
        }),
        { schema: dashboardSummaryResponseSchema },
      ),
    enabled: Boolean(workspaceId) && enabled,
    staleTime: 30_000,
  });
}

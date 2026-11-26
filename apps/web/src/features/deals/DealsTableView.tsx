import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { ColumnDef } from '@tanstack/react-table';
import { Briefcase } from 'lucide-react';
import { z } from 'zod';
import {
  DealResponse,
  dealResponseSchema,
  DealSortField,
  PaginatedResponse,
} from '@crm/shared';
import { api, apiEndpoints, ApiClientError } from '../../lib/api-client';
import { useToast } from '../../components/ui/toast';
import { EmptyState } from '../../components/ui/empty-state';
import { Skeleton } from '../../components/ui/skeleton';
import { RecordTable } from '../records/RecordTable';
import { ActiveFilter } from '../records/filter-helpers';
import { ColumnItem } from '../records/ColumnVisibilityDropdown';
import { getStageColorMeta } from '../pipelines/stage-colors';
import { formatDealCurrency, formatExpectedCloseDate } from './deal-formatters';
import { dealsWorkspaceQueryPrefix } from './use-deals';

const paginatedDealsResponseSchema = z.object({
  data: z.array(dealResponseSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});

export const DEAL_TABLE_COLUMNS: ColumnItem[] = [
  { id: 'name', label: 'Deal Name' },
  { id: 'stage', label: 'Stage' },
  { id: 'pipeline', label: 'Pipeline' },
  { id: 'amount', label: 'Amount' },
  { id: 'expectedCloseDate', label: 'Expected Close' },
  { id: 'closedAt', label: 'Closed At' },
  { id: 'owner', label: 'Owner' },
  { id: 'company', label: 'Company' },
  { id: 'contacts', label: 'Contacts' },
  { id: 'lossReason', label: 'Loss Reason' },
  { id: 'createdAt', label: 'Created At' },
  { id: 'updatedAt', label: 'Updated At' },
];

const DEAL_COL_TO_SORT: Record<string, DealSortField> = {
  name: 'name',
  amount: 'amount',
  expectedCloseDate: 'expected_close_date',
  closedAt: 'closed_at',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
};

const DEAL_SORT_TO_COL: Partial<Record<DealSortField, string>> = {
  name: 'name',
  amount: 'amount',
  expected_close_date: 'expectedCloseDate',
  closed_at: 'closedAt',
  created_at: 'createdAt',
  updated_at: 'updatedAt',
};

function formatDateCell(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

interface DealsTableViewProps {
  workspaceId: string;
  workspaceSlug: string;
  pipelineId: string | null;
  search: string;
  filters: ActiveFilter[];
  sortBy: DealSortField;
  sortOrder: 'asc' | 'desc';
  columnVisibility: Record<string, boolean>;
  onSortChange: (sortBy: DealSortField, sortOrder: 'asc' | 'desc') => void;
  onCreateDeal: () => void;
}

export function DealsTableView({
  workspaceId,
  workspaceSlug,
  pipelineId,
  search,
  filters,
  sortBy,
  sortOrder,
  columnVisibility,
  onSortChange,
  onCreateDeal,
}: DealsTableViewProps) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const serializedFilters = useMemo(
    () =>
      filters.map((f) => ({
        field: f.field,
        op: f.op,
        ...(f.op !== 'is_empty' && f.op !== 'is_not_empty' ? { value: f.value } : {}),
      })),
    [filters],
  );

  const listQueryKey = useMemo(
    () =>
      [
        'workspace',
        workspaceId,
        'deals',
        'table',
        {
          pipelineId,
          search,
          sortBy,
          sortOrder,
          filters: serializedFilters,
        },
      ] as const,
    [workspaceId, pipelineId, search, sortBy, sortOrder, serializedFilters],
  );

  const {
    data,
    isLoading,
    isError,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery<PaginatedResponse<DealResponse>>({
    queryKey: listQueryKey,
    initialPageParam: 0,
    enabled: Boolean(workspaceId),
    queryFn: async ({ pageParam = 0 }) => {
      const params = new URLSearchParams();
      params.set('limit', '50');
      params.set('offset', String(pageParam));
      params.set('sort_by', sortBy);
      params.set('sort_order', sortOrder);
      if (pipelineId) {
        params.set('pipeline_id', pipelineId);
      }
      if (search) {
        params.set('search', search);
      }
      if (serializedFilters.length > 0) {
        params.set('filters', JSON.stringify(serializedFilters));
      }

      return api.get<PaginatedResponse<DealResponse>>(
        apiEndpoints.deals.list(workspaceId, params.toString()),
        { schema: paginatedDealsResponseSchema },
      );
    },
    getNextPageParam: (lastPage) => {
      const nextOffset = lastPage.offset + lastPage.limit;
      return nextOffset < lastPage.total ? nextOffset : undefined;
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: (ids: string[]) =>
      api.post(apiEndpoints.deals.bulkDelete(workspaceId), { ids }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: dealsWorkspaceQueryPrefix(workspaceId),
      });
      showToast('Selected deals deleted', 'success');
    },
    onError: (err) => {
      const msg =
        err instanceof ApiClientError && err.message
          ? err.message
          : 'Failed to delete selected deals';
      showToast(msg, 'error');
    },
  });

  const flatDeals = useMemo(
    () => (data ? data.pages.flatMap((page) => page.data) : []),
    [data],
  );
  const totalCount = data?.pages[0]?.total ?? 0;

  const columns = useMemo<ColumnDef<DealResponse, unknown>[]>(() => {
    const allCols: ColumnDef<DealResponse, unknown>[] = [
      {
        id: 'name',
        accessorKey: 'name',
        header: 'Deal Name',
        size: 220,
        enableSorting: true,
        cell: ({ row }) => (
          <div className="flex items-center w-full h-full px-2">
            <Link
              to={`/w/${workspaceSlug}/deals/${row.original.id}`}
              className="font-medium text-content hover:text-accent hover:underline truncate"
            >
              {row.original.name}
            </Link>
          </div>
        ),
      },
      {
        id: 'stage',
        header: 'Stage',
        size: 140,
        enableSorting: false,
        cell: ({ row }) => {
          const stage = row.original.stage;
          if (!stage) return <span className="px-2 text-content-faint">—</span>;
          const color = getStageColorMeta(stage.color);
          return (
            <div className="flex items-center gap-1.5 px-2 truncate">
              <span className={`h-2 w-2 rounded-full shrink-0 ${color.dotClass}`} />
              <span className="truncate text-xs">{stage.name}</span>
            </div>
          );
        },
      },
      {
        id: 'pipeline',
        header: 'Pipeline',
        size: 140,
        enableSorting: false,
        cell: ({ row }) => (
          <span className="px-2 text-xs text-content-muted truncate block">
            {row.original.pipeline?.name ?? '—'}
          </span>
        ),
      },
      {
        id: 'amount',
        accessorKey: 'amount',
        header: 'Amount',
        size: 130,
        enableSorting: true,
        cell: ({ row }) => (
          <span className="px-2 text-xs font-medium tabular-nums">
            {formatDealCurrency(row.original.amount, row.original.currency)}
          </span>
        ),
      },
      {
        id: 'expectedCloseDate',
        accessorKey: 'expectedCloseDate',
        header: 'Expected Close',
        size: 130,
        enableSorting: true,
        cell: ({ row }) => (
          <span className="px-2 text-xs text-content-muted">
            {formatExpectedCloseDate(row.original.expectedCloseDate) ?? '—'}
          </span>
        ),
      },
      {
        id: 'closedAt',
        accessorKey: 'closedAt',
        header: 'Closed At',
        size: 120,
        enableSorting: true,
        cell: ({ row }) => (
          <span className="px-2 text-xs text-content-muted">
            {formatDateCell(row.original.closedAt)}
          </span>
        ),
      },
      {
        id: 'owner',
        header: 'Owner',
        size: 150,
        enableSorting: false,
        cell: ({ row }) => (
          <span className="px-2 text-xs text-content-muted truncate block">
            {row.original.owner?.name || row.original.owner?.email || 'Unassigned'}
          </span>
        ),
      },
      {
        id: 'company',
        header: 'Company',
        size: 150,
        enableSorting: false,
        cell: ({ row }) =>
          row.original.company ? (
            <Link
              to={`/w/${workspaceSlug}/companies/${row.original.company.id}`}
              className="px-2 text-xs text-content hover:text-accent hover:underline truncate block"
            >
              {row.original.company.name}
            </Link>
          ) : (
            <span className="px-2 text-xs text-content-faint">—</span>
          ),
      },
      {
        id: 'contacts',
        header: 'Contacts',
        size: 90,
        enableSorting: false,
        cell: ({ row }) => (
          <span className="px-2 text-xs text-content-muted">
            {row.original.contacts?.length ?? 0}
          </span>
        ),
      },
      {
        id: 'lossReason',
        header: 'Loss Reason',
        size: 160,
        enableSorting: false,
        cell: ({ row }) => (
          <span className="px-2 text-xs text-content-muted truncate block">
            {row.original.lossReason || '—'}
          </span>
        ),
      },
      {
        id: 'createdAt',
        accessorKey: 'createdAt',
        header: 'Created At',
        size: 120,
        enableSorting: true,
        cell: ({ row }) => (
          <span className="px-2 text-xs text-content-muted">
            {formatDateCell(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: 'updatedAt',
        accessorKey: 'updatedAt',
        header: 'Updated At',
        size: 120,
        enableSorting: true,
        cell: ({ row }) => (
          <span className="px-2 text-xs text-content-muted">
            {formatDateCell(row.original.updatedAt)}
          </span>
        ),
      },
    ];

    return allCols.filter((c) => columnVisibility[c.id as string] !== false);
  }, [workspaceSlug, columnVisibility]);

  if (isLoading) {
    return (
      <div className="flex flex-col space-y-2 p-4" aria-label="Loading deals table">
        <Skeleton className="h-8 w-full rounded" />
        <Skeleton className="h-8 w-full rounded" />
        <Skeleton className="h-8 w-full rounded" />
        <Skeleton className="h-8 w-full rounded" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-8 text-center text-xs text-danger">
        Failed to load deals. Please refresh or try again shortly.
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-12rem)] min-h-[360px]">
      <RecordTable
        data={flatDeals}
        columns={columns}
        totalCount={totalCount}
        isLoading={isLoading}
        isFetchingNextPage={isFetchingNextPage}
        hasNextPage={hasNextPage}
        onFetchNextPage={fetchNextPage}
        sortBy={DEAL_SORT_TO_COL[sortBy]}
        sortOrder={sortOrder}
        onSortChange={(colId, order) => {
          const backendSort = DEAL_COL_TO_SORT[colId];
          if (backendSort) {
            onSortChange(backendSort, order);
          }
        }}
        onBulkDelete={(ids) => bulkDeleteMutation.mutateAsync(ids)}
        isDeleting={bulkDeleteMutation.isPending}
        emptyState={
          <EmptyState
            icon={Briefcase}
            title="No deals found"
            description={
              search || filters.length > 0
                ? 'No deals match your current filters or search query.'
                : 'Get started by creating your first deal in this workspace.'
            }
            actionLabel="New deal"
            onAction={onCreateDeal}
          />
        }
      />
    </div>
  );
}

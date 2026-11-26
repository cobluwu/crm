import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  InfiniteData,
  QueryClient,
  QueryKey,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { z } from 'zod';
import {
  CreateDealInput,
  DealResponse,
  MoveDealInput,
  PaginatedResponse,
  PipelineStageResponse,
  createDealSchema,
  dealResponseSchema,
  moveDealSchema,
} from '@crm/shared';
import { ApiClientError, api, apiEndpoints } from '../../lib/api-client';
import { useToast } from '../../components/ui/toast';

export const DEAL_COLUMN_PAGE_SIZE = 25;

const paginatedDealsResponseSchema = z.object({
  data: z.array(dealResponseSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});

export interface PendingMoveOp {
  opId: string;
  dealId: string;
  originalDeal: DealResponse;
  optimisticDeal: DealResponse;
  fromPipelineId: string;
  fromStageId: string;
  toPipelineId: string;
  toStageId: string;
}

interface WorkspaceMoveLedger {
  pendingOps: Map<string, PendingMoveOp>;
  pendingDealIds: Set<string>;
  activeOpsByStage: Map<string, Set<string>>;
  subscribers: Set<() => void>;
}

const clientLedgers = new WeakMap<QueryClient, Map<string, WorkspaceMoveLedger>>();

function getWorkspaceLedger(
  queryClient: QueryClient,
  workspaceId: string,
): WorkspaceMoveLedger {
  let byWorkspace = clientLedgers.get(queryClient);
  if (!byWorkspace) {
    byWorkspace = new Map();
    clientLedgers.set(queryClient, byWorkspace);
  }
  let ledger = byWorkspace.get(workspaceId);
  if (!ledger) {
    ledger = {
      pendingOps: new Map(),
      pendingDealIds: new Set(),
      activeOpsByStage: new Map(),
      subscribers: new Set(),
    };
    byWorkspace.set(workspaceId, ledger);
  }
  return ledger;
}

function notifyLedgerSubscribers(ledger: WorkspaceMoveLedger): void {
  for (const listener of ledger.subscribers) {
    listener();
  }
}

function stageKey(pipelineId: string, stageId: string): string {
  return `${pipelineId}:${stageId}`;
}

export function dealsWorkspaceQueryPrefix(workspaceId: string) {
  return ['workspace', workspaceId, 'deals'] as const;
}

export function stageDealsQueryPrefix(
  workspaceId: string,
  pipelineId: string,
  stageId: string,
) {
  return ['workspace', workspaceId, 'deals', 'stage', pipelineId, stageId] as const;
}

export function stageDealsQueryKey(
  workspaceId: string,
  pipelineId: string,
  stageId: string,
  search = '',
  filters: Array<{ field: string; op: string; value?: unknown }> = [],
) {
  return [
    'workspace',
    workspaceId,
    'deals',
    'stage',
    pipelineId,
    stageId,
    filters.length > 0 ? { search, filters } : { search },
  ] as const;
}

function extractSearchFromQueryKey(queryKey: QueryKey): string {
  const filterPart = queryKey[6];
  if (
    filterPart &&
    typeof filterPart === 'object' &&
    'search' in filterPart &&
    typeof (filterPart as { search?: unknown }).search === 'string'
  ) {
    return (filterPart as { search: string }).search;
  }
  return '';
}

function matchesBoardSearch(deal: DealResponse, search: string): boolean {
  const trimmed = search.trim().toLowerCase();
  if (!trimmed) return true;
  const hay = `${deal.name}\n${deal.description ?? ''}`.toLowerCase();
  return hay.includes(trimmed);
}

function sortColumnDealsByPosition(deals: DealResponse[]): DealResponse[] {
  return [...deals].sort((a, b) => {
    if (a.position !== b.position) {
      return a.position - b.position;
    }
    return a.id.localeCompare(b.id);
  });
}

function applyRemoveDealFromInfiniteData(
  current: InfiniteData<PaginatedResponse<DealResponse>> | undefined,
  dealId: string,
  matchesFilter: boolean,
): InfiniteData<PaginatedResponse<DealResponse>> | undefined {
  if (!current) return current;

  let removedFromLoaded = false;
  const nextPages = current.pages.map((page) => {
    const filtered = page.data.filter((d) => d.id !== dealId);
    if (filtered.length !== page.data.length) {
      removedFromLoaded = true;
    }
    return { ...page, data: filtered };
  });

  // Update server total once when the moved deal existed in or matched this column query
  if (!removedFromLoaded && !matchesFilter) {
    return current;
  }

  return {
    ...current,
    pages: nextPages.map((page) => ({
      ...page,
      total: Math.max(0, page.total - 1),
    })),
  };
}

function applyInsertDealIntoInfiniteData(
  current: InfiniteData<PaginatedResponse<DealResponse>> | undefined,
  deal: DealResponse,
  options: { prepend?: boolean },
): InfiniteData<PaginatedResponse<DealResponse>> | undefined {
  if (!current || current.pages.length === 0) return current;

  const alreadyLoaded = current.pages.some((p) =>
    p.data.some((d) => d.id === deal.id),
  );

  const nextPages = current.pages.map((page, idx) => {
    const withoutDup = page.data.filter((d) => d.id !== deal.id);
    if (idx === 0) {
      const updatedFirstData = options.prepend
        ? [deal, ...withoutDup]
        : sortColumnDealsByPosition([...withoutDup, deal]);
      return {
        ...page,
        data: updatedFirstData,
        total: alreadyLoaded ? page.total : page.total + 1,
      };
    }
    return {
      ...page,
      data: withoutDup,
      total: alreadyLoaded ? page.total : page.total + 1,
    };
  });

  return {
    ...current,
    pages: nextPages,
  };
}

function applyReconcileDealInInfiniteData(
  current: InfiniteData<PaginatedResponse<DealResponse>> | undefined,
  serverDeal: DealResponse,
): InfiniteData<PaginatedResponse<DealResponse>> | undefined {
  if (!current) return current;
  let changed = false;
  const nextPages = current.pages.map((page) => {
    const idx = page.data.findIndex((d) => d.id === serverDeal.id);
    if (idx === -1) return page;
    changed = true;
    const nextData = [...page.data];
    nextData[idx] = serverDeal;
    return { ...page, data: nextData };
  });
  return changed ? { ...current, pages: nextPages } : current;
}

function overlayPendingOpsOnPage(
  page: PaginatedResponse<DealResponse>,
  ledger: WorkspaceMoveLedger,
  pipelineId: string,
  stageId: string,
  search: string,
): PaginatedResponse<DealResponse> {
  if (ledger.pendingOps.size === 0) {
    return page;
  }

  const outgoingIds = new Set<string>();
  const incomingOps: PendingMoveOp[] = [];
  let outgoingTotalAdjustment = 0;

  for (const op of ledger.pendingOps.values()) {
    if (op.fromPipelineId === pipelineId && op.fromStageId === stageId) {
      outgoingIds.add(op.dealId);
      if (matchesBoardSearch(op.originalDeal, search)) {
        outgoingTotalAdjustment += 1;
      }
    }
    if (
      op.toPipelineId === pipelineId &&
      op.toStageId === stageId &&
      matchesBoardSearch(op.optimisticDeal, search)
    ) {
      incomingOps.push(op);
    }
  }

  if (outgoingIds.size === 0 && incomingOps.length === 0) {
    return page;
  }

  const incomingIds = new Set(incomingOps.map((op) => op.dealId));
  let filteredData = page.data.filter(
    (d) => !outgoingIds.has(d.id) && !incomingIds.has(d.id),
  );

  if (page.offset === 0 && incomingOps.length > 0) {
    const incomingDeals = incomingOps.map((op) => op.optimisticDeal);
    filteredData = [...incomingDeals, ...filteredData];
  }

  const adjustedTotal = Math.max(
    0,
    page.total - outgoingTotalAdjustment + incomingOps.length,
  );

  return {
    ...page,
    data: filteredData,
    total: adjustedTotal,
  };
}

export function parseDealErrorMessage(
  err: unknown,
  fallback = 'An unexpected error occurred',
): { status: number; message: string; isStaleConflict: boolean } {
  if (err instanceof ApiClientError) {
    const details =
      err.details && typeof err.details === 'object' && !Array.isArray(err.details)
        ? (err.details as Record<string, unknown>)
        : undefined;
    const reason =
      typeof details?.['reason'] === 'string' ? details['reason'] : undefined;
    return {
      status: err.status,
      message: err.message || fallback,
      isStaleConflict: err.status === 409 && reason === 'STALE_VERSION',
    };
  }
  if (err instanceof Error) {
    return {
      status: 0,
      message: err.message || fallback,
      isStaleConflict: false,
    };
  }
  return { status: 0, message: fallback, isStaleConflict: false };
}

export function useStageDealsColumn({
  workspaceId,
  pipelineId,
  stageId,
  search = '',
  filters = [],
  enabled = true,
}: {
  workspaceId: string;
  pipelineId: string;
  stageId: string;
  search?: string;
  filters?: Array<{ field: string; op: string; value?: unknown }>;
  enabled?: boolean;
}) {
  const queryClient = useQueryClient();
  const normalizedSearch = search.trim();

  const query = useInfiniteQuery<
    PaginatedResponse<DealResponse>,
    Error,
    InfiniteData<PaginatedResponse<DealResponse>>,
    ReturnType<typeof stageDealsQueryKey>,
    number
  >({
    queryKey: stageDealsQueryKey(
      workspaceId,
      pipelineId,
      stageId,
      normalizedSearch,
      filters,
    ),
    initialPageParam: 0,
    enabled: Boolean(workspaceId && pipelineId && stageId && enabled),
    queryFn: async ({ pageParam = 0 }) => {
      const params = new URLSearchParams();
      params.set('limit', String(DEAL_COLUMN_PAGE_SIZE));
      params.set('offset', String(pageParam));
      params.set('pipeline_id', pipelineId);
      params.set('stage_id', stageId);
      params.set('sort_by', 'position');
      params.set('sort_order', 'asc');
      if (normalizedSearch) {
        params.set('search', normalizedSearch);
      }
      if (filters.length > 0) {
        params.set('filters', JSON.stringify(filters));
      }

      const response = await api.get<PaginatedResponse<DealResponse>>(
        apiEndpoints.deals.list(workspaceId, params.toString()),
        { schema: paginatedDealsResponseSchema },
      );

      const ledger = getWorkspaceLedger(queryClient, workspaceId);
      return overlayPendingOpsOnPage(
        response,
        ledger,
        pipelineId,
        stageId,
        normalizedSearch,
      );
    },
    getNextPageParam: (lastPage) => {
      const nextOffset = lastPage.offset + lastPage.limit;
      return nextOffset < lastPage.total ? nextOffset : undefined;
    },
  });

  // Deduplicate deals across offset pages so transient shifts never emit duplicate cards or React keys
  const deals = useMemo(() => {
    const seen = new Set<string>();
    const combined: DealResponse[] = [];
    for (const page of query.data?.pages ?? []) {
      for (const deal of page.data) {
        if (!seen.has(deal.id)) {
          seen.add(deal.id);
          combined.push(deal);
        }
      }
    }
    return combined;
  }, [query.data]);

  const totalCount = query.data?.pages[0]?.total ?? 0;

  return {
    ...query,
    deals,
    totalCount,
  };
}

export function useCreateDeal(workspaceId: string) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  return useMutation({
    mutationFn: (input: CreateDealInput) => {
      const payload = createDealSchema.parse(input);
      return api.post<DealResponse>(
        apiEndpoints.deals.create(workspaceId),
        payload,
        { schema: dealResponseSchema },
      );
    },
    onSuccess: (createdDeal) => {
      showToast(`Deal "${createdDeal.name}" created`, 'success');
      void queryClient.invalidateQueries({
        queryKey: dealsWorkspaceQueryPrefix(workspaceId),
      });
      void queryClient.invalidateQueries({
        queryKey: ['workspace', workspaceId, 'pipelines'],
      });
    },
    onError: (err) => {
      const parsed = parseDealErrorMessage(err, 'Failed to create deal');
      showToast(parsed.message, 'error');
    },
  });
}

let opSequence = 0;

export function useMoveDeal(workspaceId: string) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [, setVersionTick] = useState(0);

  const ledger = useMemo(
    () => getWorkspaceLedger(queryClient, workspaceId),
    [queryClient, workspaceId],
  );

  useEffect(() => {
    const listener = () => setVersionTick((n) => n + 1);
    ledger.subscribers.add(listener);
    return () => {
      ledger.subscribers.delete(listener);
    };
  }, [ledger]);

  const isDealMoving = useCallback(
    (dealId: string) => ledger.pendingDealIds.has(dealId),
    [ledger],
  );

  const moveDealMutation = useMutation<
    DealResponse,
    unknown,
    {
      deal: DealResponse;
      targetPipelineId: string;
      targetStage: PipelineStageResponse;
    }
  >({
    mutationFn: async ({ deal, targetPipelineId, targetStage }) => {
      const payload: MoveDealInput = moveDealSchema.parse({
        to_stage_id: targetStage.id,
        to_pipeline_id:
          targetPipelineId !== deal.pipelineId ? targetPipelineId : undefined,
        expected_version: deal.version,
      });

      return api.post<DealResponse>(
        apiEndpoints.deals.move(workspaceId, deal.id),
        payload,
        { schema: dealResponseSchema },
      );
    },
  });

  const moveDeal = useCallback(
    async ({
      deal,
      targetPipelineId,
      targetStage,
    }: {
      deal: DealResponse;
      targetPipelineId: string;
      targetStage: PipelineStageResponse;
    }) => {
      if (
        targetPipelineId === deal.pipelineId &&
        targetStage.id === deal.stageId
      ) {
        return;
      }

      if (ledger.pendingDealIds.has(deal.id)) {
        return;
      }

      opSequence += 1;
      const opId = `deal-move-${opSequence}`;
      const fromKey = stageKey(deal.pipelineId, deal.stageId);
      const toKey = stageKey(targetPipelineId, targetStage.id);

      const optimisticDeal: DealResponse = {
        ...deal,
        pipelineId: targetPipelineId,
        stageId: targetStage.id,
        stage: {
          id: targetStage.id,
          name: targetStage.name,
          stageType: targetStage.stageType,
          probability: targetStage.probability,
          color: targetStage.color,
          position: targetStage.position,
        },
      };

      const op: PendingMoveOp = {
        opId,
        dealId: deal.id,
        originalDeal: deal,
        optimisticDeal,
        fromPipelineId: deal.pipelineId,
        fromStageId: deal.stageId,
        toPipelineId: targetPipelineId,
        toStageId: targetStage.id,
      };

      ledger.pendingOps.set(opId, op);
      ledger.pendingDealIds.add(deal.id);

      const fromSet = ledger.activeOpsByStage.get(fromKey) ?? new Set<string>();
      fromSet.add(opId);
      ledger.activeOpsByStage.set(fromKey, fromSet);

      const toSet = ledger.activeOpsByStage.get(toKey) ?? new Set<string>();
      toSet.add(opId);
      ledger.activeOpsByStage.set(toKey, toSet);

      notifyLedgerSubscribers(ledger);

      // Cancel any in-flight background fetches for affected columns so older responses
      // cannot race ahead of our optimistic delta.
      void queryClient.cancelQueries({
        queryKey: stageDealsQueryPrefix(
          workspaceId,
          op.fromPipelineId,
          op.fromStageId,
        ),
      });
      if (toKey !== fromKey) {
        void queryClient.cancelQueries({
          queryKey: stageDealsQueryPrefix(
            workspaceId,
            op.toPipelineId,
            op.toStageId,
          ),
        });
      }

      // Apply surgical optimistic updates strictly to affected source/target stage caches
      const sourceEntries = queryClient.getQueriesData<
        InfiniteData<PaginatedResponse<DealResponse>>
      >({
        queryKey: stageDealsQueryPrefix(
          workspaceId,
          op.fromPipelineId,
          op.fromStageId,
        ),
      });
      for (const [key] of sourceEntries) {
        const search = extractSearchFromQueryKey(key);
        queryClient.setQueryData<InfiniteData<PaginatedResponse<DealResponse>>>(
          key,
          (prev) =>
            applyRemoveDealFromInfiniteData(
              prev,
              op.dealId,
              matchesBoardSearch(op.originalDeal, search),
            ),
        );
      }

      const targetEntries = queryClient.getQueriesData<
        InfiniteData<PaginatedResponse<DealResponse>>
      >({
        queryKey: stageDealsQueryPrefix(
          workspaceId,
          op.toPipelineId,
          op.toStageId,
        ),
      });
      for (const [key] of targetEntries) {
        const search = extractSearchFromQueryKey(key);
        if (!matchesBoardSearch(op.optimisticDeal, search)) continue;
        queryClient.setQueryData<InfiniteData<PaginatedResponse<DealResponse>>>(
          key,
          (prev) =>
            applyInsertDealIntoInfiniteData(prev, op.optimisticDeal, {
              prepend: true,
            }),
        );
      }

      try {
        const serverDeal = await moveDealMutation.mutateAsync({
          deal,
          targetPipelineId,
          targetStage,
        });

        // Reconcile server-confirmed version/timestamps/stage on the moved deal in place
        const settledTargetEntries = queryClient.getQueriesData<
          InfiniteData<PaginatedResponse<DealResponse>>
        >({
          queryKey: stageDealsQueryPrefix(
            workspaceId,
            serverDeal.pipelineId,
            serverDeal.stageId,
          ),
        });
        for (const [key] of settledTargetEntries) {
          queryClient.setQueryData<
            InfiniteData<PaginatedResponse<DealResponse>>
          >(key, (prev) => applyReconcileDealInInfiniteData(prev, serverDeal));
        }

        return serverDeal;
      } catch (err) {
        // Surgical inverse delta: undo ONLY this failed op without touching other concurrent ops
        const currentTargetEntries = queryClient.getQueriesData<
          InfiniteData<PaginatedResponse<DealResponse>>
        >({
          queryKey: stageDealsQueryPrefix(
            workspaceId,
            op.toPipelineId,
            op.toStageId,
          ),
        });
        for (const [key] of currentTargetEntries) {
          const search = extractSearchFromQueryKey(key);
          queryClient.setQueryData<
            InfiniteData<PaginatedResponse<DealResponse>>
          >(key, (prev) =>
            applyRemoveDealFromInfiniteData(
              prev,
              op.dealId,
              matchesBoardSearch(op.optimisticDeal, search),
            ),
          );
        }

        const currentSourceEntries = queryClient.getQueriesData<
          InfiniteData<PaginatedResponse<DealResponse>>
        >({
          queryKey: stageDealsQueryPrefix(
            workspaceId,
            op.fromPipelineId,
            op.fromStageId,
          ),
        });
        for (const [key] of currentSourceEntries) {
          const search = extractSearchFromQueryKey(key);
          if (!matchesBoardSearch(op.originalDeal, search)) continue;
          queryClient.setQueryData<
            InfiniteData<PaginatedResponse<DealResponse>>
          >(key, (prev) =>
            applyInsertDealIntoInfiniteData(prev, op.originalDeal, {
              prepend: false,
            }),
          );
        }

        const parsed = parseDealErrorMessage(err, 'Failed to move deal');
        showToast(
          parsed.isStaleConflict
            ? `${parsed.message} Board synced with server.`
            : parsed.message,
          'error',
        );
        return undefined;
      } finally {
        ledger.pendingOps.delete(opId);
        ledger.pendingDealIds.delete(deal.id);

        const activeFrom = ledger.activeOpsByStage.get(fromKey);
        if (activeFrom) {
          activeFrom.delete(opId);
          if (activeFrom.size === 0) {
            ledger.activeOpsByStage.delete(fromKey);
          }
        }

        const activeTo = ledger.activeOpsByStage.get(toKey);
        if (activeTo) {
          activeTo.delete(opId);
          if (activeTo.size === 0) {
            ledger.activeOpsByStage.delete(toKey);
          }
        }

        notifyLedgerSubscribers(ledger);

        // Only reconcile affected columns once the last concurrent move touching that column settles,
        // restoring authoritative server pagination boundaries and totals without mid-flight flicker.
        if (!ledger.activeOpsByStage.has(fromKey)) {
          void queryClient.invalidateQueries({
            queryKey: stageDealsQueryPrefix(
              workspaceId,
              op.fromPipelineId,
              op.fromStageId,
            ),
          });
        }
        if (toKey !== fromKey && !ledger.activeOpsByStage.has(toKey)) {
          void queryClient.invalidateQueries({
            queryKey: stageDealsQueryPrefix(
              workspaceId,
              op.toPipelineId,
              op.toStageId,
            ),
          });
        }
        if (ledger.pendingOps.size === 0) {
          void queryClient.invalidateQueries({
            queryKey: ['workspace', workspaceId, 'pipelines'],
          });
        }
      }
    },
    [ledger, moveDealMutation, queryClient, showToast, workspaceId],
  );

  return {
    moveDeal,
    isDealMoving,
    pendingDealIds: ledger.pendingDealIds,
  };
}

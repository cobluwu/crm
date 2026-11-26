import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { z } from 'zod';
import {
  COMPANY_CORE_FIELD_TYPES,
  CreateSavedViewInput,
  DEAL_CORE_FIELD_TYPES,
  DealSavedViewConfig,
  DealSortField,
  FieldDefinitionResponse,
  FilterItem,
  parseSavedViewConfigForObject,
  PERSON_CORE_FIELD_TYPES,
  SavedViewObjectType,
  SavedViewResponse,
  SavedViewVisibility,
  savedViewResponseSchema,
} from '@crm/shared';
import { api, apiEndpoints, ApiClientError } from '../../lib/api-client';
import { useToast } from '../../components/ui/toast';
import { ActiveFilter } from '../records/filter-helpers';

const savedViewsListResponseSchema = z.object({
  data: z.array(savedViewResponseSchema),
});

export const PERSON_CORE_COLUMN_IDS = new Set([
  'firstName',
  'lastName',
  'email',
  'company',
  'phone',
  'jobTitle',
  'city',
  'createdAt',
]);

export const COMPANY_CORE_COLUMN_IDS = new Set([
  'name',
  'domain',
  'industry',
  'employees',
  'city',
  'country',
  'peopleCount',
  'createdAt',
]);

export const DEAL_CORE_COLUMN_IDS = new Set([
  'name',
  'stage',
  'pipeline',
  'amount',
  'expectedCloseDate',
  'closedAt',
  'owner',
  'company',
  'contacts',
  'lossReason',
  'createdAt',
  'updatedAt',
]);

export function savedViewsListQueryKey(
  workspaceId: string,
  objectType: SavedViewObjectType,
) {
  return ['workspace', workspaceId, 'saved-views', objectType] as const;
}

export function isStaleSavedViewError(err: unknown): {
  isStale: boolean;
  message: string;
} {
  if (err instanceof ApiClientError) {
    const details =
      err.details && typeof err.details === 'object' && !Array.isArray(err.details)
        ? (err.details as Record<string, unknown>)
        : undefined;
    const reason =
      typeof details?.['reason'] === 'string' ? details['reason'] : undefined;
    return {
      isStale: err.status === 409 && reason === 'STALE_VERSION',
      message: err.message || 'Saved view was modified elsewhere. Please reload.',
    };
  }
  return {
    isStale: false,
    message: err instanceof Error ? err.message : 'An unexpected error occurred',
  };
}

export interface SanitizedSavedViewState {
  search: string;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  filters: ActiveFilter[];
  columnVisibility: Record<string, boolean>;
  viewMode?: 'board' | 'table';
  pipelineId?: string | null;
  warnings: string[];
}

export function sanitizeSavedViewConfig(
  objectType: SavedViewObjectType,
  rawConfig: unknown,
  activeCustomDefs: FieldDefinitionResponse[] = [],
): SanitizedSavedViewState {
  const warnings: string[] = [];
  const parsed = parseSavedViewConfigForObject(objectType, rawConfig);

  if (!parsed.success) {
    warnings.push('Saved view configuration was invalid and reset to defaults.');
    return {
      search: '',
      sortBy: 'created_at',
      sortOrder: 'desc',
      filters: [],
      columnVisibility: {},
      ...(objectType === 'deal' ? { viewMode: 'board', pipelineId: null } : {}),
      warnings,
    };
  }

  const config = parsed.data;
  const activeCustomKeys = new Set(
    objectType === 'deal'
      ? []
      : activeCustomDefs.filter((d) => !d.archivedAt).map((d) => d.key),
  );
  const coreFields =
    objectType === 'person'
      ? PERSON_CORE_FIELD_TYPES
      : objectType === 'company'
        ? COMPANY_CORE_FIELD_TYPES
        : DEAL_CORE_FIELD_TYPES;

  // Validate sort_by against core + active custom fields
  let sortBy = config.sort_by || 'created_at';
  let sortOrder: 'asc' | 'desc' = config.sort_order ?? 'desc';
  if (!(sortBy in coreFields) && !activeCustomKeys.has(sortBy)) {
    sortBy = 'created_at';
    sortOrder = 'desc';
    warnings.push('Saved sort field is no longer active and was reset to Created At.');
  }

  // Filter out stale/archived custom field filters
  const validFilters: ActiveFilter[] = [];
  let skippedFilters = 0;
  config.filters.forEach((f: FilterItem, idx: number) => {
    const isCore = f.field in coreFields;
    const isActiveCustom = activeCustomKeys.has(f.field);
    if (!isCore && !isActiveCustom) {
      skippedFilters += 1;
      return;
    }
    validFilters.push({
      id: `sv-${idx}-${f.field}`,
      field: f.field,
      op: f.op,
      value: f.value,
    });
  });

  if (skippedFilters > 0) {
    warnings.push(
      `${skippedFilters} filter${skippedFilters > 1 ? 's' : ''} referenced archived or unavailable fields and ${skippedFilters > 1 ? 'were' : 'was'} skipped.`,
    );
  }

  // Filter out stale/unsupported column visibility keys
  const allowedCols = new Set(
    objectType === 'person'
      ? PERSON_CORE_COLUMN_IDS
      : objectType === 'company'
        ? COMPANY_CORE_COLUMN_IDS
        : DEAL_CORE_COLUMN_IDS,
  );
  for (const key of activeCustomKeys) {
    allowedCols.add(`cf_${key}`);
  }

  const columnVisibility: Record<string, boolean> = {};
  if (config.column_visibility) {
    for (const [colId, isVisible] of Object.entries(config.column_visibility)) {
      if (allowedCols.has(colId)) {
        columnVisibility[colId] = Boolean(isVisible);
      }
    }
  }

  if (objectType === 'deal') {
    const dealConfig = config as DealSavedViewConfig;
    return {
      search: dealConfig.search ?? '',
      sortBy: sortBy as DealSortField,
      sortOrder,
      filters: validFilters,
      columnVisibility,
      viewMode: dealConfig.view_mode,
      pipelineId: dealConfig.pipeline_id ?? null,
      warnings,
    };
  }

  return {
    search: config.search ?? '',
    sortBy,
    sortOrder,
    filters: validFilters,
    columnVisibility,
    warnings,
  };
}

export function sanitizeColumnVisibilityForSave(
  objectType: SavedViewObjectType,
  visibility: Record<string, boolean>,
  activeCustomDefs: FieldDefinitionResponse[] = [],
): Record<string, boolean> {
  const allowedCols = new Set(
    objectType === 'person'
      ? PERSON_CORE_COLUMN_IDS
      : objectType === 'company'
        ? COMPANY_CORE_COLUMN_IDS
        : DEAL_CORE_COLUMN_IDS,
  );
  if (objectType !== 'deal') {
    for (const def of activeCustomDefs) {
      if (!def.archivedAt) {
        allowedCols.add(`cf_${def.key}`);
      }
    }
  }

  const sanitized: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(visibility)) {
    if (allowedCols.has(key)) {
      sanitized[key] = Boolean(value);
    }
  }
  return sanitized;
}

export function useSavedViews(
  workspaceId: string,
  objectType: SavedViewObjectType,
  enabled = true,
) {
  const query = useQuery<{ data: SavedViewResponse[] }>({
    queryKey: savedViewsListQueryKey(workspaceId, objectType),
    queryFn: () =>
      api.get<{ data: SavedViewResponse[] }>(
        apiEndpoints.savedViews.list(workspaceId, objectType),
        { schema: savedViewsListResponseSchema },
      ),
    enabled: Boolean(workspaceId && enabled),
  });

  return {
    ...query,
    views: query.data?.data ?? [],
  };
}

export function useSavedViewMutations(
  workspaceId: string,
  objectType: SavedViewObjectType,
  options?: {
    onStaleVersion?: (message: string) => void;
  },
) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const listKey = savedViewsListQueryKey(workspaceId, objectType);

  const createMutation = useMutation({
    mutationFn: (input: CreateSavedViewInput) =>
      api.post<SavedViewResponse>(
        apiEndpoints.savedViews.create(workspaceId),
        input,
        { schema: savedViewResponseSchema },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: listKey });
      showToast('Saved view created', 'success');
    },
    onError: (err) => {
      const msg =
        err instanceof ApiClientError && err.message
          ? err.message
          : 'Failed to create saved view';
      showToast(msg, 'error');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      viewId,
      name,
      visibility,
      config,
      expected_version,
    }: {
      viewId: string;
      name?: string;
      visibility?: SavedViewVisibility;
      config?: Record<string, unknown>;
      expected_version: number;
    }) =>
      api.patch<SavedViewResponse>(
        apiEndpoints.savedViews.update(workspaceId, viewId),
        {
          ...(name !== undefined ? { name } : {}),
          ...(visibility !== undefined ? { visibility } : {}),
          ...(config !== undefined ? { config } : {}),
          expected_version,
        },
        { schema: savedViewResponseSchema },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: listKey });
      showToast('Saved view updated', 'success');
    },
    onError: async (err) => {
      const stale = isStaleSavedViewError(err);
      if (stale.isStale) {
        await queryClient.refetchQueries({ queryKey: listKey, exact: true });
        options?.onStaleVersion?.(stale.message);
      }
      showToast(stale.message, 'error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ({
      viewId,
      expected_version,
    }: {
      viewId: string;
      expected_version: number;
    }) =>
      api.delete<{ success: boolean }>(
        apiEndpoints.savedViews.delete(workspaceId, viewId),
        { body: JSON.stringify({ expected_version }) },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: listKey });
      showToast('Saved view deleted', 'success');
    },
    onError: async (err) => {
      const stale = isStaleSavedViewError(err);
      if (stale.isStale) {
        await queryClient.refetchQueries({ queryKey: listKey, exact: true });
        options?.onStaleVersion?.(stale.message);
      }
      showToast(stale.message, 'error');
    },
  });

  return {
    createView: createMutation.mutateAsync,
    isCreatingView: createMutation.isPending,
    updateView: updateMutation.mutateAsync,
    isUpdatingView: updateMutation.isPending,
    deleteView: deleteMutation.mutateAsync,
    isDeletingView: deleteMutation.isPending,
  };
}

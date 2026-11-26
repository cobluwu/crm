import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FieldDefinitionResponse,
  SavedViewObjectType,
  SavedViewResponse,
  SavedViewVisibility,
} from '@crm/shared';
import { useOptionalAuth } from '../auth/auth-context';
import { useActiveWorkspace } from '../workspaces/workspace-context';
import { ActiveFilter } from '../records/filter-helpers';
import {
  sanitizeColumnVisibilityForSave,
  sanitizeSavedViewConfig,
  SanitizedSavedViewState,
  useSavedViewMutations,
  useSavedViews,
} from './use-saved-views';

interface CurrentViewSnapshot {
  search: string;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  filters: ActiveFilter[];
  columnVisibility: Record<string, boolean>;
  viewMode?: 'board' | 'table';
  pipelineId?: string | null;
}

function normalizeVisibilityForCompare(
  vis: Record<string, boolean>,
): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const key of Object.keys(vis).sort()) {
    if (vis[key] === false) {
      out[key] = false;
    }
  }
  return out;
}

function areViewStatesEqual(
  a: CurrentViewSnapshot,
  b: CurrentViewSnapshot,
  objectType: SavedViewObjectType,
): boolean {
  if (a.search.trim() !== b.search.trim()) return false;
  if (a.sortBy !== b.sortBy || a.sortOrder !== b.sortOrder) return false;
  if (objectType === 'deal') {
    if ((a.viewMode ?? 'board') !== (b.viewMode ?? 'board')) return false;
    if ((a.pipelineId ?? null) !== (b.pipelineId ?? null)) return false;
  }

  const aFilters = a.filters.map((f) => ({ field: f.field, op: f.op, value: f.value ?? null }));
  const bFilters = b.filters.map((f) => ({ field: f.field, op: f.op, value: f.value ?? null }));
  if (JSON.stringify(aFilters) !== JSON.stringify(bFilters)) return false;

  const aVis = normalizeVisibilityForCompare(a.columnVisibility);
  const bVis = normalizeVisibilityForCompare(b.columnVisibility);
  return JSON.stringify(aVis) === JSON.stringify(bVis);
}

export function useSavedViewController({
  objectType,
  activeCustomDefs = [],
  currentState,
  onApplyState,
  onResetDefault,
}: {
  objectType: SavedViewObjectType;
  activeCustomDefs?: FieldDefinitionResponse[];
  currentState: CurrentViewSnapshot;
  onApplyState: (state: SanitizedSavedViewState) => void;
  onResetDefault: () => void;
}) {
  const { workspace, isAdmin } = useActiveWorkspace();
  const auth = useOptionalAuth();
  const currentUserId = auth?.user?.id ?? null;

  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const [staleBanner, setStaleBanner] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  useEffect(() => {
    setActiveViewId(null);
    setStaleBanner(null);
    setWarnings([]);
  }, [workspace.id, objectType]);

  const {
    views,
    isLoading,
    isError,
    refetch,
  } = useSavedViews(workspace.id, objectType);

  const {
    createView,
    isCreatingView,
    updateView,
    isUpdatingView,
    deleteView,
    isDeletingView,
  } = useSavedViewMutations(workspace.id, objectType, {
    onStaleVersion: (msg) => setStaleBanner(msg),
  });

  const activeView = useMemo(
    () => views.find((v) => v.id === activeViewId) ?? null,
    [views, activeViewId],
  );

  // If the active view was deleted externally after a refetch, reset activeViewId cleanly
  useEffect(() => {
    if (activeViewId && !isLoading && !activeView) {
      setActiveViewId(null);
    }
  }, [activeViewId, activeView, isLoading]);

  const sanitizedActiveBaseline = useMemo(() => {
    if (!activeView) return null;
    return sanitizeSavedViewConfig(
      objectType,
      activeView.config,
      activeCustomDefs,
    );
  }, [activeView, objectType, activeCustomDefs]);

  const isDirty = useMemo(() => {
    if (!sanitizedActiveBaseline) return false;
    return !areViewStatesEqual(
      currentState,
      {
        search: sanitizedActiveBaseline.search,
        sortBy: sanitizedActiveBaseline.sortBy,
        sortOrder: sanitizedActiveBaseline.sortOrder,
        filters: sanitizedActiveBaseline.filters,
        columnVisibility: sanitizedActiveBaseline.columnVisibility,
        viewMode: sanitizedActiveBaseline.viewMode,
        pipelineId: sanitizedActiveBaseline.pipelineId,
      },
      objectType,
    );
  }, [sanitizedActiveBaseline, currentState, objectType]);

  const buildConfigPayload = useCallback((): Record<string, unknown> => {
    const cleanFilters = currentState.filters.map((f) => ({
      field: f.field,
      op: f.op,
      ...(f.op !== 'is_empty' && f.op !== 'is_not_empty' ? { value: f.value } : {}),
    }));
    const cleanVisibility = sanitizeColumnVisibilityForSave(
      objectType,
      currentState.columnVisibility,
      activeCustomDefs,
    );

    if (objectType === 'deal') {
      return {
        v: 1,
        view_mode: currentState.viewMode ?? 'board',
        pipeline_id: currentState.pipelineId ?? null,
        ...(currentState.search.trim() ? { search: currentState.search.trim() } : {}),
        sort_by: currentState.sortBy,
        sort_order: currentState.sortOrder,
        filters: cleanFilters,
        column_visibility: cleanVisibility,
      };
    }

    return {
      v: 1,
      ...(currentState.search.trim() ? { search: currentState.search.trim() } : {}),
      sort_by: currentState.sortBy,
      sort_order: currentState.sortOrder,
      filters: cleanFilters,
      column_visibility: cleanVisibility,
    };
  }, [currentState, objectType, activeCustomDefs]);

  const handleSelectView = useCallback(
    (view: SavedViewResponse | null) => {
      setStaleBanner(null);
      if (!view) {
        setActiveViewId(null);
        setWarnings([]);
        onResetDefault();
        return;
      }
      const sanitized = sanitizeSavedViewConfig(
        objectType,
        view.config,
        activeCustomDefs,
      );
      setActiveViewId(view.id);
      setWarnings(sanitized.warnings);
      onApplyState(sanitized);
    },
    [objectType, activeCustomDefs, onApplyState, onResetDefault],
  );

  const handleCreateView = useCallback(
    async ({
      name,
      visibility,
    }: {
      name: string;
      visibility: SavedViewVisibility;
    }) => {
      const config = buildConfigPayload();
      const created = await createView({
        object_type: objectType,
        name,
        visibility,
        config,
      } as Parameters<typeof createView>[0]);
      setStaleBanner(null);
      setWarnings([]);
      return created;
    },
    [buildConfigPayload, createView, objectType],
  );

  const handleUpdateActiveView = useCallback(
    async ({
      name,
      visibility,
      includeConfig,
    }: {
      name?: string;
      visibility?: SavedViewVisibility;
      includeConfig?: boolean;
    }) => {
      if (!activeView) return;
      const updated = await updateView({
        viewId: activeView.id,
        ...(name !== undefined ? { name } : {}),
        ...(visibility !== undefined ? { visibility } : {}),
        ...(includeConfig ? { config: buildConfigPayload() } : {}),
        expected_version: activeView.version,
      });
      setStaleBanner(null);
      if (includeConfig) {
        setWarnings([]);
      }
      return void updated;
    },
    [activeView, updateView, buildConfigPayload],
  );

  const handleDeleteActiveView = useCallback(async () => {
    if (!activeView) return;
    await deleteView({
      viewId: activeView.id,
      expected_version: activeView.version,
    });
    setActiveViewId(null);
    setStaleBanner(null);
    setWarnings([]);
    onResetDefault();
  }, [activeView, deleteView, onResetDefault]);

  const handleRefreshViews = useCallback(() => {
    setStaleBanner(null);
    void refetch();
  }, [refetch]);

  return {
    views,
    activeViewId,
    isDirty,
    isLoading,
    isError,
    staleBanner,
    warnings,
    currentUserId,
    canManageWorkspaceViews: isAdmin,
    isSaving: isCreatingView || isUpdatingView,
    isDeleting: isDeletingView,
    handleSelectView,
    handleRetryLoad: () => void refetch(),
    handleRefreshViews,
    handleCreateView,
    handleUpdateActiveView,
    handleDeleteActiveView,
  };
}

import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Briefcase,
  GitBranch,
  LayoutGrid,
  Plus,
  RefreshCw,
  Search,
  Table as TableIcon,
} from 'lucide-react';
import { DealResponse, DealSortField, PipelineStageResponse } from '@crm/shared';
import { Button } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';
import { Skeleton } from '../../components/ui/skeleton';
import { cn } from '../../lib/utils';
import { useActiveWorkspace } from '../workspaces/workspace-context';
import { usePipelines } from '../pipelines/use-pipelines';
import { parsePipelineError } from '../pipelines/use-pipelines';
import { FilterBar } from '../records/FilterBar';
import { ActiveFilter, FilterOption } from '../records/filter-helpers';
import { ColumnVisibilityDropdown } from '../records/ColumnVisibilityDropdown';
import { SavedViewsBar } from '../saved-views/SavedViewsBar';
import { useSavedViewController } from '../saved-views/use-saved-view-controller';
import { dealsWorkspaceQueryPrefix, useMoveDeal } from './use-deals';
import { DealsKanbanBoard } from './DealsKanbanBoard';
import { DEAL_TABLE_COLUMNS, DealsTableView } from './DealsTableView';
import { CreateDealDialog } from './CreateDealDialog';

const DEAL_FILTER_OPTIONS: FilterOption[] = [
  { field: 'name', label: 'Deal Name', type: 'text' },
  { field: 'amount', label: 'Amount', type: 'number' },
  { field: 'currency', label: 'Currency', type: 'text' },
  { field: 'expected_close_date', label: 'Expected Close', type: 'date' },
  { field: 'closed_at', label: 'Closed At', type: 'date' },
  { field: 'stage_entered_at', label: 'Stage Entered', type: 'date' },
  { field: 'stage_id', label: 'Stage ID', type: 'uuid' },
  { field: 'owner_id', label: 'Owner ID', type: 'uuid' },
  { field: 'company_id', label: 'Company ID', type: 'uuid' },
  { field: 'created_at', label: 'Created At', type: 'date' },
];

export function DealsPage() {
  const { workspace, isAdmin } = useActiveWorkspace();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    data: pipelines = [],
    isLoading: pipelinesLoading,
    isError: pipelinesError,
    error: pipelinesQueryError,
    refetch: refetchPipelines,
  } = usePipelines(workspace.id);

  const [selectedPipelineId, setSelectedPipelineId] = useState<string | null>(
    null,
  );
  const [viewMode, setViewMode] = useState<'board' | 'table'>('board');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filters, setFilters] = useState<ActiveFilter[]>([]);
  const [sortBy, setSortBy] = useState<DealSortField>('created_at');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [columnVisibility, setColumnVisibility] = useState<Record<string, boolean>>({});
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [createStageId, setCreateStageId] = useState<string | null>(null);

  // Clear local UI state on workspace switch so stale selections/dialogs never leak across
  useEffect(() => {
    setSelectedPipelineId(null);
    setViewMode('board');
    setSearchInput('');
    setDebouncedSearch('');
    setFilters([]);
    setSortBy('created_at');
    setSortOrder('desc');
    setColumnVisibility({});
    setCreateDialogOpen(false);
    setCreateStageId(null);
  }, [workspace.id]);

  // Debounce board-level search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Keep selected pipeline aligned with active list (preferring workspace default)
  useEffect(() => {
    if (pipelines.length === 0) {
      setSelectedPipelineId(null);
      return;
    }
    const stillExists = pipelines.some((p) => p.id === selectedPipelineId);
    if (!stillExists) {
      const def = pipelines.find((p) => p.isDefault) ?? pipelines[0]!;
      setSelectedPipelineId(def.id);
    }
  }, [pipelines, selectedPipelineId]);

  const activePipeline =
    pipelines.find((p) => p.id === selectedPipelineId) ?? pipelines[0] ?? null;
  const activeStages = activePipeline?.stages ?? [];

  const serializedBoardFilters = useMemo(
    () =>
      filters.map((f) => ({
        field: f.field,
        op: f.op,
        ...(f.op !== 'is_empty' && f.op !== 'is_not_empty' ? { value: f.value } : {}),
      })),
    [filters],
  );

  const savedViewCtrl = useSavedViewController({
    objectType: 'deal',
    currentState: {
      viewMode,
      pipelineId: activePipeline?.id ?? null,
      search: searchInput,
      sortBy,
      sortOrder,
      filters,
      columnVisibility,
    },
    onApplyState: (state) => {
      if (state.viewMode) setViewMode(state.viewMode);
      if (state.pipelineId && pipelines.some((p) => p.id === state.pipelineId)) {
        setSelectedPipelineId(state.pipelineId);
      }
      setSearchInput(state.search);
      setDebouncedSearch(state.search.trim());
      setSortBy(state.sortBy as DealSortField);
      setSortOrder(state.sortOrder);
      setFilters(state.filters);
      setColumnVisibility(state.columnVisibility);
    },
    onResetDefault: () => {
      setViewMode('board');
      setSearchInput('');
      setDebouncedSearch('');
      setFilters([]);
      setSortBy('created_at');
      setSortOrder('desc');
      setColumnVisibility({});
    },
  });

  const { moveDeal, isDealMoving } = useMoveDeal(workspace.id);

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await Promise.all([
        refetchPipelines(),
        queryClient.invalidateQueries({
          queryKey: dealsWorkspaceQueryPrefix(workspace.id),
        }),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleMoveDeal = (
    deal: DealResponse,
    targetStage: PipelineStageResponse,
  ) => {
    if (!activePipeline) return;
    void moveDeal({
      deal,
      targetPipelineId: activePipeline.id,
      targetStage,
    });
  };

  const handleOpenCreateForStage = (stageId: string | null) => {
    setCreateStageId(stageId);
    setCreateDialogOpen(true);
  };

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-content">Deals</h1>
          <p className="text-xs text-content-muted mt-0.5">
            Track opportunities across pipeline stages.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Deals view mode"
            className="inline-flex rounded border border-stroke bg-surface-subtle p-0.5"
          >
            <button
              type="button"
              onClick={() => setViewMode('board')}
              aria-pressed={viewMode === 'board'}
              className={cn(
                'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors',
                viewMode === 'board'
                  ? 'bg-surface text-content shadow-sm'
                  : 'text-content-muted hover:text-content',
              )}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Board</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-pressed={viewMode === 'table'}
              className={cn(
                'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors',
                viewMode === 'table'
                  ? 'bg-surface text-content shadow-sm'
                  : 'text-content-muted hover:text-content',
              )}
            >
              <TableIcon className="h-3.5 w-3.5" />
              <span>Table</span>
            </button>
          </div>

          {pipelines.length > 0 && (
            <select
              id="deals-pipeline-select"
              name="pipelineId"
              aria-label="Select pipeline"
              value={activePipeline?.id ?? ''}
              onChange={(e) => setSelectedPipelineId(e.target.value)}
              className="h-8 rounded border border-stroke bg-surface px-2.5 text-xs font-medium text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {pipelines.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.isDefault ? ' (Default)' : ''}
                </option>
              ))}
            </select>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-content-faint" />
            <input
              id="deals-board-search"
              name="dealSearch"
              type="search"
              aria-label="Search deals on board"
              placeholder="Search deals..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="h-8 w-48 sm:w-56 rounded border border-stroke bg-surface pl-8 pr-2.5 text-xs text-content placeholder:text-content-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </div>

          <FilterBar
            options={DEAL_FILTER_OPTIONS}
            filters={filters}
            onChange={setFilters}
          />

          {viewMode === 'table' && (
            <ColumnVisibilityDropdown
              workspaceId={workspace.id}
              objectType="deals"
              columns={DEAL_TABLE_COLUMNS}
              visibility={columnVisibility}
              onChange={setColumnVisibility}
            />
          )}

          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="gap-1.5"
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')}
            />
            <span>Refresh</span>
          </Button>

          <Button
            type="button"
            size="sm"
            disabled={!activePipeline || activeStages.length === 0}
            onClick={() => handleOpenCreateForStage(activeStages[0]?.id ?? null)}
            className="gap-1.5"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New deal</span>
          </Button>
        </div>
      </div>

      <SavedViewsBar
        objectType="deal"
        views={savedViewCtrl.views}
        activeViewId={savedViewCtrl.activeViewId}
        isDirty={savedViewCtrl.isDirty}
        isLoading={savedViewCtrl.isLoading}
        isError={savedViewCtrl.isError}
        staleBanner={savedViewCtrl.staleBanner}
        warnings={savedViewCtrl.warnings}
        currentUserId={savedViewCtrl.currentUserId}
        canManageWorkspaceViews={savedViewCtrl.canManageWorkspaceViews}
        isSaving={savedViewCtrl.isSaving}
        isDeleting={savedViewCtrl.isDeleting}
        onSelectView={savedViewCtrl.handleSelectView}
        onRetryLoad={savedViewCtrl.handleRetryLoad}
        onRefreshViews={savedViewCtrl.handleRefreshViews}
        onCreateView={savedViewCtrl.handleCreateView}
        onUpdateActiveView={savedViewCtrl.handleUpdateActiveView}
        onDeleteActiveView={savedViewCtrl.handleDeleteActiveView}
      />

      {/* Board / Table Body */}
      {viewMode === 'table' ? (
        <DealsTableView
          workspaceId={workspace.id}
          workspaceSlug={workspace.slug}
          pipelineId={activePipeline?.id ?? null}
          search={debouncedSearch}
          filters={filters}
          sortBy={sortBy}
          sortOrder={sortOrder}
          columnVisibility={columnVisibility}
          onSortChange={(nextSortBy, nextSortOrder) => {
            setSortBy(nextSortBy);
            setSortOrder(nextSortOrder);
          }}
          onCreateDeal={() => handleOpenCreateForStage(activeStages[0]?.id ?? null)}
        />
      ) : pipelinesLoading ? (
        <div
          className="flex gap-4 overflow-x-auto pb-3"
          aria-label="Loading deals board"
        >
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="w-72 shrink-0 rounded-lg border border-stroke bg-surface-subtle p-3 space-y-2.5"
            >
              <Skeleton className="h-5 w-32 rounded" />
              <Skeleton className="h-20 w-full rounded-md" />
              <Skeleton className="h-20 w-full rounded-md" />
            </div>
          ))}
        </div>
      ) : pipelinesError ? (
        <div
          role="alert"
          className="rounded border border-danger/40 bg-danger-subtle p-4 text-xs text-danger flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              {
                parsePipelineError(
                  pipelinesQueryError,
                  'Failed to load sales pipelines',
                ).message
              }
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleRefresh}
          >
            Retry
          </Button>
        </div>
      ) : pipelines.length === 0 ? (
        <EmptyState
          icon={GitBranch}
          title="No pipelines configured"
          description="Set up at least one sales pipeline with stages before managing deals."
          actionLabel={isAdmin ? 'Configure pipelines' : undefined}
          onAction={
            isAdmin
              ? () => navigate(`/w/${workspace.slug}/settings/pipelines`)
              : undefined
          }
        />
      ) : activeStages.length === 0 ? (
        <EmptyState
          icon={Briefcase}
          title={`No active stages in ${activePipeline?.name ?? 'this pipeline'}`}
          description="Add active stages in Pipeline Settings to view and organize deals on the board."
          actionLabel={isAdmin ? 'Manage stages' : undefined}
          onAction={
            isAdmin
              ? () => navigate(`/w/${workspace.slug}/settings/pipelines`)
              : undefined
          }
        />
      ) : (
        <DealsKanbanBoard
          workspaceId={workspace.id}
          workspaceSlug={workspace.slug}
          pipelineId={activePipeline!.id}
          stages={activeStages}
          search={debouncedSearch}
          filters={serializedBoardFilters}
          isDealMoving={isDealMoving}
          onMoveDeal={handleMoveDeal}
          onAddDealInStage={(stageId) => handleOpenCreateForStage(stageId)}
        />
      )}

      <CreateDealDialog
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        defaultPipelineId={activePipeline?.id ?? null}
        defaultStageId={createStageId ?? activeStages[0]?.id ?? null}
      />
    </div>
  );
}

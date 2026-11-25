import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Edit2,
  GitBranch,
  Lock,
  Plus,
  RefreshCw,
  Star,
} from 'lucide-react';
import { PipelineResponse, PipelineStageResponse } from '@crm/shared';
import { useActiveWorkspace } from '../workspaces/workspace-context';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Skeleton } from '../../components/ui/skeleton';
import { EmptyState } from '../../components/ui/empty-state';
import { cn } from '../../lib/utils';
import {
  parsePipelineError,
  toIsoTimestamp,
  usePipelines,
} from './use-pipelines';
import { PipelineDialog } from './PipelineDialog';
import { StageDialog } from './StageDialog';
import { ArchivePipelineDialog } from './ArchivePipelineDialog';
import { ArchiveStageDialog } from './ArchiveStageDialog';
import { StageEditorList } from './StageEditorList';

export function PipelineSettingsPage() {
  const { workspace, isAdmin, isOwner } = useActiveWorkspace();
  const canEdit = isAdmin || isOwner;

  const {
    data: pipelines = [],
    isLoading,
    isError,
    error: queryError,
    refetch,
    createPipeline,
    updatePipeline,
    setDefaultPipeline,
    archivePipeline,
    createStage,
    updateStage,
    reorderStages,
    archiveStage,
    pendingDefaultPipelineId,
    isReorderingStages,
  } = usePipelines(workspace.id);

  const [selectedPipelineId, setSelectedPipelineId] = useState<string | null>(null);
  const [staleBanner, setStaleBanner] = useState<string | null>(null);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [optimisticOrderIds, setOptimisticOrderIds] = useState<string[] | null>(null);
  const [movedStageId, setMovedStageId] = useState<string | null>(null);
  const movedTimerRef = useRef<number | null>(null);

  // Dialog states store IDs so refetching updates underlying timestamps in place
  const [pipelineDialog, setPipelineDialog] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    pipelineId: string | null;
  }>({ open: false, mode: 'create', pipelineId: null });

  const [stageDialog, setStageDialog] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    stageId: string | null;
  }>({ open: false, mode: 'create', stageId: null });

  const [archivePipelineId, setArchivePipelineId] = useState<string | null>(null);
  const [archiveStageId, setArchiveStageId] = useState<string | null>(null);

  // Reset local selection and open modals whenever workspace switches so
  // stale data or open dialogs from the previous workspace never leak across.
  useEffect(() => {
    setSelectedPipelineId(null);
    setStaleBanner(null);
    setOptimisticOrderIds(null);
    setMovedStageId(null);
    setPipelineDialog({ open: false, mode: 'create', pipelineId: null });
    setStageDialog({ open: false, mode: 'create', stageId: null });
    setArchivePipelineId(null);
    setArchiveStageId(null);
  }, [workspace.id]);

  // Clear optimistic reorder overlay when switching pipelines
  useEffect(() => {
    setOptimisticOrderIds(null);
    setMovedStageId(null);
  }, [selectedPipelineId]);

  useEffect(() => {
    return () => {
      if (movedTimerRef.current !== null) {
        window.clearTimeout(movedTimerRef.current);
      }
    };
  }, []);

  // Keep selected pipeline aligned with active list (preferring default pipeline)
  useEffect(() => {
    if (pipelines.length === 0) {
      setSelectedPipelineId(null);
      return;
    }
    const stillPresent = pipelines.some((p) => p.id === selectedPipelineId);
    if (!stillPresent) {
      const def = pipelines.find((p) => p.isDefault) ?? pipelines[0]!;
      setSelectedPipelineId(def.id);
    }
  }, [pipelines, selectedPipelineId]);

  const selectedPipeline =
    pipelines.find((p) => p.id === selectedPipelineId) ?? pipelines[0] ?? null;
  const activeStages = useMemo(
    () => selectedPipeline?.stages ?? [],
    [selectedPipeline?.stages],
  );

  const displayedStages = useMemo(() => {
    if (!optimisticOrderIds) return activeStages;
    const byId = new Map(activeStages.map((s) => [s.id, s]));
    const ordered: PipelineStageResponse[] = [];
    for (const id of optimisticOrderIds) {
      const found = byId.get(id);
      if (found) {
        ordered.push(found);
        byId.delete(id);
      }
    }
    for (const remaining of byId.values()) {
      ordered.push(remaining);
    }
    return ordered;
  }, [activeStages, optimisticOrderIds]);

  const editingPipeline = pipelineDialog.pipelineId
    ? pipelines.find((p) => p.id === pipelineDialog.pipelineId) ?? null
    : null;
  const editingStage = stageDialog.stageId
    ? activeStages.find((s) => s.id === stageDialog.stageId) ?? null
    : null;
  const archivePipelineTarget = archivePipelineId
    ? pipelines.find((p) => p.id === archivePipelineId) ?? null
    : null;
  const archiveStageTarget = archiveStageId
    ? activeStages.find((s) => s.id === archiveStageId) ?? null
    : null;

  const handleRefresh = async () => {
    if (isManualRefreshing) return;
    setIsManualRefreshing(true);
    try {
      await refetch();
      setStaleBanner(null);
    } finally {
      setIsManualRefreshing(false);
    }
  };

  const handleSetDefault = async (pipeline: PipelineResponse) => {
    if (!canEdit || pendingDefaultPipelineId !== null || pipeline.isDefault) return;
    setStaleBanner(null);
    try {
      await setDefaultPipeline({
        id: pipeline.id,
        input: { expected_updated_at: toIsoTimestamp(pipeline.updatedAt) },
      });
    } catch (err) {
      const parsed = parsePipelineError(err, 'Failed to set default pipeline');
      if (parsed.isStaleConflict) {
        setStaleBanner(parsed.message);
      }
    }
  };

  const handleMoveStage = async (index: number, direction: 'up' | 'down') => {
    if (!canEdit || !selectedPipeline || isReorderingStages) return;
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= displayedStages.length) return;

    const reordered = [...displayedStages];
    const movingStage = reordered[index]!;
    reordered[index] = reordered[targetIdx]!;
    reordered[targetIdx] = movingStage;

    const nextIds = reordered.map((s) => s.id);
    setOptimisticOrderIds(nextIds);
    setMovedStageId(movingStage.id);
    if (movedTimerRef.current !== null) {
      window.clearTimeout(movedTimerRef.current);
    }
    movedTimerRef.current = window.setTimeout(() => {
      setMovedStageId(null);
      movedTimerRef.current = null;
    }, 500);

    setStaleBanner(null);
    try {
      await reorderStages({
        pipelineId: selectedPipeline.id,
        input: {
          ids: nextIds,
          expected_updated_at: toIsoTimestamp(
            selectedPipeline.stagesUpdatedAt ?? selectedPipeline.updatedAt,
          ),
        },
      });
      setOptimisticOrderIds(null);
    } catch (err) {
      // Restore server-confirmed stage ordering on failure
      setOptimisticOrderIds(null);
      setMovedStageId(null);
      const parsed = parsePipelineError(err, 'Failed to reorder stages');
      if (parsed.isStaleConflict) {
        setStaleBanner(parsed.message);
      }
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold text-content">Sales Pipelines</h1>
          <p className="text-xs text-content-muted mt-0.5">
            Configure pipelines, stage order, win probabilities, and safe archival transitions.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleRefresh}
            disabled={isManualRefreshing}
            className="gap-1.5"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isManualRefreshing && 'animate-spin')} />
            <span>Refresh</span>
          </Button>
          {canEdit && (
            <Button
              type="button"
              size="sm"
              onClick={() =>
                setPipelineDialog({ open: true, mode: 'create', pipelineId: null })
              }
              className="gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New pipeline</span>
            </Button>
          )}
        </div>
      </div>

      {!canEdit && (
        <div className="flex items-center gap-2 rounded border border-stroke bg-surface-subtle p-3 text-xs text-content-muted">
          <Lock className="h-4 w-4 shrink-0 text-content-faint" />
          <span>
            You have view-only access. Only workspace admins and owners can create, reorder, or archive pipelines and stages.
          </span>
        </div>
      )}

      {staleBanner && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded border border-danger/40 bg-danger-subtle p-3 text-xs text-danger"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="font-medium">{staleBanner}</span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleRefresh}
            disabled={isManualRefreshing}
            isLoading={isManualRefreshing}
            className="shrink-0"
          >
            Refresh pipelines
          </Button>
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4">
          <div className="space-y-2">
            <Skeleton className="h-20 w-full rounded" />
            <Skeleton className="h-20 w-full rounded" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-14 w-full rounded" />
            <Skeleton className="h-12 w-full rounded" />
            <Skeleton className="h-12 w-full rounded" />
            <Skeleton className="h-12 w-full rounded" />
          </div>
        </div>
      ) : isError ? (
        <div
          role="alert"
          className="rounded border border-danger/40 bg-danger-subtle p-4 text-xs text-danger flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              {parsePipelineError(queryError, 'Failed to load pipelines').message}
            </span>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={handleRefresh}>
            Retry
          </Button>
        </div>
      ) : pipelines.length === 0 ? (
        <EmptyState
          icon={GitBranch}
          title="No pipelines found"
          description="Create your first sales pipeline to organize stages and deal probabilities."
          actionLabel={canEdit ? 'New pipeline' : undefined}
          onAction={
            canEdit
              ? () => setPipelineDialog({ open: true, mode: 'create', pipelineId: null })
              : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-5 items-start">
          {/* Pipeline Selector List */}
          <section aria-label="Pipelines list" className="space-y-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-content-faint px-1">
              Pipelines ({pipelines.length})
            </h2>
            <div className="space-y-2">
              {pipelines.map((p) => {
                const isSelected = selectedPipeline?.id === p.id;
                const stageCount = p.stages?.length ?? 0;
                const dealCount = p.dealCount ?? 0;
                return (
                  <div
                    key={p.id}
                    className={cn(
                      'rounded border transition-colors p-3 space-y-2',
                      isSelected
                        ? 'border-accent bg-accent-subtle/40'
                        : 'border-stroke bg-surface hover:bg-surface-subtle',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedPipelineId(p.id)}
                      aria-current={isSelected ? 'true' : undefined}
                      className="w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-content break-words">
                          {p.name}
                        </span>
                        {p.isDefault && (
                          <Badge variant="success" className="shrink-0 text-[10px]">
                            Default
                          </Badge>
                        )}
                      </div>
                      {p.description && (
                        <p className="text-[11px] text-content-muted mt-1 line-clamp-2">
                          {p.description}
                        </p>
                      )}
                      <div className="flex items-center gap-3 mt-2 text-[11px] text-content-faint">
                        <span>
                          {stageCount} {stageCount === 1 ? 'stage' : 'stages'}
                        </span>
                        <span>•</span>
                        <span>
                          {dealCount} active {dealCount === 1 ? 'deal' : 'deals'}
                        </span>
                      </div>
                    </button>

                    {canEdit && (
                      <div className="flex items-center gap-1.5 pt-1 border-t border-stroke">
                        {!p.isDefault && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={pendingDefaultPipelineId !== null}
                            isLoading={pendingDefaultPipelineId === p.id}
                            onClick={() => handleSetDefault(p)}
                            className="h-6 px-2 text-[11px] gap-1"
                          >
                            {pendingDefaultPipelineId !== p.id && (
                              <Star className="h-3 w-3" />
                            )}
                            <span>Set default</span>
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setPipelineDialog({
                              open: true,
                              mode: 'edit',
                              pipelineId: p.id,
                            })
                          }
                          aria-label={`Edit pipeline ${p.name}`}
                          className="h-6 px-2 text-[11px] gap-1 ml-auto"
                        >
                          <Edit2 className="h-3 w-3" />
                          <span>Edit</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setArchivePipelineId(p.id)}
                          aria-label={`Archive pipeline ${p.name}`}
                          className="h-6 px-2 text-[11px] gap-1 text-content-muted hover:text-danger"
                        >
                          <Archive className="h-3 w-3" />
                          <span>Archive</span>
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Selected Pipeline Stage Editor */}
          {selectedPipeline && (
            <section
              aria-label={`Stages for ${selectedPipeline.name}`}
              className="rounded border border-stroke bg-surface overflow-hidden"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 border-b border-stroke bg-surface-subtle">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-sm font-semibold text-content truncate">
                      {selectedPipeline.name}
                    </h2>
                    {selectedPipeline.isDefault && (
                      <Badge variant="success" className="text-[10px]">
                        Default
                      </Badge>
                    )}
                    <Badge variant="default" className="text-[10px]">
                      {selectedPipeline.dealCount ?? 0} active{' '}
                      {(selectedPipeline.dealCount ?? 0) === 1 ? 'deal' : 'deals'}
                    </Badge>
                  </div>
                  {selectedPipeline.description && (
                    <p className="text-xs text-content-muted mt-0.5">
                      {selectedPipeline.description}
                    </p>
                  )}
                </div>

                {canEdit && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      setStageDialog({ open: true, mode: 'create', stageId: null })
                    }
                    className="gap-1.5 shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add stage</span>
                  </Button>
                )}
              </div>

              <StageEditorList
                pipelineId={selectedPipeline.id}
                stages={displayedStages}
                canEdit={canEdit}
                isReordering={isReorderingStages}
                movedStageId={movedStageId}
                onMoveStage={handleMoveStage}
                onEditStage={(stage) =>
                  setStageDialog({
                    open: true,
                    mode: 'edit',
                    stageId: stage.id,
                  })
                }
                onArchiveStage={(stage) => setArchiveStageId(stage.id)}
              />
            </section>
          )}
        </div>
      )}

      {/* Pipeline Create / Edit Modal */}
      <PipelineDialog
        open={pipelineDialog.open}
        onOpenChange={(open) =>
          setPipelineDialog((prev) => ({ ...prev, open }))
        }
        mode={pipelineDialog.mode}
        pipeline={editingPipeline}
        onCreate={createPipeline}
        onUpdate={updatePipeline}
        onRefresh={handleRefresh}
      />

      {/* Stage Create / Edit Modal */}
      {selectedPipeline && (
        <StageDialog
          open={stageDialog.open}
          onOpenChange={(open) =>
            setStageDialog((prev) => ({ ...prev, open }))
          }
          mode={stageDialog.mode}
          pipelineId={selectedPipeline.id}
          pipelineName={selectedPipeline.name}
          existingStages={activeStages}
          stage={editingStage}
          onCreate={createStage}
          onUpdate={updateStage}
          onRefresh={handleRefresh}
        />
      )}

      {/* Archive Pipeline Modal */}
      <ArchivePipelineDialog
        open={Boolean(archivePipelineTarget)}
        onOpenChange={(open) => !open && setArchivePipelineId(null)}
        pipeline={archivePipelineTarget}
        allPipelines={pipelines}
        onArchive={archivePipeline}
        onRefresh={handleRefresh}
      />

      {/* Archive Stage Modal */}
      {selectedPipeline && (
        <ArchiveStageDialog
          open={Boolean(archiveStageTarget)}
          onOpenChange={(open) => !open && setArchiveStageId(null)}
          pipelineId={selectedPipeline.id}
          pipelineName={selectedPipeline.name}
          stage={archiveStageTarget}
          allStages={activeStages}
          onArchive={archiveStage}
          onRefresh={handleRefresh}
        />
      )}
    </div>
  );
}

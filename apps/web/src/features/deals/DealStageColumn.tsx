import React from 'react';
import { useDroppable } from '@dnd-kit/core';
import { AlertCircle, Plus, RefreshCw } from 'lucide-react';
import { DealResponse, PipelineStageResponse } from '@crm/shared';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { cn } from '../../lib/utils';
import { getStageColorMeta } from '../pipelines/stage-colors';
import { DealCard } from './DealCard';
import { parseDealErrorMessage, useStageDealsColumn } from './use-deals';

interface DealStageColumnProps {
  workspaceId: string;
  workspaceSlug: string;
  pipelineId: string;
  stage: PipelineStageResponse;
  allStages: PipelineStageResponse[];
  search: string;
  filters?: Array<{ field: string; op: string; value?: unknown }>;
  isDealMoving: (dealId: string) => boolean;
  onMoveToStage: (deal: DealResponse, targetStage: PipelineStageResponse) => void;
  onAddDealInStage: (stageId: string) => void;
}

export function DealStageColumn({
  workspaceId,
  workspaceSlug,
  pipelineId,
  stage,
  allStages,
  search,
  filters = [],
  isDealMoving,
  onMoveToStage,
  onAddDealInStage,
}: DealStageColumnProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: stage.id,
    data: { stage },
  });

  const {
    deals,
    totalCount,
    isLoading,
    isError,
    error,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useStageDealsColumn({
    workspaceId,
    pipelineId,
    stageId: stage.id,
    search,
    filters,
  });

  const colorMeta = getStageColorMeta(stage.color);
  const remainingCount = Math.max(0, totalCount - deals.length);

  return (
    <section
      ref={setNodeRef}
      data-stage-column-id={stage.id}
      aria-label={`${stage.name} stage`}
      className={cn(
        'flex w-72 shrink-0 flex-col rounded-lg border border-stroke bg-surface-subtle transition-colors max-h-[calc(100vh-190px)]',
        isOver && 'border-accent bg-accent-subtle/40 ring-1 ring-accent/40',
      )}
    >
      {/* Column Header */}
      <div className="flex items-center justify-between gap-2 border-b border-stroke px-3 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={cn('h-2.5 w-2.5 rounded-full shrink-0', colorMeta.dotClass)}
          />
          <h2 className="text-xs font-semibold text-content truncate">
            {stage.name}
          </h2>
          <span
            data-testid={`stage-count-${stage.id}`}
            aria-label={`${totalCount} deals in ${stage.name}`}
            className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-surface-muted px-1.5 text-[11px] font-mono font-medium text-content-muted"
          >
            {totalCount}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <span
            data-testid={`stage-probability-${stage.id}`}
            className="text-[10px] font-mono text-content-faint dark:text-content-muted"
          >
            {stage.probability}%
          </span>
          <button
            type="button"
            onClick={() => onAddDealInStage(stage.id)}
            aria-label={`Add deal to ${stage.name}`}
            title={`Add deal to ${stage.name}`}
            className="flex h-7 w-7 items-center justify-center rounded text-content-faint hover:bg-surface-hover hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Column Body */}
      <div className="flex-1 overflow-y-auto p-2 space-y-2 min-h-[120px]">
        {isLoading ? (
          <div className="space-y-2" aria-label={`Loading ${stage.name} deals`}>
            <Skeleton className="h-20 w-full rounded-md" />
            <Skeleton className="h-20 w-full rounded-md" />
          </div>
        ) : isError && deals.length === 0 ? (
          <div
            role="alert"
            className="rounded border border-danger/30 bg-danger-subtle p-2.5 text-xs text-danger space-y-2"
          >
            <div className="flex items-start gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>
                {parseDealErrorMessage(error, 'Failed to load stage deals').message}
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void refetch()}
              className="h-7 gap-1 text-[11px]"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Retry</span>
            </Button>
          </div>
        ) : deals.length === 0 ? (
          <div className="flex h-24 items-center justify-center rounded border border-dashed border-stroke/80 px-3 text-center text-[11px] text-content-faint dark:text-content-muted">
            {search.trim()
              ? 'No matching deals in this stage'
              : 'No deals — drag a card here or add one'}
          </div>
        ) : (
          <>
            {deals.map((deal) => (
              <DealCard
                key={deal.id}
                deal={deal}
                stages={allStages}
                workspaceSlug={workspaceSlug}
                isMoving={isDealMoving(deal.id)}
                onMoveToStage={onMoveToStage}
              />
            ))}

            {hasNextPage && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                isLoading={isFetchingNextPage}
                disabled={isFetchingNextPage}
                onClick={() => void fetchNextPage()}
                className="w-full h-7 text-[11px]"
              >
                {remainingCount > 0
                  ? `Load more (${remainingCount} remaining)`
                  : 'Load more'}
              </Button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

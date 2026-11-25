import React, { useState } from 'react';
import { ArrowRightLeft, Check } from 'lucide-react';
import {
  DealResponse,
  PipelineResponse,
  PipelineStageResponse,
} from '@crm/shared';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';
import { getStageColorMeta } from '../pipelines/stage-colors';

interface DealStageProgressBarProps {
  deal: DealResponse;
  pipelines: PipelineResponse[];
  isPending?: boolean;
  onSelectStage: (params: {
    targetStage: PipelineStageResponse;
    targetPipelineId: string;
    targetPipelineName?: string;
  }) => void;
}

export function DealStageProgressBar({
  deal,
  pipelines,
  isPending = false,
  onSelectStage,
}: DealStageProgressBarProps) {
  const [switchingPipeline, setSwitchingPipeline] = useState(false);

  const currentPipeline =
    pipelines.find((p) => p.id === deal.pipelineId) ?? null;

  const stages: PipelineStageResponse[] = currentPipeline?.stages?.length
    ? currentPipeline.stages
    : deal.stage
      ? [
          {
            id: deal.stage.id,
            workspaceId: deal.workspaceId,
            pipelineId: deal.pipelineId,
            name: deal.stage.name,
            description: null,
            position: deal.stage.position,
            color: deal.stage.color,
            stageType: deal.stage.stageType,
            probability: deal.stage.probability,
            createdAt: deal.createdAt,
            updatedAt: deal.updatedAt,
          },
        ]
      : [];

  const currentIndex = stages.findIndex((s) => s.id === deal.stageId);
  const currentIsLost = deal.stage?.stageType === 'lost';
  const otherPipelines = pipelines.filter(
    (p) => p.id !== deal.pipelineId && (p.stages?.length ?? 0) > 0,
  );

  return (
    <section
      aria-label="Deal pipeline stages"
      className="rounded-lg border border-stroke bg-surface p-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-content-muted uppercase tracking-wider text-[11px]">
            Pipeline
          </span>
          <span className="font-medium text-content">
            {deal.pipeline?.name ?? currentPipeline?.name ?? 'Pipeline'}
          </span>
        </div>

        {otherPipelines.length > 0 && (
          <DropdownMenu
            open={switchingPipeline}
            onOpenChange={setSwitchingPipeline}
          >
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isPending}
                className="h-7 gap-1.5 text-[11px]"
              >
                <ArrowRightLeft className="h-3 w-3" />
                <span>Switch pipeline</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60 max-h-72 overflow-y-auto">
              <DropdownMenuLabel>Move to another pipeline</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {otherPipelines.map((pipeline) => {
                const firstStage = pipeline.stages?.[0];
                if (!firstStage) return null;
                return (
                  <DropdownMenuItem
                    key={pipeline.id}
                    disabled={isPending}
                    onSelect={() =>
                      onSelectStage({
                        targetStage: firstStage,
                        targetPipelineId: pipeline.id,
                        targetPipelineName: pipeline.name,
                      })
                    }
                    className="flex flex-col items-start gap-0.5"
                  >
                    <span className="font-medium text-content">{pipeline.name}</span>
                    <span className="text-[10px] text-content-muted">
                      Enter at {firstStage.name} ({firstStage.probability}%)
                    </span>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {stages.length === 0 ? (
        <p className="text-xs text-content-muted">No stages configured.</p>
      ) : (
        <div
          role="list"
          className="flex items-stretch gap-1.5 overflow-x-auto pb-1"
        >
          {stages.map((stage, idx) => {
            const isCurrent = stage.id === deal.stageId;
            const isCompleted =
              !currentIsLost &&
              currentIndex !== -1 &&
              idx < currentIndex &&
              stage.stageType !== 'lost';
            const colorMeta = getStageColorMeta(stage.color);

            return (
              <div key={stage.id} role="listitem" className="flex-1 min-w-[120px]">
                <button
                  type="button"
                  data-stage-step-id={stage.id}
                  disabled={isPending || isCurrent}
                  aria-current={isCurrent ? 'step' : undefined}
                  onClick={() =>
                    onSelectStage({
                      targetStage: stage,
                      targetPipelineId: stage.pipelineId,
                      targetPipelineName:
                        currentPipeline?.name ?? deal.pipeline?.name,
                    })
                  }
                  className={cn(
                    'flex h-full min-h-[36px] w-full items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-left text-xs transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                    isCurrent
                      ? 'border-accent bg-accent-subtle/60 text-content font-semibold cursor-default'
                      : isCompleted
                        ? 'border-stroke bg-surface-subtle text-content hover:border-stroke-hover hover:bg-surface-hover'
                        : 'border-stroke bg-surface text-content-muted hover:border-stroke-hover hover:bg-surface-hover hover:text-content',
                    isPending && !isCurrent && 'opacity-60 cursor-not-allowed',
                  )}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    {isCompleted ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-accent" />
                    ) : (
                      <span
                        className={cn(
                          'h-2 w-2 rounded-full shrink-0',
                          colorMeta.dotClass,
                        )}
                      />
                    )}
                    <span className="truncate">{stage.name}</span>
                  </span>
                  <span className="text-[10px] font-mono text-content-faint dark:text-content-muted shrink-0">
                    {stage.probability}%
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

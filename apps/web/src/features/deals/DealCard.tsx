import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useDraggable } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowRightLeft,
  Building2,
  Calendar,
  ExternalLink,
  GripVertical,
  Loader2,
  MoreHorizontal,
  User,
} from 'lucide-react';
import { DealResponse, PipelineStageResponse } from '@crm/shared';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { Avatar } from '../../components/ui/avatar';
import { cn } from '../../lib/utils';
import { getStageColorMeta } from '../pipelines/stage-colors';
import {
  formatDealCurrency,
  formatExpectedCloseDate,
} from './deal-formatters';

interface DealCardProps {
  deal: DealResponse;
  stages: PipelineStageResponse[];
  workspaceSlug?: string;
  isMoving?: boolean;
  isOverlay?: boolean;
  onMoveToStage: (deal: DealResponse, targetStage: PipelineStageResponse) => void;
}

export function DealCard({
  deal,
  stages,
  workspaceSlug,
  isMoving = false,
  isOverlay = false,
  onMoveToStage,
}: DealCardProps) {
  const navigate = useNavigate();
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({
      id: deal.id,
      data: { deal },
      disabled: isMoving || isOverlay,
    });

  const style = transform
    ? {
        transform: CSS.Translate.toString(transform),
      }
    : undefined;

  const formattedAmount = formatDealCurrency(deal.amount, deal.currency);
  const formattedCloseDate = formatExpectedCloseDate(deal.expectedCloseDate);
  const primaryContact =
    deal.contacts?.find((c) => c.isPrimary) ?? deal.contacts?.[0] ?? null;

  return (
    <article
      ref={isOverlay ? undefined : setNodeRef}
      style={isOverlay ? undefined : style}
      data-deal-id={deal.id}
      className={cn(
        'group relative rounded-md border border-stroke bg-surface p-3 text-xs transition-colors',
        isOverlay
          ? 'shadow-modal ring-2 ring-accent/50 cursor-grabbing rotate-[0.5deg]'
          : 'shadow-card hover:border-stroke-hover',
        isDragging && !isOverlay && 'opacity-35',
        isMoving && !isDragging && 'opacity-70',
      )}
    >
      <div className="flex items-start justify-between gap-1.5">
        <div className="flex items-start gap-1.5 min-w-0">
          {!isOverlay ? (
            <button
              type="button"
              data-deal-drag-handle={deal.id}
              aria-label={`Drag deal ${deal.name}`}
              title="Drag to move deal"
              disabled={isMoving}
              {...attributes}
              {...listeners}
              className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded text-content-faint hover:bg-surface-hover hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-grab active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-50"
            >
              <GripVertical className="h-3.5 w-3.5" />
            </button>
          ) : (
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center text-content-faint">
              <GripVertical className="h-3.5 w-3.5" />
            </span>
          )}

          <h3 className="pt-0.5 font-medium text-content leading-snug break-words min-w-0">
            {workspaceSlug && !isOverlay ? (
              <Link
                to={`/w/${workspaceSlug}/deals/${deal.id}`}
                className="rounded hover:text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {deal.name}
              </Link>
            ) : (
              deal.name
            )}
          </h3>
        </div>

        {!isOverlay && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`Deal actions for ${deal.name}`}
                title="Deal actions"
                disabled={isMoving}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-content-faint hover:bg-surface-hover hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
              >
                {isMoving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                ) : (
                  <MoreHorizontal className="h-3.5 w-3.5" />
                )}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {workspaceSlug && (
                <>
                  <DropdownMenuItem
                    onSelect={() => navigate(`/w/${workspaceSlug}/deals/${deal.id}`)}
                    className="flex items-center gap-2"
                  >
                    <ExternalLink className="h-3 w-3 text-content-faint" />
                    <span>View details</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuLabel className="flex items-center gap-1.5">
                <ArrowRightLeft className="h-3 w-3 text-content-faint" />
                <span>Move to stage</span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {stages.map((stage) => {
                const isCurrent = stage.id === deal.stageId;
                const colorMeta = getStageColorMeta(stage.color);
                return (
                  <DropdownMenuItem
                    key={stage.id}
                    disabled={isCurrent || isMoving}
                    onSelect={() => {
                      if (!isCurrent) {
                        onMoveToStage(deal, stage);
                      }
                    }}
                    className="flex items-center justify-between"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <span
                        className={cn(
                          'h-2 w-2 rounded-full shrink-0',
                          colorMeta.dotClass,
                        )}
                      />
                      <span className="truncate">{stage.name}</span>
                    </span>
                    {isCurrent && (
                      <span className="text-[10px] text-content-faint">
                        Current
                      </span>
                    )}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Monetary amount */}
      <div className="mt-1.5 flex items-center gap-1.5">
        <span className="font-mono font-medium text-content">
          {formattedAmount}
        </span>
        {deal.amount !== null && (
          <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] font-mono text-content-faint dark:text-content-muted">
            {deal.currency}
          </span>
        )}
      </div>

      {/* Metadata footer */}
      {(deal.company || formattedCloseDate || primaryContact || deal.owner) && (
        <div className="mt-2.5 flex flex-col gap-1 border-t border-stroke/60 pt-2 text-[11px] text-content-muted">
          {deal.company && (
            <div className="flex items-center gap-1.5 truncate">
              <Building2 className="h-3 w-3 shrink-0 text-content-faint" />
              <span className="truncate">{deal.company.name}</span>
            </div>
          )}

          {primaryContact && (
            <div className="flex items-center gap-1.5 truncate">
              <User className="h-3 w-3 shrink-0 text-content-faint" />
              <span className="truncate">
                {primaryContact.firstName}
                {primaryContact.lastName ? ` ${primaryContact.lastName}` : ''}
              </span>
            </div>
          )}

          {(formattedCloseDate || deal.owner) && (
            <div className="flex items-center justify-between gap-2 pt-0.5">
              {formattedCloseDate ? (
                <span className="inline-flex items-center gap-1 text-content-faint dark:text-content-muted">
                  <Calendar className="h-3 w-3 shrink-0" />
                  <span>{formattedCloseDate}</span>
                </span>
              ) : (
                <span />
              )}

              {deal.owner && (
                <span
                  className="inline-flex items-center gap-1 text-content-muted truncate max-w-[120px]"
                  title={`Owner: ${deal.owner.name}`}
                >
                  <Avatar name={deal.owner.name} className="h-4 w-4 text-[9px]" />
                  <span className="truncate">{deal.owner.name}</span>
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

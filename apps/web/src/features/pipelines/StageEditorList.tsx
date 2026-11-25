import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { Archive, ArrowDown, ArrowUp, Edit2 } from 'lucide-react';
import { PipelineStageResponse } from '@crm/shared';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';
import { getStageColorMeta } from './stage-colors';

const STAGE_TYPE_LABEL: Record<PipelineStageResponse['stageType'], string> = {
  open: 'Open',
  won: 'Won',
  lost: 'Lost',
};

const FLIP_DURATION_MS = 220;
const FLIP_EASING = 'cubic-bezier(0.2, 0, 0, 1)';
const MIN_FLIP_DELTA_PX = 2;

function measureLayoutTop(el: HTMLDivElement): number {
  // Prefer offsetTop relative to the positioned [role="list"] container:
  // unlike getBoundingClientRect().top, offsetTop reflects pure layout
  // geometry and ignores active CSS/WAAPI transforms and ancestor scrolling.
  if (el.offsetParent !== null || el.offsetTop !== 0) {
    return el.offsetTop;
  }
  return el.getBoundingClientRect().top;
}

function readCurrentTranslateY(el: HTMLDivElement): number {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return 0;
  }
  const transform = window.getComputedStyle(el).transform;
  if (!transform || transform === 'none') {
    return 0;
  }
  if (typeof DOMMatrixReadOnly === 'function') {
    try {
      return new DOMMatrixReadOnly(transform).m42;
    } catch {
      return 0;
    }
  }
  const match = transform.match(/matrix\([^,]+,[^,]+,[^,]+,[^,]+,[^,]+,\s*([^)]+)\)/);
  return match ? Number.parseFloat(match[1] ?? '0') || 0 : 0;
}

interface StageEditorListProps {
  pipelineId: string;
  stages: PipelineStageResponse[];
  canEdit: boolean;
  isReordering: boolean;
  movedStageId: string | null;
  onMoveStage: (index: number, direction: 'up' | 'down') => void;
  onEditStage: (stage: PipelineStageResponse) => void;
  onArchiveStage: (stage: PipelineStageResponse) => void;
}

/**
 * Renders the ordered stages for a pipeline with FLIP transform animations
 * strictly on rows whose layout position changes, leaving unrelated rows stationary.
 */
export function StageEditorList({
  pipelineId,
  stages,
  canEdit,
  isReordering,
  movedStageId,
  onMoveStage,
  onEditStage,
  onArchiveStage,
}: StageEditorListProps) {
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevTopsRef = useRef<Map<string, number>>(new Map());
  const prevOrderKeyRef = useRef<string>('');
  const animationsRef = useRef<Map<string, Animation>>(new Map());
  const upButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const downButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const lastPipelineIdRef = useRef<string>(pipelineId);
  const pendingFocusRef = useRef<{
    stageId: string;
    button: 'up' | 'down';
  } | null>(null);

  const stageOrderKey = stages.map((stage) => stage.id).join(',');

  // Clear stale snapshots and animations when switching between pipelines
  if (lastPipelineIdRef.current !== pipelineId) {
    lastPipelineIdRef.current = pipelineId;
    for (const anim of animationsRef.current.values()) {
      anim.cancel();
    }
    animationsRef.current.clear();
    prevTopsRef.current.clear();
    prevOrderKeyRef.current = '';
    pendingFocusRef.current = null;
  }

  useEffect(() => {
    const activeAnimations = animationsRef.current;
    return () => {
      for (const anim of activeAnimations.values()) {
        anim.cancel();
      }
      activeAnimations.clear();
    };
  }, []);

  useEffect(() => {
    if (isReordering || !pendingFocusRef.current) return;
    const { stageId, button } = pendingFocusRef.current;
    pendingFocusRef.current = null;
    const target =
      button === 'up'
        ? upButtonRefs.current.get(stageId)
        : downButtonRefs.current.get(stageId);
    if (target && !target.disabled) {
      target.focus({ preventScroll: true });
    }
  }, [isReordering, stageOrderKey]);

  useLayoutEffect(() => {
    const currentTops = new Map<string, number>();
    for (const stage of stages) {
      const el = rowRefs.current.get(stage.id);
      if (el) {
        currentTops.set(stage.id, measureLayoutTop(el));
      }
    }

    const prevOrderKey = prevOrderKeyRef.current;
    prevOrderKeyRef.current = stageOrderKey;

    const prevTops = prevTopsRef.current;
    prevTopsRef.current = currentTops;

    // Only animate when the exact set of stages in this pipeline is reordered.
    // Cache syncs, optimistic-to-server handoffs, background refetches, and
    // row highlight updates keep the same stageOrderKey and must not touch rows.
    if (!prevOrderKey || prevOrderKey === stageOrderKey) {
      return;
    }

    const isPermutation =
      prevTops.size === stages.length &&
      stages.every((stage) => prevTops.has(stage.id));
    if (!isPermutation) {
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      for (const anim of animationsRef.current.values()) {
        anim.cancel();
      }
      animationsRef.current.clear();
      return;
    }

    for (const stage of stages) {
      const el = rowRefs.current.get(stage.id);
      if (!el) continue;

      const prevTop = prevTops.get(stage.id);
      const currentTop = currentTops.get(stage.id);
      if (prevTop === undefined || currentTop === undefined) continue;

      const runningAnim = animationsRef.current.get(stage.id);
      const inFlightOffset = runningAnim ? readCurrentTranslateY(el) : 0;
      const deltaY = prevTop + inFlightOffset - currentTop;

      if (Math.abs(deltaY) < MIN_FLIP_DELTA_PX) {
        continue;
      }

      if (runningAnim) {
        runningAnim.cancel();
        animationsRef.current.delete(stage.id);
      }

      if (typeof el.animate !== 'function') {
        continue;
      }

      const anim = el.animate(
        [
          { transform: `translateY(${deltaY}px)` },
          { transform: 'translateY(0)' },
        ],
        {
          duration: FLIP_DURATION_MS,
          easing: FLIP_EASING,
        },
      );

      if (!anim) continue;

      animationsRef.current.set(stage.id, anim);
      const cleanup = () => {
        if (animationsRef.current.get(stage.id) === anim) {
          animationsRef.current.delete(stage.id);
        }
      };
      anim.onfinish = cleanup;
      anim.oncancel = cleanup;
    }
  }, [pipelineId, stageOrderKey, stages]);

  const handleMoveClick = (
    event: React.MouseEvent<HTMLButtonElement>,
    stage: PipelineStageResponse,
    idx: number,
    direction: 'up' | 'down',
  ) => {
    const nextIdx = direction === 'up' ? idx - 1 : idx + 1;
    // Keep keyboard focus attached to a valid control on the moved row when hitting a boundary,
    // or restore focus on keyboard-activated moves (detail === 0) once reordering finishes.
    if (direction === 'up' && nextIdx === 0) {
      pendingFocusRef.current = { stageId: stage.id, button: 'down' };
    } else if (direction === 'down' && nextIdx === stages.length - 1) {
      pendingFocusRef.current = { stageId: stage.id, button: 'up' };
    } else if (event.detail === 0) {
      pendingFocusRef.current = { stageId: stage.id, button: direction };
    } else {
      pendingFocusRef.current = null;
    }
    onMoveStage(idx, direction);
  };

  if (stages.length === 0) {
    return (
      <div className="p-6 text-center text-xs text-content-muted">
        No active stages in this pipeline.
      </div>
    );
  }

  return (
    <div className="relative divide-y divide-stroke" role="list">
      {stages.map((stage, idx) => {
        const colorMeta = getStageColorMeta(stage.color);
        const isFirst = idx === 0;
        const isLast = idx === stages.length - 1;
        const isRecentlyMoved = movedStageId === stage.id;

        return (
          <div
            key={stage.id}
            role="listitem"
            data-stage-id={stage.id}
            ref={(node) => {
              if (node) {
                rowRefs.current.set(stage.id, node);
              } else {
                rowRefs.current.delete(stage.id);
              }
            }}
            className={cn(
              'flex items-center justify-between gap-3 px-4 py-2.5 text-xs transition-colors duration-200',
              isRecentlyMoved
                ? 'bg-accent-subtle/60'
                : 'hover:bg-surface-subtle',
            )}
          >
            <div className="flex items-center gap-3 min-w-0">
              {canEdit && (
                <div className="flex flex-col gap-0.5 text-content-faint shrink-0">
                  <button
                    ref={(node) => {
                      if (node) {
                        upButtonRefs.current.set(stage.id, node);
                      } else {
                        upButtonRefs.current.delete(stage.id);
                      }
                    }}
                    type="button"
                    onClick={(event) => handleMoveClick(event, stage, idx, 'up')}
                    disabled={isFirst || isReordering}
                    aria-label={`Move stage ${stage.name} up`}
                    title="Move stage up"
                    className={cn(
                      'p-0.5 rounded hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed',
                      isFirst ? 'disabled:opacity-25' : 'disabled:opacity-75',
                    )}
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    ref={(node) => {
                      if (node) {
                        downButtonRefs.current.set(stage.id, node);
                      } else {
                        downButtonRefs.current.delete(stage.id);
                      }
                    }}
                    type="button"
                    onClick={(event) => handleMoveClick(event, stage, idx, 'down')}
                    disabled={isLast || isReordering}
                    aria-label={`Move stage ${stage.name} down`}
                    title="Move stage down"
                    className={cn(
                      'p-0.5 rounded hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed',
                      isLast ? 'disabled:opacity-25' : 'disabled:opacity-75',
                    )}
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                </div>
              )}

              <span
                className="w-5 text-center text-[11px] font-mono text-content-faint shrink-0"
                aria-hidden="true"
              >
                {idx + 1}
              </span>

              <span
                className={cn(
                  'h-2.5 w-2.5 rounded-full shrink-0',
                  colorMeta.dotClass,
                )}
                title={`Color: ${colorMeta.label}`}
              />

              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium text-content truncate">
                    {stage.name}
                  </span>
                </div>
                {stage.description && (
                  <p className="text-[11px] text-content-muted truncate max-w-md mt-0.5">
                    {stage.description}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <span
                className={cn(
                  'inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider',
                  colorMeta.badgeClass,
                )}
              >
                {STAGE_TYPE_LABEL[stage.stageType]}
              </span>

              <span className="w-10 text-right font-mono text-[11px] text-content-muted">
                {stage.probability}%
              </span>

              {canEdit && (
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={() => onEditStage(stage)}
                    aria-label={`Edit stage ${stage.name}`}
                    title="Edit stage"
                    className="h-7 w-7 text-content-muted hover:text-content"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={() => onArchiveStage(stage)}
                    aria-label={`Archive stage ${stage.name}`}
                    title="Archive stage"
                    className="h-7 w-7 text-content-muted hover:text-danger"
                  >
                    <Archive className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

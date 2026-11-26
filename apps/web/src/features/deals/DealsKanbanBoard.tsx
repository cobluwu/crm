import React, { useState } from 'react';
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  KeyboardCoordinateGetter,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { DealResponse, PipelineStageResponse } from '@crm/shared';
import { DealCard } from './DealCard';
import { DealStageColumn } from './DealStageColumn';

/**
 * Custom keyboard coordinate getter for horizontal Kanban columns:
 * moves the dragged card cleanly to the adjacent stage column on a single
 * ArrowLeft / ArrowRight keypress instead of 25px increments.
 */
const stageKeyboardCoordinates: KeyboardCoordinateGetter = (
  event,
  { currentCoordinates, context },
) => {
  const { key } = event;
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    return {
      x: currentCoordinates.x,
      y: currentCoordinates.y + (key === 'ArrowDown' ? 25 : -25),
    };
  }
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') {
    return undefined;
  }

  const columns: Array<{ id: string; left: number; width: number }> = [];
  for (const container of context.droppableContainers.getEnabled()) {
    const rect = context.droppableRects.get(container.id);
    if (rect) {
      columns.push({
        id: String(container.id),
        left: rect.left,
        width: rect.width,
      });
    }
  }
  if (columns.length === 0) return undefined;

  columns.sort((a, b) => a.left - b.left);

  const activeWidth = context.active?.rect.current.initial?.width ?? 0;
  const currentCenterX = currentCoordinates.x + activeWidth / 2;

  let currentIdx = columns.findIndex(
    (col) => currentCenterX >= col.left && currentCenterX <= col.left + col.width,
  );
  if (currentIdx === -1) {
    let bestDist = Infinity;
    columns.forEach((col, idx) => {
      const dist = Math.abs(col.left + col.width / 2 - currentCenterX);
      if (dist < bestDist) {
        bestDist = dist;
        currentIdx = idx;
      }
    });
  }

  const nextIdx =
    key === 'ArrowRight'
      ? Math.min(columns.length - 1, currentIdx + 1)
      : Math.max(0, currentIdx - 1);

  const targetCol = columns[nextIdx];
  if (!targetCol) return undefined;

  return {
    x: targetCol.left + Math.max(0, (targetCol.width - activeWidth) / 2),
    y: currentCoordinates.y,
  };
};

interface DealsKanbanBoardProps {
  workspaceId: string;
  workspaceSlug: string;
  pipelineId: string;
  stages: PipelineStageResponse[];
  search: string;
  filters?: Array<{ field: string; op: string; value?: unknown }>;
  isDealMoving: (dealId: string) => boolean;
  onMoveDeal: (deal: DealResponse, targetStage: PipelineStageResponse) => void;
  onAddDealInStage: (stageId: string) => void;
}

export function DealsKanbanBoard({
  workspaceId,
  workspaceSlug,
  pipelineId,
  stages,
  search,
  filters = [],
  isDealMoving,
  onMoveDeal,
  onAddDealInStage,
}: DealsKanbanBoardProps) {
  const [activeDeal, setActiveDeal] = useState<DealResponse | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: stageKeyboardCoordinates,
    }),
  );

  const handleDragStart = (event: DragStartEvent) => {
    const deal = event.active.data.current?.['deal'] as DealResponse | undefined;
    if (deal) {
      setActiveDeal(deal);
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const draggedDeal =
      (event.active.data.current?.['deal'] as DealResponse | undefined) ??
      activeDeal;
    setActiveDeal(null);

    if (!draggedDeal || !event.over) {
      return;
    }

    const overStageId = String(event.over.id);
    const targetStage = stages.find((s) => s.id === overStageId);
    if (!targetStage || targetStage.id === draggedDeal.stageId) {
      return;
    }

    onMoveDeal(draggedDeal, targetStage);
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveDeal(null)}
    >
      <div
        className="flex gap-4 overflow-x-auto pb-3 items-start"
        aria-label="Deals pipeline board"
      >
        {stages.map((stage) => (
          <DealStageColumn
            key={stage.id}
            workspaceId={workspaceId}
            workspaceSlug={workspaceSlug}
            pipelineId={pipelineId}
            stage={stage}
            allStages={stages}
            search={search}
            filters={filters}
            isDealMoving={isDealMoving}
            onMoveToStage={onMoveDeal}
            onAddDealInStage={onAddDealInStage}
          />
        ))}
      </div>

      <DragOverlay dropAnimation={null}>
        {activeDeal ? (
          <div className="w-68">
            <DealCard
              deal={activeDeal}
              stages={stages}
              isOverlay
              onMoveToStage={() => undefined}
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

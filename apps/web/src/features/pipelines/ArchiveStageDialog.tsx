import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  ArchivePipelineStageResponse,
  DeletePipelineStageInput,
  PipelineStageResponse,
  deletePipelineStageSchema,
} from '@crm/shared';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Button } from '../../components/ui/button';
import { parsePipelineError, toIsoTimestamp } from './use-pipelines';

interface ArchiveStageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pipelineId: string;
  pipelineName: string;
  stage: PipelineStageResponse | null;
  allStages: PipelineStageResponse[];
  onArchive: (args: {
    pipelineId: string;
    stageId: string;
    input: DeletePipelineStageInput;
  }) => Promise<ArchivePipelineStageResponse>;
  onRefresh: () => Promise<void>;
  isMutating?: boolean;
}

export function ArchiveStageDialog({
  open,
  onOpenChange,
  pipelineId,
  pipelineName,
  stage,
  allStages,
  onArchive,
  onRefresh,
  isMutating = false,
}: ArchiveStageDialogProps) {
  const otherStages = stage ? allStages.filter((s) => s.id !== stage.id) : [];

  const [reassignToStageId, setReassignToStageId] = useState('');
  const [requiresReassignment, setRequiresReassignment] = useState(false);
  const [activeDealCount, setActiveDealCount] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staleConflict, setStaleConflict] = useState(false);
  const initKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !stage) {
      initKeyRef.current = null;
      return;
    }
    if (initKeyRef.current === stage.id) return;
    initKeyRef.current = stage.id;

    setReassignToStageId('');
    setRequiresReassignment(false);
    setActiveDealCount(null);
    setSubmitting(false);
    setError(null);
    setStaleConflict(false);
  }, [open, stage]);

  if (!stage) return null;

  const busy = submitting || isMutating;
  const isLastStage = otherStages.length === 0;

  const handleRefresh = async () => {
    await onRefresh();
    setStaleConflict(false);
    setError(null);
  };

  const handleConfirmArchive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || isLastStage) return;
    setError(null);
    setStaleConflict(false);

    if (requiresReassignment && !reassignToStageId) {
      setError('Please select a destination stage in this pipeline for active deals.');
      return;
    }

    const parsed = deletePipelineStageSchema.safeParse({
      expected_updated_at: toIsoTimestamp(stage.updatedAt),
      ...(reassignToStageId ? { reassign_to_stage_id: reassignToStageId } : {}),
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'Invalid archive options');
      return;
    }

    setSubmitting(true);
    try {
      await onArchive({
        pipelineId,
        stageId: stage.id,
        input: parsed.data,
      });
      onOpenChange(false);
    } catch (err) {
      const parsedErr = parsePipelineError(err, 'Failed to archive stage');
      if (parsedErr.reason === 'STAGE_IN_USE') {
        const count = parsedErr.activeDealCount ?? 1;
        setRequiresReassignment(true);
        setActiveDealCount(count);
        if (!reassignToStageId && otherStages[0]) {
          setReassignToStageId(otherStages[0].id);
        }
        setError(
          `This stage currently has ${count} active ${
            count === 1 ? 'deal' : 'deals'
          }. Select a destination stage below and confirm archival.`,
        );
      } else {
        setError(parsedErr.message);
        if (parsedErr.isStaleConflict) {
          setStaleConflict(true);
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>Archive Stage</DialogTitle>
          <DialogDescription>
            Archive "{stage.name}" from "{pipelineName}". Historical timeline entries remain intact.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleConfirmArchive} className="space-y-4 py-1">
          {isLastStage && (
            <div
              role="alert"
              className="rounded border border-danger/40 bg-danger-subtle p-3 text-xs text-danger flex items-start gap-2"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                A pipeline must retain at least one active stage. Add another stage before archiving this one.
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded border border-danger/40 bg-danger-subtle p-2.5 text-xs text-danger space-y-2"
            >
              <p className="font-medium">{error}</p>
              {staleConflict && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleRefresh}
                  disabled={busy}
                >
                  Refresh stage data
                </Button>
              )}
            </div>
          )}

          {!isLastStage && (
            <div className="space-y-1.5 rounded border border-stroke bg-surface-subtle p-3">
              <label
                htmlFor="reassign-stage"
                className="text-xs font-medium text-content block"
              >
                {requiresReassignment
                  ? `Reassign ${activeDealCount ?? ''} Active Deals To *`
                  : 'Reassign Active Deals To (if any)'}
              </label>
              <select
                id="reassign-stage"
                value={reassignToStageId}
                onChange={(e) => setReassignToStageId(e.target.value)}
                required={requiresReassignment}
                className="h-8 w-full rounded border border-stroke bg-surface px-2.5 text-xs text-content outline-none focus:border-accent"
              >
                <option value="">
                  {requiresReassignment
                    ? 'Select destination stage...'
                    : 'No reassignment (fail if deals exist)'}
                </option>
                {otherStages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.stageType}, {s.probability}%)
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-content-muted">
                Active deals moved during archival get updated stage history automatically.
              </p>
            </div>
          )}

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="danger"
              size="sm"
              disabled={busy || isLastStage}
              isLoading={busy}
            >
              Archive Stage
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

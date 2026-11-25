import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  ArchivePipelineResponse,
  DeletePipelineInput,
  PipelineResponse,
  deletePipelineSchema,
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

interface ArchivePipelineDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pipeline: PipelineResponse | null;
  allPipelines: PipelineResponse[];
  onArchive: (args: {
    id: string;
    input: DeletePipelineInput;
  }) => Promise<ArchivePipelineResponse>;
  onRefresh: () => Promise<void>;
  isMutating?: boolean;
}

export function ArchivePipelineDialog({
  open,
  onOpenChange,
  pipeline,
  allPipelines,
  onArchive,
  onRefresh,
  isMutating = false,
}: ArchivePipelineDialogProps) {
  const otherPipelines = pipeline
    ? allPipelines.filter((p) => p.id !== pipeline.id)
    : [];
  const otherPipelinesWithStages = otherPipelines.filter(
    (p) => (p.stages?.length ?? 0) > 0,
  );

  const [newDefaultPipelineId, setNewDefaultPipelineId] = useState('');
  const [reassignToPipelineId, setReassignToPipelineId] = useState('');
  const [defaultTargetStageId, setDefaultTargetStageId] = useState('');
  const [stageMappings, setStageMappings] = useState<Record<string, string>>({});
  const [showStageMappings, setShowStageMappings] = useState(false);
  const [requiresReassignment, setRequiresReassignment] = useState(false);
  const [knownDealCount, setKnownDealCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staleConflict, setStaleConflict] = useState(false);
  const initKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !pipeline) {
      initKeyRef.current = null;
      return;
    }
    if (initKeyRef.current === pipeline.id) return;
    initKeyRef.current = pipeline.id;

    const remaining = allPipelines.filter((p) => p.id !== pipeline.id);
    const withStages = remaining.filter((p) => (p.stages?.length ?? 0) > 0);
    const firstTarget = withStages[0] ?? remaining[0];
    const dealCount = pipeline.dealCount ?? 0;

    setNewDefaultPipelineId(pipeline.isDefault ? (remaining[0]?.id ?? '') : '');
    setReassignToPipelineId(dealCount > 0 && firstTarget ? firstTarget.id : '');
    setDefaultTargetStageId(
      dealCount > 0 && firstTarget?.stages?.[0] ? firstTarget.stages[0].id : '',
    );
    setStageMappings({});
    setShowStageMappings(false);
    setRequiresReassignment(dealCount > 0);
    setKnownDealCount(dealCount);
    setSubmitting(false);
    setError(null);
    setStaleConflict(false);
  }, [open, pipeline, allPipelines]);

  if (!pipeline) return null;

  const busy = submitting || isMutating;
  const isLastPipeline = otherPipelines.length === 0;
  const targetPipeline = otherPipelines.find((p) => p.id === reassignToPipelineId);
  const targetStages = targetPipeline?.stages ?? [];
  const sourceStages = pipeline.stages ?? [];

  const handleTargetPipelineChange = (nextId: string) => {
    setReassignToPipelineId(nextId);
    const nextTarget = otherPipelines.find((p) => p.id === nextId);
    setDefaultTargetStageId(nextTarget?.stages?.[0]?.id ?? '');
    setStageMappings({});
  };

  const handleRefresh = async () => {
    await onRefresh();
    setStaleConflict(false);
    setError(null);
  };

  const handleConfirmArchive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || isLastPipeline) return;
    setError(null);
    setStaleConflict(false);

    if (requiresReassignment && (!reassignToPipelineId || !defaultTargetStageId)) {
      setError('Select a destination pipeline and fallback target stage to reassign active deals.');
      return;
    }

    const filteredMappings = Object.fromEntries(
      Object.entries(stageMappings).filter(([, dest]) => Boolean(dest)),
    );

    const payloadInput: DeletePipelineInput = {
      expected_updated_at: toIsoTimestamp(pipeline.updatedAt),
      ...(pipeline.isDefault && newDefaultPipelineId
        ? { new_default_pipeline_id: newDefaultPipelineId }
        : {}),
      ...(requiresReassignment
        ? {
            reassign_to_pipeline_id: reassignToPipelineId,
            default_target_stage_id: defaultTargetStageId,
            ...(Object.keys(filteredMappings).length > 0
              ? { stage_mappings: filteredMappings }
              : {}),
          }
        : {}),
    };

    const parsed = deletePipelineSchema.safeParse(payloadInput);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'Invalid archive options');
      return;
    }

    setSubmitting(true);
    try {
      await onArchive({ id: pipeline.id, input: parsed.data });
      onOpenChange(false);
    } catch (err) {
      const parsedErr = parsePipelineError(err, 'Failed to archive pipeline');
      if (parsedErr.reason === 'PIPELINE_IN_USE') {
        const count = parsedErr.activeDealCount ?? 1;
        setRequiresReassignment(true);
        setKnownDealCount(count);
        if (!reassignToPipelineId && otherPipelinesWithStages[0]) {
          const fallbackTarget = otherPipelinesWithStages[0];
          setReassignToPipelineId(fallbackTarget.id);
          setDefaultTargetStageId(fallbackTarget.stages?.[0]?.id ?? '');
        }
        setError(
          `This pipeline has ${count} active ${
            count === 1 ? 'deal' : 'deals'
          }. Select a destination pipeline and stage below, then confirm archival.`,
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
      <DialogContent className="sm:max-w-[520px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Archive Pipeline</DialogTitle>
          <DialogDescription>
            Archive "{pipeline.name}". Historical stage transitions remain preserved for reporting.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleConfirmArchive} className="space-y-4 py-1">
          {isLastPipeline && (
            <div
              role="alert"
              className="rounded border border-danger/40 bg-danger-subtle p-3 text-xs text-danger flex items-start gap-2"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                You cannot archive the last remaining active pipeline in a workspace. Create another pipeline first.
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
                  Refresh pipeline data
                </Button>
              )}
            </div>
          )}

          {!isLastPipeline && pipeline.isDefault && (
            <div className="space-y-1.5 rounded border border-stroke bg-surface-subtle p-3">
              <label
                htmlFor="new-default-pipeline"
                className="text-xs font-medium text-content block"
              >
                New Workspace Default Pipeline
              </label>
              <select
                id="new-default-pipeline"
                value={newDefaultPipelineId}
                onChange={(e) => setNewDefaultPipelineId(e.target.value)}
                className="h-8 w-full rounded border border-stroke bg-surface px-2.5 text-xs text-content outline-none focus:border-accent"
              >
                {otherPipelines.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-content-muted">
                Because "{pipeline.name}" is currently the default pipeline, this pipeline will become the new default atomically.
              </p>
            </div>
          )}

          {!isLastPipeline && requiresReassignment && (
            <div className="space-y-3 rounded border border-stroke bg-surface-subtle p-3">
              <div className="flex items-start gap-2 text-xs text-content">
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium">
                    Active deals require reassignment ({knownDealCount}{' '}
                    {knownDealCount === 1 ? 'deal' : 'deals'})
                  </p>
                  <p className="text-[11px] text-content-muted">
                    All active deals in "{pipeline.name}" will move atomically with stage history recorded.
                  </p>
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="reassign-pipeline"
                  className="text-xs font-medium text-content"
                >
                  Destination Pipeline *
                </label>
                <select
                  id="reassign-pipeline"
                  value={reassignToPipelineId}
                  onChange={(e) => handleTargetPipelineChange(e.target.value)}
                  required
                  className="h-8 w-full rounded border border-stroke bg-surface px-2.5 text-xs text-content outline-none focus:border-accent"
                >
                  <option value="">Select pipeline...</option>
                  {otherPipelinesWithStages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="default-target-stage"
                  className="text-xs font-medium text-content"
                >
                  Default Target Stage *
                </label>
                <select
                  id="default-target-stage"
                  value={defaultTargetStageId}
                  onChange={(e) => setDefaultTargetStageId(e.target.value)}
                  required
                  disabled={targetStages.length === 0}
                  className="h-8 w-full rounded border border-stroke bg-surface px-2.5 text-xs text-content outline-none focus:border-accent"
                >
                  <option value="">Select stage...</option>
                  {targetStages.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.stageType}, {s.probability}%)
                    </option>
                  ))}
                </select>
              </div>

              {sourceStages.length > 0 && targetStages.length > 0 && (
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowStageMappings((v) => !v)}
                    className="text-[11px] font-medium text-accent hover:underline"
                  >
                    {showStageMappings
                      ? 'Hide per-stage mapping overrides'
                      : 'Map individual source stages (optional)'}
                  </button>

                  {showStageMappings && (
                    <div className="space-y-2 pt-1">
                      {sourceStages.map((src) => (
                        <div
                          key={src.id}
                          className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs"
                        >
                          <span className="truncate text-content font-medium">
                            {src.name}
                          </span>
                          <span className="text-content-faint">→</span>
                          <select
                            aria-label={`Map stage ${src.name} to target stage`}
                            value={stageMappings[src.id] ?? ''}
                            onChange={(e) =>
                              setStageMappings((prev) => ({
                                ...prev,
                                [src.id]: e.target.value,
                              }))
                            }
                            className="h-7 rounded border border-stroke bg-surface px-2 text-xs text-content outline-none focus:border-accent"
                          >
                            <option value="">Use default target stage</option>
                            {targetStages.map((dest) => (
                              <option key={dest.id} value={dest.id}>
                                {dest.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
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
              disabled={busy || isLastPipeline}
              isLoading={busy}
            >
              Archive Pipeline
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

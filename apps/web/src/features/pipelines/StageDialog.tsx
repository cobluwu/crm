import React, { useEffect, useRef, useState } from 'react';
import {
  CreatePipelineStageInput,
  PipelineStageResponse,
  PipelineStageType,
  StageColor,
  UpdatePipelineStageInput,
  createPipelineStageSchema,
  updatePipelineStageSchema,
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
import { Input } from '../../components/ui/input';
import { cn } from '../../lib/utils';
import { STAGE_COLORS, getStageColorMeta } from './stage-colors';
import { parsePipelineError, toIsoTimestamp } from './use-pipelines';

interface StageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'create' | 'edit';
  pipelineId: string;
  pipelineName: string;
  existingStages: PipelineStageResponse[];
  stage?: PipelineStageResponse | null;
  onCreate: (args: {
    pipelineId: string;
    input: CreatePipelineStageInput;
  }) => Promise<PipelineStageResponse>;
  onUpdate: (args: {
    pipelineId: string;
    stageId: string;
    input: UpdatePipelineStageInput;
  }) => Promise<PipelineStageResponse>;
  onRefresh?: () => Promise<void>;
  isMutating?: boolean;
}

export function StageDialog({
  open,
  onOpenChange,
  mode,
  pipelineId,
  pipelineName,
  existingStages,
  stage,
  onCreate,
  onUpdate,
  onRefresh,
  isMutating = false,
}: StageDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [stageType, setStageType] = useState<PipelineStageType>('open');
  const [probability, setProbability] = useState<number>(25);
  const [color, setColor] = useState<StageColor>('gray');
  const [insertPosition, setInsertPosition] = useState<number>(existingStages.length);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staleConflict, setStaleConflict] = useState(false);
  const initKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      initKeyRef.current = null;
      return;
    }
    const nextKey = `${mode}:${pipelineId}:${stage?.id ?? 'new'}`;
    if (initKeyRef.current === nextKey) return;
    initKeyRef.current = nextKey;

    setError(null);
    setStaleConflict(false);
    setSubmitting(false);

    if (mode === 'edit' && stage) {
      setName(stage.name);
      setDescription(stage.description ?? '');
      setStageType(stage.stageType);
      setProbability(stage.probability);
      setColor(getStageColorMeta(stage.color).value);
    } else {
      setName('');
      setDescription('');
      setStageType('open');
      setProbability(25);
      setColor('blue');
      setInsertPosition(existingStages.length);
    }
  }, [open, mode, pipelineId, stage, existingStages.length]);

  const busy = submitting || isMutating;
  const isProbabilityLocked = stageType === 'won' || stageType === 'lost';
  const effectiveProbability =
    stageType === 'won' ? 100 : stageType === 'lost' ? 0 : probability;

  const handleTypeChange = (nextType: PipelineStageType) => {
    setStageType(nextType);
    if (nextType === 'won') {
      setProbability(100);
    } else if (nextType === 'lost') {
      setProbability(0);
    }
  };

  const handleRefreshFromConflict = async () => {
    if (!onRefresh) return;
    await onRefresh();
    setStaleConflict(false);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setStaleConflict(false);

    if (mode === 'create') {
      const parsed = createPipelineStageSchema.safeParse({
        name: name.trim(),
        description: description.trim() ? description.trim() : null,
        color,
        stage_type: stageType,
        probability: effectiveProbability,
        position: insertPosition,
      });

      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message || 'Invalid stage details');
        return;
      }

      setSubmitting(true);
      try {
        await onCreate({ pipelineId, input: parsed.data });
        onOpenChange(false);
      } catch (err) {
        const parsedErr = parsePipelineError(err, 'Failed to create stage');
        setError(parsedErr.message);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!stage) return;
    const parsed = updatePipelineStageSchema.safeParse({
      name: name.trim(),
      description: description.trim() ? description.trim() : null,
      color,
      stage_type: stageType,
      probability: effectiveProbability,
      expected_updated_at: toIsoTimestamp(stage.updatedAt),
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'Invalid stage details');
      return;
    }

    setSubmitting(true);
    try {
      await onUpdate({ pipelineId, stageId: stage.id, input: parsed.data });
      onOpenChange(false);
    } catch (err) {
      const parsedErr = parsePipelineError(err, 'Failed to update stage');
      if (parsedErr.reason === 'STAGE_HAS_ACTIVE_DEALS') {
        setError(
          `${parsedErr.message}${
            parsedErr.activeDealCount !== undefined
              ? ` (${parsedErr.activeDealCount} active ${
                  parsedErr.activeDealCount === 1 ? 'deal' : 'deals'
                } in this stage)`
              : ''
          }`,
        );
      } else {
        setError(parsedErr.message);
      }
      if (parsedErr.isStaleConflict) {
        setStaleConflict(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>{mode === 'create' ? 'New Stage' : 'Edit Stage'}</DialogTitle>
          <DialogDescription>
            {mode === 'create'
              ? `Add a stage to "${pipelineName}".`
              : `Update stage properties in "${pipelineName}".`}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-1">
          {error && (
            <div
              role="alert"
              className="rounded border border-danger/40 bg-danger-subtle p-2.5 text-xs text-danger space-y-2"
            >
              <p className="font-medium">{error}</p>
              {staleConflict && onRefresh && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleRefreshFromConflict}
                  disabled={busy}
                >
                  Refresh stage data
                </Button>
              )}
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="stage-name" className="text-xs font-medium text-content">
              Stage Name *
            </label>
            <Input
              id="stage-name"
              placeholder="e.g. Technical Review"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              required
              autoFocus
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="stage-type" className="text-xs font-medium text-content">
                Stage Type
              </label>
              <select
                id="stage-type"
                value={stageType}
                onChange={(e) => handleTypeChange(e.target.value as PipelineStageType)}
                className="h-8 w-full rounded border border-stroke bg-surface px-2.5 text-xs text-content outline-none focus:border-accent"
              >
                <option value="open">Open</option>
                <option value="won">Won (Closed Won)</option>
                <option value="lost">Lost (Closed Lost)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="stage-probability" className="text-xs font-medium text-content">
                Probability (%)
              </label>
              <Input
                id="stage-probability"
                type="number"
                min={0}
                max={100}
                step={1}
                disabled={isProbabilityLocked}
                value={effectiveProbability}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setProbability(Number.isNaN(val) ? 0 : val);
                }}
              />
            </div>
          </div>

          <p className="text-[11px] text-content-faint -mt-2">
            {stageType === 'won'
              ? 'Won stages are automatically locked to 100% probability.'
              : stageType === 'lost'
                ? 'Lost stages are automatically locked to 0% probability.'
                : 'Open stages accept any whole integer from 0% to 100% for weighted pipeline forecasts.'}
          </p>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-content block">Color</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Stage color">
              {STAGE_COLORS.map((c) => {
                const selected = color === c.value;
                return (
                  <button
                    key={c.value}
                    type="button"
                    aria-label={c.label}
                    aria-pressed={selected}
                    onClick={() => setColor(c.value)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                      selected
                        ? 'border-accent bg-accent-subtle text-content font-medium'
                        : 'border-stroke bg-surface text-content-muted hover:bg-surface-hover',
                    )}
                  >
                    <span className={cn('h-2.5 w-2.5 rounded-full shrink-0', c.dotClass)} />
                    <span>{c.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {mode === 'create' && (
            <div className="space-y-1">
              <label htmlFor="stage-position" className="text-xs font-medium text-content">
                Insert Position
              </label>
              <select
                id="stage-position"
                value={insertPosition}
                onChange={(e) => setInsertPosition(Number(e.target.value))}
                className="h-8 w-full rounded border border-stroke bg-surface px-2.5 text-xs text-content outline-none focus:border-accent"
              >
                <option value={0}>At the beginning</option>
                {existingStages.map((s, idx) => (
                  <option key={s.id} value={idx + 1}>
                    After "{s.name}"
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="stage-description" className="text-xs font-medium text-content">
              Description
            </label>
            <Input
              id="stage-description"
              placeholder="Optional entry criteria or stage notes"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
            />
          </div>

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
            <Button type="submit" size="sm" disabled={busy} isLoading={busy}>
              {mode === 'create' ? 'Add Stage' : 'Save Changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

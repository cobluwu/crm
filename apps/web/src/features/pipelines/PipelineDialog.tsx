import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import {
  CreatePipelineInput,
  CreatePipelineStageInput,
  PipelineResponse,
  PipelineStageType,
  StageColor,
  UpdatePipelineInput,
  createPipelineSchema,
  updatePipelineSchema,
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
import { STAGE_COLORS } from './stage-colors';
import { parsePipelineError, toIsoTimestamp } from './use-pipelines';

interface DraftStageItem {
  key: string;
  name: string;
  stage_type: PipelineStageType;
  probability: number;
  color: StageColor;
}

const DEFAULT_STAGE_TEMPLATE: readonly Omit<DraftStageItem, 'key'>[] = [
  { name: 'Lead', stage_type: 'open', probability: 10, color: 'blue' },
  { name: 'Qualified', stage_type: 'open', probability: 25, color: 'indigo' },
  { name: 'Proposal', stage_type: 'open', probability: 50, color: 'purple' },
  { name: 'Negotiation', stage_type: 'open', probability: 80, color: 'amber' },
  { name: 'Closed Won', stage_type: 'won', probability: 100, color: 'green' },
  { name: 'Closed Lost', stage_type: 'lost', probability: 0, color: 'red' },
];

function createTemplateDraftStages(): DraftStageItem[] {
  return DEFAULT_STAGE_TEMPLATE.map((s, idx) => ({
    ...s,
    key: `tpl-${idx}-${Math.random().toString(36).slice(2, 7)}`,
  }));
}

interface PipelineDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'create' | 'edit';
  pipeline?: PipelineResponse | null;
  onCreate: (input: CreatePipelineInput) => Promise<PipelineResponse>;
  onUpdate: (args: { id: string; input: UpdatePipelineInput }) => Promise<PipelineResponse>;
  onRefresh?: () => Promise<void>;
  isMutating?: boolean;
}

export function PipelineDialog({
  open,
  onOpenChange,
  mode,
  pipeline,
  onCreate,
  onUpdate,
  onRefresh,
  isMutating = false,
}: PipelineDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [customizeStages, setCustomizeStages] = useState(false);
  const [draftStages, setDraftStages] = useState<DraftStageItem[]>(() =>
    createTemplateDraftStages(),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staleConflict, setStaleConflict] = useState(false);
  const initKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      initKeyRef.current = null;
      return;
    }
    const nextKey = `${mode}:${pipeline?.id ?? 'new'}`;
    if (initKeyRef.current === nextKey) return;
    initKeyRef.current = nextKey;

    setError(null);
    setStaleConflict(false);
    setSubmitting(false);

    if (mode === 'edit' && pipeline) {
      setName(pipeline.name);
      setDescription(pipeline.description ?? '');
      setIsDefault(pipeline.isDefault);
      setCustomizeStages(false);
    } else {
      setName('');
      setDescription('');
      setIsDefault(false);
      setCustomizeStages(false);
      setDraftStages(createTemplateDraftStages());
    }
  }, [open, mode, pipeline]);

  const busy = submitting || isMutating;

  const handleStageTypeChange = (idx: number, nextType: PipelineStageType) => {
    setDraftStages((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        return {
          ...item,
          stage_type: nextType,
          probability:
            nextType === 'won' ? 100 : nextType === 'lost' ? 0 : item.probability,
        };
      }),
    );
  };

  const handleMoveDraftStage = (idx: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    setDraftStages((prev) => {
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const current = next[idx]!;
      next[idx] = next[targetIdx]!;
      next[targetIdx] = current;
      return next;
    });
  };

  const handleAddDraftStage = () => {
    setDraftStages((prev) => [
      ...prev,
      {
        key: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: '',
        stage_type: 'open',
        probability: 50,
        color: 'gray',
      },
    ]);
  };

  const handleRemoveDraftStage = (idx: number) => {
    setDraftStages((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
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
      const stagesPayload: CreatePipelineStageInput[] | undefined = customizeStages
        ? draftStages.map((s, idx) => ({
            name: s.name.trim(),
            stage_type: s.stage_type,
            probability:
              s.stage_type === 'won'
                ? 100
                : s.stage_type === 'lost'
                  ? 0
                  : s.probability,
            color: s.color,
            position: idx,
          }))
        : undefined;

      const parsed = createPipelineSchema.safeParse({
        name: name.trim(),
        description: description.trim() ? description.trim() : null,
        is_default: isDefault,
        ...(stagesPayload ? { stages: stagesPayload } : {}),
      });

      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        setError(firstIssue?.message || 'Please review the pipeline details');
        return;
      }

      setSubmitting(true);
      try {
        await onCreate(parsed.data);
        onOpenChange(false);
      } catch (err) {
        const parsedErr = parsePipelineError(err, 'Failed to create pipeline');
        setError(parsedErr.message);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!pipeline) return;
    const parsed = updatePipelineSchema.safeParse({
      name: name.trim(),
      description: description.trim() ? description.trim() : null,
      expected_updated_at: toIsoTimestamp(pipeline.updatedAt),
    });

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      setError(firstIssue?.message || 'Please review the pipeline details');
      return;
    }

    setSubmitting(true);
    try {
      await onUpdate({ id: pipeline.id, input: parsed.data });
      onOpenChange(false);
    } catch (err) {
      const parsedErr = parsePipelineError(err, 'Failed to update pipeline');
      setError(parsedErr.message);
      if (parsedErr.isStaleConflict) {
        setStaleConflict(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={customizeStages ? 'sm:max-w-[600px] max-h-[90vh] overflow-y-auto' : 'sm:max-w-[460px]'}>
        <DialogHeader>
          <DialogTitle>
            {mode === 'create' ? 'New Pipeline' : 'Edit Pipeline'}
          </DialogTitle>
          <DialogDescription>
            {mode === 'create'
              ? 'Create a sales pipeline with stages and win probability weights.'
              : 'Update pipeline details. Active deals and stages remain intact.'}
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
                  Refresh pipeline data
                </Button>
              )}
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="pipeline-name" className="text-xs font-medium text-content">
              Pipeline Name *
            </label>
            <Input
              id="pipeline-name"
              placeholder="e.g. Enterprise Sales"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              required
              autoFocus
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="pipeline-description" className="text-xs font-medium text-content">
              Description
            </label>
            <textarea
              id="pipeline-description"
              placeholder="Optional summary of deals tracked in this pipeline..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
              rows={2}
              className="w-full rounded border border-stroke bg-surface px-2.5 py-1.5 text-xs text-content placeholder:text-content-faint outline-none focus:border-accent focus:ring-1 focus:ring-accent"
            />
          </div>

          {mode === 'create' && (
            <>
              <label className="flex items-center gap-2 text-xs text-content cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                  className="rounded border-stroke accent-accent"
                />
                <span>Set as workspace default pipeline</span>
              </label>

              <div className="rounded border border-stroke bg-surface-subtle p-3 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-content">Initial Stages</p>
                    <p className="text-[11px] text-content-muted">
                      {customizeStages
                        ? 'Configure starting stages before creating the pipeline.'
                        : 'Uses 6 standard stages (Lead 10% through Closed Won 100% / Lost 0%).'}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setCustomizeStages((v) => !v)}
                    disabled={busy}
                  >
                    {customizeStages ? 'Use standard template' : 'Customize stages'}
                  </Button>
                </div>

                {customizeStages && (
                  <div className="space-y-2 pt-1">
                    {draftStages.map((stage, idx) => {
                      const isLocked = stage.stage_type === 'won' || stage.stage_type === 'lost';
                      return (
                        <div
                          key={stage.key}
                          className="grid grid-cols-1 sm:grid-cols-[1fr_92px_72px_96px_auto] gap-2 items-center rounded border border-stroke bg-surface p-2"
                        >
                          <Input
                            aria-label={`Stage ${idx + 1} name`}
                            placeholder={`Stage ${idx + 1} name`}
                            value={stage.name}
                            onChange={(e) =>
                              setDraftStages((prev) =>
                                prev.map((s, i) =>
                                  i === idx ? { ...s, name: e.target.value } : s,
                                ),
                              )
                            }
                            maxLength={100}
                            required
                          />

                          <select
                            aria-label={`Stage ${idx + 1} type`}
                            value={stage.stage_type}
                            onChange={(e) =>
                              handleStageTypeChange(idx, e.target.value as PipelineStageType)
                            }
                            className="h-8 rounded border border-stroke bg-surface px-2 text-xs text-content outline-none focus:border-accent"
                          >
                            <option value="open">Open</option>
                            <option value="won">Won</option>
                            <option value="lost">Lost</option>
                          </select>

                          <Input
                            type="number"
                            aria-label={`Stage ${idx + 1} probability`}
                            min={0}
                            max={100}
                            step={1}
                            disabled={isLocked}
                            value={stage.probability}
                            onChange={(e) => {
                              const num = Number(e.target.value);
                              setDraftStages((prev) =>
                                prev.map((s, i) =>
                                  i === idx
                                    ? {
                                        ...s,
                                        probability: Number.isNaN(num) ? 0 : num,
                                      }
                                    : s,
                                ),
                              );
                            }}
                            title={
                              isLocked
                                ? 'Won stages are fixed at 100% and Lost stages at 0%'
                                : 'Win probability (0-100%)'
                            }
                          />

                          <select
                            aria-label={`Stage ${idx + 1} color`}
                            value={stage.color}
                            onChange={(e) =>
                              setDraftStages((prev) =>
                                prev.map((s, i) =>
                                  i === idx
                                    ? { ...s, color: e.target.value as StageColor }
                                    : s,
                                ),
                              )
                            }
                            className="h-8 rounded border border-stroke bg-surface px-2 text-xs text-content outline-none focus:border-accent"
                          >
                            {STAGE_COLORS.map((c) => (
                              <option key={c.value} value={c.value}>
                                {c.label}
                              </option>
                            ))}
                          </select>

                          <div className="flex items-center justify-end gap-0.5">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              aria-label={`Move stage ${idx + 1} up`}
                              disabled={idx === 0 || busy}
                              onClick={() => handleMoveDraftStage(idx, 'up')}
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              aria-label={`Move stage ${idx + 1} down`}
                              disabled={idx === draftStages.length - 1 || busy}
                              onClick={() => handleMoveDraftStage(idx, 'down')}
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-content-muted hover:text-danger"
                              aria-label={`Remove stage ${idx + 1}`}
                              disabled={draftStages.length <= 1 || busy}
                              onClick={() => handleRemoveDraftStage(idx)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}

                    <div className="flex items-center justify-between pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleAddDraftStage}
                        disabled={draftStages.length >= 50 || busy}
                        className="gap-1"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add stage</span>
                      </Button>
                      <span className="text-[11px] text-content-faint">
                        {draftStages.length} / 50 stages
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </>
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
            <Button type="submit" size="sm" disabled={busy} isLoading={busy}>
              {mode === 'create' ? 'Create Pipeline' : 'Save Changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

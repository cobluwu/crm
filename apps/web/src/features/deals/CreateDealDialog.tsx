import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CreateDealInput,
  DealResponse,
  MemberResponse,
  createDealSchema,
  normalizeMonetaryAmount,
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
import { api, apiEndpoints } from '../../lib/api-client';
import { useActiveWorkspace } from '../workspaces/workspace-context';
import { usePipelines } from '../pipelines/use-pipelines';
import { CompanyPicker, CompanySummary } from '../records/CompanyPicker';
import { PersonPicker, PersonSummary } from './PersonPicker';
import { SUPPORTED_DEAL_CURRENCIES } from './deal-formatters';
import { parseDealErrorMessage, useCreateDeal } from './use-deals';

interface CreateDealDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultPipelineId?: string | null;
  defaultStageId?: string | null;
  onCreated?: (deal: DealResponse) => void;
}

export function CreateDealDialog({
  open,
  onOpenChange,
  defaultPipelineId,
  defaultStageId,
  onCreated,
}: CreateDealDialogProps) {
  const { workspace } = useActiveWorkspace();
  const { data: pipelines = [] } = usePipelines(open ? workspace.id : '');
  const createDealMutation = useCreateDeal(workspace.id);

  const { data: members = [] } = useQuery<MemberResponse[]>({
    queryKey: ['workspace', workspace.id, 'members'],
    queryFn: () =>
      api.get<MemberResponse[]>(apiEndpoints.members.list(workspace.id)),
    enabled: open && Boolean(workspace.id),
  });

  const [name, setName] = useState('');
  const [pipelineId, setPipelineId] = useState('');
  const [stageId, setStageId] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [expectedCloseDate, setExpectedCloseDate] = useState('');
  const [company, setCompany] = useState<CompanySummary | null>(null);
  const [contact, setContact] = useState<PersonSummary | null>(null);
  const [markContactPrimary, setMarkContactPrimary] = useState(true);
  const [ownerId, setOwnerId] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  const activePipeline = useMemo(
    () =>
      pipelines.find((p) => p.id === pipelineId) ??
      pipelines.find((p) => p.id === defaultPipelineId) ??
      pipelines.find((p) => p.isDefault) ??
      pipelines[0] ??
      null,
    [pipelines, pipelineId, defaultPipelineId],
  );

  const availableStages = useMemo(
    () => activePipeline?.stages ?? [],
    [activePipeline?.stages],
  );

  const resetForm = () => {
    setName('');
    setAmount('');
    setCurrency('USD');
    setExpectedCloseDate('');
    setCompany(null);
    setContact(null);
    setMarkContactPrimary(true);
    setOwnerId('');
    setDescription('');
    setError(null);
  };

  // Sync pipeline/stage defaults cleanly whenever dialog opens or workspace/defaults change
  useEffect(() => {
    if (!open) return;
    setError(null);
    const initialPipeline =
      pipelines.find((p) => p.id === defaultPipelineId) ??
      pipelines.find((p) => p.isDefault) ??
      pipelines[0];
    if (!initialPipeline) {
      setPipelineId('');
      setStageId('');
      return;
    }
    setPipelineId(initialPipeline.id);
    const stages = initialPipeline.stages ?? [];
    const matchedStage =
      stages.find((s) => s.id === defaultStageId) ?? stages[0];
    setStageId(matchedStage?.id ?? '');
  }, [open, defaultPipelineId, defaultStageId, pipelines]);

  // Reset entire form on workspace switch
  useEffect(() => {
    resetForm();
    setPipelineId('');
    setStageId('');
  }, [workspace.id]);

  const handlePipelineChange = (nextPipelineId: string) => {
    setPipelineId(nextPipelineId);
    const nextPipeline = pipelines.find((p) => p.id === nextPipelineId);
    const firstStage = nextPipeline?.stages?.[0];
    setStageId(firstStage?.id ?? '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('Deal name is required');
      return;
    }

    const trimmedAmount = amount.trim();
    if (trimmedAmount.length > 0) {
      const normalized = normalizeMonetaryAmount(trimmedAmount, currency);
      if (!normalized.ok) {
        setError(normalized.message);
        return;
      }
    }

    const candidatePayload: CreateDealInput = {
      name: name.trim(),
      ...(activePipeline?.id ? { pipeline_id: activePipeline.id } : {}),
      ...(stageId ? { stage_id: stageId } : {}),
      amount: trimmedAmount.length > 0 ? trimmedAmount : null,
      currency,
      expected_close_date: expectedCloseDate.trim() || null,
      description: description.trim() || null,
      company_id: company?.id ?? null,
      owner_id: ownerId || null,
      ...(contact
        ? {
            person_ids: [contact.id],
            primary_person_id: markContactPrimary ? contact.id : null,
          }
        : {}),
    };

    const parsed = createDealSchema.safeParse(candidatePayload);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      setError(firstIssue?.message ?? 'Please check the deal details.');
      return;
    }

    try {
      const created = await createDealMutation.mutateAsync(parsed.data);
      resetForm();
      onOpenChange(false);
      onCreated?.(created);
    } catch (err) {
      setError(parseDealErrorMessage(err, 'Failed to create deal').message);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setError(null);
        }
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="sm:max-w-[500px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New deal</DialogTitle>
          <DialogDescription>
            Create a deal in {workspace.name}. Initial contact association is committed atomically.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          {error && (
            <div
              role="alert"
              className="rounded border border-danger/30 bg-danger-subtle px-3 py-2 text-xs text-danger"
            >
              {error}
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="deal-name" className="font-medium text-content">
              Deal name <span className="text-danger">*</span>
            </label>
            <Input
              id="deal-name"
              placeholder="Acme Annual Enterprise License"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={createDealMutation.isPending}
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="deal-pipeline" className="font-medium text-content">
                Pipeline
              </label>
              <select
                id="deal-pipeline"
                value={activePipeline?.id ?? ''}
                onChange={(e) => handlePipelineChange(e.target.value)}
                disabled={
                  createDealMutation.isPending || pipelines.length === 0
                }
                className="flex h-8 w-full rounded border border-stroke bg-surface px-2 text-xs text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {pipelines.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.isDefault ? ' (Default)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="deal-stage" className="font-medium text-content">
                Stage
              </label>
              <select
                id="deal-stage"
                value={stageId}
                onChange={(e) => setStageId(e.target.value)}
                disabled={
                  createDealMutation.isPending || availableStages.length === 0
                }
                className="flex h-8 w-full rounded border border-stroke bg-surface px-2 text-xs text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {availableStages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.probability}%)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[1fr_170px] gap-3">
            <div className="space-y-1">
              <label htmlFor="deal-amount" className="font-medium text-content">
                Amount
              </label>
              <Input
                id="deal-amount"
                type="text"
                inputMode="decimal"
                placeholder="25000.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                disabled={createDealMutation.isPending}
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="deal-currency"
                className="font-medium text-content"
              >
                Currency
              </label>
              <select
                id="deal-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                disabled={createDealMutation.isPending}
                className="flex h-8 w-full rounded border border-stroke bg-surface px-2 text-xs text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {SUPPORTED_DEAL_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="deal-close-date"
                className="font-medium text-content"
              >
                Expected close date
              </label>
              <Input
                id="deal-close-date"
                type="date"
                value={expectedCloseDate}
                onChange={(e) => setExpectedCloseDate(e.target.value)}
                disabled={createDealMutation.isPending}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="deal-owner" className="font-medium text-content">
                Owner
              </label>
              <select
                id="deal-owner"
                value={ownerId}
                onChange={(e) => setOwnerId(e.target.value)}
                disabled={createDealMutation.isPending}
                className="flex h-8 w-full rounded border border-stroke bg-surface px-2 text-xs text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.user.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-medium text-content">Company</label>
            <CompanyPicker
              workspaceId={workspace.id}
              value={company}
              onChange={setCompany}
              disabled={createDealMutation.isPending}
            />
          </div>

          <div className="space-y-1.5">
            <label className="font-medium text-content">Initial contact</label>
            <PersonPicker
              workspaceId={workspace.id}
              value={contact}
              onChange={setContact}
              disabled={createDealMutation.isPending}
            />
            {contact && (
              <label className="inline-flex items-center gap-1.5 text-[11px] text-content-muted cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={markContactPrimary}
                  onChange={(e) => setMarkContactPrimary(e.target.checked)}
                  disabled={createDealMutation.isPending}
                  className="rounded border-stroke text-accent focus:ring-accent"
                />
                <span>Mark as primary contact</span>
              </label>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="deal-description"
              className="font-medium text-content"
            >
              Description
            </label>
            <textarea
              id="deal-description"
              rows={2}
              placeholder="Optional scope, notes, or next steps..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={createDealMutation.isPending}
              className="flex w-full rounded border border-stroke bg-surface px-2.5 py-1.5 text-xs text-content placeholder:text-content-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={createDealMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              isLoading={createDealMutation.isPending}
              disabled={
                createDealMutation.isPending || availableStages.length === 0
              }
            >
              Create deal
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

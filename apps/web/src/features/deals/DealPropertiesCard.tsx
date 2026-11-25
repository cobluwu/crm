import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Pencil } from 'lucide-react';
import { DealResponse, MemberResponse, UpdateDealInput } from '@crm/shared';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { CompanyPicker } from '../records/CompanyPicker';
import { DealAmountField } from './DealAmountField';
import { formatExpectedCloseDate } from './deal-formatters';

interface DealPropertiesCardProps {
  workspaceId: string;
  workspaceSlug: string;
  deal: DealResponse;
  members: MemberResponse[];
  isUpdating?: boolean;
  onPatchDeal: (
    fields: Omit<UpdateDealInput, 'expected_version'>,
    optimistic?: (current: DealResponse) => DealResponse,
  ) => Promise<unknown>;
}

function formatDateTimeDisplay(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function DealPropertiesCard({
  workspaceId,
  workspaceSlug,
  deal,
  members,
  isUpdating = false,
  onPatchDeal,
}: DealPropertiesCardProps) {
  const [editingCloseDate, setEditingCloseDate] = useState(false);
  const [closeDateDraft, setCloseDateDraft] = useState(
    deal.expectedCloseDate ?? '',
  );

  const [editingDescription, setEditingDescription] = useState(false);
  const [descriptionDraft, setDescriptionDraft] = useState(
    deal.description ?? '',
  );

  const [editingLossReason, setEditingLossReason] = useState(false);
  const [lossReasonDraft, setLossReasonDraft] = useState(
    deal.lossReason ?? '',
  );

  useEffect(() => {
    setEditingCloseDate(false);
    setCloseDateDraft(deal.expectedCloseDate ?? '');
    setEditingDescription(false);
    setDescriptionDraft(deal.description ?? '');
    setEditingLossReason(false);
    setLossReasonDraft(deal.lossReason ?? '');
    // Only reset local edit drafts when switching workspace or deal record
  }, [workspaceId, deal.id]);

  useEffect(() => {
    if (!editingCloseDate) {
      setCloseDateDraft(deal.expectedCloseDate ?? '');
    }
  }, [deal.expectedCloseDate, editingCloseDate]);

  useEffect(() => {
    if (!editingDescription) {
      setDescriptionDraft(deal.description ?? '');
    }
  }, [deal.description, editingDescription]);

  useEffect(() => {
    if (!editingLossReason) {
      setLossReasonDraft(deal.lossReason ?? '');
    }
  }, [deal.lossReason, editingLossReason]);

  const handleSaveCloseDate = async () => {
    const normalized = closeDateDraft.trim() || null;
    if (normalized === (deal.expectedCloseDate ?? null)) {
      setEditingCloseDate(false);
      return;
    }
    try {
      await onPatchDeal(
        { expected_close_date: normalized },
        (current) => ({ ...current, expectedCloseDate: normalized }),
      );
      setEditingCloseDate(false);
    } catch {
      // handled by mutation hook
    }
  };

  const handleSaveDescription = async () => {
    const normalized = descriptionDraft.trim() || null;
    if (normalized === (deal.description ?? null)) {
      setEditingDescription(false);
      return;
    }
    try {
      await onPatchDeal(
        { description: normalized },
        (current) => ({ ...current, description: normalized }),
      );
      setEditingDescription(false);
    } catch {
      // handled by mutation hook
    }
  };

  const handleSaveLossReason = async () => {
    const normalized = lossReasonDraft.trim() || null;
    if (normalized === (deal.lossReason ?? null)) {
      setEditingLossReason(false);
      return;
    }
    try {
      await onPatchDeal(
        { loss_reason: normalized },
        (current) => ({ ...current, lossReason: normalized }),
      );
      setEditingLossReason(false);
    } catch {
      // handled by mutation hook
    }
  };

  const showLossReasonField =
    deal.stage?.stageType === 'lost' || Boolean(deal.lossReason);

  return (
    <section
      aria-label="Deal overview properties"
      className="rounded-lg border border-stroke bg-surface p-4 space-y-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold text-content-faint dark:text-content-muted uppercase tracking-wider">
          Deal Details
        </h2>
        <span className="text-[11px] font-mono text-content-faint dark:text-content-muted">
          v{deal.version}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
        {/* Amount & Currency */}
        <div className="space-y-1">
          <span className="text-content-faint dark:text-content-muted text-[11px]">
            Amount &amp; Currency
          </span>
          <DealAmountField
            workspaceId={workspaceId}
            dealId={deal.id}
            amount={deal.amount}
            currency={deal.currency}
            isSaving={isUpdating}
            onSave={({ amount, currency }) =>
              onPatchDeal({ amount, currency }, (current) => ({
                ...current,
                amount,
                currency,
              }))
            }
          />
        </div>

        {/* Expected Close Date */}
        <div className="space-y-1">
          <span className="text-content-faint dark:text-content-muted text-[11px]">
            Expected Close Date
          </span>
          {!editingCloseDate ? (
            <button
              type="button"
              onClick={() => setEditingCloseDate(true)}
              aria-label="Edit expected close date"
              className="group flex h-8 w-full items-center justify-between rounded border border-stroke bg-surface-subtle px-2.5 text-left text-xs transition-colors hover:border-stroke-hover hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span
                className={
                  deal.expectedCloseDate ? 'text-content' : 'text-content-faint'
                }
              >
                {formatExpectedCloseDate(deal.expectedCloseDate) ?? 'Set close date'}
              </span>
              <Pencil className="h-3 w-3 shrink-0 text-content-faint opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity" />
            </button>
          ) : (
            <div className="space-y-1.5">
              <Input
                id="deal-detail-close-date"
                name="expectedCloseDate"
                type="date"
                aria-label="Expected close date"
                value={closeDateDraft}
                disabled={isUpdating}
                autoFocus
                onChange={(e) => setCloseDateDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSaveCloseDate();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setCloseDateDraft(deal.expectedCloseDate ?? '');
                    setEditingCloseDate(false);
                  }
                }}
                className="h-8 text-xs"
              />
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  disabled={isUpdating}
                  onClick={() => void handleSaveCloseDate()}
                  className="h-7 text-[11px]"
                >
                  Save
                </Button>
                {deal.expectedCloseDate && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isUpdating}
                    onClick={() => {
                      setCloseDateDraft('');
                      void onPatchDeal(
                        { expected_close_date: null },
                        (current) => ({ ...current, expectedCloseDate: null }),
                      )
                        .then(() => setEditingCloseDate(false))
                        .catch(() => undefined);
                    }}
                    className="h-7 text-[11px]"
                  >
                    Clear
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={isUpdating}
                  onClick={() => {
                    setCloseDateDraft(deal.expectedCloseDate ?? '');
                    setEditingCloseDate(false);
                  }}
                  className="h-7 text-[11px]"
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Owner */}
        <div className="space-y-1">
          <label
            htmlFor="deal-detail-owner"
            className="block text-content-faint dark:text-content-muted text-[11px]"
          >
            Owner
          </label>
          <select
            id="deal-detail-owner"
            name="ownerId"
            value={deal.ownerId ?? ''}
            disabled={isUpdating}
            onChange={(e) => {
              const nextOwnerId = e.target.value || null;
              if (nextOwnerId === (deal.ownerId ?? null)) return;
              const matched = members.find((m) => m.userId === nextOwnerId);
              void onPatchDeal({ owner_id: nextOwnerId }, (current) => ({
                ...current,
                ownerId: nextOwnerId,
                owner: matched
                  ? {
                      userId: matched.userId,
                      name: matched.user.name,
                      email: matched.user.email,
                    }
                  : null,
              })).catch(() => undefined);
            }}
            className="flex h-8 w-full rounded border border-stroke bg-surface-subtle px-2 text-xs text-content hover:border-stroke-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.user.name}
              </option>
            ))}
          </select>
        </div>

        {/* Company */}
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-content-faint dark:text-content-muted text-[11px]">
              Company
            </span>
            {deal.company && (
              <Link
                to={`/w/${workspaceSlug}/companies/${deal.company.id}`}
                className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
              >
                <span>Open company</span>
                <ExternalLink className="h-2.5 w-2.5" />
              </Link>
            )}
          </div>
          <CompanyPicker
            workspaceId={workspaceId}
            value={deal.company ?? null}
            disabled={isUpdating}
            onChange={(company) => {
              const nextId = company?.id ?? null;
              if (nextId === (deal.companyId ?? null)) return;
              void onPatchDeal({ company_id: nextId }, (current) => ({
                ...current,
                companyId: nextId,
                company: company
                  ? {
                      id: company.id,
                      name: company.name,
                      domain: company.domain ?? null,
                    }
                  : null,
              })).catch(() => undefined);
            }}
          />
        </div>

        {/* Pipeline & Stage Summary */}
        <div className="space-y-1">
          <span className="text-content-faint dark:text-content-muted text-[11px]">
            Pipeline &amp; Stage
          </span>
          <div className="flex h-8 items-center justify-between rounded border border-stroke bg-surface-subtle px-2.5 text-xs text-content">
            <span className="truncate">
              {deal.pipeline?.name ?? 'Pipeline'} / {deal.stage?.name ?? 'Stage'}
            </span>
            {deal.stage && (
              <span className="font-mono text-[11px] text-content-muted shrink-0 ml-2">
                {deal.stage.probability}%
              </span>
            )}
          </div>
        </div>

        {/* Closed / Stage Entered */}
        <div className="space-y-1">
          <span className="text-content-faint dark:text-content-muted text-[11px]">
            {deal.closedAt ? 'Closed At' : 'Stage Entered'}
          </span>
          <div className="flex h-8 items-center rounded border border-stroke bg-surface-subtle px-2.5 text-xs text-content-muted">
            {formatDateTimeDisplay(deal.closedAt ?? deal.stageEnteredAt)}
          </div>
        </div>
      </div>

      {/* Contextual Loss Reason */}
      {showLossReasonField && (
        <div className="space-y-1 pt-1 border-t border-stroke/60 text-xs">
          <span className="text-content-faint dark:text-content-muted text-[11px]">
            Loss Reason
          </span>
          {!editingLossReason ? (
            <button
              type="button"
              onClick={() => setEditingLossReason(true)}
              aria-label="Edit loss reason"
              className="group flex min-h-[32px] w-full items-center justify-between rounded border border-stroke bg-surface-subtle px-2.5 py-1.5 text-left text-xs transition-colors hover:border-stroke-hover hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span
                className={
                  deal.lossReason
                    ? 'text-content break-words'
                    : 'text-content-faint'
                }
              >
                {deal.lossReason ?? 'Add loss reason...'}
              </span>
              <Pencil className="h-3 w-3 shrink-0 text-content-faint opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity ml-2" />
            </button>
          ) : (
            <div className="space-y-1.5">
              <textarea
                id="deal-detail-loss-reason"
                name="lossReason"
                rows={2}
                maxLength={500}
                value={lossReasonDraft}
                disabled={isUpdating}
                autoFocus
                onChange={(e) => setLossReasonDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setLossReasonDraft(deal.lossReason ?? '');
                    setEditingLossReason(false);
                  }
                }}
                className="flex w-full rounded border border-stroke bg-surface px-2.5 py-1.5 text-xs text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  disabled={isUpdating}
                  onClick={() => void handleSaveLossReason()}
                  className="h-7 text-[11px]"
                >
                  Save
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={isUpdating}
                  onClick={() => {
                    setLossReasonDraft(deal.lossReason ?? '');
                    setEditingLossReason(false);
                  }}
                  className="h-7 text-[11px]"
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Description */}
      <div className="space-y-1 pt-1 border-t border-stroke/60 text-xs">
        <span className="text-content-faint dark:text-content-muted text-[11px]">
          Description
        </span>
        {!editingDescription ? (
          <button
            type="button"
            onClick={() => setEditingDescription(true)}
            aria-label="Edit deal description"
            className="group flex min-h-[48px] w-full items-start justify-between rounded border border-stroke bg-surface-subtle px-2.5 py-2 text-left text-xs transition-colors hover:border-stroke-hover hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span
              className={
                deal.description
                  ? 'text-content whitespace-pre-wrap break-words'
                  : 'text-content-faint'
              }
            >
              {deal.description ?? 'Add scope, notes, or background details...'}
            </span>
            <Pencil className="h-3 w-3 shrink-0 text-content-faint opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity ml-2 mt-0.5" />
          </button>
        ) : (
          <div className="space-y-1.5">
            <textarea
              id="deal-detail-description"
              name="description"
              aria-label="Deal description"
              rows={3}
              maxLength={5000}
              value={descriptionDraft}
              disabled={isUpdating}
              autoFocus
              onChange={(e) => setDescriptionDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setDescriptionDraft(deal.description ?? '');
                  setEditingDescription(false);
                }
              }}
              className="flex w-full rounded border border-stroke bg-surface px-2.5 py-1.5 text-xs text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                disabled={isUpdating}
                onClick={() => void handleSaveDescription()}
                className="h-7 text-[11px]"
              >
                Save
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={isUpdating}
                onClick={() => {
                  setDescriptionDraft(deal.description ?? '');
                  setEditingDescription(false);
                }}
                className="h-7 text-[11px]"
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Audit Timestamps */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stroke text-[11px] text-content-faint dark:text-content-muted">
        <span>Created {formatDateTimeDisplay(deal.createdAt)}</span>
        <span>Updated {formatDateTimeDisplay(deal.updatedAt)}</span>
      </div>
    </section>
  );
}

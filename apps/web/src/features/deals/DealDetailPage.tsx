import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Pencil,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { PipelineStageResponse } from '@crm/shared';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { Input } from '../../components/ui/input';
import { Skeleton } from '../../components/ui/skeleton';
import { ApiClientError } from '../../lib/api-client';
import { cn } from '../../lib/utils';
import { useActiveWorkspace } from '../workspaces/workspace-context';
import { usePipelines } from '../pipelines/use-pipelines';
import { getStageColorMeta } from '../pipelines/stage-colors';
import { DealContactsCard } from './DealContactsCard';
import { DealPropertiesCard } from './DealPropertiesCard';
import { DealStageHistoryPanel } from './DealStageHistoryPanel';
import { DealStageProgressBar } from './DealStageProgressBar';
import { LossReasonDialog } from './LossReasonDialog';
import { RecordNotesPanel } from '../activity/RecordNotesPanel';
import { RecordTasksPanel } from '../activity/RecordTasksPanel';
import { parseDealErrorMessage } from './use-deals';
import {
  useDealDetail,
  useDealDetailMutations,
  useDealHistory,
  useWorkspaceMembersLookup,
} from './use-deal-detail';

const STAGE_STATUS_META: Record<
  PipelineStageResponse['stageType'],
  { label: string; variant: 'admin' | 'success' | 'danger' }
> = {
  open: { label: 'Open', variant: 'admin' },
  won: { label: 'Won', variant: 'success' },
  lost: { label: 'Lost', variant: 'danger' },
};

export function DealDetailPage() {
  const { id } = useParams<{ id: string }>();
  const dealId = id ?? '';
  const { workspace } = useActiveWorkspace();
  const navigate = useNavigate();

  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [staleBanner, setStaleBanner] = useState<string | null>(null);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [lossStageTarget, setLossStageTarget] = useState<{
    targetStage: PipelineStageResponse;
    targetPipelineId: string;
    targetPipelineName?: string;
  } | null>(null);

  const {
    data: deal,
    isLoading: dealLoading,
    isError: dealError,
    error: dealQueryError,
    refetch: refetchDeal,
  } = useDealDetail(workspace.id, dealId);

  const { data: pipelines = [], refetch: refetchPipelines } = usePipelines(
    workspace.id,
  );
  const { members, membersByUserId } = useWorkspaceMembersLookup(workspace.id);

  const {
    data: history = [],
    isLoading: historyLoading,
    isError: historyError,
    error: historyQueryError,
    refetch: refetchHistory,
  } = useDealHistory(workspace.id, dealId, Boolean(deal));

  const {
    updateDeal,
    moveDealStage,
    deleteDeal,
    isVersionedPending,
    addContact,
    isAddingContact,
    updateContact,
    isUpdatingContact,
    removeContact,
    isRemovingContact,
  } = useDealDetailMutations({
    workspaceId: workspace.id,
    dealId,
    onStaleVersion: (msg) => setStaleBanner(msg),
  });

  // Reset transient modal/edit states on workspace or route deal switch
  useEffect(() => {
    setEditingName(false);
    setNameError(null);
    setStaleBanner(null);
    setDeleteOpen(false);
    setLossStageTarget(null);
  }, [workspace.id, dealId]);

  useEffect(() => {
    if (deal && !editingName) {
      setNameDraft(deal.name);
      setNameError(null);
    }
  }, [deal, editingName]);

  const handleReloadLatest = async () => {
    if (isManualRefreshing) return;
    setIsManualRefreshing(true);
    try {
      await Promise.all([refetchDeal(), refetchHistory(), refetchPipelines()]);
      setStaleBanner(null);
    } finally {
      setIsManualRefreshing(false);
    }
  };

  const handleSaveName = async () => {
    if (!deal) return;
    const trimmed = nameDraft.trim();
    if (trimmed.length === 0) {
      setNameError('Deal name is required');
      return;
    }
    setNameError(null);
    if (trimmed === deal.name) {
      setEditingName(false);
      return;
    }
    try {
      await updateDeal({ name: trimmed }, (current) => ({
        ...current,
        name: trimmed,
      }));
      setEditingName(false);
    } catch {
      // Error surfaced via toast/stale banner
    }
  };

  const handleSelectStage = (target: {
    targetStage: PipelineStageResponse;
    targetPipelineId: string;
    targetPipelineName?: string;
  }) => {
    if (!deal) return;
    if (
      target.targetStage.id === deal.stageId &&
      target.targetPipelineId === deal.pipelineId
    ) {
      return;
    }
    if (target.targetStage.stageType === 'lost') {
      setLossStageTarget(target);
      return;
    }
    void moveDealStage(target).catch(() => undefined);
  };

  const handleConfirmLossMove = async (lossReason?: string) => {
    if (!lossStageTarget) return;
    try {
      await moveDealStage({
        ...lossStageTarget,
        ...(lossReason !== undefined ? { lossReason } : {}),
      });
      setLossStageTarget(null);
    } catch {
      setLossStageTarget(null);
    }
  };

  const handleConfirmDelete = async () => {
    try {
      await deleteDeal();
      setDeleteOpen(false);
      navigate(`/w/${workspace.slug}/deals`);
    } catch {
      setDeleteOpen(false);
    }
  };

  if (dealLoading) {
    return (
      <div className="space-y-4 max-w-5xl" aria-label="Loading deal details">
        <Skeleton className="h-10 w-64 rounded" />
        <Skeleton className="h-16 w-full rounded-lg" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Skeleton className="md:col-span-2 h-80 rounded-lg" />
          <Skeleton className="md:col-span-1 h-80 rounded-lg" />
        </div>
      </div>
    );
  }

  const isNotFound =
    !deal &&
    (!dealError ||
      (dealQueryError instanceof ApiClientError &&
        (dealQueryError.status === 404 || dealQueryError.status === 400)));

  if (isNotFound) {
    return (
      <div className="p-8 text-center max-w-md mx-auto">
        <h2 className="text-base font-semibold text-content">Deal not found</h2>
        <p className="text-xs text-content-muted mt-1">
          This deal may have been deleted or does not exist in this workspace.
        </p>
        <Link
          to={`/w/${workspace.slug}/deals`}
          className="mt-4 inline-flex items-center gap-1.5 text-xs text-accent hover:underline font-medium"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Deals</span>
        </Link>
      </div>
    );
  }

  if (dealError || !deal) {
    return (
      <div className="max-w-5xl space-y-4">
        <div
          role="alert"
          className="rounded border border-danger/40 bg-danger-subtle p-4 text-xs text-danger flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              {parseDealErrorMessage(dealQueryError, 'Failed to load deal').message}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void refetchDeal()}
            >
              Retry
            </Button>
            <Link
              to={`/w/${workspace.slug}/deals`}
              className="inline-flex h-7 items-center rounded border border-stroke bg-surface px-2.5 text-xs font-medium text-content hover:bg-surface-hover"
            >
              Back to Deals
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const stageType = deal.stage?.stageType ?? 'open';
  const statusMeta = STAGE_STATUS_META[stageType];
  const stageColorMeta = getStageColorMeta(deal.stage?.color);
  const isContactMutating =
    isAddingContact || isUpdatingContact || isRemovingContact;

  return (
    <div className="space-y-4 max-w-5xl">
      {/* Record Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-stroke pb-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <Link
            to={`/w/${workspace.slug}/deals`}
            aria-label="Back to Deals"
            title="Back to Deals"
            className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded border border-stroke text-content-muted hover:text-content hover:bg-surface-hover transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </Link>

          <div className="min-w-0 flex-1 space-y-1">
            {!editingName ? (
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(deal.name);
                    setNameError(null);
                    setEditingName(true);
                  }}
                  aria-label="Edit deal name"
                  className="group inline-flex items-center gap-1.5 rounded px-1 -mx-1 py-0.5 text-left hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent min-w-0 max-w-full"
                >
                  <h1 className="text-lg font-semibold text-content break-words">
                    {deal.name}
                  </h1>
                  <Pencil className="h-3.5 w-3.5 shrink-0 text-content-faint opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity" />
                </button>

                <Badge variant={statusMeta.variant} className="gap-1.5 text-[10px]">
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      stageColorMeta.dotClass,
                    )}
                  />
                  <span>{statusMeta.label}</span>
                </Badge>

                {deal.stage && (
                  <span className="text-xs text-content-muted">
                    {deal.stage.name} ({deal.stage.probability}%)
                  </span>
                )}
              </div>
            ) : (
              <div className="space-y-1 max-w-md">
                <div className="flex items-center gap-1.5">
                  <Input
                    id="deal-detail-name"
                    name="dealName"
                    aria-label="Deal name"
                    value={nameDraft}
                    disabled={isVersionedPending}
                    autoFocus
                    maxLength={200}
                    onChange={(e) => {
                      setNameDraft(e.target.value);
                      if (nameError) setNameError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSaveName();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setNameDraft(deal.name);
                        setNameError(null);
                        setEditingName(false);
                      }
                    }}
                    className="h-8 text-sm font-medium"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={isVersionedPending}
                    onClick={() => void handleSaveName()}
                    className="h-8 text-xs shrink-0"
                  >
                    Save
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={isVersionedPending}
                    onClick={() => {
                      setNameDraft(deal.name);
                      setNameError(null);
                      setEditingName(false);
                    }}
                    className="h-8 text-xs shrink-0"
                  >
                    Cancel
                  </Button>
                </div>
                {nameError && (
                  <p role="alert" className="text-[11px] text-danger">
                    {nameError}
                  </p>
                )}
              </div>
            )}

            <p className="text-[11px] text-content-faint dark:text-content-muted">
              {deal.pipeline?.name ?? 'Pipeline'} &middot; Added{' '}
              {new Date(deal.createdAt).toLocaleDateString()}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void handleReloadLatest()}
            disabled={isManualRefreshing}
            className="h-8 gap-1.5"
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', isManualRefreshing && 'animate-spin')}
            />
            <span>Refresh</span>
          </Button>

          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isVersionedPending}
            onClick={() => setDeleteOpen(true)}
            className="h-8 gap-1.5 text-danger hover:bg-danger-subtle hover:border-danger/40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete deal</span>
          </Button>
        </div>
      </div>

      {/* Stale-Version Conflict Recovery Banner */}
      {staleBanner && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded border border-danger/40 bg-danger-subtle p-3 text-xs text-danger"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="font-medium">
              {staleBanner} Reload the latest version before making further changes.
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void handleReloadLatest()}
            disabled={isManualRefreshing}
            isLoading={isManualRefreshing}
            className="shrink-0 bg-surface"
          >
            Reload latest deal
          </Button>
        </div>
      )}

      {/* Stage Progress Bar */}
      <DealStageProgressBar
        deal={deal}
        pipelines={pipelines}
        isPending={isVersionedPending}
        onSelectStage={handleSelectStage}
      />

      {/* Main Two-Column CRM Record Body */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="md:col-span-2 space-y-6">
          <DealPropertiesCard
            workspaceId={workspace.id}
            workspaceSlug={workspace.slug}
            deal={deal}
            members={members}
            isUpdating={isVersionedPending}
            onPatchDeal={updateDeal}
          />

          <DealContactsCard
            workspaceId={workspace.id}
            dealId={deal.id}
            workspaceSlug={workspace.slug}
            contacts={deal.contacts ?? []}
            isMutating={isContactMutating}
            onAddContact={addContact}
            onUpdateContact={updateContact}
            onRemoveContact={removeContact}
          />

          <RecordTasksPanel
            workspaceId={workspace.id}
            entityType="deal"
            entityId={deal.id}
          />

          <RecordNotesPanel
            workspaceId={workspace.id}
            entityType="deal"
            entityId={deal.id}
          />
        </div>

        <div className="md:col-span-1">
          <DealStageHistoryPanel
            history={history}
            membersByUserId={membersByUserId}
            isLoading={historyLoading}
            isError={historyError}
            error={historyQueryError}
            onRetry={() => void refetchHistory()}
          />
        </div>
      </div>

      <LossReasonDialog
        open={Boolean(lossStageTarget)}
        onOpenChange={(open) => {
          if (!open) setLossStageTarget(null);
        }}
        targetStage={lossStageTarget?.targetStage ?? null}
        initialLossReason={deal.lossReason}
        isSubmitting={isVersionedPending}
        onConfirm={handleConfirmLossMove}
      />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete Deal"
        description={`Are you sure you want to delete "${deal.name}"? It will be hidden from pipelines and active views while preserving stage history.`}
        confirmLabel="Delete deal"
        variant="danger"
        isLoading={isVersionedPending}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}

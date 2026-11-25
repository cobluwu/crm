import React from 'react';
import { AlertCircle, ArrowRight, History, RefreshCw } from 'lucide-react';
import { DealStageHistoryResponse, MemberResponse } from '@crm/shared';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { parseDealErrorMessage } from './use-deals';

interface DealStageHistoryPanelProps {
  history: DealStageHistoryResponse[];
  membersByUserId: Map<string, MemberResponse>;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
}

const REASON_LABELS: Record<string, string> = {
  deal_created: 'Created',
  deal_moved: 'Stage moved',
  deal_updated: 'Deal updated',
};

function readMetaString(
  meta: Record<string, unknown> | null,
  key: string,
): string | null {
  const val = meta?.[key];
  return typeof val === 'string' && val.trim().length > 0 ? val : null;
}

function formatHistoryTimestamp(value: string | Date): {
  iso: string;
  label: string;
} {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) {
    return { iso: String(value), label: String(value) };
  }
  return {
    iso: d.toISOString(),
    label: d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }),
  };
}

export function DealStageHistoryPanel({
  history,
  membersByUserId,
  isLoading,
  isError,
  error,
  onRetry,
}: DealStageHistoryPanelProps) {
  return (
    <aside
      aria-label="Deal stage history"
      className="rounded-lg border border-stroke bg-surface p-4 space-y-3 h-fit"
    >
      <div className="flex items-center gap-2 border-b border-stroke pb-2.5">
        <History className="h-4 w-4 text-content-muted" />
        <h2 className="text-xs font-semibold text-content-faint dark:text-content-muted uppercase tracking-wider">
          Stage History
        </h2>
      </div>

      {isLoading ? (
        <div className="space-y-2.5" aria-label="Loading stage history">
          <Skeleton className="h-14 w-full rounded" />
          <Skeleton className="h-14 w-full rounded" />
          <Skeleton className="h-14 w-full rounded" />
        </div>
      ) : isError ? (
        <div
          role="alert"
          className="rounded border border-danger/30 bg-danger-subtle p-3 text-xs text-danger space-y-2"
        >
          <div className="flex items-start gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>
              {parseDealErrorMessage(error, 'Failed to load stage history').message}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onRetry}
            className="h-7 gap-1 text-[11px]"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Retry</span>
          </Button>
        </div>
      ) : history.length === 0 ? (
        <div className="rounded border border-dashed border-stroke bg-surface-subtle/40 p-4 text-center text-xs text-content-muted">
          No stage transitions recorded.
        </div>
      ) : (
        <ol className="space-y-3 text-xs">
          {history.map((entry) => {
            const prevStageName = readMetaString(
              entry.metadata,
              'previousStageName',
            );
            const newStageName =
              readMetaString(entry.metadata, 'newStageName') ?? 'Unknown stage';
            const prevPipelineName = readMetaString(
              entry.metadata,
              'previousPipelineName',
            );
            const newPipelineName = readMetaString(
              entry.metadata,
              'newPipelineName',
            );
            const isCrossPipeline =
              Boolean(entry.previousPipelineId) &&
              entry.previousPipelineId !== entry.newPipelineId;

            const actor = membersByUserId.get(entry.actorUserId);
            const actorLabel = actor?.user.name ?? 'Former workspace member';
            const reasonText = entry.reason
              ? REASON_LABELS[entry.reason] ?? entry.reason
              : null;
            const time = formatHistoryTimestamp(entry.changedAt);

            return (
              <li
                key={entry.id}
                data-history-entry-id={entry.id}
                className="relative rounded border border-stroke bg-surface-subtle p-2.5 space-y-1"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-medium text-content flex items-center flex-wrap gap-1">
                    {entry.previousStageId === null ? (
                      <>
                        <span className="text-content-muted font-normal">
                          Created in
                        </span>
                        <span>{newStageName}</span>
                      </>
                    ) : (
                      <>
                        <span className="text-content-muted">
                          {prevStageName ?? 'Previous stage'}
                        </span>
                        <ArrowRight className="h-3 w-3 text-content-faint shrink-0" />
                        <span>{newStageName}</span>
                      </>
                    )}
                  </div>

                  {reasonText && (
                    <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] text-content-muted shrink-0">
                      {reasonText}
                    </span>
                  )}
                </div>

                {isCrossPipeline && (prevPipelineName || newPipelineName) && (
                  <p className="text-[11px] text-content-muted">
                    Pipeline: {prevPipelineName ?? 'Previous'} &rarr;{' '}
                    {newPipelineName ?? 'Current'}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 text-[11px] text-content-faint dark:text-content-muted pt-0.5">
                  <span className="truncate">{actorLabel}</span>
                  <time dateTime={time.iso} className="shrink-0">
                    {time.label}
                  </time>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </aside>
  );
}

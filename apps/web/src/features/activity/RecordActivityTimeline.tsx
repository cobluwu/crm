import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  CheckSquare,
  Clock,
  FileText,
  History,
  Pencil,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import {
  ActivityEntityType,
  ActivityFilter,
  ActivityTimelineItem,
  MemberResponse,
} from '@crm/shared';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { ApiClientError } from '../../lib/api-client';
import { useWorkspaceMembersLookup } from '../deals/use-deal-detail';
import { useActivityTimeline } from './use-activity';

interface RecordActivityTimelineProps {
  workspaceId: string;
  entityType: ActivityEntityType;
  entityId: string;
}

const DEAL_FIELD_LABELS: Record<string, string> = {
  name: 'Name',
  amount: 'Amount',
  currency: 'Currency',
  expected_close_date: 'Expected close date',
  owner_id: 'Owner',
  company_id: 'Company',
  loss_reason: 'Loss reason',
};

function readMetaString(
  meta: Record<string, unknown> | null,
  key: string,
): string | null {
  const val = meta?.[key];
  return typeof val === 'string' && val.trim().length > 0 ? val : null;
}

function formatTimelineTimestamp(value: string): {
  iso: string;
  label: string;
} {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    return { iso: value, label: value };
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

function formatChangeValue(
  field: string,
  value: unknown,
  membersByUserId: Map<string, MemberResponse>,
): string {
  if (value === null || value === undefined || value === '') {
    if (field === 'owner_id') return 'Unassigned';
    if (field === 'company_id') return 'None';
    return 'Empty';
  }

  const str = String(value);

  if (field === 'owner_id') {
    const member = membersByUserId.get(str);
    return member?.user.name?.trim() || 'Workspace member';
  }

  if (field === 'expected_close_date') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      return str;
    }
    const d = new Date(str);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }

  return str;
}

interface ParsedDealChange {
  field: string;
  label: string;
  fromText: string;
  toText: string;
}

function parseDealChanges(
  metadata: Record<string, unknown> | null,
  membersByUserId: Map<string, MemberResponse>,
): ParsedDealChange[] {
  const rawChanges = metadata?.changes;
  if (!rawChanges || typeof rawChanges !== 'object' || Array.isArray(rawChanges)) {
    return [];
  }

  const entries: ParsedDealChange[] = [];
  for (const [field, diff] of Object.entries(rawChanges as Record<string, unknown>)) {
    if (!diff || typeof diff !== 'object' || Array.isArray(diff)) {
      continue;
    }
    const diffObj = diff as Record<string, unknown>;
    const label =
      DEAL_FIELD_LABELS[field] ??
      field.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

    entries.push({
      field,
      label,
      fromText: formatChangeValue(field, diffObj.from, membersByUserId),
      toText: formatChangeValue(field, diffObj.to, membersByUserId),
    });
  }

  return entries;
}

function getEventIcon(item: ActivityTimelineItem) {
  if (item.source === 'stage_history') {
    return (
      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/10 text-accent">
        <History className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
    );
  }

  switch (item.eventType) {
    case 'note_created':
      return (
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-muted text-content-muted">
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      );
    case 'task_created':
      return (
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-muted text-content-muted">
          <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      );
    case 'task_completed':
      return (
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-success/10 text-success">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      );
    case 'task_reopened':
      return (
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-warning/10 text-warning">
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      );
    case 'deal_updated':
      return (
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-muted text-content-muted">
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      );
    default:
      return (
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-muted text-content-muted">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      );
  }
}

interface TimelineEventRowProps {
  item: ActivityTimelineItem;
  membersByUserId: Map<string, MemberResponse>;
}

const TimelineEventRow = React.memo(function TimelineEventRow({
  item,
  membersByUserId,
}: TimelineEventRowProps) {
  const actorLabel = item.actorDisplayName?.trim() || 'Workspace member';
  const time = formatTimelineTimestamp(item.occurredAt);

  const renderBody = () => {
    if (item.source === 'stage_history') {
      const prevStageName = readMetaString(item.metadata, 'previousStageName');
      const newStageName =
        readMetaString(item.metadata, 'newStageName') ?? 'Unknown stage';
      const prevPipelineName = readMetaString(item.metadata, 'previousPipelineName');
      const newPipelineName = readMetaString(item.metadata, 'newPipelineName');
      const isCrossPipeline =
        Boolean(prevPipelineName) &&
        Boolean(newPipelineName) &&
        prevPipelineName !== newPipelineName;

      return (
        <div className="space-y-1">
          <div className="font-medium text-content flex items-center flex-wrap gap-1">
            {prevStageName === null ? (
              <>
                <span className="text-content-muted font-normal">Created in</span>
                <span>{newStageName}</span>
              </>
            ) : (
              <>
                <span className="text-content-muted">{prevStageName}</span>
                <ArrowRight
                  className="h-3 w-3 text-content-faint shrink-0"
                  aria-hidden="true"
                />
                <span>{newStageName}</span>
              </>
            )}
          </div>
          {isCrossPipeline && (
            <p className="text-[11px] text-content-muted">
              Pipeline: {prevPipelineName} → {newPipelineName}
            </p>
          )}
        </div>
      );
    }

    if (item.eventType === 'note_created') {
      const noteSnippet = readMetaString(item.metadata, 'noteSnippet');
      return (
        <div className="space-y-1">
          <p className="font-medium text-content">Added a note</p>
          {noteSnippet && (
            <p className="text-[11px] text-content-muted whitespace-pre-wrap break-words">
              {noteSnippet}
            </p>
          )}
        </div>
      );
    }

    if (item.eventType === 'task_created') {
      const taskTitle = readMetaString(item.metadata, 'taskTitle');
      return (
        <div className="space-y-1">
          <p className="font-medium text-content">Created task</p>
          {taskTitle && (
            <p className="text-[11px] text-content-muted break-words">{taskTitle}</p>
          )}
        </div>
      );
    }

    if (item.eventType === 'task_completed') {
      const taskTitle = readMetaString(item.metadata, 'taskTitle');
      return (
        <div className="space-y-1">
          <p className="font-medium text-content">Completed task</p>
          {taskTitle && (
            <p className="text-[11px] text-content-muted break-words">{taskTitle}</p>
          )}
        </div>
      );
    }

    if (item.eventType === 'task_reopened') {
      const taskTitle = readMetaString(item.metadata, 'taskTitle');
      return (
        <div className="space-y-1">
          <p className="font-medium text-content">Reopened task</p>
          {taskTitle && (
            <p className="text-[11px] text-content-muted break-words">{taskTitle}</p>
          )}
        </div>
      );
    }

    if (item.eventType === 'deal_updated') {
      const changes = parseDealChanges(item.metadata, membersByUserId);
      return (
        <div className="space-y-1.5">
          <p className="font-medium text-content">Updated deal</p>
          {changes.length > 0 && (
            <ul className="space-y-1 text-[11px] text-content-muted">
              {changes.map((change) => (
                <li key={change.field} className="flex flex-wrap items-center gap-1">
                  <span className="font-medium text-content">{change.label}:</span>
                  <span>{change.fromText}</span>
                  <ArrowRight
                    className="h-2.5 w-2.5 text-content-faint shrink-0"
                    aria-hidden="true"
                  />
                  <span className="text-content">{change.toText}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    }

    return <p className="font-medium text-content">{item.eventType}</p>;
  };

  return (
    <li
      data-activity-id={item.id}
      data-activity-source={item.source}
      className="relative rounded border border-stroke bg-surface-subtle p-2.5 space-y-1.5"
    >
      <div className="flex items-start gap-2.5">
        {getEventIcon(item)}
        <div className="min-w-0 flex-1 space-y-1">
          {renderBody()}
          <div className="flex items-center justify-between gap-2 text-[11px] text-content-muted pt-0.5">
            <span className="truncate">{actorLabel}</span>
            <time dateTime={time.iso} title={time.iso} className="shrink-0">
              {time.label}
            </time>
          </div>
        </div>
      </div>
    </li>
  );
});

export function RecordActivityTimeline({
  workspaceId,
  entityType,
  entityId,
}: RecordActivityTimelineProps) {
  const [filter, setFilter] = useState<ActivityFilter>('all');

  useEffect(() => {
    setFilter('all');
  }, [workspaceId, entityType, entityId]);

  const effectiveFilter: ActivityFilter =
    entityType !== 'deal' && filter === 'stage' ? 'all' : filter;

  const {
    items,
    isLoading,
    isError,
    error,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    refetch,
  } = useActivityTimeline(workspaceId, entityType, entityId, effectiveFilter);

  const { membersByUserId } = useWorkspaceMembersLookup(
    workspaceId,
    entityType === 'deal',
  );

  const filterOptions: Array<{ value: ActivityFilter; label: string }> =
    entityType === 'deal'
      ? [
          { value: 'all', label: 'All' },
          { value: 'stage', label: 'Stage' },
          { value: 'notes_tasks', label: 'Notes & Tasks' },
        ]
      : [
          { value: 'all', label: 'All' },
          { value: 'notes_tasks', label: 'Notes & Tasks' },
        ];

  const errorMessage =
    error instanceof ApiClientError && error.message
      ? error.message
      : error instanceof Error && error.message
        ? error.message
        : 'Failed to load activity timeline';

  const emptyMessage =
    effectiveFilter === 'stage'
      ? 'No stage transitions recorded.'
      : effectiveFilter === 'notes_tasks'
        ? 'No notes or task activity yet.'
        : 'No activity recorded yet.';

  return (
    <aside
      aria-label="Activity timeline"
      className="rounded-lg border border-stroke bg-surface p-4 space-y-3 h-fit"
    >
      <div className="flex items-center justify-between gap-2 border-b border-stroke pb-2.5">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-content-muted" aria-hidden="true" />
          <h2 className="text-xs font-semibold text-content-faint dark:text-content-muted uppercase tracking-wider">
            Activity
          </h2>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Filter activity timeline"
        className="flex flex-wrap gap-1 rounded-md bg-surface-subtle p-1 border border-stroke"
      >
        {filterOptions.map((option) => {
          const active = effectiveFilter === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(option.value)}
              className={`flex-1 min-w-fit rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                active
                  ? 'bg-surface text-content shadow-sm border border-stroke'
                  : 'text-content-muted hover:text-content border border-transparent'
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <div className="space-y-2.5" aria-label="Loading activity timeline">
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
            <span>{errorMessage}</span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void refetch()}
            className="h-7 gap-1 text-[11px]"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Retry</span>
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded border border-dashed border-stroke bg-surface-subtle/40 p-4 text-center text-xs text-content-muted">
          {emptyMessage}
        </div>
      ) : (
        <div className="space-y-3">
          <ol className="space-y-2.5 text-xs">
            {items.map((item) => (
              <TimelineEventRow
                key={`${item.source}:${item.id}`}
                item={item}
                membersByUserId={membersByUserId}
              />
            ))}
          </ol>

          {hasNextPage && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isFetchingNextPage}
              onClick={() => void fetchNextPage()}
              className="w-full h-8 text-xs"
            >
              {isFetchingNextPage ? 'Loading more...' : 'Load more'}
            </Button>
          )}
        </div>
      )}
    </aside>
  );
}

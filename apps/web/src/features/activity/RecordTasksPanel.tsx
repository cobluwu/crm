import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  ListTodo,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { ActivityEntityType, TaskPriorityValue, TaskResponse } from '@crm/shared';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { Skeleton } from '../../components/ui/skeleton';
import { useOptionalAuth } from '../auth/auth-context';
import { useActiveWorkspace } from '../workspaces/workspace-context';
import { useWorkspaceMembersLookup } from '../deals/use-deal-detail';
import { TaskDialog } from './TaskDialog';
import { useTaskMutations, useTasks } from './use-tasks';

interface RecordTasksPanelProps {
  workspaceId: string;
  entityType: ActivityEntityType;
  entityId: string;
}

const PRIORITY_VARIANTS: Record<
  TaskPriorityValue,
  { label: string; variant: 'default' | 'member' | 'admin' | 'danger' }
> = {
  low: { label: 'Low', variant: 'default' },
  medium: { label: 'Medium', variant: 'member' },
  high: { label: 'High', variant: 'admin' },
  urgent: { label: 'Urgent', variant: 'danger' },
};

export function isTaskOverdueUtc(task: TaskResponse): boolean {
  if (task.status !== 'open') return false;
  if (task.dueAt) {
    return new Date(task.dueAt).getTime() < Date.now();
  }
  if (task.dueDate) {
    const todayUtc = new Date().toISOString().slice(0, 10);
    return task.dueDate < todayUtc;
  }
  return false;
}

function formatDueDisplay(task: TaskResponse): string | null {
  if (!task.dueDate) return null;
  if (task.dueAt) {
    const dt = new Date(task.dueAt);
    if (!Number.isNaN(dt.getTime())) {
      return `${task.dueDate} · ${dt.toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      })}`;
    }
  }
  return task.dueDate;
}

export function RecordTasksPanel({
  workspaceId,
  entityType,
  entityId,
}: RecordTasksPanelProps) {
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const { workspace } = useActiveWorkspace();
  const { members, membersByUserId } = useWorkspaceMembersLookup(workspaceId);

  const [staleBanner, setStaleBanner] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskResponse | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TaskResponse | null>(null);

  const {
    tasks,
    total,
    isLoading,
    isError,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useTasks(workspaceId, entityType, entityId);

  const {
    createTask,
    isCreatingTask,
    updateTask,
    completeTask,
    reopenTask,
    deleteTask,
    pendingTaskIds,
  } = useTaskMutations(workspaceId, entityType, entityId, {
    onStaleVersion: (msg) => setStaleBanner(msg),
  });

  useEffect(() => {
    setStaleBanner(null);
    setDialogOpen(false);
    setEditingTask(null);
    setDeleteTarget(null);
  }, [workspaceId, entityId]);

  const orderedTasks = useMemo(() => {
    const open = tasks.filter((t) => t.status === 'open');
    const completed = tasks.filter((t) => t.status === 'completed');
    return [...open, ...completed];
  }, [tasks]);

  const canDeleteTask = (task: TaskResponse): boolean => {
    if (workspace.role === 'owner' || workspace.role === 'admin') return true;
    return Boolean(
      user?.id && (task.createdBy === user.id || task.assigneeId === user.id),
    );
  };

  const resolveAssigneeName = (assigneeId: string | null): string => {
    if (!assigneeId) return 'Unassigned';
    const member = membersByUserId.get(assigneeId);
    return member ? member.user.name : 'Former workspace member';
  };

  return (
    <section
      aria-label="Tasks"
      className="rounded-lg border border-stroke bg-surface p-5 space-y-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ListTodo className="h-4 w-4 text-content-muted" />
          <h2 className="text-sm font-semibold text-content">
            Tasks{total > 0 ? ` (${total})` : ''}
          </h2>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            setEditingTask(null);
            setDialogOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5 mr-1" />
          Add task
        </Button>
      </div>

      {staleBanner && (
        <div
          role="alert"
          className="rounded border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            {staleBanner}
          </span>
          <button
            type="button"
            onClick={() => setStaleBanner(null)}
            className="text-[11px] underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-14 w-full rounded" />
          <Skeleton className="h-14 w-full rounded" />
        </div>
      ) : isError ? (
        <div className="rounded border border-danger/30 bg-danger/5 p-3 text-xs flex items-center justify-between">
          <span className="text-danger">Failed to load tasks.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      ) : orderedTasks.length === 0 ? (
        <p className="text-xs text-content-muted py-2">No tasks yet.</p>
      ) : (
        <div className="space-y-2.5">
          {orderedTasks.map((task) => {
            const isCompleted = task.status === 'completed';
            const isPending = Boolean(pendingTaskIds[task.id]);
            const overdue = isTaskOverdueUtc(task);
            const dueDisplay = formatDueDisplay(task);
            const priorityMeta = PRIORITY_VARIANTS[task.priority];

            return (
              <div
                key={task.id}
                className="rounded-md border border-stroke bg-surface-subtle/40 p-3 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <button
                    type="button"
                    aria-label={
                      isCompleted
                        ? `Reopen task ${task.title}`
                        : `Complete task ${task.title}`
                    }
                    disabled={isPending}
                    onClick={() => {
                      setStaleBanner(null);
                      if (isCompleted) {
                        void reopenTask(task).catch(() => {});
                      } else {
                        void completeTask(task).catch(() => {});
                      }
                    }}
                    className="mt-0.5 text-content-muted hover:text-accent disabled:opacity-50 shrink-0"
                  >
                    {isCompleted ? (
                      <CheckCircle2 className="h-4 w-4 text-accent" />
                    ) : (
                      <Circle className="h-4 w-4" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-xs font-medium break-words ${
                          isCompleted
                            ? 'line-through text-content-muted'
                            : 'text-content'
                        }`}
                      >
                        {task.title}
                      </span>
                      <Badge variant={priorityMeta.variant}>
                        {priorityMeta.label}
                      </Badge>
                      {overdue && <Badge variant="danger">Overdue</Badge>}
                    </div>

                    {task.description && (
                      <p className="text-[11px] text-content-muted whitespace-pre-wrap break-words">
                        {task.description}
                      </p>
                    )}

                    <div className="text-[11px] text-content-faint flex items-center gap-2 flex-wrap">
                      <span>Assignee: {resolveAssigneeName(task.assigneeId)}</span>
                      {dueDisplay && (
                        <>
                          <span>·</span>
                          <span className={overdue ? 'text-danger font-medium' : undefined}>
                            Due: {dueDisplay}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={`Edit task ${task.title}`}
                    disabled={isPending}
                    onClick={() => {
                      setEditingTask(task);
                      setDialogOpen(true);
                    }}
                    className="p-1 text-content-muted hover:text-content rounded hover:bg-surface-hover disabled:opacity-50"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>

                  {canDeleteTask(task) && (
                    <button
                      type="button"
                      aria-label={`Delete task ${task.title}`}
                      disabled={isPending}
                      onClick={() => setDeleteTarget(task)}
                      className="p-1 text-content-muted hover:text-danger rounded hover:bg-surface-hover disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {hasNextPage && (
            <div className="pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void fetchNextPage()}
                isLoading={isFetchingNextPage}
                disabled={isFetchingNextPage}
              >
                Load more tasks
              </Button>
            </div>
          )}
        </div>
      )}

      <TaskDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditingTask(null);
        }}
        task={editingTask}
        members={members}
        isSubmitting={
          editingTask ? Boolean(pendingTaskIds[editingTask.id]) : isCreatingTask
        }
        onSubmit={async (values) => {
          setStaleBanner(null);
          if (editingTask) {
            await updateTask(editingTask, values);
          } else {
            await createTask(values);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete Task"
        description={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.title}"?`
            : ''
        }
        confirmLabel="Delete task"
        variant="danger"
        isLoading={
          deleteTarget ? Boolean(pendingTaskIds[deleteTarget.id]) : false
        }
        onConfirm={async () => {
          if (!deleteTarget) return;
          await deleteTask(deleteTarget);
          setDeleteTarget(null);
        }}
      />
    </section>
  );
}

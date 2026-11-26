import React, { useEffect, useState } from 'react';
import { MemberResponse, TaskPriorityValue, TaskResponse } from '@crm/shared';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';

interface TaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: TaskResponse | null;
  members: MemberResponse[];
  isSubmitting: boolean;
  onSubmit: (values: {
    title: string;
    description: string | null;
    priority: TaskPriorityValue;
    due_date: string | null;
    due_at: string | null;
    assignee_id: string | null;
  }) => Promise<void>;
}

function toLocalTimeInput(isoUtc: string | null): string {
  if (!isoUtc) return '';
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) return '';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function combineLocalDateAndTimeToUtcIso(
  dueDate: string,
  dueTime: string,
): string | null {
  if (!dueDate || !dueTime) return null;
  const [y, m, d] = dueDate.split('-').map(Number);
  const [hh, mm] = dueTime.split(':').map(Number);
  const local = new Date(y!, m! - 1, d!, hh!, mm!, 0, 0);
  if (Number.isNaN(local.getTime())) return null;
  return local.toISOString();
}

export function TaskDialog({
  open,
  onOpenChange,
  task,
  members,
  isSubmitting,
  onSubmit,
}: TaskDialogProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriorityValue>('medium');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [initialDueDate, setInitialDueDate] = useState('');
  const [initialDueTime, setInitialDueTime] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (task) {
      const nextDate = task.dueDate ?? '';
      const nextTime = toLocalTimeInput(task.dueAt);
      setTitle(task.title);
      setDescription(task.description ?? '');
      setPriority(task.priority);
      setDueDate(nextDate);
      setDueTime(nextTime);
      setInitialDueDate(nextDate);
      setInitialDueTime(nextTime);
      setAssigneeId(task.assigneeId ?? '');
    } else {
      setTitle('');
      setDescription('');
      setPriority('medium');
      setDueDate('');
      setDueTime('');
      setInitialDueDate('');
      setInitialDueTime('');
      setAssigneeId('');
    }
    setError(null);
  }, [open, task]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Task title is required');
      return;
    }
    if (trimmedTitle.length > 200) {
      setError('Task title cannot exceed 200 characters');
      return;
    }
    if (dueTime && !dueDate) {
      setError('Due date is required when a due time is specified');
      return;
    }

    const deadlineUnchanged =
      Boolean(task) && dueDate === initialDueDate && dueTime === initialDueTime;

    const normalizedDate = deadlineUnchanged
      ? task!.dueDate
      : dueDate
        ? dueDate
        : null;
    const normalizedDueAt = deadlineUnchanged
      ? task!.dueAt
      : normalizedDate && dueTime
        ? combineLocalDateAndTimeToUtcIso(normalizedDate, dueTime)
        : null;

    setError(null);
    try {
      await onSubmit({
        title: trimmedTitle,
        description: description.trim() ? description.trim() : null,
        priority,
        due_date: normalizedDate,
        due_at: normalizedDueAt,
        assignee_id: assigneeId || null,
      });
      onOpenChange(false);
    } catch {
      // Surfacing handled by hook toast
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{task ? 'Edit task' : 'Create task'}</DialogTitle>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="task-title-input" className="text-xs font-medium text-content">
              Title
            </label>
            <Input
              id="task-title-input"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Follow up with buyer"
              disabled={isSubmitting}
              autoFocus
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="task-description-input"
              className="text-xs font-medium text-content"
            >
              Description
            </label>
            <textarea
              id="task-description-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="Optional details..."
              disabled={isSubmitting}
              className="w-full rounded-md border border-stroke bg-surface px-3 py-2 text-xs text-content placeholder:text-content-faint focus:border-accent focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="task-priority-select"
                className="text-xs font-medium text-content"
              >
                Priority
              </label>
              <select
                id="task-priority-select"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriorityValue)}
                disabled={isSubmitting}
                className="w-full h-9 rounded-md border border-stroke bg-surface px-2.5 text-xs text-content focus:border-accent focus:outline-none"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="task-assignee-select"
                className="text-xs font-medium text-content"
              >
                Assignee
              </label>
              <select
                id="task-assignee-select"
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                disabled={isSubmitting}
                className="w-full h-9 rounded-md border border-stroke bg-surface px-2.5 text-xs text-content focus:border-accent focus:outline-none"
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="task-due-date-input"
                className="text-xs font-medium text-content"
              >
                Due date
              </label>
              <Input
                id="task-due-date-input"
                type="date"
                value={dueDate}
                onChange={(e) => {
                  const next = e.target.value;
                  setDueDate(next);
                  if (!next) setDueTime('');
                }}
                disabled={isSubmitting}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="task-due-time-input"
                className="text-xs font-medium text-content"
              >
                Due time (optional)
              </label>
              <Input
                id="task-due-time-input"
                type="time"
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
                disabled={isSubmitting || !dueDate}
              />
            </div>
          </div>

          {error && <p className="text-xs text-danger">{error}</p>}

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" isLoading={isSubmitting} disabled={isSubmitting}>
              {task ? 'Save changes' : 'Create task'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

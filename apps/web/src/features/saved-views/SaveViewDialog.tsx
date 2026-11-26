import React, { useEffect, useState } from 'react';
import { SavedViewVisibility } from '@crm/shared';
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

interface SaveViewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'create' | 'edit';
  initialName?: string;
  initialVisibility?: SavedViewVisibility;
  canManageWorkspaceViews: boolean;
  isSubmitting: boolean;
  onSubmit: (values: {
    name: string;
    visibility: SavedViewVisibility;
  }) => Promise<void>;
}

export function SaveViewDialog({
  open,
  onOpenChange,
  mode,
  initialName = '',
  initialVisibility = 'personal',
  canManageWorkspaceViews,
  isSubmitting,
  onSubmit,
}: SaveViewDialogProps) {
  const [name, setName] = useState(initialName);
  const [visibility, setVisibility] = useState<SavedViewVisibility>(initialVisibility);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(initialName);
      setVisibility(initialVisibility);
      setError(null);
    }
  }, [open, initialName, initialVisibility]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('View name is required');
      return;
    }
    if (trimmed.length > 80) {
      setError('View name cannot exceed 80 characters');
      return;
    }
    setError(null);
    try {
      await onSubmit({ name: trimmed, visibility });
      onOpenChange(false);
    } catch {
      // Error surfaced via toast/stale banner
    }
  };

  // Workspace views cannot be downgraded to personal views
  const canChangeVisibility =
    canManageWorkspaceViews &&
    (mode === 'create' || initialVisibility === 'personal');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {mode === 'create' ? 'Save current view' : 'Edit saved view'}
          </DialogTitle>
          <DialogDescription>
            {mode === 'create'
              ? 'Save your current filters, sorting, and column layout for quick reuse.'
              : 'Update the name or visibility of this saved view.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="saved-view-name"
              className="block text-xs font-medium text-content"
            >
              View name
            </label>
            <Input
              id="saved-view-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. High-value Q4 deals"
              maxLength={80}
              error={Boolean(error)}
              autoFocus
            />
            {error && <p className="text-[11px] text-danger">{error}</p>}
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-content">
              Visibility
            </span>
            {canChangeVisibility ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setVisibility('personal')}
                  aria-pressed={visibility === 'personal'}
                  className={`rounded border px-3 py-2 text-left text-xs transition-colors ${
                    visibility === 'personal'
                      ? 'border-accent bg-accent/10 text-content font-medium'
                      : 'border-stroke bg-surface text-content-muted hover:text-content'
                  }`}
                >
                  <div>Personal</div>
                  <div className="text-[11px] text-content-muted font-normal">
                    Only visible to you
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setVisibility('workspace')}
                  aria-pressed={visibility === 'workspace'}
                  className={`rounded border px-3 py-2 text-left text-xs transition-colors ${
                    visibility === 'workspace'
                      ? 'border-accent bg-accent/10 text-content font-medium'
                      : 'border-stroke bg-surface text-content-muted hover:text-content'
                  }`}
                >
                  <div>Workspace</div>
                  <div className="text-[11px] text-content-muted font-normal">
                    Shared with all members
                  </div>
                </button>
              </div>
            ) : (
              <p className="rounded border border-stroke bg-surface-subtle px-3 py-2 text-xs text-content-muted">
                {visibility === 'workspace'
                  ? 'Workspace view (shared with all workspace members)'
                  : 'Personal view (only visible to you)'}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              isLoading={isSubmitting}
              disabled={isSubmitting}
            >
              {mode === 'create' ? 'Save view' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

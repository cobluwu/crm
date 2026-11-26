import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Check,
  ChevronDown,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Users,
} from 'lucide-react';
import {
  SavedViewObjectType,
  SavedViewResponse,
  SavedViewVisibility,
} from '@crm/shared';
import { Button } from '../../components/ui/button';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { Skeleton } from '../../components/ui/skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { SaveViewDialog } from './SaveViewDialog';

interface SavedViewsBarProps {
  views: SavedViewResponse[];
  activeViewId: string | null;
  isDirty: boolean;
  isLoading: boolean;
  isError: boolean;
  staleBanner: string | null;
  warnings?: string[];
  currentUserId: string | null;
  canManageWorkspaceViews: boolean;
  isSaving: boolean;
  isDeleting: boolean;
  onSelectView: (view: SavedViewResponse | null) => void;
  onRetryLoad: () => void;
  onRefreshViews: () => void;
  onCreateView: (values: {
    name: string;
    visibility: SavedViewVisibility;
  }) => Promise<SavedViewResponse>;
  onUpdateActiveView: (values: {
    name?: string;
    visibility?: SavedViewVisibility;
    includeConfig?: boolean;
  }) => Promise<void>;
  onDeleteActiveView: () => Promise<void>;
  objectType: SavedViewObjectType;
}

export function SavedViewsBar({
  views,
  activeViewId,
  isDirty,
  isLoading,
  isError,
  staleBanner,
  warnings = [],
  currentUserId,
  canManageWorkspaceViews,
  isSaving,
  isDeleting,
  onSelectView,
  onRetryLoad,
  onRefreshViews,
  onCreateView,
  onUpdateActiveView,
  onDeleteActiveView,
}: SavedViewsBarProps) {
  const [dialogMode, setDialogMode] = useState<'create' | 'edit' | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  useEffect(() => {
    if (staleBanner) {
      setDialogMode(null);
    }
  }, [staleBanner]);

  const activeView = useMemo(
    () => views.find((v) => v.id === activeViewId) ?? null,
    [views, activeViewId],
  );

  const personalViews = useMemo(
    () => views.filter((v) => v.visibility === 'personal'),
    [views],
  );
  const workspaceViews = useMemo(
    () => views.filter((v) => v.visibility === 'workspace'),
    [views],
  );

  const canManageActiveView = Boolean(
    activeView &&
      (activeView.visibility === 'workspace'
        ? canManageWorkspaceViews
        : Boolean(currentUserId && activeView.ownerUserId === currentUserId)),
  );

  return (
    <div className="space-y-2 shrink-0">
      <div className="flex flex-wrap items-center gap-2">
        {isLoading ? (
          <Skeleton className="h-7 w-40 rounded" />
        ) : isError ? (
          <div className="flex items-center gap-1.5 rounded border border-danger/30 bg-danger-subtle px-2.5 py-1 text-xs text-danger">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>Failed to load saved views</span>
            <button
              type="button"
              onClick={onRetryLoad}
              className="underline font-medium ml-1"
            >
              Retry
            </button>
          </div>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant={activeView ? 'secondary' : 'outline'}
                aria-label="Saved views"
                className="h-7 gap-1.5 text-xs font-normal"
              >
                <Bookmark className="h-3.5 w-3.5 text-content-muted" />
                <span className="max-w-[180px] truncate">
                  {activeView ? activeView.name : 'Default view'}
                </span>
                {activeView && (
                  <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] text-content-muted border border-stroke">
                    {activeView.visibility === 'workspace' ? 'Workspace' : 'Personal'}
                  </span>
                )}
                {activeView && isDirty && (
                  <span className="text-[10px] font-medium text-accent">
                    • Modified
                  </span>
                )}
                <ChevronDown className="h-3 w-3 text-content-muted" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64 max-h-80 overflow-y-auto">
              <DropdownMenuItem
                onSelect={() => onSelectView(null)}
                className="flex items-center justify-between text-xs"
              >
                <span>Default view (unsaved)</span>
                {!activeView && <Check className="h-3.5 w-3.5 text-accent" />}
              </DropdownMenuItem>

              {personalViews.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-[10px] font-semibold text-content-faint uppercase tracking-wider">
                    Personal Views
                  </DropdownMenuLabel>
                  {personalViews.map((view) => (
                    <DropdownMenuItem
                      key={view.id}
                      onSelect={() => onSelectView(view)}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <Lock className="h-3 w-3 shrink-0 text-content-muted" />
                        <span className="truncate">{view.name}</span>
                      </span>
                      {activeView?.id === view.id && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-accent" />
                      )}
                    </DropdownMenuItem>
                  ))}
                </>
              )}

              {workspaceViews.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-[10px] font-semibold text-content-faint uppercase tracking-wider">
                    Workspace Views
                  </DropdownMenuLabel>
                  {workspaceViews.map((view) => (
                    <DropdownMenuItem
                      key={view.id}
                      onSelect={() => onSelectView(view)}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <Users className="h-3 w-3 shrink-0 text-content-muted" />
                        <span className="truncate">{view.name}</span>
                      </span>
                      {activeView?.id === view.id && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-accent" />
                      )}
                    </DropdownMenuItem>
                  ))}
                </>
              )}

              {views.length === 0 && (
                <>
                  <DropdownMenuSeparator />
                  <div className="px-2 py-2 text-[11px] text-content-muted text-center">
                    No saved views yet.
                  </div>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setDialogMode('create')}
          className="h-7 gap-1 text-xs font-normal"
        >
          <Plus className="h-3 w-3" />
          <span>Save view</span>
        </Button>

        {activeView && canManageActiveView && (
          <>
            {isDirty && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={isSaving}
                onClick={() => void onUpdateActiveView({ includeConfig: true })}
                className="h-7 gap-1 text-xs"
              >
                <Save className="h-3 w-3" />
                <span>Save changes</span>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={isSaving}
              onClick={() => setDialogMode('edit')}
              aria-label="Edit saved view"
              className="h-7 gap-1 text-xs text-content-muted hover:text-content"
            >
              <Pencil className="h-3 w-3" />
              <span>Edit</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={isDeleting}
              onClick={() => setDeleteConfirmOpen(true)}
              aria-label="Delete saved view"
              className="h-7 gap-1 text-xs text-content-muted hover:text-danger"
            >
              <Trash2 className="h-3 w-3" />
              <span>Delete</span>
            </Button>
          </>
        )}
      </div>

      {staleBanner && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded border border-warning/40 bg-warning-subtle/30 px-3 py-1.5 text-xs text-content"
        >
          <span>{staleBanner}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onRefreshViews}
            className="h-6 gap-1 text-[11px]"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Reload latest</span>
          </Button>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="rounded border border-stroke bg-surface-subtle px-3 py-1.5 text-[11px] text-content-muted">
          {warnings.join(' ')}
        </div>
      )}

      <SaveViewDialog
        open={dialogMode !== null}
        onOpenChange={(open) => {
          if (!open) setDialogMode(null);
        }}
        mode={dialogMode === 'edit' ? 'edit' : 'create'}
        initialName={dialogMode === 'edit' && activeView ? activeView.name : ''}
        initialVisibility={
          dialogMode === 'edit' && activeView ? activeView.visibility : 'personal'
        }
        canManageWorkspaceViews={canManageWorkspaceViews}
        isSubmitting={isSaving}
        onSubmit={async (values) => {
          if (dialogMode === 'edit' && activeView) {
            await onUpdateActiveView({
              name: values.name,
              visibility: values.visibility,
            });
          } else {
            const created = await onCreateView(values);
            onSelectView(created);
          }
        }}
      />

      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        title="Delete Saved View"
        description={
          activeView
            ? `Are you sure you want to delete "${activeView.name}"?`
            : 'Are you sure you want to delete this saved view?'
        }
        confirmLabel="Delete"
        variant="danger"
        isLoading={isDeleting}
        onConfirm={async () => {
          await onDeleteActiveView();
          setDeleteConfirmOpen(false);
        }}
      />
    </div>
  );
}

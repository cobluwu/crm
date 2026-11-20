import React, { useState, useEffect } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, apiEndpoints, ApiClientError } from '../../lib/api-client';
import { useActiveWorkspace } from './workspace-context';
import { useAuth } from '../auth/auth-context';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { useToast } from '../../components/ui/toast';
import { AlertCircle, AlertTriangle } from 'lucide-react';

export function WorkspaceSettingsPage() {
  const { workspace, isOwner, isAdmin } = useActiveWorkspace();
  const { refetch: refetchAuth } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [name, setName] = useState(workspace.name);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  // Sync local name whenever the active workspace changes (e.g. the user
  // switches workspaces via the sidebar while this page is mounted).
  // Without this, the stale name from the previous workspace would pre-fill
  // the form and cause an accidental rename of the newly-selected workspace.
  useEffect(() => {
    setName(workspace.name);
    setRenameError(null);
  }, [workspace.id, workspace.name]);

  // Rename mutation
  const renameMutation = useMutation({
    mutationFn: (newName: string) =>
      api.patch(apiEndpoints.workspaces.update(workspace.id), { name: newName }),
    onSuccess: async () => {
      showToast('Workspace renamed successfully', 'success');
      await refetchAuth();
      setRenameError(null);
    },
    onError: (err: unknown) => {
      let message = "Couldn't rename workspace. Please try again.";
      if (err instanceof ApiClientError) {
        if (err.status === 403) {
          message = "You don't have permission to rename this workspace.";
        } else if (err.status === 429) {
          message = 'Too many requests. Please slow down and try again.';
        } else if (err.message && !err.message.startsWith('Cannot PATCH')) {
          message = err.message;
        }
      }
      setRenameError(message);
    },
  });

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: () => api.delete(apiEndpoints.workspaces.delete(workspace.id)),
    onSuccess: async () => {
      showToast(`Workspace "${workspace.name}" deleted permanently`, 'info');
      await refetchAuth();
      navigate('/');
    },
    onError: (err: unknown) => {
      let message = "Couldn't delete workspace. Please try again.";
      if (err instanceof ApiClientError) {
        if (err.status === 403) {
          message = 'Only the workspace owner can delete this workspace.';
        } else if (err.status === 429) {
          message = 'Too many requests. Please slow down and try again.';
        } else if (err.message && !err.message.startsWith('Cannot DELETE')) {
          message = err.message;
        }
      }
      showToast(message, 'error');
      setDeleteModalOpen(false);
    },
  });

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || name === workspace.name || renameMutation.isPending) return;
    await renameMutation.mutateAsync(name.trim());
  };

  return (
    <div className="max-w-2xl mx-auto space-y-8">
      <div>
        <h1 className="text-lg font-semibold text-content">Workspace Settings</h1>
        <p className="text-xs text-content-muted mt-0.5">
          Manage general configuration and settings for {workspace.name}.
        </p>
      </div>

      {/* General Information Card */}
      <div className="rounded-lg border border-stroke bg-surface p-5 space-y-4">
        <h2 className="text-sm font-semibold text-content">General Information</h2>

        <div className="grid grid-cols-2 gap-4 text-xs">
          <div>
            <span className="text-content-faint block">Workspace ID</span>
            <span className="font-mono text-content-muted text-[11px]">
              {workspace.id}
            </span>
          </div>
          <div>
            <span className="text-content-faint block">URL Slug</span>
            <span className="font-mono text-content-muted text-[11px]">
              {workspace.slug}
            </span>
          </div>
        </div>

        {isAdmin ? (
          <form onSubmit={handleRename} className="pt-2 space-y-3">
            {renameError && (
              <div className="flex items-center gap-2 rounded border border-danger/30 bg-danger-subtle/30 p-2 text-xs text-danger">
                <AlertCircle className="h-3.5 w-3.5" />
                <span>{renameError}</span>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-medium text-content">
                Workspace name
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Workspace name"
                disabled={renameMutation.isPending}
                required
              />
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                size="sm"
                isLoading={renameMutation.isPending}
                disabled={!name.trim() || name.trim() === workspace.name || renameMutation.isPending}
              >
                Save changes
              </Button>
            </div>
          </form>
        ) : (
          <div className="text-xs text-content-muted">
            <span className="text-content font-medium">Name: </span>
            {workspace.name} (Only admins and owners can rename the workspace)
          </div>
        )}
      </div>

      {/* Danger Zone */}
      {isOwner && (
        <div className="rounded-lg border border-danger/30 bg-surface p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="rounded-md bg-danger-subtle p-2 text-danger">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-danger">Danger Zone</h2>
              <p className="text-xs text-content-muted mt-0.5">
                Permanently delete this workspace and all associated customer data, people, companies, and invitations.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-stroke">
            <div className="text-xs text-content-muted">
              This action cannot be undone.
            </div>
            <Button
              variant="danger"
              size="sm"
              disabled={deleteMutation.isPending}
              onClick={() => setDeleteModalOpen(true)}
            >
              Delete workspace
            </Button>
          </div>
        </div>
      )}

      {/* Type-to-confirm Delete Dialog */}
      <ConfirmDialog
        open={deleteModalOpen}
        onOpenChange={setDeleteModalOpen}
        title="Delete Workspace Permanently"
        description={`This action will immediately and irreversibly delete "${workspace.name}" along with all records, members, and data.`}
        confirmLabel="Delete workspace"
        variant="danger"
        requireMatchText={workspace.name}
        matchPrompt={`Please type the workspace name "${workspace.name}" to confirm:`}
        isLoading={deleteMutation.isPending}
        onConfirm={async () => {
          await deleteMutation.mutateAsync();
        }}
      />
    </div>
  );
}

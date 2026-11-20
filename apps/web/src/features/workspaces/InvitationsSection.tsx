import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, apiEndpoints, ApiClientError } from '../../lib/api-client';
import { useActiveWorkspace } from './workspace-context';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Badge } from '../../components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { useToast } from '../../components/ui/toast';
import {
  CreateInvitationResponse,
  InvitationResponse,
} from '@crm/shared';
import { ChevronDown, Copy, Plus, Trash2, Mail, Clock } from 'lucide-react';

export function InvitationsSection() {
  const { workspace, isAdmin } = useActiveWorkspace();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [createdInvite, setCreatedInvite] = useState<CreateInvitationResponse | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'admin' | 'member'>('member');
  const [inviteError, setInviteError] = useState<string | null>(null);

  const [revokingId, setRevokingId] = useState<string | null>(null);

  // Fetch pending invitations
  const { data: invitations = [], isLoading } = useQuery<InvitationResponse[]>({
    queryKey: ['workspace', workspace.id, 'invitations'],
    queryFn: () =>
      api.get<InvitationResponse[]>(apiEndpoints.invitations.list(workspace.id)),
    enabled: isAdmin,
  });

  // Create invite mutation
  const createInviteMutation = useMutation({
    mutationFn: (body: { email: string; role: 'admin' | 'member' }) =>
      api.post<CreateInvitationResponse>(
        apiEndpoints.invitations.create(workspace.id),
        body,
      ),
    onSuccess: (data) => {
      queryClient.invalidateQueries({
        queryKey: ['workspace', workspace.id, 'invitations'],
      });
      setCreatedInvite(data);
      setEmail('');
      setRole('member');
      setInviteError(null);
    },
    onError: (err: unknown) => {
      let message = 'Failed to send invitation. Please try again.';
      if (err instanceof ApiClientError) {
        if (err.status === 409) {
          message = 'An active invitation or membership already exists for this email.';
        } else if (err.status === 403) {
          message = "You don't have permission to invite members.";
        } else if (err.status === 429) {
          message = 'Too many requests. Please slow down and try again.';
        } else if (err.message && !err.message.startsWith('Cannot POST')) {
          message = err.message;
        }
      }
      setInviteError(message);
    },
  });

  // Revoke invite mutation
  const revokeInviteMutation = useMutation({
    mutationFn: (inviteId: string) =>
      api.delete(apiEndpoints.invitations.revoke(workspace.id, inviteId)),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['workspace', workspace.id, 'invitations'],
      });
      showToast('Invitation revoked', 'info');
      setRevokingId(null);
    },
    onError: (err: unknown) => {
      let message = "Couldn't revoke invitation. Please try again.";
      if (err instanceof ApiClientError) {
        if (err.status === 403) {
          message = "You don't have permission to revoke invitations.";
        } else if (err.status === 404) {
          message = 'Invitation not found or already processed.';
        } else if (err.message && !err.message.startsWith('Cannot DELETE')) {
          message = err.message;
        }
      }
      showToast(message, 'error');
      setRevokingId(null);
    },
  });

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || createInviteMutation.isPending) return;
    await createInviteMutation.mutateAsync({ email: email.trim(), role });
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    showToast('Invite link copied to clipboard!', 'success');
  };

  if (!isAdmin) {
    return null;
  }

  return (
    <div className="mt-8 pt-6 border-t border-stroke space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-md font-semibold text-content">Pending Invitations</h2>
          <p className="text-xs text-content-muted">
            Invite teammates to collaborate in this workspace.
          </p>
        </div>
        <Button size="sm" onClick={() => setInviteModalOpen(true)} className="gap-1.5">
          <Plus className="h-3.5 w-3.5" />
          <span>Invite member</span>
        </Button>
      </div>

      {isLoading ? (
        <div className="py-4 text-xs text-content-faint">Loading invitations...</div>
      ) : invitations.length === 0 ? (
        <div className="rounded-lg border border-dashed border-stroke p-4 text-center text-xs text-content-muted">
          No pending invitations. Click "Invite member" to add colleagues.
        </div>
      ) : (
        <div className="rounded-lg border border-stroke overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-subtle border-b border-stroke text-content-muted">
              <tr>
                <th className="px-3.5 py-2 font-medium">Email</th>
                <th className="px-3.5 py-2 font-medium">Role</th>
                <th className="px-3.5 py-2 font-medium">Expires</th>
                <th className="px-3.5 py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stroke">
              {invitations.map((inv) => (
                <tr key={inv.id} className="hover:bg-surface-hover/50">
                  <td className="px-3.5 py-2.5 font-medium text-content flex items-center gap-2">
                    <Mail className="h-3.5 w-3.5 text-content-faint" />
                    <span>{inv.email}</span>
                  </td>
                  <td className="px-3.5 py-2.5">
                    <Badge variant={inv.role}>{inv.role}</Badge>
                  </td>
                  <td className="px-3.5 py-2.5 text-content-muted">
                    <div className="flex items-center gap-1.5">
                      <Clock className="h-3 w-3 text-content-faint" />
                      <span>{new Date(inv.expiresAt).toLocaleDateString()}</span>
                    </div>
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={revokeInviteMutation.isPending}
                      onClick={() => setRevokingId(inv.id)}
                      className="text-danger hover:text-danger h-7 px-2"
                      title="Revoke invitation"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Invite Member Dialog */}
      <Dialog
        open={inviteModalOpen}
        onOpenChange={(open) => {
          setInviteModalOpen(open);
          // Reset all form state whenever the dialog closes (Escape, backdrop
          // click, close button, or "Done"). Without this, re-opening the
          // dialog after creating an invite would skip the form and display
          // the previous invite link immediately.
          if (!open) {
            setCreatedInvite(null);
            setEmail('');
            setRole('member');
            setInviteError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite a team member</DialogTitle>
            <DialogDescription>
              Enter the colleague's email and select their workspace role.
            </DialogDescription>
          </DialogHeader>

          {createdInvite ? (
            <div className="space-y-4 py-2">
              <div className="rounded bg-success-subtle p-3 text-xs text-success border border-success/30">
                Invitation link generated successfully!
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-content">
                  Invite Link
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={createdInvite.inviteLink}
                    className="font-mono text-[11px]"
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => copyToClipboard(createdInvite.inviteLink)}
                    className="shrink-0 gap-1.5"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy</span>
                  </Button>
                </div>
              </div>

              <DialogFooter>
                <Button
                  variant="default"
                  onClick={() => {
                    setCreatedInvite(null);
                    setInviteModalOpen(false);
                  }}
                >
                  Done
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={handleCreateInvite} className="space-y-3.5 py-2">
              {inviteError && (
                <div className="rounded border border-danger/30 bg-danger-subtle/30 p-2 text-xs text-danger">
                  {inviteError}
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium text-content">
                  Email address
                </label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="colleague@example.com"
                  disabled={createInviteMutation.isPending}
                  autoFocus
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-content">Role</label>
                {/* Styled Radix dropdown — matches design tokens in light/dark
                    mode on all platforms; avoids the native OS <select> which
                    ignores CSS variables on Windows Chromium. */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      disabled={createInviteMutation.isPending}
                      className="flex h-8 w-full items-center justify-between rounded border border-stroke bg-surface px-2.5 py-1 text-xs text-content focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-50"
                    >
                      <span>
                        {role === 'member'
                          ? 'Member (can view and edit records)'
                          : 'Admin (can invite and manage members)'}
                      </span>
                      <ChevronDown className="h-3.5 w-3.5 text-content-faint" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-72">
                    <DropdownMenuItem
                      onSelect={() => setRole('member')}
                      className="flex flex-col items-start gap-0.5 py-2"
                    >
                      <span className="font-medium">Member</span>
                      <span className="text-content-muted text-[11px]">
                        Can view and edit records
                      </span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => setRole('admin')}
                      className="flex flex-col items-start gap-0.5 py-2"
                    >
                      <span className="font-medium">Admin</span>
                      <span className="text-content-muted text-[11px]">
                        Can invite and manage members
                      </span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setInviteModalOpen(false)}
                  disabled={createInviteMutation.isPending}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  isLoading={createInviteMutation.isPending}
                  disabled={!email.trim() || createInviteMutation.isPending}
                >
                  Generate invite link
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Revoke Confirmation Dialog */}
      <ConfirmDialog
        open={!!revokingId}
        onOpenChange={(open) => !open && setRevokingId(null)}
        title="Revoke Invitation"
        description="Are you sure you want to revoke this invitation? The recipient will no longer be able to use the link."
        confirmLabel="Revoke"
        variant="danger"
        isLoading={revokeInviteMutation.isPending}
        onConfirm={() => {
          if (revokingId) {
            revokeInviteMutation.mutate(revokingId);
          }
        }}
      />
    </div>
  );
}

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, apiEndpoints, ApiClientError } from '../../lib/api-client';
import { useActiveWorkspace } from './workspace-context';
import { useAuth } from '../auth/auth-context';
import { Button } from '../../components/ui/button';
import { Avatar } from '../../components/ui/avatar';
import { Badge } from '../../components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { useToast } from '../../components/ui/toast';
import { InvitationsSection } from './InvitationsSection';
import { MemberResponse } from '@crm/shared';
import { ChevronDown, LogOut, Trash2, Loader2 } from 'lucide-react';

export function MembersPage() {
  const { workspace, isOwner, isAdmin } = useActiveWorkspace();
  const { user: currentUser, refetch: refetchAuth } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [memberToRemove, setMemberToRemove] = useState<MemberResponse | null>(null);
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [updatingMemberId, setUpdatingMemberId] = useState<string | null>(null);

  // Fetch members
  const { data: members = [], isLoading, error } = useQuery<MemberResponse[]>({
    queryKey: ['workspace', workspace.id, 'members'],
    queryFn: () => api.get<MemberResponse[]>(apiEndpoints.members.list(workspace.id)),
  });

  // Change role mutation
  const changeRoleMutation = useMutation({
    mutationFn: ({ userId, newRole }: { userId: string; newRole: 'owner' | 'admin' | 'member' }) => {
      setUpdatingMemberId(userId);
      return api.patch(apiEndpoints.members.updateRole(workspace.id, userId), {
        role: newRole,
      });
    },
    onSuccess: async () => {
      queryClient.invalidateQueries({ queryKey: ['workspace', workspace.id, 'members'] });
      await refetchAuth();
      showToast('Member role updated', 'success');
      setUpdatingMemberId(null);
    },
    onError: (err: unknown) => {
      setUpdatingMemberId(null);
      let message = "Couldn't update the role. Please try again.";
      if (err instanceof ApiClientError) {
        if (err.status === 403) {
          message = "You don't have permission to change this member's role.";
        } else if (err.status === 400) {
          const raw = err.message.toLowerCase();
          if (raw.includes('last owner') || raw.includes('only owner') || raw.includes('demote')) {
            message = 'The last remaining owner cannot be demoted. Transfer ownership first.';
          } else {
            message = err.message;
          }
        } else if (err.status === 429) {
          message = 'Too many requests. Please slow down and try again.';
        } else if (err.status === 404) {
          message = "Couldn't update the role. The member or workspace was not found.";
        } else if (err.message && !err.message.startsWith('Cannot PATCH') && !err.message.startsWith('Request failed')) {
          message = err.message;
        }
      }
      showToast(message, 'error');
    },
  });

  // Remove member mutation
  const removeMemberMutation = useMutation({
    mutationFn: (userId: string) =>
      api.delete(apiEndpoints.members.remove(workspace.id, userId)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workspace', workspace.id, 'members'] });
      showToast('Member removed from workspace', 'info');
      setMemberToRemove(null);
    },
    onError: (err: unknown) => {
      let message = "Couldn't remove the member. Please try again.";
      if (err instanceof ApiClientError) {
        if (err.status === 403) {
          message = "You don't have permission to remove this member.";
        } else if (err.status === 400) {
          message = err.message;
        } else if (err.status === 429) {
          message = 'Too many requests. Please slow down and try again.';
        } else if (err.message && !err.message.startsWith('Cannot DELETE')) {
          message = err.message;
        }
      }
      showToast(message, 'error');
      setMemberToRemove(null);
    },
  });

  // Leave workspace mutation
  const leaveMutation = useMutation({
    mutationFn: () => api.post(apiEndpoints.members.leave(workspace.id)),
    onSuccess: async () => {
      showToast(`You have left ${workspace.name}`, 'info');
      await refetchAuth();
      navigate('/');
    },
    onError: (err: unknown) => {
      let message = "Couldn't leave the workspace. Please try again.";
      if (err instanceof ApiClientError) {
        if (err.status === 400) {
          message = err.message;
        } else if (err.status === 429) {
          message = 'Too many requests. Please slow down and try again.';
        } else if (err.message) {
          message = err.message;
        }
      }
      showToast(message, 'error');
      setLeaveModalOpen(false);
    },
  });

  // Count owners to disable leaving if last owner
  const ownerCount = members.filter((m) => m.role === 'owner').length;
  const isLastOwner = isOwner && ownerCount <= 1;

  const canChangeRoleOf = (target: MemberResponse) => {
    if (target.userId === currentUser?.id) return false;
    if (isOwner) return true;
    if (isAdmin && target.role === 'member') return true;
    return false;
  };

  const canRemove = (target: MemberResponse) => {
    if (target.userId === currentUser?.id) return false;
    if (isOwner) return true;
    if (isAdmin && target.role === 'member') return true;
    return false;
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-content">Workspace Members</h1>
          <p className="text-xs text-content-muted mt-0.5">
            Manage who has access to {workspace.name} and assign their roles.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => setLeaveModalOpen(true)}
          disabled={leaveMutation.isPending}
          className="gap-1.5 text-danger border-stroke hover:bg-danger-subtle"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Leave workspace</span>
        </Button>
      </div>

      {isLoading ? (
        <div className="py-8 text-center text-xs text-content-faint">
          Loading workspace members...
        </div>
      ) : error ? (
        <div className="rounded-lg border border-danger/30 bg-danger-subtle/30 p-4 text-xs text-danger">
          Failed to load workspace members.
        </div>
      ) : (
        <div className="rounded-lg border border-stroke overflow-hidden bg-surface">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-subtle border-b border-stroke text-content-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">User</th>
                <th className="px-4 py-2.5 font-medium">Role</th>
                <th className="px-4 py-2.5 font-medium">Joined</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stroke">
              {members.map((member) => {
                const isChangingThis = updatingMemberId === member.userId;
                const isAnyMutationPending = changeRoleMutation.isPending || removeMemberMutation.isPending;

                return (
                  <tr key={member.userId} className="hover:bg-surface-hover/50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={member.user.name} size="sm" />
                        <div>
                          <div className="font-medium text-content flex items-center gap-1.5">
                            <span>{member.user.name}</span>
                            {member.userId === currentUser?.id && (
                              <span className="text-[10px] text-content-faint font-normal">
                                (you)
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-content-muted">
                            {member.user.email}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {canChangeRoleOf(member) ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              disabled={isAnyMutationPending}
                              className="flex items-center gap-1.5 rounded px-2 py-1 text-xs border border-stroke hover:bg-surface-hover outline-none disabled:opacity-50 disabled:pointer-events-none transition-opacity"
                            >
                              {isChangingThis ? (
                                <Loader2 className="h-3 w-3 animate-spin text-accent" />
                              ) : (
                                <Badge variant={member.role}>{member.role}</Badge>
                              )}
                              <ChevronDown className="h-3 w-3 text-content-faint" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="start">
                            {isOwner && (
                              <DropdownMenuItem
                                onClick={() =>
                                  changeRoleMutation.mutate({
                                    userId: member.userId,
                                    newRole: 'owner',
                                  })
                                }
                              >
                                Owner (full workspace ownership)
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              onClick={() =>
                                changeRoleMutation.mutate({
                                  userId: member.userId,
                                  newRole: 'admin',
                                })
                              }
                            >
                              Admin (manage members and settings)
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() =>
                                changeRoleMutation.mutate({
                                  userId: member.userId,
                                  newRole: 'member',
                                })
                              }
                            >
                              Member (view and edit data)
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : (
                        <Badge variant={member.role}>{member.role}</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-content-muted">
                      {new Date(member.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canRemove(member) && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={isAnyMutationPending}
                          onClick={() => setMemberToRemove(member)}
                          className="text-danger hover:text-danger h-7 px-2"
                          title="Remove member"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Invitations section */}
      <InvitationsSection />

      {/* Remove Member Confirmation Dialog */}
      <ConfirmDialog
        open={!!memberToRemove}
        onOpenChange={(open) => !open && setMemberToRemove(null)}
        title="Remove Team Member"
        description={`Are you sure you want to remove ${memberToRemove?.user.name} (${memberToRemove?.user.email}) from ${workspace.name}? They will immediately lose access.`}
        confirmLabel="Remove member"
        variant="danger"
        isLoading={removeMemberMutation.isPending}
        onConfirm={() => {
          if (memberToRemove) {
            removeMemberMutation.mutate(memberToRemove.userId);
          }
        }}
      />

      {/* Leave Workspace Confirmation Dialog */}
      <ConfirmDialog
        open={leaveModalOpen}
        onOpenChange={setLeaveModalOpen}
        title="Leave Workspace"
        description={
          isLastOwner
            ? 'You cannot leave this workspace because you are the only owner. You must transfer ownership to another member before leaving.'
            : `Are you sure you want to leave ${workspace.name}? You will lose access to all data and records in this workspace.`
        }
        confirmLabel={isLastOwner ? 'Understood' : 'Leave workspace'}
        variant={isLastOwner ? 'default' : 'danger'}
        isLoading={leaveMutation.isPending}
        onConfirm={async () => {
          if (isLastOwner) {
            setLeaveModalOpen(false);
          } else {
            await leaveMutation.mutateAsync();
          }
        }}
      />
    </div>
  );
}

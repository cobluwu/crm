import React, { useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Trash2,
  Building2,
  FileText,
  Clock,
} from 'lucide-react';
import { useActiveWorkspace } from '../workspaces/workspace-context';
import { useFieldDefinitions } from '../fields/use-field-definitions';
import { InlineCell } from '../records/InlineCell';
import { CompanyPicker } from '../records/CompanyPicker';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { useToast } from '../../components/ui/toast';
import { api, apiEndpoints, ApiClientError } from '../../lib/api-client';
import { RecordNotesPanel } from '../activity/RecordNotesPanel';
import { RecordTasksPanel } from '../activity/RecordTasksPanel';
import { PersonResponse } from '@crm/shared';

export function PersonDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { workspace } = useActiveWorkspace();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [activeSideTab, setActiveSideTab] = useState<'notes' | 'activity'>('notes');

  // Fetch Person
  const {
    data: person,
    isLoading,
    isError,
  } = useQuery<PersonResponse>({
    queryKey: ['workspace', workspace.id, 'people', id],
    queryFn: () => api.get<PersonResponse>(apiEndpoints.people.get(workspace.id, id!)),
    enabled: Boolean(workspace.id && id),
  });

  // Fetch active custom field definitions
  const { data: fieldDefs = [] } = useFieldDefinitions(workspace.id, 'person');
  const activeCustomDefs = fieldDefs.filter((d) => !d.archivedAt);

  // Patch mutation
  const patchMutation = useMutation({
    mutationFn: async ({
      fieldKey,
      newValue,
      isCustom,
    }: {
      fieldKey: string;
      newValue: unknown;
      isCustom?: boolean;
    }) => {
      const payload = isCustom
        ? { custom_fields: { [fieldKey]: newValue === undefined ? null : newValue } }
        : { [fieldKey]: newValue };

      return api.patch<PersonResponse>(
        apiEndpoints.people.update(workspace.id, id!),
        payload,
      );
    },
    onMutate: async ({ fieldKey, newValue, isCustom }) => {
      await queryClient.cancelQueries({
        queryKey: ['workspace', workspace.id, 'people', id],
      });
      const previous = queryClient.getQueryData<PersonResponse>([
        'workspace',
        workspace.id,
        'people',
        id,
      ]);

      queryClient.setQueryData<PersonResponse>(
        ['workspace', workspace.id, 'people', id],
        (old) => {
          if (!old) return old;
          if (isCustom) {
            return {
              ...old,
              customFields: {
                ...(old.customFields || {}),
                [fieldKey]: newValue,
              },
            };
          }
          return { ...old, [fieldKey]: newValue };
        },
      );

      return { previous };
    },
    onError: (err, variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(
          ['workspace', workspace.id, 'people', id],
          context.previous,
        );
      }
      let msg = 'Failed to update field';
      if (err instanceof ApiClientError) {
        if (err.status === 409) {
          msg = 'A person with this email already exists in this workspace';
        } else if (err.message) {
          msg = err.message;
        }
      }
      showToast(msg, 'error');
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['workspace', workspace.id, 'people', id], updated);
      queryClient.invalidateQueries({
        queryKey: ['workspace', workspace.id, 'people'],
      });
    },
  });

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: () => api.delete(apiEndpoints.people.delete(workspace.id, id!)),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['workspace', workspace.id, 'people'],
      });
      showToast('Person deleted', 'success');
      navigate(`/w/${workspace.slug}/people`);
    },
    onError: (err) => {
      let msg = 'Failed to delete person';
      if (err instanceof ApiClientError && err.message) msg = err.message;
      showToast(msg, 'error');
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-4 p-4 max-w-5xl">
        <Skeleton className="h-8 w-48 rounded" />
        <div className="grid grid-cols-3 gap-6">
          <Skeleton className="col-span-2 h-96 rounded" />
          <Skeleton className="col-span-1 h-96 rounded" />
        </div>
      </div>
    );
  }

  if (isError || !person) {
    return (
      <div className="p-8 text-center">
        <h2 className="text-base font-semibold text-content">Person not found</h2>
        <p className="text-xs text-content-muted mt-1">
          This contact may have been deleted or does not exist in this workspace.
        </p>
        <Link
          to={`/w/${workspace.slug}/people`}
          className="mt-4 inline-flex items-center gap-1.5 text-xs text-accent hover:underline font-medium"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to People</span>
        </Link>
      </div>
    );
  }

  const customFields = (person.customFields as Record<string, unknown>) || {};

  return (
    <div className="space-y-4 max-w-5xl">
      {/* Top Header */}
      <div className="flex items-center justify-between border-b border-stroke pb-3">
        <div className="flex items-center gap-3">
          <Link
            to={`/w/${workspace.slug}/people`}
            className="flex h-7 w-7 items-center justify-center rounded border border-stroke text-content-muted hover:text-content hover:bg-surface-hover transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-semibold text-content">
                {person.firstName} {person.lastName || ''}
              </h1>
              {person.company && (
                <Link
                  to={`/w/${workspace.slug}/companies/${person.company.id}`}
                  className="inline-flex items-center gap-1 rounded bg-surface-muted px-2 py-0.5 text-xs text-content-muted hover:text-accent font-medium border border-stroke"
                >
                  <Building2 className="h-3 w-3" />
                  <span>{person.company.name}</span>
                </Link>
              )}
            </div>
            <p className="text-[11px] text-content-faint">
              Added on {new Date(person.createdAt).toLocaleDateString()}
            </p>
          </div>
        </div>

        <Button
          size="sm"
          variant="outline"
          onClick={() => setDeleteOpen(true)}
          className="h-8 gap-1.5 text-danger hover:bg-danger-subtle hover:border-danger/40"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Delete contact</span>
        </Button>
      </div>

      {/* Main Two-Column Layout */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Left: Main Details Area */}
        <div className="md:col-span-2 space-y-6">
          {/* Core Properties Card */}
          <div className="rounded-lg border border-stroke bg-surface p-4 space-y-4">
            <h2 className="text-xs font-semibold text-content-faint uppercase tracking-wider">
              Contact Details
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="space-y-1">
                <span className="text-content-faint text-[11px]">First Name</span>
                <div className="h-8 rounded border border-stroke bg-surface-subtle">
                  <InlineCell
                    value={person.firstName}
                    fieldType="text"
                    onSave={(val) =>
                      patchMutation.mutateAsync({
                        fieldKey: 'first_name',
                        newValue: val,
                      })
                    }
                  />
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-content-faint text-[11px]">Last Name</span>
                <div className="h-8 rounded border border-stroke bg-surface-subtle">
                  <InlineCell
                    value={person.lastName}
                    fieldType="text"
                    onSave={(val) =>
                      patchMutation.mutateAsync({
                        fieldKey: 'last_name',
                        newValue: val,
                      })
                    }
                  />
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-content-faint text-[11px]">Email</span>
                <div className="h-8 rounded border border-stroke bg-surface-subtle">
                  <InlineCell
                    value={person.email}
                    fieldType="email"
                    onSave={(val) =>
                      patchMutation.mutateAsync({
                        fieldKey: 'email',
                        newValue: val,
                      })
                    }
                  />
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-content-faint text-[11px]">Phone</span>
                <div className="h-8 rounded border border-stroke bg-surface-subtle">
                  <InlineCell
                    value={person.phone}
                    fieldType="phone"
                    onSave={(val) =>
                      patchMutation.mutateAsync({
                        fieldKey: 'phone',
                        newValue: val,
                      })
                    }
                  />
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-content-faint text-[11px]">Job Title</span>
                <div className="h-8 rounded border border-stroke bg-surface-subtle">
                  <InlineCell
                    value={person.jobTitle}
                    fieldType="text"
                    onSave={(val) =>
                      patchMutation.mutateAsync({
                        fieldKey: 'job_title',
                        newValue: val,
                      })
                    }
                  />
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-content-faint text-[11px]">City</span>
                <div className="h-8 rounded border border-stroke bg-surface-subtle">
                  <InlineCell
                    value={person.city}
                    fieldType="text"
                    onSave={(val) =>
                      patchMutation.mutateAsync({
                        fieldKey: 'city',
                        newValue: val,
                      })
                    }
                  />
                </div>
              </div>
            </div>

            {/* Company Link Picker */}
            <div className="pt-2 border-t border-stroke space-y-1">
              <span className="text-content-faint text-[11px]">Associated Company</span>
              <CompanyPicker
                workspaceId={workspace.id}
                value={person.company || null}
                onChange={(comp) =>
                  patchMutation.mutateAsync({
                    fieldKey: 'company_id',
                    newValue: comp ? comp.id : null,
                  })
                }
              />
            </div>
          </div>

          {/* Custom Fields Card */}
          {activeCustomDefs.length > 0 && (
            <div className="rounded-lg border border-stroke bg-surface p-4 space-y-4">
              <h2 className="text-xs font-semibold text-content-faint uppercase tracking-wider">
                Custom Attributes
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                {activeCustomDefs.map((def) => {
                  const val = customFields[def.key];
                  return (
                    <div key={def.id} className="space-y-1">
                      <span className="text-content-faint text-[11px]">{def.label}</span>
                      <div className="h-8 rounded border border-stroke bg-surface-subtle">
                        <InlineCell
                          value={val}
                          fieldType={def.type}
                          isCustom
                          options={
                            Array.isArray(def.options) ? (def.options as string[]) : undefined
                          }
                          onSave={(newVal) =>
                            patchMutation.mutateAsync({
                              fieldKey: def.key,
                              newValue: newVal,
                              isCustom: true,
                            })
                          }
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <RecordTasksPanel
            workspaceId={workspace.id}
            entityType="person"
            entityId={person.id}
          />

          <RecordNotesPanel
            workspaceId={workspace.id}
            entityType="person"
            entityId={person.id}
          />
        </div>

        {/* Right Side Panel: Notes & Activity Timeline Placeholders */}
        <div className="md:col-span-1 rounded-lg border border-stroke bg-surface p-4 space-y-4 h-fit">
          <div className="flex border-b border-stroke pb-1">
            <button
              onClick={() => setActiveSideTab('notes')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border-b-2 transition-colors ${
                activeSideTab === 'notes'
                  ? 'border-accent text-accent'
                  : 'border-transparent text-content-muted hover:text-content'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Notes</span>
            </button>
            <button
              onClick={() => setActiveSideTab('activity')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border-b-2 transition-colors ${
                activeSideTab === 'activity'
                  ? 'border-accent text-accent'
                  : 'border-transparent text-content-muted hover:text-content'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>Activity</span>
            </button>
          </div>

          {activeSideTab === 'notes' ? (
            <div className="p-4 text-center rounded border border-dashed border-stroke bg-surface-subtle/50 text-xs">
              <FileText className="h-6 w-6 text-content-faint mx-auto mb-2" />
              <p className="font-medium text-content">Notes & Attachments</p>
              <p className="text-[11px] text-content-muted mt-1">
                Collaborative notes and document uploads will be activated in Milestone 2.
              </p>
            </div>
          ) : (
            <div className="p-4 text-center rounded border border-dashed border-stroke bg-surface-subtle/50 text-xs">
              <Clock className="h-6 w-6 text-content-faint mx-auto mb-2" />
              <p className="font-medium text-content">Activity Timeline</p>
              <p className="text-[11px] text-content-muted mt-1">
                Record audit trail, stage changes, and communication logs will be activated in Milestone 2.
              </p>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete Contact"
        description={`Are you sure you want to delete ${person.firstName}? It will be hidden from views.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={async () => {
          await deleteMutation.mutateAsync();
          setDeleteOpen(false);
        }}
      />
    </div>
  );
}

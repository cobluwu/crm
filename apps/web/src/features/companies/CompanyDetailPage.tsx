import React, { useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Trash2,
  Users,
  FileText,
  Clock,
  Plus,
  ExternalLink,
} from 'lucide-react';
import { useActiveWorkspace } from '../workspaces/workspace-context';
import { useFieldDefinitions } from '../fields/use-field-definitions';
import { InlineCell } from '../records/InlineCell';
import { CreatePersonDialog } from '../people/CreatePersonDialog';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { useToast } from '../../components/ui/toast';
import { api, apiEndpoints, ApiClientError } from '../../lib/api-client';
import { RecordNotesPanel } from '../activity/RecordNotesPanel';
import { RecordTasksPanel } from '../activity/RecordTasksPanel';
import { CompanyResponse, PersonResponse, PaginatedResponse } from '@crm/shared';

export function CompanyDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { workspace } = useActiveWorkspace();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [createPersonOpen, setCreatePersonOpen] = useState(false);
  const [activeSideTab, setActiveSideTab] = useState<'notes' | 'activity'>('notes');

  // Fetch Company
  const {
    data: company,
    isLoading,
    isError,
  } = useQuery<CompanyResponse>({
    queryKey: ['workspace', workspace.id, 'companies', id],
    queryFn: () => api.get<CompanyResponse>(apiEndpoints.companies.get(workspace.id, id!)),
    enabled: Boolean(workspace.id && id),
  });

  // Fetch People belonging to this company
  const { data: peopleData, isLoading: peopleLoading } = useQuery<PaginatedResponse<PersonResponse>>({
    queryKey: ['workspace', workspace.id, 'people', 'by-company', id],
    queryFn: () => {
      const filters = JSON.stringify([{ field: 'company_id', op: 'eq', value: id }]);
      return api.get<PaginatedResponse<PersonResponse>>(
        apiEndpoints.people.list(workspace.id, `filters=${encodeURIComponent(filters)}`),
      );
    },
    enabled: Boolean(workspace.id && id),
  });

  // Fetch active company custom field definitions
  const { data: fieldDefs = [] } = useFieldDefinitions(workspace.id, 'company');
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

      return api.patch<CompanyResponse>(
        apiEndpoints.companies.update(workspace.id, id!),
        payload,
      );
    },
    onMutate: async ({ fieldKey, newValue, isCustom }) => {
      await queryClient.cancelQueries({
        queryKey: ['workspace', workspace.id, 'companies', id],
      });
      const previous = queryClient.getQueryData<CompanyResponse>([
        'workspace',
        workspace.id,
        'companies',
        id,
      ]);

      queryClient.setQueryData<CompanyResponse>(
        ['workspace', workspace.id, 'companies', id],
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
          ['workspace', workspace.id, 'companies', id],
          context.previous,
        );
      }
      let msg = 'Failed to update field';
      if (err instanceof ApiClientError) {
        if (err.status === 409) {
          msg = 'A company with this name already exists in this workspace';
        } else if (err.message) {
          msg = err.message;
        }
      }
      showToast(msg, 'error');
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['workspace', workspace.id, 'companies', id], updated);
      queryClient.invalidateQueries({
        queryKey: ['workspace', workspace.id, 'companies'],
      });
    },
  });

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: () => api.delete(apiEndpoints.companies.delete(workspace.id, id!)),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['workspace', workspace.id, 'companies'],
      });
      showToast('Company deleted', 'success');
      navigate(`/w/${workspace.slug}/companies`);
    },
    onError: (err) => {
      let msg = 'Failed to delete company';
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

  if (isError || !company) {
    return (
      <div className="p-8 text-center">
        <h2 className="text-base font-semibold text-content">Company not found</h2>
        <p className="text-xs text-content-muted mt-1">
          This organization may have been deleted or does not exist in this workspace.
        </p>
        <Link
          to={`/w/${workspace.slug}/companies`}
          className="mt-4 inline-flex items-center gap-1.5 text-xs text-accent hover:underline font-medium"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Companies</span>
        </Link>
      </div>
    );
  }

  const customFields = (company.customFields as Record<string, unknown>) || {};
  const linkedPeople = peopleData?.data || [];

  return (
    <div className="space-y-4 max-w-5xl">
      {/* Top Header */}
      <div className="flex items-center justify-between border-b border-stroke pb-3">
        <div className="flex items-center gap-3">
          <Link
            to={`/w/${workspace.slug}/companies`}
            className="flex h-7 w-7 items-center justify-center rounded border border-stroke text-content-muted hover:text-content hover:bg-surface-hover transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-semibold text-content">{company.name}</h1>
              {company.domain && (
                <a
                  href={`https://${company.domain}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-accent hover:underline font-mono"
                >
                  <span>{company.domain}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            <p className="text-[11px] text-content-faint">
              Added on {new Date(company.createdAt).toLocaleDateString()}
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
          <span>Delete company</span>
        </Button>
      </div>

      {/* Main Two-Column Layout */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Left: Main Details Area */}
        <div className="md:col-span-2 space-y-6">
          {/* Core Properties Card */}
          <div className="rounded-lg border border-stroke bg-surface p-4 space-y-4">
            <h2 className="text-xs font-semibold text-content-faint uppercase tracking-wider">
              Company Details
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="space-y-1">
                <span className="text-content-faint text-[11px]">Company Name</span>
                <div className="h-8 rounded border border-stroke bg-surface-subtle">
                  <InlineCell
                    value={company.name}
                    fieldType="text"
                    onSave={(val) =>
                      patchMutation.mutateAsync({
                        fieldKey: 'name',
                        newValue: val,
                      })
                    }
                  />
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-content-faint text-[11px]">Domain</span>
                <div className="h-8 rounded border border-stroke bg-surface-subtle">
                  <InlineCell
                    value={company.domain}
                    fieldType="text"
                    onSave={(val) =>
                      patchMutation.mutateAsync({
                        fieldKey: 'domain',
                        newValue: val,
                      })
                    }
                  />
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-content-faint text-[11px]">Industry</span>
                <div className="h-8 rounded border border-stroke bg-surface-subtle">
                  <InlineCell
                    value={company.industry}
                    fieldType="text"
                    onSave={(val) =>
                      patchMutation.mutateAsync({
                        fieldKey: 'industry',
                        newValue: val,
                      })
                    }
                  />
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-content-faint text-[11px]">Employees</span>
                <div className="h-8 rounded border border-stroke bg-surface-subtle">
                  <InlineCell
                    value={company.employees}
                    fieldType="number"
                    onSave={(val) =>
                      patchMutation.mutateAsync({
                        fieldKey: 'employees',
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
                    value={company.city}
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

              <div className="space-y-1">
                <span className="text-content-faint text-[11px]">Country</span>
                <div className="h-8 rounded border border-stroke bg-surface-subtle">
                  <InlineCell
                    value={company.country}
                    fieldType="text"
                    onSave={(val) =>
                      patchMutation.mutateAsync({
                        fieldKey: 'country',
                        newValue: val,
                      })
                    }
                  />
                </div>
              </div>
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

          {/* Associated People List Card */}
          <div className="rounded-lg border border-stroke bg-surface p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-content-muted" />
                <h2 className="text-xs font-semibold text-content-faint uppercase tracking-wider">
                  People at {company.name} ({linkedPeople.length})
                </h2>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setCreatePersonOpen(true)}
                className="h-7 text-xs gap-1"
              >
                <Plus className="h-3 w-3" />
                <span>Add Person</span>
              </Button>
            </div>

            {peopleLoading ? (
              <div className="space-y-2 py-2">
                <Skeleton className="h-8 w-full rounded" />
                <Skeleton className="h-8 w-full rounded" />
              </div>
            ) : linkedPeople.length === 0 ? (
              <div className="p-6 text-center rounded border border-dashed border-stroke bg-surface-subtle/40 text-xs text-content-muted">
                No contacts currently linked to this company.
              </div>
            ) : (
              <div className="divide-y divide-stroke rounded border border-stroke bg-surface overflow-hidden text-xs">
                {linkedPeople.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between px-3 py-2 hover:bg-surface-hover transition-colors"
                  >
                    <div>
                      <Link
                        to={`/w/${workspace.slug}/people/${p.id}`}
                        className="font-medium text-content hover:text-accent hover:underline"
                      >
                        {p.firstName} {p.lastName || ''}
                      </Link>
                      {p.email && (
                        <p className="text-[11px] text-content-muted">{p.email}</p>
                      )}
                    </div>
                    {p.jobTitle && (
                      <span className="text-content-faint text-[11px]">{p.jobTitle}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <RecordTasksPanel
            workspaceId={workspace.id}
            entityType="company"
            entityId={company.id}
          />

          <RecordNotesPanel
            workspaceId={workspace.id}
            entityType="company"
            entityId={company.id}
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
              <p className="font-medium text-content">Notes & Documents</p>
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

      <CreatePersonDialog
        open={createPersonOpen}
        onOpenChange={setCreatePersonOpen}
        onCreated={() => {
          queryClient.invalidateQueries({
            queryKey: ['workspace', workspace.id, 'people', 'by-company', id],
          });
        }}
      />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete Company"
        description={`Are you sure you want to delete ${company.name}? Linked contacts will have their company association cleared.`}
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

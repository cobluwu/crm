import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, apiEndpoints, ApiClientError } from '../../lib/api-client';
import { useToast } from '../../components/ui/toast';
import { BulkDeleteResponse } from '@crm/shared';

interface UseRecordMutationsOptions {
  workspaceId: string;
  objectType: 'people' | 'companies';
  listQueryKey: unknown[];
}

export function useRecordMutations({
  workspaceId,
  objectType,
  listQueryKey,
}: UseRecordMutationsOptions) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const isPeople = objectType === 'people';

  // 1. Optimistic Single-Field Patch
  const patchMutation = useMutation({
    mutationFn: async ({
      recordId,
      fieldKey,
      newValue,
      isCustom,
    }: {
      recordId: string;
      fieldKey: string;
      newValue: unknown;
      isCustom?: boolean;
    }) => {
      const endpoint = isPeople
        ? apiEndpoints.people.update(workspaceId, recordId)
        : apiEndpoints.companies.update(workspaceId, recordId);

      const payload = isCustom
        ? { custom_fields: { [fieldKey]: newValue === undefined ? null : newValue } }
        : { [fieldKey]: newValue };

      return api.patch(endpoint, payload);
    },
    onMutate: async ({ recordId, fieldKey, newValue, isCustom }) => {
      // Cancel any outgoing queries so they don't overwrite optimistic update
      await queryClient.cancelQueries({ queryKey: listQueryKey });
      await queryClient.cancelQueries({
        queryKey: ['workspace', workspaceId, objectType, recordId],
      });

      // Snapshot previous cache data
      const previousListData = queryClient.getQueryData(listQueryKey);
      const previousSingleData = queryClient.getQueryData([
        'workspace',
        workspaceId,
        objectType,
        recordId,
      ]);

      type CachedRecord = Record<string, unknown> & {
        id: string;
        customFields?: Record<string, unknown>;
      };
      type CachedInfiniteData = {
        pages?: Array<{ data: CachedRecord[] }>;
      };

      // Optimistically update list data cache
      queryClient.setQueryData<CachedInfiniteData>(listQueryKey, (old) => {
        if (!old) return old;
        // If infinite query shape ({ pages: [...] })
        if (old.pages && Array.isArray(old.pages)) {
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              data: page.data.map((item) => {
                if (item.id !== recordId) return item;
                if (isCustom) {
                  return {
                    ...item,
                    customFields: {
                      ...(item.customFields || {}),
                      [fieldKey]: newValue,
                    },
                  };
                }
                return {
                  ...item,
                  [fieldKey]: newValue,
                };
              }),
            })),
          };
        }
        return old;
      });

      // Also update single record cache if exists
      queryClient.setQueryData<CachedRecord>(
        ['workspace', workspaceId, objectType, recordId],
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

      return { previousListData, previousSingleData, recordId, fieldKey };
    },
    onError: (err, variables, context) => {
      // Rollback to previous data
      if (context?.previousListData) {
        queryClient.setQueryData(listQueryKey, context.previousListData);
      }
      if (context?.previousSingleData && context.recordId) {
        queryClient.setQueryData(
          ['workspace', workspaceId, objectType, context.recordId],
          context.previousSingleData,
        );
      }

      // Friendly error mapping for 409, 400, 403
      let message = 'Failed to update field. Changes reverted.';
      if (err instanceof ApiClientError) {
        if (err.status === 409) {
          if (variables.fieldKey === 'email') {
            message = 'A contact with this email address already exists in this workspace.';
          } else if (variables.fieldKey === 'name' && !isPeople) {
            message = 'A company with this name already exists in this workspace.';
          } else {
            message = 'This value conflicts with an existing record.';
          }
        } else if (err.status === 403) {
          message = 'You do not have permission to modify this record.';
        } else if (err.status === 400 && err.message) {
          message = err.message;
        } else if (err.message) {
          message = err.message;
        }
      }

      showToast(message, 'error');
    },
    // We intentionally do NOT invalidate listQueryKey immediately on edit
    // to avoid re-sorting or removing the row while user is actively typing / editing.
  });

  // 2. Delete Single Record
  const deleteMutation = useMutation({
    mutationFn: (id: string) => {
      const endpoint = isPeople
        ? apiEndpoints.people.delete(workspaceId, id)
        : apiEndpoints.companies.delete(workspaceId, id);
      return api.delete(endpoint);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: listQueryKey });
      showToast(`${isPeople ? 'Person' : 'Company'} deleted`, 'success');
    },
    onError: (err) => {
      let msg = 'Failed to delete record';
      if (err instanceof ApiClientError && err.message) msg = err.message;
      showToast(msg, 'error');
    },
  });

  // 3. Bulk Delete Records
  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const endpoint = isPeople
        ? apiEndpoints.people.bulkDelete(workspaceId)
        : apiEndpoints.companies.bulkDelete(workspaceId);

      // The API accepts max 100 ids per call; send in batches of 100
      let totalDeleted = 0;
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100);
        const res = await api.post<BulkDeleteResponse>(endpoint, { ids: chunk });
        totalDeleted += res.deleted;
      }
      return totalDeleted;
    },
    onSuccess: (deletedCount) => {
      queryClient.invalidateQueries({ queryKey: listQueryKey });
      showToast(
        `Deleted ${deletedCount} ${isPeople ? 'contact' : 'company'}${
          deletedCount === 1 ? '' : 's'
        }`,
        'success',
      );
    },
    onError: (err) => {
      let msg = 'Failed to complete bulk deletion';
      if (err instanceof ApiClientError && err.message) msg = err.message;
      showToast(msg, 'error');
    },
  });

  return {
    patchField: patchMutation.mutateAsync,
    isPatching: patchMutation.isPending,
    deleteRecord: deleteMutation.mutateAsync,
    isDeletingSingle: deleteMutation.isPending,
    bulkDelete: bulkDeleteMutation.mutateAsync,
    isBulkDeleting: bulkDeleteMutation.isPending,
  };
}

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, apiEndpoints, ApiClientError } from '../../lib/api-client';
import {
  FieldDefinitionResponse,
  CreateFieldDefinitionInput,
  UpdateFieldDefinitionInput,
  FieldObjectType,
} from '@crm/shared';
import { useToast } from '../../components/ui/toast';

export function useFieldDefinitions(
  workspaceId: string,
  objectType: FieldObjectType,
  includeArchived = false,
) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const queryKey = [
    'workspace',
    workspaceId,
    'field-definitions',
    objectType,
    includeArchived,
  ];

  const query = useQuery<FieldDefinitionResponse[]>({
    queryKey,
    queryFn: () =>
      api.get<FieldDefinitionResponse[]>(
        apiEndpoints.fieldDefinitions.list(workspaceId, objectType, includeArchived),
      ),
    enabled: Boolean(workspaceId),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({
      queryKey: ['workspace', workspaceId, 'field-definitions'],
    });
    // Also invalidate record lists since columns might have changed
    queryClient.invalidateQueries({
      queryKey: ['workspace', workspaceId, objectType === 'person' ? 'people' : 'companies'],
    });
  };

  const createMutation = useMutation({
    mutationFn: (input: CreateFieldDefinitionInput) =>
      api.post<FieldDefinitionResponse>(
        apiEndpoints.fieldDefinitions.create(workspaceId),
        input,
      ),
    onSuccess: () => {
      invalidate();
      showToast('Custom field created successfully', 'success');
    },
    onError: (err) => {
      let msg = 'Failed to create custom field';
      if (err instanceof ApiClientError) {
        if (err.status === 409) {
          msg = 'A field with this key already exists in this workspace';
        } else if (err.message) {
          msg = err.message;
        }
      }
      showToast(msg, 'error');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateFieldDefinitionInput }) =>
      api.patch<FieldDefinitionResponse>(
        apiEndpoints.fieldDefinitions.update(workspaceId, id),
        input,
      ),
    onSuccess: () => {
      invalidate();
      showToast('Custom field updated', 'success');
    },
    onError: (err) => {
      let msg = 'Failed to update custom field';
      if (err instanceof ApiClientError) {
        if (err.status === 409) {
          msg = 'Cannot change field type because existing records already have data for this field.';
        } else if (err.message) {
          msg = err.message;
        }
      }
      showToast(msg, 'error');
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) =>
      api.delete<{ success: boolean; id: string; archivedAt: string }>(
        apiEndpoints.fieldDefinitions.delete(workspaceId, id),
      ),
    onSuccess: () => {
      invalidate();
      showToast('Custom field archived', 'success');
    },
    onError: (err) => {
      let msg = 'Failed to archive custom field';
      if (err instanceof ApiClientError && err.message) {
        msg = err.message;
      }
      showToast(msg, 'error');
    },
  });

  const reorderMutation = useMutation({
    mutationFn: (ids: string[]) =>
      api.post<FieldDefinitionResponse[]>(
        apiEndpoints.fieldDefinitions.reorder(workspaceId),
        { object: objectType, ids },
      ),
    onSuccess: () => {
      invalidate();
      showToast('Fields reordered', 'success');
    },
    onError: (err) => {
      let msg = 'Failed to reorder fields';
      if (err instanceof ApiClientError && err.message) {
        msg = err.message;
      }
      showToast(msg, 'error');
    },
  });

  return {
    ...query,
    createField: createMutation.mutateAsync,
    updateField: updateMutation.mutateAsync,
    archiveField: archiveMutation.mutateAsync,
    reorderFields: reorderMutation.mutateAsync,
    isMutating:
      createMutation.isPending ||
      updateMutation.isPending ||
      archiveMutation.isPending ||
      reorderMutation.isPending,
  };
}

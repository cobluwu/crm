import {
  InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import {
  ActivityEntityType,
  NoteResponse,
  PaginatedResponse,
  UpdateNoteInput,
  noteResponseSchema,
} from '@crm/shared';
import { z } from 'zod';
import { api, apiEndpoints, ApiClientError } from '../../lib/api-client';
import { useToast } from '../../components/ui/toast';

const NOTES_PAGE_SIZE = 20;

const paginatedNotesSchema = z.object({
  data: z.array(noteResponseSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

export function notesListQueryKey(
  workspaceId: string,
  entityType: ActivityEntityType,
  entityId: string,
) {
  return ['workspace', workspaceId, 'notes', entityType, entityId] as const;
}

function buildTargetQueryParam(
  entityType: ActivityEntityType,
  entityId: string,
): string {
  if (entityType === 'deal') return `deal_id=${encodeURIComponent(entityId)}`;
  if (entityType === 'person') return `person_id=${encodeURIComponent(entityId)}`;
  return `company_id=${encodeURIComponent(entityId)}`;
}

function buildTargetPayload(
  entityType: ActivityEntityType,
  entityId: string,
): { deal_id?: string; person_id?: string; company_id?: string } {
  if (entityType === 'deal') return { deal_id: entityId };
  if (entityType === 'person') return { person_id: entityId };
  return { company_id: entityId };
}

export function useNotes(
  workspaceId: string,
  entityType: ActivityEntityType,
  entityId: string,
  enabled = true,
) {
  const query = useInfiniteQuery<
    PaginatedResponse<NoteResponse>,
    Error,
    InfiniteData<PaginatedResponse<NoteResponse>>,
    ReturnType<typeof notesListQueryKey>,
    number
  >({
    queryKey: notesListQueryKey(workspaceId, entityType, entityId),
    enabled: Boolean(workspaceId && entityId && enabled),
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const targetParam = buildTargetQueryParam(entityType, entityId);
      return api.get<PaginatedResponse<NoteResponse>>(
        apiEndpoints.notes.list(
          workspaceId,
          `${targetParam}&limit=${NOTES_PAGE_SIZE}&offset=${pageParam}`,
        ),
        { schema: paginatedNotesSchema },
      );
    },
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, page) => sum + page.data.length, 0);
      return loaded < lastPage.total ? loaded : undefined;
    },
  });

  const notes = query.data?.pages.flatMap((page) => page.data) ?? [];
  const total = query.data?.pages[0]?.total ?? 0;

  return {
    ...query,
    notes,
    total,
  };
}

export function useNoteMutations(
  workspaceId: string,
  entityType: ActivityEntityType,
  entityId: string,
) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const listKey = notesListQueryKey(workspaceId, entityType, entityId);
  const activityPrefix = ['workspace', workspaceId, 'activity', entityType, entityId] as const;

  const createNoteMutation = useMutation({
    mutationFn: (body: string) =>
      api.post<NoteResponse>(
        apiEndpoints.notes.create(workspaceId),
        {
          ...buildTargetPayload(entityType, entityId),
          body,
        },
        { schema: noteResponseSchema },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: listKey });
      void queryClient.invalidateQueries({ queryKey: activityPrefix });
      showToast('Note added', 'success');
    },
    onError: (err) => {
      const message =
        err instanceof ApiClientError && err.message
          ? err.message
          : 'Failed to add note';
      showToast(message, 'error');
    },
  });

  const updateNoteMutation = useMutation({
    mutationFn: ({ noteId, body }: { noteId: string; body: string }) =>
      api.patch<NoteResponse>(
        apiEndpoints.notes.update(workspaceId, noteId),
        { body } satisfies UpdateNoteInput,
        { schema: noteResponseSchema },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: listKey });
      showToast('Note updated', 'success');
    },
    onError: (err) => {
      const message =
        err instanceof ApiClientError && err.message
          ? err.message
          : 'Failed to update note';
      showToast(message, 'error');
    },
  });

  const deleteNoteMutation = useMutation({
    mutationFn: (noteId: string) =>
      api.delete<{ success: boolean }>(
        apiEndpoints.notes.delete(workspaceId, noteId),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: listKey });
      showToast('Note deleted', 'success');
    },
    onError: (err) => {
      const message =
        err instanceof ApiClientError && err.message
          ? err.message
          : 'Failed to delete note';
      showToast(message, 'error');
    },
  });

  return {
    createNote: createNoteMutation.mutateAsync,
    isCreatingNote: createNoteMutation.isPending,
    updateNote: updateNoteMutation.mutateAsync,
    isUpdatingNote: updateNoteMutation.isPending,
    deleteNote: deleteNoteMutation.mutateAsync,
    isDeletingNote: deleteNoteMutation.isPending,
  };
}

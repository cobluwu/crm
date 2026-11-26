import { useCallback, useState } from 'react';
import {
  InfiniteData,
  QueryClient,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import {
  ActivityEntityType,
  CreateTaskInput,
  PaginatedResponse,
  TaskResponse,
  UpdateTaskInput,
  taskResponseSchema,
} from '@crm/shared';
import { z } from 'zod';
import { api, apiEndpoints, ApiClientError } from '../../lib/api-client';
import { useToast } from '../../components/ui/toast';

const TASKS_PAGE_SIZE = 20;

const paginatedTasksSchema = z.object({
  data: z.array(taskResponseSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

const taskMutationQueues = new WeakMap<QueryClient, Map<string, Promise<unknown>>>();
const taskQueueAborts = new WeakMap<QueryClient, Map<string, string>>();

function getTaskQueueMap(queryClient: QueryClient): Map<string, Promise<unknown>> {
  let map = taskMutationQueues.get(queryClient);
  if (!map) {
    map = new Map();
    taskMutationQueues.set(queryClient, map);
  }
  return map;
}

function getTaskAbortMap(queryClient: QueryClient): Map<string, string> {
  let map = taskQueueAborts.get(queryClient);
  if (!map) {
    map = new Map();
    taskQueueAborts.set(queryClient, map);
  }
  return map;
}

export function tasksListQueryKey(
  workspaceId: string,
  entityType: ActivityEntityType,
  entityId: string,
) {
  return ['workspace', workspaceId, 'tasks', entityType, entityId] as const;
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

function isStaleVersionError(err: unknown): boolean {
  if (!(err instanceof ApiClientError) || err.status !== 409) return false;
  if (
    err.details &&
    typeof err.details === 'object' &&
    'reason' in err.details &&
    (err.details as { reason?: unknown }).reason === 'STALE_VERSION'
  ) {
    return true;
  }
  return err.message.toLowerCase().includes('modified concurrently');
}

function updateTaskInCache(
  queryClient: QueryClient,
  listKey: ReturnType<typeof tasksListQueryKey>,
  updated: TaskResponse,
): void {
  queryClient.setQueryData<InfiniteData<PaginatedResponse<TaskResponse>>>(
    listKey,
    (current) => {
      if (!current) return current;
      return {
        ...current,
        pages: current.pages.map((page) => ({
          ...page,
          data: page.data.map((t) => (t.id === updated.id ? updated : t)),
        })),
      };
    },
  );
}

export function useTasks(
  workspaceId: string,
  entityType: ActivityEntityType,
  entityId: string,
  enabled = true,
) {
  const query = useInfiniteQuery<
    PaginatedResponse<TaskResponse>,
    Error,
    InfiniteData<PaginatedResponse<TaskResponse>>,
    ReturnType<typeof tasksListQueryKey>,
    number
  >({
    queryKey: tasksListQueryKey(workspaceId, entityType, entityId),
    enabled: Boolean(workspaceId && entityId && enabled),
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const targetParam = buildTargetQueryParam(entityType, entityId);
      return api.get<PaginatedResponse<TaskResponse>>(
        apiEndpoints.tasks.list(
          workspaceId,
          `${targetParam}&limit=${TASKS_PAGE_SIZE}&offset=${pageParam}`,
        ),
        { schema: paginatedTasksSchema },
      );
    },
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, page) => sum + page.data.length, 0);
      return loaded < lastPage.total ? loaded : undefined;
    },
  });

  const tasks = query.data?.pages.flatMap((page) => page.data) ?? [];
  const total = query.data?.pages[0]?.total ?? 0;

  return {
    ...query,
    tasks,
    total,
  };
}

export function useTaskMutations(
  workspaceId: string,
  entityType: ActivityEntityType,
  entityId: string,
  options?: {
    onStaleVersion?: (message: string) => void;
  },
) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const listKey = tasksListQueryKey(workspaceId, entityType, entityId);
  const activityPrefix = ['workspace', workspaceId, 'activity', entityType, entityId] as const;
  const [pendingTaskIds, setPendingTaskIds] = useState<Record<string, boolean>>({});

  const getLatestConfirmedVersion = useCallback(
    (taskId: string, fallbackVersion: number): number => {
      const cached = queryClient.getQueryData<
        InfiniteData<PaginatedResponse<TaskResponse>>
      >(listKey);
      if (!cached) return fallbackVersion;
      for (const page of cached.pages) {
        const found = page.data.find((t) => t.id === taskId);
        if (found) return found.version;
      }
      return fallbackVersion;
    },
    [queryClient, listKey],
  );

  const enqueueTask = useCallback(
    <T>(
      taskId: string,
      fallbackVersion: number,
      op: (confirmedVersion: number) => Promise<T>,
    ): Promise<T> => {
      const queueMap = getTaskQueueMap(queryClient);
      const abortMap = getTaskAbortMap(queryClient);
      const queueKey = `${workspaceId}:${taskId}`;
      const previous = queueMap.get(queueKey) ?? Promise.resolve();

      const run = async (): Promise<T> => {
        const abortReason = abortMap.get(queueKey);
        if (abortReason) {
          throw new Error(abortReason);
        }
        setPendingTaskIds((prev) => ({ ...prev, [taskId]: true }));
        try {
          const latestVersion = getLatestConfirmedVersion(taskId, fallbackVersion);
          return await op(latestVersion);
        } finally {
          setPendingTaskIds((prev) => {
            const copy = { ...prev };
            delete copy[taskId];
            return copy;
          });
        }
      };

      const next = previous.then(run, run);

      const settled = next.then(
        () => undefined,
        () => undefined,
      );
      queueMap.set(queueKey, settled);
      void settled.then(() => {
        if (queueMap.get(queueKey) === settled) {
          queueMap.delete(queueKey);
          abortMap.delete(queueKey);
        }
      });

      return next;
    },
    [queryClient, workspaceId, getLatestConfirmedVersion],
  );

  const hasTaskInCache = useCallback(
    (taskId: string): boolean => {
      const cached = queryClient.getQueryData<
        InfiniteData<PaginatedResponse<TaskResponse>>
      >(listKey);
      if (!cached) return false;
      return cached.pages.some((page) => page.data.some((t) => t.id === taskId));
    },
    [queryClient, listKey],
  );

  const handleMutationError = useCallback(
    async (err: unknown, fallbackMessage: string, taskId?: string): Promise<void> => {
      if (isStaleVersionError(err)) {
        const queueKey = taskId ? `${workspaceId}:${taskId}` : null;
        const abortMap = getTaskAbortMap(queryClient);
        try {
          await queryClient.refetchQueries({ queryKey: listKey, exact: true });
          const state = queryClient.getQueryState(listKey);
          if (state?.status === 'error' || (taskId && !hasTaskInCache(taskId))) {
            const missingMsg = 'Task no longer exists or could not be refreshed.';
            if (queueKey) abortMap.set(queueKey, missingMsg);
            options?.onStaleVersion?.(missingMsg);
            showToast(missingMsg, 'error');
            return;
          }
          const msg =
            'This task was updated by someone else. Refreshed with the latest version.';
          options?.onStaleVersion?.(msg);
          showToast(msg, 'error');
          return;
        } catch {
          const failMsg = 'Failed to refresh task after version conflict.';
          if (queueKey) abortMap.set(queueKey, failMsg);
          options?.onStaleVersion?.(failMsg);
          showToast(failMsg, 'error');
          return;
        }
      }
      const message =
        err instanceof ApiClientError && err.message ? err.message : fallbackMessage;
      showToast(message, 'error');
    },
    [queryClient, workspaceId, listKey, hasTaskInCache, options, showToast],
  );

  const createTaskMutation = useMutation({
    mutationFn: (input: Omit<CreateTaskInput, 'deal_id' | 'person_id' | 'company_id'>) =>
      api.post<TaskResponse>(
        apiEndpoints.tasks.create(workspaceId),
        {
          ...input,
          ...buildTargetPayload(entityType, entityId),
        },
        { schema: taskResponseSchema },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: listKey });
      void queryClient.invalidateQueries({ queryKey: activityPrefix });
      showToast('Task created', 'success');
    },
    onError: (err) => handleMutationError(err, 'Failed to create task'),
  });

  const updateTask = useCallback(
    (
      task: TaskResponse,
      patch: Omit<UpdateTaskInput, 'expected_version'>,
    ): Promise<TaskResponse> =>
      enqueueTask(task.id, task.version, async (confirmedVersion) => {
        try {
          const updated = await api.patch<TaskResponse>(
            apiEndpoints.tasks.update(workspaceId, task.id),
            { ...patch, expected_version: confirmedVersion },
            { schema: taskResponseSchema },
          );
          updateTaskInCache(queryClient, listKey, updated);
          void queryClient.invalidateQueries({ queryKey: listKey });
          showToast('Task updated', 'success');
          return updated;
        } catch (err) {
          await handleMutationError(err, 'Failed to update task', task.id);
          throw err;
        }
      }),
    [enqueueTask, workspaceId, queryClient, listKey, showToast, handleMutationError],
  );

  const completeTask = useCallback(
    (task: TaskResponse): Promise<TaskResponse> =>
      enqueueTask(task.id, task.version, async (confirmedVersion) => {
        try {
          const updated = await api.post<TaskResponse>(
            apiEndpoints.tasks.complete(workspaceId, task.id),
            { expected_version: confirmedVersion },
            { schema: taskResponseSchema },
          );
          updateTaskInCache(queryClient, listKey, updated);
          void queryClient.invalidateQueries({ queryKey: listKey });
          void queryClient.invalidateQueries({ queryKey: activityPrefix });
          return updated;
        } catch (err) {
          await handleMutationError(err, 'Failed to complete task', task.id);
          throw err;
        }
      }),
    [enqueueTask, workspaceId, queryClient, listKey, activityPrefix, handleMutationError],
  );

  const reopenTask = useCallback(
    (task: TaskResponse): Promise<TaskResponse> =>
      enqueueTask(task.id, task.version, async (confirmedVersion) => {
        try {
          const updated = await api.post<TaskResponse>(
            apiEndpoints.tasks.reopen(workspaceId, task.id),
            { expected_version: confirmedVersion },
            { schema: taskResponseSchema },
          );
          updateTaskInCache(queryClient, listKey, updated);
          void queryClient.invalidateQueries({ queryKey: listKey });
          void queryClient.invalidateQueries({ queryKey: activityPrefix });
          return updated;
        } catch (err) {
          await handleMutationError(err, 'Failed to reopen task', task.id);
          throw err;
        }
      }),
    [enqueueTask, workspaceId, queryClient, listKey, activityPrefix, handleMutationError],
  );

  const deleteTask = useCallback(
    (task: TaskResponse): Promise<{ success: boolean }> =>
      enqueueTask(task.id, task.version, async (confirmedVersion) => {
        try {
          const res = await api.delete<{ success: boolean }>(
            apiEndpoints.tasks.delete(workspaceId, task.id),
            { body: JSON.stringify({ expected_version: confirmedVersion }) },
          );
          void queryClient.invalidateQueries({ queryKey: listKey });
          showToast('Task deleted', 'success');
          return res;
        } catch (err) {
          await handleMutationError(err, 'Failed to delete task', task.id);
          throw err;
        }
      }),
    [enqueueTask, workspaceId, queryClient, listKey, showToast, handleMutationError],
  );

  return {
    createTask: createTaskMutation.mutateAsync,
    isCreatingTask: createTaskMutation.isPending,
    updateTask,
    completeTask,
    reopenTask,
    deleteTask,
    pendingTaskIds,
  };
}

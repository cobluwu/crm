import { useCallback, useMemo, useState } from 'react';
import {
  InfiniteData,
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { z } from 'zod';
import {
  AddDealPersonInput,
  DealContactSummary,
  DealResponse,
  DealStageHistoryResponse,
  MemberResponse,
  MoveDealInput,
  PaginatedResponse,
  PipelineStageResponse,
  UpdateDealInput,
  UpdateDealPersonInput,
  addDealPersonSchema,
  dealResponseSchema,
  dealStageHistoryResponseSchema,
  deleteDealSchema,
  memberResponseSchema,
  moveDealSchema,
  updateDealPersonSchema,
  updateDealSchema,
} from '@crm/shared';
import { api, apiEndpoints } from '../../lib/api-client';
import { useToast } from '../../components/ui/toast';
import { parseDealErrorMessage } from './use-deals';

export function dealDetailQueryKey(workspaceId: string, dealId: string) {
  return ['workspace', workspaceId, 'deals', 'detail', dealId] as const;
}

export function dealHistoryQueryKey(workspaceId: string, dealId: string) {
  return ['workspace', workspaceId, 'deals', 'detail', dealId, 'history'] as const;
}

export function workspaceMembersQueryKey(workspaceId: string) {
  return ['workspace', workspaceId, 'members'] as const;
}

const versionedMutationQueues = new WeakMap<QueryClient, Map<string, Promise<unknown>>>();
const contactMutationQueues = new WeakMap<QueryClient, Map<string, Promise<unknown>>>();
const deletedDealTombstones = new WeakMap<QueryClient, Set<string>>();

function getDealQueueMap(queryClient: QueryClient): Map<string, Promise<unknown>> {
  let map = versionedMutationQueues.get(queryClient);
  if (!map) {
    map = new Map();
    versionedMutationQueues.set(queryClient, map);
  }
  return map;
}

function getContactQueueMap(queryClient: QueryClient): Map<string, Promise<unknown>> {
  let map = contactMutationQueues.get(queryClient);
  if (!map) {
    map = new Map();
    contactMutationQueues.set(queryClient, map);
  }
  return map;
}

function getDeletedTombstones(queryClient: QueryClient): Set<string> {
  let set = deletedDealTombstones.get(queryClient);
  if (!set) {
    set = new Set();
    deletedDealTombstones.set(queryClient, set);
  }
  return set;
}

function reconcileDealInBoardColumns(
  queryClient: QueryClient,
  workspaceId: string,
  updatedDeal: DealResponse,
): void {
  const columnQueries = queryClient.getQueriesData<
    InfiniteData<PaginatedResponse<DealResponse>>
  >({
    queryKey: ['workspace', workspaceId, 'deals', 'stage'],
  });

  for (const [key, current] of columnQueries) {
    if (!current) continue;
    let changed = false;
    const nextPages = current.pages.map((page) => {
      const idx = page.data.findIndex((d) => d.id === updatedDeal.id);
      if (idx === -1) return page;
      changed = true;
      const nextData = [...page.data];
      nextData[idx] = updatedDeal;
      return { ...page, data: nextData };
    });
    if (changed) {
      queryClient.setQueryData(key, { ...current, pages: nextPages });
    }
  }
}

function sortContactsPrimaryFirst(
  contacts: DealContactSummary[],
): DealContactSummary[] {
  return [...contacts].sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) {
      return a.isPrimary ? -1 : 1;
    }
    return a.personId.localeCompare(b.personId);
  });
}

export function useDealDetail(workspaceId: string, dealId: string) {
  const queryClient = useQueryClient();
  return useQuery<DealResponse>({
    queryKey: dealDetailQueryKey(workspaceId, dealId),
    queryFn: async () => {
      const deal = await api.get<DealResponse>(
        apiEndpoints.deals.get(workspaceId, dealId),
        { schema: dealResponseSchema },
      );
      getDeletedTombstones(queryClient).delete(`${workspaceId}:${dealId}`);
      return deal;
    },
    enabled: Boolean(workspaceId && dealId),
  });
}

/**
 * Passive cache subscription used by navigation chrome (e.g. Topbar breadcrumbs)
 * so deal-name renames propagate reactively without triggering duplicate fetches.
 */
export function useDealBreadcrumbName(
  workspaceId: string,
  dealId: string | undefined,
): string | null {
  const { data } = useQuery<DealResponse>({
    queryKey: dealDetailQueryKey(workspaceId, dealId ?? ''),
    queryFn: () => Promise.reject(new Error('Passive breadcrumb subscription')),
    enabled: false,
  });
  return data?.name ?? null;
}

export function useDealHistory(
  workspaceId: string,
  dealId: string,
  enabled = true,
) {
  return useQuery<DealStageHistoryResponse[]>({
    queryKey: dealHistoryQueryKey(workspaceId, dealId),
    queryFn: () =>
      api.get<DealStageHistoryResponse[]>(
        apiEndpoints.deals.history(workspaceId, dealId),
        { schema: z.array(dealStageHistoryResponseSchema) },
      ),
    enabled: Boolean(workspaceId && dealId && enabled),
  });
}

export function useWorkspaceMembersLookup(
  workspaceId: string,
  enabled = true,
) {
  const query = useQuery<MemberResponse[]>({
    queryKey: workspaceMembersQueryKey(workspaceId),
    queryFn: () =>
      api.get<MemberResponse[]>(apiEndpoints.members.list(workspaceId), {
        schema: z.array(memberResponseSchema),
      }),
    enabled: Boolean(workspaceId && enabled),
    staleTime: 60_000,
  });

  const membersByUserId = useMemo(() => {
    const map = new Map<string, MemberResponse>();
    for (const member of query.data ?? []) {
      map.set(member.userId, member);
    }
    return map;
  }, [query.data]);

  return {
    ...query,
    members: query.data ?? [],
    membersByUserId,
  };
}

export function useDealDetailMutations({
  workspaceId,
  dealId,
  onStaleVersion,
}: {
  workspaceId: string;
  dealId: string;
  onStaleVersion?: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [pendingVersionedCount, setPendingVersionedCount] = useState(0);

  const enqueueVersioned = useCallback(
    async <T,>(
      buildOptimistic?: (current: DealResponse) => DealResponse,
      executor?: (current: DealResponse) => Promise<T>,
    ): Promise<T> => {
      if (!executor) {
        throw new Error('Executor required');
      }

      const queues = getDealQueueMap(queryClient);
      const queueKey = `${workspaceId}:${dealId}`;
      const prior = queues.get(queueKey) ?? Promise.resolve();

      setPendingVersionedCount((c) => c + 1);

      const nextTask = prior
        .catch(() => undefined)
        .then(async () => {
          if (getDeletedTombstones(queryClient).has(queueKey)) {
            throw new Error('Deal has been deleted');
          }
          const detailKey = dealDetailQueryKey(workspaceId, dealId);
          await queryClient.cancelQueries({ queryKey: detailKey });

          const current = queryClient.getQueryData<DealResponse>(detailKey);
          if (!current) {
            throw new Error('Deal data is not loaded yet');
          }

          if (buildOptimistic) {
            const optimistic = buildOptimistic(current);
            queryClient.setQueryData<DealResponse>(detailKey, optimistic);
          }

          try {
            return await executor(current);
          } catch (err) {
            // Roll back only our optimistic preview cleanly; do not overwrite newer state
            queryClient.setQueryData<DealResponse>(detailKey, current);
            throw err;
          }
        });

      const settledMarker = nextTask.catch(() => undefined);
      queues.set(queueKey, settledMarker);

      try {
        return await nextTask;
      } finally {
        if (queues.get(queueKey) === settledMarker) {
          queues.delete(queueKey);
        }
        setPendingVersionedCount((c) => Math.max(0, c - 1));
      }
    },
    [dealId, queryClient, workspaceId],
  );

  const handleVersionedError = useCallback(
    (err: unknown, fallback: string) => {
      const parsed = parseDealErrorMessage(err, fallback);
      if (parsed.isStaleConflict) {
        onStaleVersion?.(parsed.message);
      }
      showToast(parsed.message, 'error');
    },
    [onStaleVersion, showToast],
  );

  const updateDeal = useCallback(
    async (
      patchFields: Omit<UpdateDealInput, 'expected_version'>,
      optimisticPatch?: (current: DealResponse) => DealResponse,
    ): Promise<DealResponse> => {
      try {
        return await enqueueVersioned(optimisticPatch, async (current) => {
          const payload = updateDealSchema.parse({
            ...patchFields,
            expected_version: current.version,
          });
          const updated = await api.patch<DealResponse>(
            apiEndpoints.deals.update(workspaceId, dealId),
            payload,
            { schema: dealResponseSchema },
          );
          queryClient.setQueryData<DealResponse>(
            dealDetailQueryKey(workspaceId, dealId),
            updated,
          );
          reconcileDealInBoardColumns(queryClient, workspaceId, updated);
          void queryClient.invalidateQueries({
            queryKey: ['workspace', workspaceId, 'deals', 'stage'],
          });
          if (
            updated.stageId !== current.stageId ||
            updated.pipelineId !== current.pipelineId
          ) {
            void queryClient.invalidateQueries({
              queryKey: dealHistoryQueryKey(workspaceId, dealId),
            });
            void queryClient.invalidateQueries({
              queryKey: ['workspace', workspaceId, 'activity', 'deal', dealId],
            });
            void queryClient.invalidateQueries({
              queryKey: ['workspace', workspaceId, 'pipelines'],
            });
          }
          return updated;
        });
      } catch (err) {
        handleVersionedError(err, 'Failed to update deal');
        throw err;
      }
    },
    [dealId, enqueueVersioned, handleVersionedError, queryClient, workspaceId],
  );

  const moveDealStage = useCallback(
    async ({
      targetStage,
      targetPipelineId,
      targetPipelineName,
      lossReason,
      reason,
    }: {
      targetStage: PipelineStageResponse;
      targetPipelineId: string;
      targetPipelineName?: string;
      lossReason?: string | null;
      reason?: string | null;
    }): Promise<DealResponse> => {
      try {
        return await enqueueVersioned(
          (current) => ({
            ...current,
            pipelineId: targetPipelineId,
            stageId: targetStage.id,
            pipeline: targetPipelineName
              ? { id: targetPipelineId, name: targetPipelineName }
              : current.pipeline,
            stage: {
              id: targetStage.id,
              name: targetStage.name,
              stageType: targetStage.stageType,
              probability: targetStage.probability,
              color: targetStage.color,
              position: targetStage.position,
            },
            ...(lossReason !== undefined ? { lossReason } : {}),
            closedAt:
              targetStage.stageType === 'open'
                ? null
                : current.closedAt ?? new Date().toISOString(),
          }),
          async (current) => {
            const payload: MoveDealInput = moveDealSchema.parse({
              to_stage_id: targetStage.id,
              ...(targetPipelineId !== current.pipelineId
                ? { to_pipeline_id: targetPipelineId }
                : {}),
              expected_version: current.version,
              ...(lossReason !== undefined ? { loss_reason: lossReason } : {}),
              ...(reason !== undefined ? { reason } : {}),
            });

            const moved = await api.post<DealResponse>(
              apiEndpoints.deals.move(workspaceId, dealId),
              payload,
              { schema: dealResponseSchema },
            );

            queryClient.setQueryData<DealResponse>(
              dealDetailQueryKey(workspaceId, dealId),
              moved,
            );
            reconcileDealInBoardColumns(queryClient, workspaceId, moved);
            void queryClient.invalidateQueries({
              queryKey: dealHistoryQueryKey(workspaceId, dealId),
            });
            void queryClient.invalidateQueries({
              queryKey: ['workspace', workspaceId, 'activity', 'deal', dealId],
            });
            void queryClient.invalidateQueries({
              queryKey: ['workspace', workspaceId, 'deals', 'stage'],
            });
            void queryClient.invalidateQueries({
              queryKey: ['workspace', workspaceId, 'pipelines'],
            });
            showToast(`Moved deal to ${moved.stage?.name ?? targetStage.name}`, 'success');
            return moved;
          },
        );
      } catch (err) {
        handleVersionedError(err, 'Failed to move deal stage');
        throw err;
      }
    },
    [
      dealId,
      enqueueVersioned,
      handleVersionedError,
      queryClient,
      showToast,
      workspaceId,
    ],
  );

  const deleteDeal = useCallback(async (): Promise<{ success: boolean }> => {
    try {
      return await enqueueVersioned(undefined, async (current) => {
        const payload = deleteDealSchema.parse({
          expected_version: current.version,
        });
        const res = await api.delete<{ success: boolean }>(
          apiEndpoints.deals.delete(workspaceId, dealId),
          { body: JSON.stringify(payload) },
        );
        getDeletedTombstones(queryClient).add(`${workspaceId}:${dealId}`);
        await queryClient.cancelQueries({
          queryKey: dealDetailQueryKey(workspaceId, dealId),
        });
        void queryClient.invalidateQueries({
          predicate: (query) =>
            query.queryKey[0] === 'workspace' &&
            query.queryKey[1] === workspaceId &&
            query.queryKey[2] === 'deals' &&
            query.queryKey[3] !== 'detail',
        });
        void queryClient.invalidateQueries({
          queryKey: ['workspace', workspaceId, 'pipelines'],
        });
        // Purge detail/history cache once navigation unmounts the active page observer
        window.setTimeout(() => {
          queryClient.removeQueries({
            queryKey: dealDetailQueryKey(workspaceId, dealId),
            type: 'inactive',
          });
        }, 0);
        showToast('Deal deleted', 'success');
        return res;
      });
    } catch (err) {
      const parsed = parseDealErrorMessage(err, 'Failed to delete deal');
      if (parsed.isStaleConflict) {
        onStaleVersion?.(parsed.message);
        void queryClient.invalidateQueries({
          queryKey: dealDetailQueryKey(workspaceId, dealId),
        });
        void queryClient.invalidateQueries({
          queryKey: dealHistoryQueryKey(workspaceId, dealId),
        });
      }
      showToast(parsed.message, 'error');
      throw err;
    }
  }, [
    dealId,
    enqueueVersioned,
    onStaleVersion,
    queryClient,
    showToast,
    workspaceId,
  ]);

  // Contact association mutations (deal_people) stay decoupled from deal.version
  // and serialize separately so concurrent primary/role changes cannot interleave
  // or overwrite unrelated deal properties on rollback.
  const enqueueContact = useCallback(
    async <T,>(executor: () => Promise<T>): Promise<T> => {
      const queues = getContactQueueMap(queryClient);
      const queueKey = `${workspaceId}:${dealId}`;
      const prior = queues.get(queueKey) ?? Promise.resolve();
      const nextTask = prior.catch(() => undefined).then(() => executor());
      const settledMarker = nextTask.catch(() => undefined);
      queues.set(queueKey, settledMarker);
      try {
        return await nextTask;
      } finally {
        if (queues.get(queueKey) === settledMarker) {
          queues.delete(queueKey);
        }
      }
    },
    [dealId, queryClient, workspaceId],
  );

  const addContactMutation = useMutation({
    mutationFn: (input: AddDealPersonInput) =>
      enqueueContact(() => {
        const payload = addDealPersonSchema.parse(input);
        return api.post<DealContactSummary>(
          apiEndpoints.deals.addContact(workspaceId, dealId),
          payload,
        );
      }),
    onSuccess: (createdContact) => {
      const detailKey = dealDetailQueryKey(workspaceId, dealId);
      queryClient.setQueryData<DealResponse>(detailKey, (prev) => {
        if (!prev) return prev;
        const existingContacts = (prev.contacts ?? []).map((c) =>
          createdContact.isPrimary ? { ...c, isPrimary: false } : c,
        );
        const withoutDup = existingContacts.filter(
          (c) => c.personId !== createdContact.personId,
        );
        return {
          ...prev,
          contacts: sortContactsPrimaryFirst([...withoutDup, createdContact]),
        };
      });
      void queryClient.invalidateQueries({
        queryKey: ['workspace', workspaceId, 'deals', 'stage'],
      });
      showToast('Contact linked to deal', 'success');
    },
    onError: (err) => {
      showToast(parseDealErrorMessage(err, 'Failed to link contact').message, 'error');
    },
  });

  const updateContactMutation = useMutation({
    mutationFn: ({
      personId,
      input,
    }: {
      personId: string;
      input: UpdateDealPersonInput;
    }) =>
      enqueueContact(() => {
        const payload = updateDealPersonSchema.parse(input);
        return api.patch<DealContactSummary>(
          apiEndpoints.deals.updateContact(workspaceId, dealId, personId),
          payload,
        );
      }),
    onMutate: async ({ personId, input }) => {
      const detailKey = dealDetailQueryKey(workspaceId, dealId);
      await queryClient.cancelQueries({ queryKey: detailKey });
      const previousContacts =
        queryClient.getQueryData<DealResponse>(detailKey)?.contacts;

      queryClient.setQueryData<DealResponse>(detailKey, (prev) => {
        if (!prev) return prev;
        const nextContacts = (prev.contacts ?? []).map((c) => {
          if (c.personId === personId) {
            return {
              ...c,
              ...(input.is_primary !== undefined ? { isPrimary: input.is_primary } : {}),
              ...(input.role !== undefined
                ? { role: input.role?.trim() || null }
                : {}),
            };
          }
          return input.is_primary === true ? { ...c, isPrimary: false } : c;
        });
        return {
          ...prev,
          contacts: sortContactsPrimaryFirst(nextContacts),
        };
      });

      return { previousContacts };
    },
    onError: (err, _vars, context) => {
      const detailKey = dealDetailQueryKey(workspaceId, dealId);
      if (context?.previousContacts !== undefined) {
        queryClient.setQueryData<DealResponse>(detailKey, (prev) =>
          prev ? { ...prev, contacts: context.previousContacts } : prev,
        );
      }
      void queryClient.invalidateQueries({ queryKey: detailKey });
      showToast(parseDealErrorMessage(err, 'Failed to update contact').message, 'error');
    },
    onSuccess: (updatedContact) => {
      const detailKey = dealDetailQueryKey(workspaceId, dealId);
      queryClient.setQueryData<DealResponse>(detailKey, (prev) => {
        if (!prev) return prev;
        const nextContacts = (prev.contacts ?? []).map((c) => {
          if (c.personId === updatedContact.personId) {
            return updatedContact;
          }
          return updatedContact.isPrimary ? { ...c, isPrimary: false } : c;
        });
        return {
          ...prev,
          contacts: sortContactsPrimaryFirst(nextContacts),
        };
      });
      void queryClient.invalidateQueries({
        queryKey: ['workspace', workspaceId, 'deals', 'stage'],
      });
    },
  });

  const removeContactMutation = useMutation({
    mutationFn: (personId: string) =>
      enqueueContact(() =>
        api.delete<{ success: boolean }>(
          apiEndpoints.deals.removeContact(workspaceId, dealId, personId),
        ),
      ),
    onMutate: async (personId) => {
      const detailKey = dealDetailQueryKey(workspaceId, dealId);
      await queryClient.cancelQueries({ queryKey: detailKey });
      const previousContacts =
        queryClient.getQueryData<DealResponse>(detailKey)?.contacts;

      queryClient.setQueryData<DealResponse>(detailKey, (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          contacts: (prev.contacts ?? []).filter((c) => c.personId !== personId),
        };
      });

      return { previousContacts };
    },
    onError: (err, _personId, context) => {
      const detailKey = dealDetailQueryKey(workspaceId, dealId);
      if (context?.previousContacts !== undefined) {
        queryClient.setQueryData<DealResponse>(detailKey, (prev) =>
          prev ? { ...prev, contacts: context.previousContacts } : prev,
        );
      }
      void queryClient.invalidateQueries({ queryKey: detailKey });
      showToast(parseDealErrorMessage(err, 'Failed to remove contact').message, 'error');
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['workspace', workspaceId, 'deals', 'stage'],
      });
      showToast('Contact removed from deal', 'info');
    },
  });

  return {
    updateDeal,
    moveDealStage,
    deleteDeal,
    isVersionedPending: pendingVersionedCount > 0,
    addContact: addContactMutation.mutateAsync,
    isAddingContact: addContactMutation.isPending,
    updateContact: updateContactMutation.mutateAsync,
    isUpdatingContact: updateContactMutation.isPending,
    removeContact: removeContactMutation.mutateAsync,
    isRemovingContact: removeContactMutation.isPending,
  };
}

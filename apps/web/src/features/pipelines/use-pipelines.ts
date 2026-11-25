import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  PipelineResponse,
  PipelineStageResponse,
  ArchivePipelineResponse,
  ArchivePipelineStageResponse,
  CreatePipelineInput,
  UpdatePipelineInput,
  SetDefaultPipelineInput,
  DeletePipelineInput,
  CreatePipelineStageInput,
  UpdatePipelineStageInput,
  ReorderPipelineStagesInput,
  DeletePipelineStageInput,
  pipelineResponseSchema,
  pipelineStageResponseSchema,
  archivePipelineResponseSchema,
  archivePipelineStageResponseSchema,
  createPipelineSchema,
  updatePipelineSchema,
  setDefaultPipelineSchema,
  deletePipelineSchema,
  createPipelineStageSchema,
  updatePipelineStageSchema,
  reorderPipelineStagesSchema,
  deletePipelineStageSchema,
} from '@crm/shared';
import { api, apiEndpoints, ApiClientError } from '../../lib/api-client';
import { useToast } from '../../components/ui/toast';

export type PipelineConflictReason =
  | 'STALE_VERSION'
  | 'PIPELINE_IN_USE'
  | 'STAGE_IN_USE'
  | 'STAGE_HAS_ACTIVE_DEALS'
  | 'LAST_PIPELINE'
  | 'LAST_STAGE'
  | 'DEFAULT_PIPELINE_REQUIRED'
  | 'STAGE_ARCHIVED'
  | 'STALE_STAGE_SET';

export interface ParsedPipelineError {
  status: number;
  reason?: PipelineConflictReason;
  activeDealCount?: number;
  message: string;
  isStaleConflict: boolean;
}

export function toIsoTimestamp(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function parsePipelineError(
  err: unknown,
  fallback = 'An unexpected error occurred',
): ParsedPipelineError {
  if (err instanceof ApiClientError) {
    const details =
      err.details && typeof err.details === 'object' && !Array.isArray(err.details)
        ? (err.details as Record<string, unknown>)
        : undefined;
    const reason =
      typeof details?.['reason'] === 'string'
        ? (details['reason'] as PipelineConflictReason)
        : undefined;
    const activeDealCount =
      typeof details?.['activeDealCount'] === 'number'
        ? details['activeDealCount']
        : undefined;
    const isStaleConflict =
      err.status === 409 &&
      (reason === 'STALE_VERSION' ||
        reason === 'STAGE_ARCHIVED' ||
        reason === 'STALE_STAGE_SET');

    return {
      status: err.status,
      reason,
      activeDealCount,
      message: err.message || fallback,
      isStaleConflict,
    };
  }

  if (err instanceof Error) {
    return {
      status: 0,
      message: err.message || fallback,
      isStaleConflict: false,
    };
  }

  return {
    status: 0,
    message: fallback,
    isStaleConflict: false,
  };
}

export function pipelinesQueryKey(workspaceId: string) {
  return ['workspace', workspaceId, 'pipelines'] as const;
}

function maxTimestampIso(
  dates: Array<string | Date>,
  fallback: string | Date,
): string {
  let maxMs = new Date(fallback).getTime();
  for (const d of dates) {
    const ms = new Date(d).getTime();
    if (!Number.isNaN(ms) && ms > maxMs) {
      maxMs = ms;
    }
  }
  return new Date(maxMs).toISOString();
}

export function usePipelines(workspaceId: string) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const query = useQuery<PipelineResponse[]>({
    queryKey: pipelinesQueryKey(workspaceId),
    queryFn: () =>
      api.get<PipelineResponse[]>(apiEndpoints.pipelines.list(workspaceId), {
        schema: z.array(pipelineResponseSchema),
      }),
    enabled: Boolean(workspaceId),
  });

  /**
   * Invalidate all pipeline and deal queries (lists, boards, metrics, and detail caches)
   * for this workspace after any pipeline/stage mutation or archival reassignment.
   */
  const invalidateRelatedQueries = () => {
    return Promise.all([
      queryClient.invalidateQueries({
        queryKey: ['workspace', workspaceId, 'pipelines'],
      }),
      queryClient.invalidateQueries({
        queryKey: ['workspace', workspaceId, 'pipeline'],
      }),
      queryClient.invalidateQueries({
        queryKey: ['workspace', workspaceId, 'deals'],
      }),
      queryClient.invalidateQueries({
        queryKey: ['workspace', workspaceId, 'deal'],
      }),
    ]);
  };

  const updatePipelinesCache = (
    updater: (prev: PipelineResponse[]) => PipelineResponse[],
  ) => {
    queryClient.setQueryData<PipelineResponse[]>(
      pipelinesQueryKey(workspaceId),
      (prev) => (prev ? updater(prev) : prev),
    );
  };

  const createPipelineMutation = useMutation({
    mutationFn: (input: CreatePipelineInput) => {
      const payload = createPipelineSchema.parse(input);
      return api.post<PipelineResponse>(
        apiEndpoints.pipelines.create(workspaceId),
        payload,
        { schema: pipelineResponseSchema },
      );
    },
    onSuccess: (created) => {
      updatePipelinesCache((prev) => {
        const base = created.isDefault
          ? prev.map((p) => ({ ...p, isDefault: false }))
          : prev;
        return created.isDefault ? [created, ...base] : [...base, created];
      });
      void invalidateRelatedQueries();
      showToast('Pipeline created successfully', 'success');
    },
    onError: (err) => {
      const parsed = parsePipelineError(err, 'Failed to create pipeline');
      showToast(parsed.message, 'error');
    },
  });

  const updatePipelineMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdatePipelineInput }) => {
      const payload = updatePipelineSchema.parse(input);
      return api.patch<PipelineResponse>(
        apiEndpoints.pipelines.update(workspaceId, id),
        payload,
        { schema: pipelineResponseSchema },
      );
    },
    onSuccess: (updated) => {
      updatePipelinesCache((prev) =>
        prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)),
      );
      void invalidateRelatedQueries();
      showToast('Pipeline updated', 'success');
    },
    onError: (err) => {
      const parsed = parsePipelineError(err, 'Failed to update pipeline');
      showToast(parsed.message, 'error');
    },
  });

  const setDefaultPipelineMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: SetDefaultPipelineInput }) => {
      const payload = setDefaultPipelineSchema.parse(input);
      return api.post<PipelineResponse>(
        apiEndpoints.pipelines.setDefault(workspaceId, id),
        payload,
        { schema: pipelineResponseSchema },
      );
    },
    onSuccess: (updated) => {
      updatePipelinesCache((prev) =>
        prev.map((p) =>
          p.id === updated.id
            ? { ...p, ...updated, isDefault: true }
            : { ...p, isDefault: false },
        ),
      );
      void invalidateRelatedQueries();
      showToast(`"${updated.name}" is now the default pipeline`, 'success');
    },
    onError: (err) => {
      const parsed = parsePipelineError(err, 'Failed to set default pipeline');
      showToast(parsed.message, 'error');
    },
  });

  const archivePipelineMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: DeletePipelineInput }) => {
      const payload = deletePipelineSchema.parse(input);
      return api.delete<ArchivePipelineResponse>(
        apiEndpoints.pipelines.delete(workspaceId, id),
        {
          body: JSON.stringify(payload),
          schema: archivePipelineResponseSchema,
        },
      );
    },
    onSuccess: (res) => {
      updatePipelinesCache((prev) =>
        prev
          .filter((p) => p.id !== res.id)
          .map((p) =>
            res.newDefaultPipelineId && p.id === res.newDefaultPipelineId
              ? { ...p, isDefault: true }
              : p,
          ),
      );
      void invalidateRelatedQueries();
      const movedNote =
        res.movedDeals > 0
          ? ` (${res.movedDeals} active ${res.movedDeals === 1 ? 'deal' : 'deals'} reassigned)`
          : '';
      showToast(`Pipeline archived${movedNote}`, 'success');
    },
    onError: (err) => {
      const parsed = parsePipelineError(err, 'Failed to archive pipeline');
      if (parsed.reason !== 'PIPELINE_IN_USE') {
        showToast(parsed.message, 'error');
      }
    },
  });

  const createStageMutation = useMutation({
    mutationFn: ({
      pipelineId,
      input,
    }: {
      pipelineId: string;
      input: CreatePipelineStageInput;
    }) => {
      const payload = createPipelineStageSchema.parse(input);
      return api.post<PipelineStageResponse>(
        apiEndpoints.pipelineStages.create(workspaceId, pipelineId),
        payload,
        { schema: pipelineStageResponseSchema },
      );
    },
    onSuccess: (created, vars) => {
      updatePipelinesCache((prev) =>
        prev.map((p) => {
          if (p.id !== vars.pipelineId) return p;
          const nextStages = [...(p.stages ?? []), created].sort(
            (a, b) => a.position - b.position,
          );
          return {
            ...p,
            stages: nextStages,
            stagesUpdatedAt: maxTimestampIso(
              [created.updatedAt],
              p.stagesUpdatedAt ?? p.updatedAt,
            ),
          };
        }),
      );
      void invalidateRelatedQueries();
      showToast('Stage created', 'success');
    },
    onError: (err) => {
      const parsed = parsePipelineError(err, 'Failed to create stage');
      showToast(parsed.message, 'error');
    },
  });

  const updateStageMutation = useMutation({
    mutationFn: ({
      pipelineId,
      stageId,
      input,
    }: {
      pipelineId: string;
      stageId: string;
      input: UpdatePipelineStageInput;
    }) => {
      const payload = updatePipelineStageSchema.parse(input);
      return api.patch<PipelineStageResponse>(
        apiEndpoints.pipelineStages.update(workspaceId, pipelineId, stageId),
        payload,
        { schema: pipelineStageResponseSchema },
      );
    },
    onSuccess: (updated, vars) => {
      updatePipelinesCache((prev) =>
        prev.map((p) => {
          if (p.id !== vars.pipelineId) return p;
          const nextStages = (p.stages ?? []).map((s) =>
            s.id === updated.id ? updated : s,
          );
          return {
            ...p,
            stages: nextStages,
            stagesUpdatedAt: maxTimestampIso(
              [updated.updatedAt],
              p.stagesUpdatedAt ?? p.updatedAt,
            ),
          };
        }),
      );
      void invalidateRelatedQueries();
      showToast('Stage updated', 'success');
    },
    onError: (err) => {
      const parsed = parsePipelineError(err, 'Failed to update stage');
      showToast(parsed.message, 'error');
    },
  });

  const reorderStagesMutation = useMutation({
    mutationFn: ({
      pipelineId,
      input,
    }: {
      pipelineId: string;
      input: ReorderPipelineStagesInput;
    }) => {
      const payload = reorderPipelineStagesSchema.parse(input);
      return api.post<PipelineStageResponse[]>(
        apiEndpoints.pipelineStages.reorder(workspaceId, pipelineId),
        payload,
        { schema: z.array(pipelineStageResponseSchema) },
      );
    },
    onSuccess: (reorderedStages, vars) => {
      updatePipelinesCache((prev) =>
        prev.map((p) => {
          if (p.id !== vars.pipelineId) return p;
          return {
            ...p,
            stages: reorderedStages,
            stagesUpdatedAt: maxTimestampIso(
              reorderedStages.map((s) => s.updatedAt),
              p.stagesUpdatedAt ?? p.updatedAt,
            ),
          };
        }),
      );
      void invalidateRelatedQueries();
      showToast('Stages reordered', 'success');
    },
    onError: (err) => {
      const parsed = parsePipelineError(err, 'Failed to reorder stages');
      showToast(parsed.message, 'error');
    },
  });

  const archiveStageMutation = useMutation({
    mutationFn: ({
      pipelineId,
      stageId,
      input,
    }: {
      pipelineId: string;
      stageId: string;
      input: DeletePipelineStageInput;
    }) => {
      const payload = deletePipelineStageSchema.parse(input);
      return api.delete<ArchivePipelineStageResponse>(
        apiEndpoints.pipelineStages.delete(workspaceId, pipelineId, stageId),
        {
          body: JSON.stringify(payload),
          schema: archivePipelineStageResponseSchema,
        },
      );
    },
    onSuccess: (res, vars) => {
      updatePipelinesCache((prev) =>
        prev.map((p) => {
          if (p.id !== vars.pipelineId) return p;
          const nextStages = (p.stages ?? []).filter((s) => s.id !== res.id);
          return {
            ...p,
            stages: nextStages,
            stagesUpdatedAt: maxTimestampIso(
              [res.archivedAt],
              p.stagesUpdatedAt ?? p.updatedAt,
            ),
          };
        }),
      );
      void invalidateRelatedQueries();
      const movedNote =
        res.movedDeals > 0
          ? ` (${res.movedDeals} active ${res.movedDeals === 1 ? 'deal' : 'deals'} reassigned)`
          : '';
      showToast(`Stage archived${movedNote}`, 'success');
    },
    onError: (err) => {
      const parsed = parsePipelineError(err, 'Failed to archive stage');
      if (parsed.reason !== 'STAGE_IN_USE') {
        showToast(parsed.message, 'error');
      }
    },
  });

  return {
    ...query,
    invalidateRelatedQueries,
    createPipeline: createPipelineMutation.mutateAsync,
    updatePipeline: updatePipelineMutation.mutateAsync,
    setDefaultPipeline: setDefaultPipelineMutation.mutateAsync,
    archivePipeline: archivePipelineMutation.mutateAsync,
    createStage: createStageMutation.mutateAsync,
    updateStage: updateStageMutation.mutateAsync,
    reorderStages: reorderStagesMutation.mutateAsync,
    archiveStage: archiveStageMutation.mutateAsync,
    pendingDefaultPipelineId: setDefaultPipelineMutation.isPending
      ? setDefaultPipelineMutation.variables?.id ?? null
      : null,
    isReorderingStages: reorderStagesMutation.isPending,
    isMutating:
      createPipelineMutation.isPending ||
      updatePipelineMutation.isPending ||
      setDefaultPipelineMutation.isPending ||
      archivePipelineMutation.isPending ||
      createStageMutation.isPending ||
      updateStageMutation.isPending ||
      reorderStagesMutation.isPending ||
      archiveStageMutation.isPending,
  };
}

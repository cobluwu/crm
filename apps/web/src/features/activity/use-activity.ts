import { useMemo } from 'react';
import {
  InfiniteData,
  useInfiniteQuery,
} from '@tanstack/react-query';
import {
  ActivityEntityType,
  ActivityFilter,
  ActivityTimelineItem,
  ActivityTimelinePage,
  activityTimelinePageSchema,
} from '@crm/shared';
import { api, apiEndpoints } from '../../lib/api-client';

export const ACTIVITY_PAGE_SIZE = 20;

export function activityTimelineQueryKey(
  workspaceId: string,
  entityType: ActivityEntityType,
  entityId: string,
  filter: ActivityFilter,
) {
  return ['workspace', workspaceId, 'activity', entityType, entityId, filter] as const;
}

export function useActivityTimeline(
  workspaceId: string,
  entityType: ActivityEntityType,
  entityId: string,
  filter: ActivityFilter,
  enabled = true,
) {
  const effectiveFilter: ActivityFilter =
    entityType !== 'deal' && filter === 'stage' ? 'all' : filter;

  const query = useInfiniteQuery<
    ActivityTimelinePage,
    Error,
    InfiniteData<ActivityTimelinePage>,
    ReturnType<typeof activityTimelineQueryKey>,
    string | null
  >({
    queryKey: activityTimelineQueryKey(
      workspaceId,
      entityType,
      entityId,
      effectiveFilter,
    ),
    enabled: Boolean(workspaceId && entityId && enabled),
    initialPageParam: null,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({
        entity_type: entityType,
        entity_id: entityId,
        filter: effectiveFilter,
        limit: String(ACTIVITY_PAGE_SIZE),
      });
      if (pageParam) {
        params.set('cursor', pageParam);
      }
      return api.get<ActivityTimelinePage>(
        apiEndpoints.activity.list(workspaceId, params.toString()),
        { schema: activityTimelinePageSchema },
      );
    },
    getNextPageParam: (lastPage) =>
      lastPage.hasMore && lastPage.nextCursor ? lastPage.nextCursor : undefined,
  });

  const items = useMemo<ActivityTimelineItem[]>(() => {
    const pages = query.data?.pages ?? [];
    const seen = new Set<string>();
    const deduped: ActivityTimelineItem[] = [];

    for (const page of pages) {
      for (const item of page.data) {
        const key = `${item.source}:${item.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          deduped.push(item);
        }
      }
    }

    return deduped;
  }, [query.data?.pages]);

  return {
    ...query,
    items,
  };
}

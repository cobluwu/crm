import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error) => {
        // Do not retry on 400, 401, 403, or 404 errors
        if (
          error &&
          typeof error === 'object' &&
          'status' in error &&
          (error.status === 400 ||
            error.status === 401 ||
            error.status === 403 ||
            error.status === 404)
        ) {
          return false;
        }
        return failureCount < 1;
      },
      refetchOnWindowFocus: false,
    },
  },
});

/**
 * Clears the query cache completely (used on logout and unauthenticated 401).
 * Also cleans up per-browser column visibility preferences.
 */
export function clearUserCache(): void {
  queryClient.clear();
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('crm:columns:')) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore storage quota / access errors in private browsing
  }
}

/**
 * Clears workspace-specific query data when switching workspaces.
 * Optionally preserves queries belonging to the newly active workspace so
 * child-mounted fetches from the same React commit are not removed mid-flight.
 */
export function clearWorkspaceCache(preserveWorkspaceId?: string): void {
  if (preserveWorkspaceId) {
    queryClient.removeQueries({
      predicate: (query) =>
        query.queryKey[0] === 'workspace' &&
        query.queryKey[1] !== preserveWorkspaceId,
    });
    return;
  }
  queryClient.removeQueries({ queryKey: ['workspace'] });
}

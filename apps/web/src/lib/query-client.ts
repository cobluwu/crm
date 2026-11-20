import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error) => {
        // Do not retry on 401, 403, 404, or validation errors
        if (
          error &&
          typeof error === 'object' &&
          'status' in error &&
          (error.status === 401 || error.status === 403 || error.status === 404)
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
 */
export function clearUserCache(): void {
  queryClient.clear();
}

/**
 * Clears workspace-specific query data when switching workspaces.
 */
export function clearWorkspaceCache(): void {
  queryClient.removeQueries({ queryKey: ['workspace'] });
}

import React, { createContext, useContext } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { api, apiEndpoints } from '../../lib/api-client';
import { clearUserCache, queryClient } from '../../lib/query-client';
import {
  meResponseSchema,
  type LoginInput,
  type RegisterInput,
  type MeResponse,
  type MeUser as AuthUser,
  type WorkspaceMembership,
} from '@crm/shared';

export type { AuthUser, WorkspaceMembership, MeResponse };

interface AuthContextType {
  user: AuthUser | null;
  workspaces: WorkspaceMembership[];
  isLoading: boolean;
  isAuthenticated: boolean;
  error: Error | null;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  refetch: () => Promise<{ data?: MeResponse }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const {
    data,
    isLoading,
    error,
    refetch,
  } = useQuery<MeResponse>({
    queryKey: ['auth', 'me'],
    queryFn: () =>
      api.get<MeResponse>(apiEndpoints.auth.me(), {
        schema: meResponseSchema,
        skipAuthClearOn401: true,
      }),
    staleTime: 60_000,
    retry: false,
  });

  const loginMutation = useMutation({
    mutationFn: (input: LoginInput) => api.post(apiEndpoints.auth.login(), input),
    onSuccess: async () => {
      await refetch();
    },
  });

  const registerMutation = useMutation({
    mutationFn: (input: RegisterInput) => api.post(apiEndpoints.auth.register(), input),
    onSuccess: async () => {
      await refetch();
    },
  });

  const logoutMutation = useMutation({
    mutationFn: () => api.post(apiEndpoints.auth.logout()),
    onSettled: () => {
      clearUserCache();
      queryClient.setQueryData(['auth', 'me'], null);
    },
  });

  const login = async (input: LoginInput) => {
    await loginMutation.mutateAsync(input);
  };

  const register = async (input: RegisterInput) => {
    await registerMutation.mutateAsync(input);
  };

  const logout = async () => {
    try {
      await logoutMutation.mutateAsync();
    } catch {
      // In case server fails, still clear local cache
      clearUserCache();
    }
  };

  const user = data?.user ?? null;
  const workspaces = data?.workspaces ?? [];
  const isAuthenticated = !!user;

  return (
    <AuthContext.Provider
      value={{
        user,
        workspaces,
        isLoading,
        isAuthenticated,
        error: error as Error | null,
        login,
        register,
        logout,
        refetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export function useOptionalAuth(): AuthContextType | null {
  return useContext(AuthContext) ?? null;
}

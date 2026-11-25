import React, { createContext, useContext, useEffect, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useAuth, WorkspaceMembership } from '../auth/auth-context';
import { clearWorkspaceCache } from '../../lib/query-client';

interface WorkspaceContextType {
  workspace: WorkspaceMembership;
  role: 'owner' | 'admin' | 'member';
  isOwner: boolean;
  isAdmin: boolean;
  isMember: boolean;
}

const WorkspaceContext = createContext<WorkspaceContextType | undefined>(undefined);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { workspaceSlug } = useParams<{ workspaceSlug: string }>();
  const { workspaces, isLoading } = useAuth();
  const prevSlugRef = useRef<string | undefined>(workspaceSlug);

  const activeWorkspace = workspaces.find((w) => w.slug === workspaceSlug);

  // Clear prior workspace query data when switching workspaces per Amendment 2
  useEffect(() => {
    if (workspaceSlug && prevSlugRef.current && prevSlugRef.current !== workspaceSlug) {
      clearWorkspaceCache(activeWorkspace?.id);
    }
    prevSlugRef.current = workspaceSlug;
  }, [workspaceSlug, activeWorkspace?.id]);

  if (isLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-surface">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
      </div>
    );
  }

  // If slug is not in user's memberships, show 404 per Amendment 7
  if (!activeWorkspace) {
    return (
      <div className="flex h-screen w-full flex-col items-center justify-center bg-surface p-6 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-muted text-content-muted mb-4 text-lg font-semibold">
          404
        </div>
        <h1 className="text-xl font-semibold text-content">Workspace Not Found</h1>
        <p className="mt-2 text-xs text-content-muted max-w-sm">
          You do not have access to a workspace with the slug "{workspaceSlug}", or it does not exist.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex h-8 items-center justify-center rounded bg-accent px-3 text-base font-medium text-white hover:bg-accent-hover transition-colors"
        >
          Return to My Workspaces
        </Link>
      </div>
    );
  }

  const role = activeWorkspace.role;
  const isOwner = role === 'owner';
  const isAdmin = role === 'admin' || isOwner;
  const isMember = true;

  return (
    <WorkspaceContext.Provider
      value={{
        workspace: activeWorkspace,
        role,
        isOwner,
        isAdmin,
        isMember,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useActiveWorkspace(): WorkspaceContextType {
  const context = useContext(WorkspaceContext);
  if (!context) {
    throw new Error('useActiveWorkspace must be used within a WorkspaceProvider');
  }
  return context;
}

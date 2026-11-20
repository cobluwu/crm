import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './auth-context';
import { CreateWorkspaceDialog } from '../workspaces/CreateWorkspaceDialog';
import { Button } from '../../components/ui/button';
import { Building2, LogOut } from 'lucide-react';

/**
 * Rendered when an authenticated user has no workspace memberships.
 * Avoids the infinite redirect loop between / and /register.
 *
 * If workspaces become available (e.g. user just created one) the effect
 * below navigates them in automatically.
 */
export function NoWorkspacePage() {
  const { workspaces, logout } = useAuth();
  const navigate = useNavigate();
  const [createOpen, setCreateOpen] = useState(false);

  // As soon as workspaces become non-empty, navigate to the first one.
  useEffect(() => {
    if (workspaces.length > 0) {
      navigate(`/w/${workspaces[0]!.slug}/people`, { replace: true });
    }
  }, [workspaces, navigate]);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex min-h-screen w-full flex-col items-center justify-center bg-surface-subtle p-6 text-center">
      <div className="w-full max-w-[380px] rounded-lg border border-stroke bg-surface p-8 shadow-modal space-y-5">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-accent-subtle text-accent">
          <Building2 className="h-6 w-6" />
        </div>

        <div>
          <h1 className="text-lg font-semibold text-content">No Workspace Yet</h1>
          <p className="mt-1.5 text-xs text-content-muted">
            You are signed in but don't belong to any workspace. Create your
            first workspace to get started.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <Button
            variant="default"
            className="w-full"
            onClick={() => setCreateOpen(true)}
          >
            Create a workspace
          </Button>
          <Button
            variant="ghost"
            className="w-full gap-1.5 text-content-muted"
            onClick={handleLogout}
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </Button>
        </div>
      </div>

      <CreateWorkspaceDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}

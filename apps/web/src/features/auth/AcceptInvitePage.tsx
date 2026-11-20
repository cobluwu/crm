import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useAuth } from './auth-context';
import { api, apiEndpoints, ApiClientError } from '../../lib/api-client';
import { Button } from '../../components/ui/button';
import { AlertCircle, CheckCircle2, UserPlus } from 'lucide-react';

export function AcceptInvitePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { isAuthenticated, isLoading: isAuthLoading, refetch, user } = useAuth();

  // Store token in memory and scrub it from the URL address bar per Amendment 4
  const [token, setToken] = useState<string | null>(null);
  const tokenInitialized = useRef(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (!tokenInitialized.current) {
      tokenInitialized.current = true;
      const urlToken = searchParams.get('token');
      if (urlToken) {
        setToken(urlToken);
        // Remove token from address bar without page reload, never logging it
        const newUrl = window.location.pathname;
        window.history.replaceState({}, document.title, newUrl);
      }
    }
  }, [searchParams]);

  const handleAccept = async () => {
    if (!token) {
      setError('No invitation token found. Please check your invitation link.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const res = await api.post<{ workspaceId: string }>(
        apiEndpoints.invitations.accept(),
        { token },
      );

      // Refresh auth to pick up new workspace membership
      await refetch();
      setSuccess(true);

      // Find the slug of the newly accepted workspace
      // In the meResponse, find workspace with matching id
      setTimeout(async () => {
        const refreshed = await refetch();
        const meData = (refreshed as { data?: { workspaces: Array<{ id: string; slug: string }> } })?.data;
        const targetWs = meData?.workspaces.find((w) => w.id === res.workspaceId);
        const destination = targetWs ? `/w/${targetWs.slug}/people` : '/';
        navigate(destination, { replace: true });
      }, 1200);
    } catch (err: unknown) {
      if (err instanceof ApiClientError) {
        if (err.status === 409) {
          setError('This invitation has already been accepted or is no longer valid.');
        } else if (err.status === 403) {
          setError(
            `This invitation was sent to a different email address than your current logged-in account (${user?.email}). Please log out and sign in with the invited email address.`,
          );
        } else if (err.status === 400 || err.status === 404) {
          setError('This invitation link is invalid or has expired.');
        } else {
          setError(err.message);
        }
      } else {
        setError('Failed to accept invitation. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isAuthLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-subtle p-4">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
      </div>
    );
  }

  // If token is missing entirely
  if (!token && !success) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-subtle p-4">
        <div className="w-full max-w-[380px] rounded-lg border border-stroke bg-surface p-6 text-center shadow-modal">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-danger-subtle text-danger mb-3">
            <AlertCircle className="h-5 w-5" />
          </div>
          <h2 className="text-md font-semibold text-content">Invalid Invitation Link</h2>
          <p className="mt-1 text-xs text-content-muted">
            No invitation token was found in this link. Please ask your workspace administrator to resend the invitation.
          </p>
          <div className="mt-5">
            <Button variant="secondary" onClick={() => navigate('/login')}>
              Go to Sign in
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // If user is unauthenticated, prompt them to sign in or create an account
  if (!isAuthenticated && !success) {
    const returnUrl = `/accept-invite?token=${encodeURIComponent(token || '')}`;
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-subtle p-4">
        <div className="w-full max-w-[380px] rounded-lg border border-stroke bg-surface p-6 text-center shadow-modal">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-accent-subtle text-accent mb-3">
            <UserPlus className="h-5 w-5" />
          </div>
          <h2 className="text-md font-semibold text-content">You've Been Invited!</h2>
          <p className="mt-1.5 text-xs text-content-muted">
            You've been invited to join a CRM workspace. Sign in or create an account to accept the invitation.
          </p>

          <div className="mt-6 flex flex-col gap-2">
            <Button
              variant="default"
              onClick={() =>
                navigate(`/login?redirect=${encodeURIComponent(returnUrl)}`)
              }
            >
              Sign in to accept
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                navigate(`/register?redirect=${encodeURIComponent(returnUrl)}`)
              }
            >
              Create a new account
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-subtle p-4">
      <div className="w-full max-w-[380px] rounded-lg border border-stroke bg-surface p-6 text-center shadow-modal">
        {success ? (
          <div>
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-success-subtle text-success mb-3">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <h2 className="text-md font-semibold text-content">Invitation Accepted!</h2>
            <p className="mt-1 text-xs text-content-muted">
              Redirecting you to the workspace...
            </p>
          </div>
        ) : (
          <div>
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-accent-subtle text-accent mb-3">
              <UserPlus className="h-5 w-5" />
            </div>
            <h2 className="text-md font-semibold text-content">Accept Workspace Invitation</h2>
            <p className="mt-1 text-xs text-content-muted">
              You are signed in as <span className="font-medium text-content">{user?.email}</span>. Click below to accept the invitation and join the workspace.
            </p>

            {error && (
              <div className="my-4 flex items-start gap-2 rounded border border-danger/30 bg-danger-subtle/30 p-2.5 text-left text-xs text-danger">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="mt-6 flex flex-col gap-2">
              <Button
                variant="default"
                onClick={handleAccept}
                isLoading={isSubmitting}
                disabled={isSubmitting}
              >
                Join workspace
              </Button>
              <Button
                variant="ghost"
                onClick={() => navigate('/')}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

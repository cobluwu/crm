import React from 'react';
import {
  createBrowserRouter,
  Navigate,
  useLocation,
  Link,
} from 'react-router-dom';
import { useAuth } from '../features/auth/auth-context';
import { AppLayout } from './layout/AppLayout';
import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { AcceptInvitePage } from '../features/auth/AcceptInvitePage';
import { NoWorkspacePage } from '../features/auth/NoWorkspacePage';
import { PeoplePage } from '../features/people/PeoplePage';
import { PersonDetailPage } from '../features/people/PersonDetailPage';
import { CompaniesPage } from '../features/companies/CompaniesPage';
import { CompanyDetailPage } from '../features/companies/CompanyDetailPage';
import { MembersPage } from '../features/workspaces/MembersPage';
import { WorkspaceSettingsPage } from '../features/workspaces/WorkspaceSettingsPage';
import { FieldsSettingsPage } from '../features/settings/FieldsSettingsPage';
import { PipelineSettingsPage } from '../features/pipelines/PipelineSettingsPage';
import { DealsPage } from '../features/deals/DealsPage';
import { DealDetailPage } from '../features/deals/DealDetailPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';

import { HealthPage } from '../features/health/HealthPage';

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-surface">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
      </div>
    );
  }

  if (!isAuthenticated) {
    const returnUrl = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?redirect=${returnUrl}`} replace />;
  }

  return <>{children}</>;
}

function RootIndexRedirect() {
  const { isAuthenticated, isLoading, workspaces } = useAuth();

  if (isLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-surface">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (workspaces.length > 0) {
    return <Navigate to={`/w/${workspaces[0]!.slug}/people`} replace />;
  }

  // Authenticated but no workspaces: land on the dedicated empty-workspace page.
  // Do NOT redirect to /register — that page redirects back to / for authenticated
  // users, causing an infinite loop.
  return <Navigate to="/no-workspace" replace />;
}

function NotFoundPage() {
  return (
    <div className="flex min-h-screen w-full flex-col items-center justify-center bg-surface p-6 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-muted text-content-muted mb-4 text-lg font-semibold">
        404
      </div>
      <h1 className="text-xl font-semibold text-content">Page Not Found</h1>
      <p className="mt-2 text-xs text-content-muted max-w-sm">
        The page you are looking for doesn't exist or has been moved.
      </p>
      <Link
        to="/"
        className="mt-6 inline-flex h-8 items-center justify-center rounded bg-accent px-3 text-base font-medium text-white hover:bg-accent-hover transition-colors"
      >
        Return to Home
      </Link>
    </div>
  );
}

export const router = createBrowserRouter([
  {
    path: '/',
    element: <RootIndexRedirect />,
  },
  {
    path: '/health',
    element: <HealthPage />,
  },
  {
    path: '/login',
    element: <LoginPage />,
  },
  {
    path: '/register',
    element: <RegisterPage />,
  },
  {
    path: '/accept-invite',
    element: <AcceptInvitePage />,
  },
  {
    // Authenticated users with no workspace memberships land here.
    // This prevents the infinite loop between / -> /register -> / for such users.
    path: '/no-workspace',
    element: <NoWorkspacePage />,
  },
  {
    path: '/w/:workspaceSlug',
    element: (
      <ProtectedRoute>
        <AppLayout />
      </ProtectedRoute>
    ),
    children: [
      {
        index: true,
        element: <Navigate to="people" replace />,
      },
      {
        path: 'dashboard',
        element: <DashboardPage />,
      },
      {
        path: 'people',
        element: <PeoplePage />,
      },
      {
        path: 'people/:id',
        element: <PersonDetailPage />,
      },
      {
        path: 'companies',
        element: <CompaniesPage />,
      },
      {
        path: 'companies/:id',
        element: <CompanyDetailPage />,
      },
      {
        path: 'deals',
        element: <DealsPage />,
      },
      {
        path: 'deals/:id',
        element: <DealDetailPage />,
      },
      {
        path: 'settings/members',
        element: <MembersPage />,
      },
      {
        path: 'settings/fields',
        element: <FieldsSettingsPage />,
      },
      {
        path: 'settings/pipelines',
        element: <PipelineSettingsPage />,
      },
      {
        path: 'settings/workspace',
        element: <WorkspaceSettingsPage />,
      },
    ],
  },
  {
    path: '*',
    element: <NotFoundPage />,
  },
]);

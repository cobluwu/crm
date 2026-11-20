import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { registerSchema, RegisterInput } from '@crm/shared';
import { useAuth } from './auth-context';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { sanitizeRedirectUrl } from '../../lib/utils';
import { AlertCircle } from 'lucide-react';

export function RegisterPage() {
  const { register: registerUser, workspaces, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [serverError, setServerError] = useState<string | null>(null);

  const redirectParam = searchParams.get('redirect');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      name: '',
      email: '',
      password: '',
      workspaceName: '',
    },
  });

  React.useEffect(() => {
    if (isAuthenticated) {
      const defaultPath =
        workspaces.length > 0
          ? `/w/${workspaces[0]!.slug}/people`
          : '/no-workspace';
      const safeTarget = sanitizeRedirectUrl(redirectParam, defaultPath);
      navigate(safeTarget, { replace: true });
    }
  }, [isAuthenticated, workspaces, redirectParam, navigate]);

  const onSubmit = async (data: RegisterInput) => {
    setServerError(null);
    try {
      await registerUser(data);
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'message' in err) {
        setServerError((err as { message: string }).message);
      } else {
        setServerError('Registration failed. Please check your information and try again.');
      }
    }
  };

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-surface-subtle p-4">
      <div className="w-full max-w-[360px] rounded-lg border border-stroke bg-surface p-6 shadow-modal">
        <div className="mb-6 text-center">
          <div className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-white font-bold text-lg mb-2 shadow-sm">
            C
          </div>
          <h1 className="text-lg font-semibold text-content">Create an account</h1>
          <p className="text-xs text-content-muted mt-0.5">
            Get started with your free CRM workspace
          </p>
        </div>

        {serverError && (
          <div className="mb-4 flex items-start gap-2 rounded border border-danger/30 bg-danger-subtle/30 p-2.5 text-xs text-danger">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{serverError}</span>
          </div>
        )}

        <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-3">
          <div className="space-y-1">
            <label
              htmlFor="name"
              className="block text-xs font-medium text-content"
            >
              Full name
            </label>
            <Input
              id="name"
              placeholder="Alice Smith"
              error={!!errors.name}
              {...register('name')}
            />
            {errors.name && (
              <p className="text-[11px] text-danger">{errors.name.message}</p>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="email"
              className="block text-xs font-medium text-content"
            >
              Work email
            </label>
            <Input
              id="email"
              type="email"
              placeholder="alice@example.com"
              error={!!errors.email}
              {...register('email')}
            />
            {errors.email && (
              <p className="text-[11px] text-danger">{errors.email.message}</p>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="password"
              className="block text-xs font-medium text-content"
            >
              Password (min 8 characters)
            </label>
            <Input
              id="password"
              type="password"
              placeholder="••••••••"
              error={!!errors.password}
              {...register('password')}
            />
            {errors.password && (
              <p className="text-[11px] text-danger">
                {errors.password.message}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="workspaceName"
              className="block text-xs font-medium text-content"
            >
              Workspace name <span className="text-content-faint font-normal">(optional)</span>
            </label>
            <Input
              id="workspaceName"
              placeholder="Acme Corp"
              error={!!errors.workspaceName}
              {...register('workspaceName')}
            />
            {errors.workspaceName && (
              <p className="text-[11px] text-danger">
                {errors.workspaceName.message}
              </p>
            )}
          </div>

          <Button
            type="submit"
            className="w-full mt-3"
            isLoading={isSubmitting}
            disabled={isSubmitting}
          >
            Create account
          </Button>
        </form>

        <div className="mt-5 text-center text-xs text-content-muted">
          Already have an account?{' '}
          <Link
            to={`/login${redirectParam ? `?redirect=${encodeURIComponent(redirectParam)}` : ''}`}
            className="font-medium text-accent hover:underline"
          >
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}

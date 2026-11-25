import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import { api, apiEndpoints, ApiClientError, apiRequest } from './api-client';
import { queryClient, clearUserCache } from './query-client';

describe('API Client', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearUserCache();
  });

  it('always includes credentials: include and X-Requested-With: crm header', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    } as Response);

    await api.get('/test-endpoint');

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [calledUrl, options] = fetchSpy.mock.calls[0]!;
    expect(calledUrl).toBe('/api/v1/test-endpoint');
    expect(options?.credentials).toBe('include');

    const headers = options?.headers as Headers;
    expect(headers.get('X-Requested-With')).toBe('crm');
  });

  it('normalizes paths without duplicating /api/v1', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({}),
    } as Response);

    await api.get('/api/v1/workspaces');
    expect(fetchSpy.mock.calls[0]![0]).toBe('/api/v1/workspaces');

    await api.get('workspaces/123');
    expect(fetchSpy.mock.calls[1]![0]).toBe('/api/v1/workspaces/123');
  });

  it('parses standard error shape { error: { code, message, details } } and throws ApiClientError', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid email address',
          details: { email: ['Invalid format'] },
        },
      }),
    } as Response);

    await expect(api.get('/test')).rejects.toThrow(ApiClientError);

    try {
      await api.get('/test');
    } catch (err) {
      const apiErr = err as ApiClientError;
      expect(apiErr.status).toBe(400);
      expect(apiErr.code).toBe('VALIDATION_ERROR');
      expect(apiErr.message).toBe('Invalid email address');
      expect(apiErr.details).toEqual({ email: ['Invalid format'] });
    }
  });

  it('sanitizes raw NestJS routing errors e.g. "Cannot PATCH /api/v1/..." into friendly messages', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({
        statusCode: 404,
        message: 'Cannot PATCH /api/v1/workspaces/ws-1/members/user-1/role',
        error: 'Not Found',
      }),
    } as Response);

    try {
      await api.patch('/workspaces/ws-1/members/user-1/role', { role: 'admin' });
      expect.fail('Should have thrown ApiClientError');
    } catch (err) {
      const apiErr = err as ApiClientError;
      expect(apiErr.status).toBe(404);
      expect(apiErr.message).not.toContain('Cannot PATCH');
      expect(apiErr.message).toBe('The requested resource was not found.');
    }
  });

  it('validates response with Zod schema when provided', async () => {
    const userSchema = z.object({
      id: z.string().uuid(),
      name: z.string(),
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'invalid-uuid', name: 'Alice' }),
    } as Response);

    await expect(
      apiRequest('/user', { schema: userSchema }),
    ).rejects.toThrow(ApiClientError);
  });

  it('clears query cache on 401 response and after logout', async () => {
    // Populate query cache with dummy user data
    queryClient.setQueryData(['auth', 'me'], {
      user: { id: 'user-1', name: 'Alice', email: 'alice@example.com' },
      workspaces: [{ id: 'ws-1', name: 'Acme', slug: 'acme', role: 'owner' }],
    });

    expect(queryClient.getQueryData(['auth', 'me'])).toBeTruthy();

    // Trigger a 401 response
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({
        error: { code: 'UNAUTHORIZED', message: 'Session expired' },
      }),
    } as Response);

    await expect(api.get('/auth/me')).rejects.toThrow(ApiClientError);

    // Verify cache is completely cleared
    expect(queryClient.getQueryData(['auth', 'me'])).toBeUndefined();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  describe('apiEndpoints registry paths and method verification', () => {
    it('generates expected paths for all auth endpoints', () => {
      expect(apiEndpoints.auth.register()).toBe('/auth/register');
      expect(apiEndpoints.auth.login()).toBe('/auth/login');
      expect(apiEndpoints.auth.logout()).toBe('/auth/logout');
      expect(apiEndpoints.auth.me()).toBe('/auth/me');
    });

    it('generates expected paths for workspaces endpoints', () => {
      expect(apiEndpoints.workspaces.list()).toBe('/workspaces');
      expect(apiEndpoints.workspaces.create()).toBe('/workspaces');
      expect(apiEndpoints.workspaces.get('ws-1')).toBe('/workspaces/ws-1');
      expect(apiEndpoints.workspaces.update('ws-1')).toBe('/workspaces/ws-1');
      expect(apiEndpoints.workspaces.delete('ws-1')).toBe('/workspaces/ws-1');
    });

    it('generates expected paths for members endpoints', () => {
      expect(apiEndpoints.members.list('ws-1')).toBe('/workspaces/ws-1/members');
      // Critical check: no "/role" suffix on updateRole!
      expect(apiEndpoints.members.updateRole('ws-1', 'u-2')).toBe('/workspaces/ws-1/members/u-2');
      expect(apiEndpoints.members.remove('ws-1', 'u-2')).toBe('/workspaces/ws-1/members/u-2');
      expect(apiEndpoints.members.leave('ws-1')).toBe('/workspaces/ws-1/members/leave');
    });

    it('generates expected paths for invitations endpoints', () => {
      expect(apiEndpoints.invitations.list('ws-1')).toBe('/workspaces/ws-1/invitations');
      expect(apiEndpoints.invitations.create('ws-1')).toBe('/workspaces/ws-1/invitations');
      expect(apiEndpoints.invitations.revoke('ws-1', 'inv-1')).toBe('/workspaces/ws-1/invitations/inv-1');
      expect(apiEndpoints.invitations.accept()).toBe('/invitations/accept');
    });

    it('verifies HTTP method invocation for endpoints', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      } as Response);

      // GET
      await api.get(apiEndpoints.members.list('ws-1'));
      expect(fetchSpy).toHaveBeenLastCalledWith(
        '/api/v1/workspaces/ws-1/members',
        expect.objectContaining({ method: 'GET' }),
      );

      // PATCH (role update)
      await api.patch(apiEndpoints.members.updateRole('ws-1', 'u-2'), { role: 'admin' });
      expect(fetchSpy).toHaveBeenLastCalledWith(
        '/api/v1/workspaces/ws-1/members/u-2',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ role: 'admin' }),
        }),
      );

      // DELETE
      await api.delete(apiEndpoints.members.remove('ws-1', 'u-2'));
      expect(fetchSpy).toHaveBeenLastCalledWith(
        '/api/v1/workspaces/ws-1/members/u-2',
        expect.objectContaining({ method: 'DELETE' }),
      );

      // POST
      await api.post(apiEndpoints.invitations.accept(), { token: 'tok-123' });
      expect(fetchSpy).toHaveBeenLastCalledWith(
        '/api/v1/invitations/accept',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ token: 'tok-123' }),
        }),
      );

      // People endpoints
      expect(apiEndpoints.people.list('ws-1', 'limit=20')).toBe(
        '/workspaces/ws-1/people?limit=20',
      );
      expect(apiEndpoints.people.get('ws-1', 'p-1')).toBe(
        '/workspaces/ws-1/people/p-1',
      );
      expect(apiEndpoints.people.create('ws-1')).toBe('/workspaces/ws-1/people');
      expect(apiEndpoints.people.update('ws-1', 'p-1')).toBe(
        '/workspaces/ws-1/people/p-1',
      );
      expect(apiEndpoints.people.delete('ws-1', 'p-1')).toBe(
        '/workspaces/ws-1/people/p-1',
      );
      expect(apiEndpoints.people.bulkDelete('ws-1')).toBe(
        '/workspaces/ws-1/people/bulk-delete',
      );

      // Companies endpoints
      expect(apiEndpoints.companies.list('ws-1')).toBe(
        '/workspaces/ws-1/companies',
      );
      expect(apiEndpoints.companies.get('ws-1', 'c-1')).toBe(
        '/workspaces/ws-1/companies/c-1',
      );
      expect(apiEndpoints.companies.create('ws-1')).toBe(
        '/workspaces/ws-1/companies',
      );
      expect(apiEndpoints.companies.update('ws-1', 'c-1')).toBe(
        '/workspaces/ws-1/companies/c-1',
      );
      expect(apiEndpoints.companies.delete('ws-1', 'c-1')).toBe(
        '/workspaces/ws-1/companies/c-1',
      );
      expect(apiEndpoints.companies.bulkDelete('ws-1')).toBe(
        '/workspaces/ws-1/companies/bulk-delete',
      );

      // Field definitions endpoints
      expect(apiEndpoints.fieldDefinitions.list('ws-1', 'person', true)).toBe(
        '/workspaces/ws-1/field-definitions?object=person&include_archived=true',
      );
      expect(apiEndpoints.fieldDefinitions.create('ws-1')).toBe(
        '/workspaces/ws-1/field-definitions',
      );
      expect(apiEndpoints.fieldDefinitions.update('ws-1', 'fd-1')).toBe(
        '/workspaces/ws-1/field-definitions/fd-1',
      );
      expect(apiEndpoints.fieldDefinitions.delete('ws-1', 'fd-1')).toBe(
        '/workspaces/ws-1/field-definitions/fd-1',
      );
      expect(apiEndpoints.fieldDefinitions.reorder('ws-1')).toBe(
        '/workspaces/ws-1/field-definitions/reorder',
      );

      // Pipelines & Stages endpoints
      expect(apiEndpoints.pipelines.list('ws-1')).toBe('/workspaces/ws-1/pipelines');
      expect(apiEndpoints.pipelines.get('ws-1', 'p-1')).toBe(
        '/workspaces/ws-1/pipelines/p-1',
      );
      expect(apiEndpoints.pipelines.create('ws-1')).toBe('/workspaces/ws-1/pipelines');
      expect(apiEndpoints.pipelines.update('ws-1', 'p-1')).toBe(
        '/workspaces/ws-1/pipelines/p-1',
      );
      expect(apiEndpoints.pipelines.setDefault('ws-1', 'p-1')).toBe(
        '/workspaces/ws-1/pipelines/p-1/default',
      );
      expect(apiEndpoints.pipelines.delete('ws-1', 'p-1')).toBe(
        '/workspaces/ws-1/pipelines/p-1',
      );
      expect(apiEndpoints.pipelineStages.create('ws-1', 'p-1')).toBe(
        '/workspaces/ws-1/pipelines/p-1/stages',
      );
      expect(apiEndpoints.pipelineStages.update('ws-1', 'p-1', 's-1')).toBe(
        '/workspaces/ws-1/pipelines/p-1/stages/s-1',
      );
      expect(apiEndpoints.pipelineStages.reorder('ws-1', 'p-1')).toBe(
        '/workspaces/ws-1/pipelines/p-1/stages/reorder',
      );
      expect(apiEndpoints.pipelineStages.delete('ws-1', 'p-1', 's-1')).toBe(
        '/workspaces/ws-1/pipelines/p-1/stages/s-1',
      );
    });

    it('forwards JSON body and Content-Type on DELETE when provided', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ success: true, movedDeals: 2 }),
      } as Response);

      await api.delete(apiEndpoints.pipelines.delete('ws-1', 'p-1'), {
        body: JSON.stringify({ reassign_to_pipeline_id: 'p-2' }),
      });

      expect(fetchSpy).toHaveBeenLastCalledWith(
        '/api/v1/workspaces/ws-1/pipelines/p-1',
        expect.objectContaining({
          method: 'DELETE',
          body: JSON.stringify({ reassign_to_pipeline_id: 'p-2' }),
        }),
      );
      const headers = fetchSpy.mock.calls[0]![1]?.headers as Headers;
      expect(headers.get('Content-Type')).toBe('application/json');
      expect(headers.get('X-Requested-With')).toBe('crm');
    });

    it('clears crm:columns: from localStorage on logout via clearUserCache', () => {
      localStorage.setItem('crm:columns:ws1:people', '["first_name"]');
      localStorage.setItem('crm:columns:ws1:companies', '["name"]');
      localStorage.setItem('unrelated_key', 'keep_me');

      clearUserCache();

      expect(localStorage.getItem('crm:columns:ws1:people')).toBeNull();
      expect(localStorage.getItem('crm:columns:ws1:companies')).toBeNull();
      expect(localStorage.getItem('unrelated_key')).toBe('keep_me');
    });
  });
});

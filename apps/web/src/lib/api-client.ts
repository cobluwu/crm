import { z } from 'zod';
import { clearUserCache } from './query-client';

export interface ApiErrorShape {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
  message?: string | string[];
  statusCode?: number;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface RequestOptions<TData = unknown> extends RequestInit {
  schema?: z.ZodType<TData>;
  skipAuthClearOn401?: boolean;
  allowedStatuses?: number[];
}

/**
 * Format a human-friendly error message for common HTTP codes.
 */
function getFriendlyErrorMessage(status: number, fallback: string): string {
  switch (status) {
    case 400:
      return 'The request was invalid. Please check your inputs.';
    case 401:
      return 'Authentication required. Please sign in.';
    case 403:
      return 'You do not have permission to perform this action.';
    case 404:
      return 'The requested resource was not found.';
    case 409:
      return 'A conflict occurred. The resource might already exist or be in use.';
    case 429:
      return 'Too many requests. Please slow down and try again in a few moments.';
    case 500:
    case 502:
    case 503:
    case 504:
      return 'A server error occurred. Please try again shortly.';
    default:
      return fallback;
  }
}

/**
 * Centralized endpoint path registry matching docs/api.md and NestJS controllers.
 */
export const apiEndpoints = {
  auth: {
    register: () => '/auth/register',
    login: () => '/auth/login',
    logout: () => '/auth/logout',
    me: () => '/auth/me',
  },
  workspaces: {
    list: () => '/workspaces',
    create: () => '/workspaces',
    get: (workspaceId: string) => `/workspaces/${workspaceId}`,
    update: (workspaceId: string) => `/workspaces/${workspaceId}`,
    delete: (workspaceId: string) => `/workspaces/${workspaceId}`,
  },
  members: {
    list: (workspaceId: string) => `/workspaces/${workspaceId}/members`,
    updateRole: (workspaceId: string, userId: string) =>
      `/workspaces/${workspaceId}/members/${userId}`,
    remove: (workspaceId: string, userId: string) =>
      `/workspaces/${workspaceId}/members/${userId}`,
    leave: (workspaceId: string) => `/workspaces/${workspaceId}/members/leave`,
  },
  invitations: {
    create: (workspaceId: string) => `/workspaces/${workspaceId}/invitations`,
    list: (workspaceId: string) => `/workspaces/${workspaceId}/invitations`,
    revoke: (workspaceId: string, invitationId: string) =>
      `/workspaces/${workspaceId}/invitations/${invitationId}`,
    accept: () => '/invitations/accept',
  },
  health: () => '/health',
} as const;

/**
 * Low-level API fetch wrapper ensuring CSRF header, credentials, and error parsing.
 */
export async function apiRequest<TData = unknown>(
  path: string,
  options: RequestOptions<TData> = {},
): Promise<TData> {
  const { schema, skipAuthClearOn401, headers: customHeaders, body, ...restOptions } = options;

  // Ensure relative path has /api/v1 prefix
  const normalizedPath = path.startsWith('/api/v1')
    ? path
    : `/api/v1${path.startsWith('/') ? path : `/${path}`}`;

  const headers = new Headers(customHeaders);
  headers.set('X-Requested-With', 'crm');

  if (body && !(body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(normalizedPath, {
      credentials: 'include',
      headers,
      body,
      ...restOptions,
    });
  } catch (networkErr) {
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      'Unable to connect to the server. Please check your network connection.',
      networkErr,
    );
  }

  // Handle 401: clear user cache if session expired or invalid
  if (response.status === 401 && !skipAuthClearOn401) {
    clearUserCache();
  }

  const isSuccess =
    response.ok ||
    (options.allowedStatuses !== undefined &&
      options.allowedStatuses.includes(response.status));

  if (!isSuccess) {
    let errorCode = 'UNKNOWN_ERROR';
    let errorMessage = getFriendlyErrorMessage(response.status, `Request failed with status ${response.status}`);
    let errorDetails: unknown = undefined;

    try {
      const errorJson = (await response.json()) as ApiErrorShape;
      if (errorJson && errorJson.error) {
        errorCode = errorJson.error.code || errorCode;
        errorMessage = errorJson.error.message || errorMessage;
        errorDetails = errorJson.error.details;
      } else if (errorJson && errorJson.message) {
        // NestJS raw exception payload fallback
        errorMessage = Array.isArray(errorJson.message)
          ? errorJson.message.join(', ')
          : errorJson.message;
      }
    } catch {
      // Body was not JSON; default friendly message already assigned
    }

    // Strip raw HTTP routing / framework errors (e.g. "Cannot PATCH /api/v1/...")
    if (/^Cannot (GET|POST|PATCH|DELETE|PUT)/i.test(errorMessage)) {
      errorMessage = getFriendlyErrorMessage(response.status, 'The requested action or resource could not be found.');
    }

    throw new ApiClientError(response.status, errorCode, errorMessage, errorDetails);
  }

  // 204 No Content
  if (response.status === 204) {
    return undefined as unknown as TData;
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch (parseErr) {
    throw new ApiClientError(
      response.status,
      'INVALID_JSON',
      'The server returned an unparseable response.',
      parseErr,
    );
  }

  // Validate with Zod schema if provided
  if (schema) {
    const parseResult = schema.safeParse(data);
    if (!parseResult.success) {
      throw new ApiClientError(
        response.status,
        'SCHEMA_VALIDATION_ERROR',
        'Response data failed schema validation',
        parseResult.error.flatten(),
      );
    }
    return parseResult.data;
  }

  return data as TData;
}

export const api = {
  get: <T>(path: string, options?: RequestOptions<T>) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: RequestOptions<T>) =>
    apiRequest<T>(path, {
      ...options,
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined,
    }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions<T>) =>
    apiRequest<T>(path, {
      ...options,
      method: 'PATCH',
      body: body ? JSON.stringify(body) : undefined,
    }),
  delete: <T>(path: string, options?: RequestOptions<T>) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),
};

/**
 * Centralized API client for HealthSync frontend.
 *
 * Replaces raw fetch() + silent catch patterns with typed error handling.
 * All service files should use apiFetch<T>() instead of fetch() directly.
 */

export interface ApiError {
  error: string;
  message: string;
  details?: Record<string, unknown>;
}

export class ApiCallError extends Error {
  constructor(public statusCode: number, public apiError: ApiError) {
    super(apiError.message);
    this.name = 'ApiCallError';
  }
}

// ── Auth token store ──────────────────────────────────────────────────────────
// Call setApiAuthToken(token) once after login; apiFetch injects it automatically.
// Pass an explicit Authorization header to override on a per-call basis.

let _authToken: string | null = null;

export function setApiAuthToken(token: string | null): void {
  _authToken = token;
}

export function getApiAuthToken(): string | null {
  return _authToken;
}

async function parseResponseBody(res: Response): Promise<unknown> {
  if (res.status === 204 || res.status === 205) return undefined;

  const text = await res.text();
  if (!text) return undefined;

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function normalizeApiError(statusCode: number, body: unknown): ApiError {
  if (body && typeof body === 'object') {
    const obj = body as Record<string, unknown>;
    const detail = obj.detail;
    const message =
      typeof obj.message === 'string' ? obj.message :
      typeof detail === 'string' ? detail :
      `HTTP ${statusCode}`;

    return {
      error: typeof obj.error === 'string' ? obj.error : 'http_error',
      message,
      details: obj.details && typeof obj.details === 'object'
        ? obj.details as Record<string, unknown>
        : detail && typeof detail === 'object'
          ? { detail }
          : undefined,
    };
  }

  return {
    error: 'http_error',
    message: typeof body === 'string' && body ? body : `HTTP ${statusCode}`,
  };
}

/**
 * Typed fetch wrapper that throws ApiCallError on non-2xx responses.
 *
 * @example
 * const data = await apiFetch<Patient[]>('/api/patients');
 * const result = await apiFetch<void>('/api/notes', { method: 'POST', body: JSON.stringify(note) });
 */
export async function apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers);
  const hasBody = options?.body !== undefined && options.body !== null;
  const isFormBody = typeof FormData !== 'undefined' && options?.body instanceof FormData;

  if (hasBody && !isFormBody && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (_authToken && !headers.has('Authorization')) {
    headers.set('Authorization', _authToken);
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const body = await parseResponseBody(res);

  if (!res.ok) {
    throw new ApiCallError(res.status, normalizeApiError(res.status, body));
  }

  return body as T;
}

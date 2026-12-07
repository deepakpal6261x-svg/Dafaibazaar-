import { canHandleLocally, clearLocalAdminSession, handleLocalApiRequest } from './localAdminEngine';

// Keep Bearer token strictly in JS memory (server sets HttpOnly cookie for persistence)
let inMemoryToken: string | null = null;
let staticClientOnly = false;

export function setInMemoryToken(token: string | null) {
  inMemoryToken = token;
  if (!token) {
    clearLocalAdminSession();
  }
}

export function getInMemoryToken(): string | null {
  return inMemoryToken;
}

function isStaticHostResponse(res: Response, parsedBody: any): boolean {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  // SPA fallback rewrite (e.g. Vercel rewrite -> index.html) returns 200 text/html for /api/*
  if (res.ok && contentType.includes('text/html')) {
    return true;
  }
  // Static deployment without Express /api backend returns 404 or 405 without our API JSON error string
  if (res.status === 404 || res.status === 405) {
    const hasAppJsonError =
      contentType.includes('application/json') &&
      typeof parsedBody?.error === 'string' &&
      parsedBody.error.trim().length > 0;
    if (!hasAppJsonError) {
      return true;
    }
  }
  return false;
}

export async function apiRequest<T = any>(
  url: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
  } = {}
): Promise<T> {
  const method = options.method || 'GET';

  if (staticClientOnly && canHandleLocally(url, method)) {
    return handleLocalApiRequest<T>(url, method, options.body);
  }

  const headers: Record<string, string> = {
    'X-Requested-With': 'DafaiBazaar',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (inMemoryToken) {
    headers['Authorization'] = `Bearer ${inMemoryToken}`;
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      credentials: 'include',
      cache: 'no-store',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (networkErr) {
    if (canHandleLocally(url, method)) {
      return handleLocalApiRequest<T>(url, method, options.body);
    }
    throw networkErr;
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const data = contentType.includes('application/json')
    ? await res.json().catch(() => ({}))
    : await res.clone().json().catch(() => ({}));

  if (isStaticHostResponse(res, data)) {
    staticClientOnly = true;
    if (canHandleLocally(url, method)) {
      return handleLocalApiRequest<T>(url, method, options.body);
    }
  }

  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

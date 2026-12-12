import { canHandleLocally, clearLocalAdminSession, handleLocalApiRequest } from './localAdminEngine';

// Keep Bearer token strictly in JS memory
let inMemoryToken: string | null = null;

// Route DafaiBazaar API operations directly through the Firebase Firestore client engine
// so both local preview and Vercel (https://dafaibazaarhai.vercel.app) persist to Firestore seamlessly.
let staticClientOnly = true;

export function setInMemoryToken(token: string | null) {
  inMemoryToken = token;
}

export function clearPersistedClientSession() {
  inMemoryToken = null;
  clearLocalAdminSession();
}

export function getInMemoryToken(): string | null {
  return inMemoryToken;
}

const CORE_NON_404_API_PATHS = new Set([
  '/api/bootstrap',
  '/api/auth/register',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/admin/login',
  '/api/admin/overview',
  '/api/profile',
  '/api/shops',
  '/api/providers',
  '/api/my-products',
  '/api/products',
  '/api/orders',
  '/api/ledger',
  '/api/complaints',
  '/api/categories',
  '/api/category-requests',
]);

function isStaticHostResponse(url: string, res: Response, parsedBody: any): boolean {
  const pathname = url.split('?')[0];
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  // SPA fallback rewrite (e.g. Vercel rewrite -> index.html) returns 200 text/html for /api/*
  if (res.ok && contentType.includes('text/html')) {
    return true;
  }
  // Static deployment without Express /api backend returns 404 or 405
  if (res.status === 404 || res.status === 405) {
    if (CORE_NON_404_API_PATHS.has(pathname)) {
      return true;
    }
    const hasAppJsonError =
      contentType.includes('application/json') &&
      typeof parsedBody?.error === 'string' &&
      parsedBody.error.trim().length > 0 &&
      !/^(not found|404)$/i.test(parsedBody.error.trim());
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

  if (isStaticHostResponse(url, res, data)) {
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

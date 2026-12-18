import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  startAfter,
  updateDoc,
  writeBatch,
  type DocumentData,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { classifyFirestoreError, db, type FirestoreErrorDetails } from '../firebase';

export const FIRESTORE_COLLECTIONS = {
  users: 'users',
  categories: 'categories',
  categoryRequests: 'categoryRequests',
  products: 'products',
  orders: 'orders',
  bookings: 'bookings',
  tokens: 'tokens',
  ledger: 'ledger',
  complaints: 'complaints',
  masterAdminReceipts: 'masterAdminReceipts',
  auditLogs: 'auditLogs',
  settings: 'settings',
  counters: 'counters',
  fcmTokens: 'fcmTokens',
} as const;

export type FirestoreCollectionName =
  (typeof FIRESTORE_COLLECTIONS)[keyof typeof FIRESTORE_COLLECTIONS];

// Phase 2 & 3 Firestore Query & Concurrency Optimization constants (asia-south1)
export const FIRESTORE_HYDRATE_TTL_MS = 8000;
export const DEFAULT_FIRESTORE_LIST_LIMIT = 100;
export const DEFAULT_FIRESTORE_PAGE_SIZE = 200;
export const MAX_FIRESTORE_PAGE_SIZE = 500;
export const ORDER_COUNTER_SHARD_COUNT = 10;

export interface CollectionPaginationConfig {
  pageSize: number;
  maxDocs: number;
}

export const COLLECTION_HYDRATION_LIMITS: Record<
  Exclude<FirestoreCollectionName, 'settings' | 'counters' | 'fcmTokens'>,
  CollectionPaginationConfig
> = {
  users: { pageSize: 200, maxDocs: 1500 },
  categories: { pageSize: 150, maxDocs: 300 },
  categoryRequests: { pageSize: 100, maxDocs: 300 },
  products: { pageSize: 200, maxDocs: 2000 },
  orders: { pageSize: 200, maxDocs: 1500 },
  bookings: { pageSize: 200, maxDocs: 1500 },
  tokens: { pageSize: 150, maxDocs: 500 },
  ledger: { pageSize: 200, maxDocs: 1000 },
  complaints: { pageSize: 150, maxDocs: 500 },
  masterAdminReceipts: { pageSize: 150, maxDocs: 500 },
  auditLogs: { pageSize: 150, maxDocs: 300 },
};

export interface ListDocumentsPageOptions {
  constraints?: QueryConstraint[];
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}

export interface PaginatedDocumentsResult<T> {
  items: Array<T & { id: string }>;
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  pageSize: number;
}

export interface ListDocumentsOptions {
  limitCount?: number;
  pageSize?: number;
  maxDocs?: number;
  paginate?: boolean;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  forceRefresh?: boolean;
  ttlMs?: number;
}

export interface HydrateDatabaseOptions {
  force?: boolean;
  ttlMs?: number;
}

export interface HydrateDatabaseResult {
  snapshot: Partial<CloudDatabaseShape>;
  hasCloudData: boolean;
}

export class FirestoreServiceError extends Error {
  readonly details: FirestoreErrorDetails;

  constructor(details: FirestoreErrorDetails) {
    super(details.messageEn);
    this.name = 'FirestoreServiceError';
    this.details = details;
  }
}

// Pub/sub channel so the UI can surface clear production security-rule errors cleanly
type FirestoreErrorListener = (details: FirestoreErrorDetails | null) => void;
const errorListeners = new Set<FirestoreErrorListener>();
let lastFirestoreError: FirestoreErrorDetails | null = null;

export function subscribeToFirestoreErrors(listener: FirestoreErrorListener): () => void {
  errorListeners.add(listener);
  if (lastFirestoreError) {
    listener(lastFirestoreError);
  }
  return () => {
    errorListeners.delete(listener);
  };
}

export function clearLastFirestoreError() {
  lastFirestoreError = null;
  errorListeners.forEach((fn) => fn(null));
}

export function getLastFirestoreError(): FirestoreErrorDetails | null {
  return lastFirestoreError;
}

function notifyFirestoreError(details: FirestoreErrorDetails) {
  lastFirestoreError = details;
  errorListeners.forEach((fn) => fn(details));
}

// ---------------------------------------------------------------------------
// Short-Lived TTL Read & Hydration Cache (FIRESTORE_HYDRATE_TTL_MS = 8000ms)
// ---------------------------------------------------------------------------

interface ListCacheEntry {
  items: Array<Record<string, unknown> & { id: string }>;
  fetchedAt: number;
}

const listQueryCache = new Map<string, ListCacheEntry>();
const inFlightListQueries = new Map<string, Promise<Array<Record<string, unknown> & { id: string }>>>();

let cachedHydrationResult: HydrateDatabaseResult | null = null;
let lastHydratedAt = 0;
let inFlightHydrationPromise: Promise<HydrateDatabaseResult> | null = null;

function clampPositiveInt(value: number | undefined, fallback: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.min(Math.max(1, Math.floor(value)), max);
}

function hasConstraintType(constraints: QueryConstraint[], types: ReadonlyArray<string>): boolean {
  return constraints.some((c) => types.includes((c as { type?: string }).type || ''));
}

function buildListCacheKey(
  collectionName: string,
  paginate: boolean,
  pageSize: number,
  maxDocs: number,
  limitCount: number
): string {
  return `${collectionName}|p:${paginate ? 1 : 0}|ps:${pageSize}|max:${maxDocs}|lim:${limitCount}`;
}

/**
 * Invalidates cached collection reads and/or full database hydration state.
 * Called automatically after Firestore writes to keep cache freshness exact.
 */
export function invalidateFirestoreHydrationCache(collectionName?: string): void {
  cachedHydrationResult = null;
  lastHydratedAt = 0;
  if (!collectionName) {
    listQueryCache.clear();
    return;
  }
  const prefix = `${collectionName}|`;
  for (const key of listQueryCache.keys()) {
    if (key.startsWith(prefix)) {
      listQueryCache.delete(key);
    }
  }
}

/**
 * Recursively strips `undefined` values because Firestore rejects undefined fields.
 */
export function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function handleError(
  error: unknown,
  operation: string,
  collectionName: string
): never {
  const details = classifyFirestoreError(error, { operation, collectionName });
  if (details.isPermissionDenied || details.isOfflineOrUnavailable) {
    notifyFirestoreError(details);
  }
  throw new FirestoreServiceError(details);
}

// ---------------------------------------------------------------------------
// Generic Ready-to-Use Firestore CRUD Service Functions (Modular v9+ SDK)
// ---------------------------------------------------------------------------

/**
 * CREATE a document in a Firestore collection.
 * If `customId` is provided, writes to that exact document ID; otherwise lets Firestore generate one.
 */
export async function createDocument<T extends { id?: string }>(
  collectionName: string,
  data: T,
  customId?: string
): Promise<T & { id: string }> {
  try {
    const now = new Date().toISOString();
    const targetId = customId || data.id;
    if (targetId) {
      const ref = doc(db, collectionName, targetId);
      const payload = stripUndefinedDeep({
        ...data,
        id: targetId,
        updatedAt: (data as Record<string, unknown>).updatedAt || now,
        createdAt: (data as Record<string, unknown>).createdAt || now,
      });
      await setDoc(ref, payload as DocumentData);
      invalidateFirestoreHydrationCache(collectionName);
      clearLastFirestoreError();
      return payload as T & { id: string };
    }
    const colRef = collection(db, collectionName);
    const payload = stripUndefinedDeep({
      ...data,
      createdAt: (data as Record<string, unknown>).createdAt || now,
      updatedAt: now,
    });
    const createdRef = await addDoc(colRef, payload as DocumentData);
    await updateDoc(createdRef, { id: createdRef.id });
    invalidateFirestoreHydrationCache(collectionName);
    clearLastFirestoreError();
    return { ...(payload as T), id: createdRef.id };
  } catch (err) {
    handleError(err, 'create', collectionName);
  }
}

/**
 * READ a single document by ID from a Firestore collection.
 */
export async function getDocumentById<T>(
  collectionName: string,
  id: string
): Promise<(T & { id: string }) | null> {
  try {
    const snap = await getDoc(doc(db, collectionName, id));
    clearLastFirestoreError();
    if (!snap.exists()) return null;
    return { ...(snap.data() as T), id: snap.id };
  } catch (err) {
    handleError(err, 'read', collectionName);
  }
}

/**
 * READ a single bounded page of documents from a Firestore collection using cursor pagination.
 * Always enforces `limit(pageSize)` and deterministic `orderBy(documentId())` when paginating
 * without an explicit `orderBy` constraint (no extra composite indexes needed).
 */
export async function listDocumentsPage<T>(
  collectionName: string,
  options: ListDocumentsPageOptions = {}
): Promise<PaginatedDocumentsResult<T>> {
  try {
    const baseConstraints = options.constraints ?? [];
    const effectivePageSize = clampPositiveInt(
      options.pageSize,
      DEFAULT_FIRESTORE_PAGE_SIZE,
      MAX_FIRESTORE_PAGE_SIZE
    );
    const hasLimit = hasConstraintType(baseConstraints, ['limit', 'limitToLast']);
    const hasOrderBy = hasConstraintType(baseConstraints, ['orderBy']);
    const hasWhere = hasConstraintType(baseConstraints, ['where']);

    const finalConstraints: QueryConstraint[] = [...baseConstraints];
    if (!hasOrderBy && (Boolean(options.cursor) || !hasWhere)) {
      finalConstraints.push(orderBy(documentId()));
    }
    if (options.cursor) {
      finalConstraints.push(startAfter(options.cursor));
    }
    if (!hasLimit) {
      finalConstraints.push(limit(effectivePageSize));
    }

    const colRef = collection(db, collectionName);
    const q = query(colRef, ...finalConstraints);
    const snap = await getDocs(q);
    clearLastFirestoreError();

    const items = snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
    const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    const hasMore = !hasLimit && snap.docs.length === effectivePageSize;

    return {
      items,
      lastDoc,
      hasMore,
      pageSize: effectivePageSize,
    };
  } catch (err) {
    handleError(err, 'list', collectionName);
  }
}

/**
 * READ (list) documents from a Firestore collection with bounded `limit()`, optional cursor pagination,
 * in-flight deduplication, and `FIRESTORE_HYDRATE_TTL_MS` (8000ms) TTL caching for default list reads.
 */
export async function listDocuments<T>(
  collectionName: string,
  constraints: QueryConstraint[] = [],
  options: ListDocumentsOptions = {}
): Promise<Array<T & { id: string }>> {
  const paginate = Boolean(options.paginate);
  const effectiveLimit = clampPositiveInt(
    options.limitCount,
    DEFAULT_FIRESTORE_LIST_LIMIT,
    MAX_FIRESTORE_PAGE_SIZE
  );
  const effectivePageSize = clampPositiveInt(
    options.pageSize,
    DEFAULT_FIRESTORE_PAGE_SIZE,
    MAX_FIRESTORE_PAGE_SIZE
  );
  const effectiveMaxDocs = clampPositiveInt(
    options.maxDocs,
    paginate ? Math.max(effectivePageSize, 1000) : effectiveLimit,
    5000
  );
  const ttlMs =
    typeof options.ttlMs === 'number' && options.ttlMs >= 0
      ? options.ttlMs
      : FIRESTORE_HYDRATE_TTL_MS;

  const isCacheable = constraints.length === 0 && !options.cursor && ttlMs > 0;
  const cacheKey = isCacheable
    ? buildListCacheKey(collectionName, paginate, effectivePageSize, effectiveMaxDocs, effectiveLimit)
    : '';

  if (isCacheable && !options.forceRefresh) {
    const cached = listQueryCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < ttlMs) {
      return cached.items as unknown as Array<T & { id: string }>;
    }
    const inFlight = inFlightListQueries.get(cacheKey);
    if (inFlight) {
      return inFlight as unknown as Promise<Array<T & { id: string }>>;
    }
  }

  const executeFetch = async (): Promise<Array<T & { id: string }>> => {
    try {
      if (!paginate) {
        const page = await listDocumentsPage<T>(collectionName, {
          constraints,
          pageSize: effectiveLimit,
          cursor: options.cursor ?? null,
        });
        if (isCacheable) {
          listQueryCache.set(cacheKey, {
            items: page.items as unknown as Array<Record<string, unknown> & { id: string }>,
            fetchedAt: Date.now(),
          });
        }
        return page.items;
      }

      const collected: Array<T & { id: string }> = [];
      let cursor: QueryDocumentSnapshot<DocumentData> | null = options.cursor ?? null;

      while (collected.length < effectiveMaxDocs) {
        const remaining = effectiveMaxDocs - collected.length;
        const pageSize = Math.min(effectivePageSize, remaining);
        const page = await listDocumentsPage<T>(collectionName, {
          constraints,
          pageSize,
          cursor,
        });
        if (page.items.length === 0) break;
        collected.push(...page.items);
        if (!page.hasMore || !page.lastDoc) break;
        cursor = page.lastDoc;
      }

      if (isCacheable) {
        listQueryCache.set(cacheKey, {
          items: collected as unknown as Array<Record<string, unknown> & { id: string }>,
          fetchedAt: Date.now(),
        });
      }
      return collected;
    } catch (err) {
      if (err instanceof FirestoreServiceError) throw err;
      handleError(err, 'list', collectionName);
    }
  };

  if (!isCacheable) {
    return executeFetch();
  }

  const promise = executeFetch().finally(() => {
    inFlightListQueries.delete(cacheKey);
  });
  inFlightListQueries.set(
    cacheKey,
    promise as unknown as Promise<Array<Record<string, unknown> & { id: string }>>
  );
  return promise;
}

/**
 * UPDATE an existing document (merges fields; creates if missing when `mergeIfMissing` is true).
 */
export async function updateDocument<T extends Record<string, unknown>>(
  collectionName: string,
  id: string,
  updates: Partial<T>,
  mergeIfMissing = true
): Promise<void> {
  try {
    const ref = doc(db, collectionName, id);
    const payload = stripUndefinedDeep({
      ...updates,
      updatedAt: new Date().toISOString(),
    });
    if (mergeIfMissing) {
      await setDoc(ref, payload as DocumentData, { merge: true });
    } else {
      await updateDoc(ref, payload as DocumentData);
    }
    invalidateFirestoreHydrationCache(collectionName);
    clearLastFirestoreError();
  } catch (err) {
    handleError(err, 'update', collectionName);
  }
}

/**
 * DELETE a document by ID from a Firestore collection.
 */
export async function deleteDocument(collectionName: string, id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, collectionName, id));
    invalidateFirestoreHydrationCache(collectionName);
    clearLastFirestoreError();
  } catch (err) {
    handleError(err, 'delete', collectionName);
  }
}

/**
 * REALTIME SUBSCRIBE to a Firestore collection with bounded `limit()` safeguard
 * and clean security-rule error handling.
 */
export function subscribeToCollection<T>(
  collectionName: string,
  onData: (items: Array<T & { id: string }>) => void,
  onError?: (details: FirestoreErrorDetails) => void,
  constraints: QueryConstraint[] = [],
  maxDocs = DEFAULT_FIRESTORE_LIST_LIMIT
): Unsubscribe {
  const colRef = collection(db, collectionName);
  const hasLimit = hasConstraintType(constraints, ['limit', 'limitToLast']);
  const boundedLimit = clampPositiveInt(maxDocs, DEFAULT_FIRESTORE_LIST_LIMIT, MAX_FIRESTORE_PAGE_SIZE);
  const finalConstraints = hasLimit ? constraints : [...constraints, limit(boundedLimit)];
  const q = query(colRef, ...finalConstraints);
  return onSnapshot(
    q,
    (snap) => {
      clearLastFirestoreError();
      onData(snap.docs.map((d) => ({ ...(d.data() as T), id: d.id })));
    },
    (err) => {
      const details = classifyFirestoreError(err, { operation: 'subscribe', collectionName });
      if (details.isPermissionDenied || details.isOfflineOrUnavailable) {
        notifyFirestoreError(details);
      }
      onError?.(details);
    }
  );
}

// ---------------------------------------------------------------------------
// Domain-Specific Collection CRUD Services for DafaiBazaar
// ---------------------------------------------------------------------------

function createCollectionCrud<T extends { id?: string }>(collectionName: FirestoreCollectionName) {
  return {
    create: (data: T, customId?: string) => createDocument<T>(collectionName, data, customId),
    getById: (id: string) => getDocumentById<T>(collectionName, id),
    list: (constraints?: QueryConstraint[], options?: ListDocumentsOptions) =>
      listDocuments<T>(collectionName, constraints, options),
    listPage: (options?: ListDocumentsPageOptions) =>
      listDocumentsPage<T>(collectionName, options),
    update: (id: string, updates: Partial<T>) =>
      updateDocument(collectionName, id, updates as Record<string, unknown>),
    remove: (id: string) => deleteDocument(collectionName, id),
    subscribe: (
      onData: (items: Array<T & { id: string }>) => void,
      onError?: (details: FirestoreErrorDetails) => void,
      constraints?: QueryConstraint[],
      maxDocs?: number
    ) => subscribeToCollection<T>(collectionName, onData, onError, constraints, maxDocs),
  };
}

export const firestoreCollections = {
  users: createCollectionCrud<Record<string, unknown>>(FIRESTORE_COLLECTIONS.users),
  categories: createCollectionCrud<Record<string, unknown>>(FIRESTORE_COLLECTIONS.categories),
  categoryRequests: createCollectionCrud<Record<string, unknown>>(
    FIRESTORE_COLLECTIONS.categoryRequests
  ),
  products: createCollectionCrud<Record<string, unknown>>(FIRESTORE_COLLECTIONS.products),
  orders: createCollectionCrud<Record<string, unknown>>(FIRESTORE_COLLECTIONS.orders),
  bookings: createCollectionCrud<Record<string, unknown>>(FIRESTORE_COLLECTIONS.bookings),
  tokens: createCollectionCrud<Record<string, unknown>>(FIRESTORE_COLLECTIONS.tokens),
  ledger: createCollectionCrud<Record<string, unknown>>(FIRESTORE_COLLECTIONS.ledger),
  complaints: createCollectionCrud<Record<string, unknown>>(FIRESTORE_COLLECTIONS.complaints),
  masterAdminReceipts: createCollectionCrud<Record<string, unknown>>(
    FIRESTORE_COLLECTIONS.masterAdminReceipts
  ),
  auditLogs: createCollectionCrud<Record<string, unknown>>(FIRESTORE_COLLECTIONS.auditLogs),
  settings: createCollectionCrud<Record<string, unknown>>(FIRESTORE_COLLECTIONS.settings),
};

// ---------------------------------------------------------------------------
// Full Database Hydration & Incremental Diff-Based Batch Sync for Vercel SPA
// ---------------------------------------------------------------------------

export interface CloudDatabaseShape {
  users: Array<{ id: string } & Record<string, unknown>>;
  categories: Array<{ id: string } & Record<string, unknown>>;
  categoryRequests: Array<{ id: string } & Record<string, unknown>>;
  products: Array<{ id: string } & Record<string, unknown>>;
  orders: Array<{ id: string } & Record<string, unknown>>;
  bookings: Array<{ id: string } & Record<string, unknown>>;
  tokens: Array<{ id: string } & Record<string, unknown>>;
  ledger: Array<{ id: string } & Record<string, unknown>>;
  complaints: Array<{ id: string } & Record<string, unknown>>;
  masterAdminBank?: Record<string, unknown>;
  masterAdminReceipts: Array<{ id: string } & Record<string, unknown>>;
  subscriptionConfig: Record<string, unknown>;
  auditLogs: Array<{ id: string } & Record<string, unknown>>;
}

const ARRAY_COLLECTIONS = [
  'users',
  'categories',
  'categoryRequests',
  'products',
  'orders',
  'bookings',
  'tokens',
  'ledger',
  'complaints',
  'masterAdminReceipts',
  'auditLogs',
] as const;

type ArrayCollectionKey = (typeof ARRAY_COLLECTIONS)[number];

/**
 * Fetches DafaiBazaar collections from Firebase Firestore (asia-south1) using bounded `limit()`
 * and cursor pagination, protected by `FIRESTORE_HYDRATE_TTL_MS = 8000` TTL caching and
 * in-flight request deduplication so repeated calls do not trigger redundant Firestore reads.
 */
export async function hydrateDatabaseFromFirestore(
  options: HydrateDatabaseOptions = {}
): Promise<HydrateDatabaseResult> {
  const force = Boolean(options.force);
  const ttlMs =
    typeof options.ttlMs === 'number' && options.ttlMs >= 0
      ? options.ttlMs
      : FIRESTORE_HYDRATE_TTL_MS;

  if (
    !force &&
    cachedHydrationResult &&
    lastHydratedAt > 0 &&
    Date.now() - lastHydratedAt < ttlMs
  ) {
    return cachedHydrationResult;
  }

  if (inFlightHydrationPromise) {
    return inFlightHydrationPromise;
  }

  const loadCollectionPaginated = (key: ArrayCollectionKey) => {
    const colName = FIRESTORE_COLLECTIONS[key];
    const cfg = COLLECTION_HYDRATION_LIMITS[key];
    return listDocuments<Record<string, unknown>>(colName, [], {
      paginate: true,
      pageSize: cfg.pageSize,
      maxDocs: cfg.maxDocs,
      forceRefresh: force,
      ttlMs,
    });
  };

  inFlightHydrationPromise = (async (): Promise<HydrateDatabaseResult> => {
    try {
      const [
        users,
        categories,
        categoryRequests,
        products,
        orders,
        bookings,
        tokens,
        ledger,
        complaints,
        masterAdminReceipts,
        auditLogs,
        appSettingsDoc,
      ] = await Promise.all([
        loadCollectionPaginated('users'),
        loadCollectionPaginated('categories'),
        loadCollectionPaginated('categoryRequests'),
        loadCollectionPaginated('products'),
        loadCollectionPaginated('orders'),
        loadCollectionPaginated('bookings'),
        loadCollectionPaginated('tokens'),
        loadCollectionPaginated('ledger'),
        loadCollectionPaginated('complaints'),
        loadCollectionPaginated('masterAdminReceipts'),
        loadCollectionPaginated('auditLogs'),
        getDocumentById<{
          subscriptionConfig?: Record<string, unknown>;
          masterAdminBank?: Record<string, unknown>;
        }>(FIRESTORE_COLLECTIONS.settings, 'app_config'),
      ]);

      const hasCloudData =
        users.length > 0 ||
        categories.length > 0 ||
        products.length > 0 ||
        orders.length > 0 ||
        bookings.length > 0 ||
        tokens.length > 0 ||
        ledger.length > 0 ||
        complaints.length > 0 ||
        masterAdminReceipts.length > 0 ||
        Boolean(appSettingsDoc);

      clearLastFirestoreError();

      const result: HydrateDatabaseResult = {
        hasCloudData,
        snapshot: {
          users,
          categories,
          categoryRequests,
          products,
          orders,
          bookings,
          tokens,
          ledger,
          complaints,
          masterAdminReceipts,
          auditLogs,
          subscriptionConfig: appSettingsDoc?.subscriptionConfig,
          masterAdminBank: appSettingsDoc?.masterAdminBank,
        },
      };

      cachedHydrationResult = result;
      lastHydratedAt = Date.now();
      return result;
    } catch (err) {
      if (err instanceof FirestoreServiceError) throw err;
      handleError(err, 'hydrate', 'dafaibazaar');
    } finally {
      inFlightHydrationPromise = null;
    }
  })();

  return inFlightHydrationPromise;
}

interface BatchOp {
  type: 'set' | 'delete';
  collectionName: string;
  id: string;
  data?: Record<string, unknown>;
}

/**
 * Computes exact document-level diffs between `prevDb` and `nextDb` and persists
 * ONLY created, updated, or deleted documents to Firestore in safe chunks (<= 450 ops/batch).
 */
export async function syncDatabaseDiffToFirestore(
  prevDb: CloudDatabaseShape | null,
  nextDb: CloudDatabaseShape
): Promise<number> {
  const ops: BatchOp[] = [];

  for (const key of ARRAY_COLLECTIONS) {
    const collectionName = FIRESTORE_COLLECTIONS[key as ArrayCollectionKey];
    const prevItems = prevDb ? prevDb[key] || [] : [];
    const nextItems = nextDb[key] || [];

    const prevMap = new Map<string, string>();
    for (const item of prevItems) {
      if (item && typeof item.id === 'string') {
        prevMap.set(item.id, JSON.stringify(item));
      }
    }

    const nextIds = new Set<string>();
    for (const item of nextItems) {
      if (!item || typeof item.id !== 'string') continue;
      nextIds.add(item.id);
      const serialized = JSON.stringify(item);
      if (prevMap.get(item.id) !== serialized) {
        ops.push({
          type: 'set',
          collectionName,
          id: item.id,
          data: stripUndefinedDeep(item),
        });
      }
    }

    if (prevDb) {
      for (const prevId of prevMap.keys()) {
        if (!nextIds.has(prevId)) {
          ops.push({
            type: 'delete',
            collectionName,
            id: prevId,
          });
        }
      }
    }
  }

  const prevSettingsStr = prevDb
    ? JSON.stringify({
        subscriptionConfig: prevDb.subscriptionConfig,
        masterAdminBank: prevDb.masterAdminBank || null,
      })
    : '';
  const nextSettingsObj = stripUndefinedDeep({
    id: 'app_config',
    subscriptionConfig: nextDb.subscriptionConfig,
    masterAdminBank: nextDb.masterAdminBank || null,
    updatedAt: new Date().toISOString(),
  });
  const nextSettingsStr = JSON.stringify({
    subscriptionConfig: nextDb.subscriptionConfig,
    masterAdminBank: nextDb.masterAdminBank || null,
  });

  if (prevSettingsStr !== nextSettingsStr) {
    ops.push({
      type: 'set',
      collectionName: FIRESTORE_COLLECTIONS.settings,
      id: 'app_config',
      data: nextSettingsObj,
    });
  }

  if (ops.length === 0) return 0;

  try {
    const CHUNK_SIZE = 450;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, op.collectionName, op.id);
        if (op.type === 'set' && op.data) {
          batch.set(ref, op.data as DocumentData);
        } else if (op.type === 'delete') {
          batch.delete(ref);
        }
      }
      await batch.commit();
    }

    // Keep TTL cache fresh with the newly committed snapshot and clear stale per-collection lists
    const touchedCollections = new Set(ops.map((op) => op.collectionName));
    touchedCollections.forEach((colName) => {
      const prefix = `${colName}|`;
      for (const key of listQueryCache.keys()) {
        if (key.startsWith(prefix)) {
          listQueryCache.delete(key);
        }
      }
    });
    cachedHydrationResult = {
      hasCloudData: true,
      snapshot: nextDb,
    };
    lastHydratedAt = Date.now();

    clearLastFirestoreError();
    return ops.length;
  } catch (err) {
    handleError(err, 'batch-write', ops[0]?.collectionName || 'dafaibazaar');
  }
}

// ---------------------------------------------------------------------------
// Phase 3: Atomic Transactions & Sharded Hotspot-Safe Counters (asia-south1)
// ---------------------------------------------------------------------------

export class StockConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StockConflictError';
  }
}

function sanitizeCounterKey(raw: string): string {
  return String(raw || 'default')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
}

function getIstDateKey(): string {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

export interface OrderStockItemInput {
  productId: string;
  name: string;
  qty: number;
}

export interface CommitOrderTransactionResult<TOrder> {
  committedInCloud: boolean;
  order: TOrder;
  updatedStocks: Record<string, number>;
}

/**
 * Atomically creates an order, deducts live product stock (preventing concurrent overselling),
 * and increments a per-shop, per-day distributed shard counter (10 shards/shop/day) to eliminate
 * single-document write hotspots and receipt-number collisions under heavy concurrent orders.
 * Falls back cleanly if Firestore is temporarily offline so the existing app keeps running.
 */
export async function commitOrderWithStockTransaction<
  TOrder extends { id: string; shopkeeperId: string; receiptNo: string; updatedAt: string }
>(params: {
  order: TOrder;
  items: OrderStockItemInput[];
}): Promise<CommitOrderTransactionResult<TOrder>> {
  const { order, items } = params;
  const qtyByProduct = new Map<string, { name: string; qty: number }>();
  for (const item of items) {
    if (!item?.productId || item.qty <= 0) continue;
    const prev = qtyByProduct.get(item.productId);
    qtyByProduct.set(item.productId, {
      name: item.name || prev?.name || 'सामान',
      qty: (prev?.qty || 0) + Math.floor(item.qty),
    });
  }

  const productEntries = Array.from(qtyByProduct.entries());
  const shard = Math.floor(Math.random() * ORDER_COUNTER_SHARD_COUNT);
  const dateKey = getIstDateKey();
  const compactDate = dateKey.slice(5).replace('-', '');
  const year = dateKey.slice(0, 4);
  const counterId = `ord_${sanitizeCounterKey(order.shopkeeperId)}_${dateKey}_s${shard}`;

  const orderRef = doc(db, FIRESTORE_COLLECTIONS.orders, order.id);
  const counterRef = doc(db, FIRESTORE_COLLECTIONS.counters, counterId);

  try {
    const txResult = await runTransaction(db, async (tx) => {
      // Phase 1: All Firestore reads before any writes
      const [existingOrderSnap, counterSnap, ...productSnaps] = await Promise.all([
        tx.get(orderRef),
        tx.get(counterRef),
        ...productEntries.map(([prodId]) => tx.get(doc(db, FIRESTORE_COLLECTIONS.products, prodId))),
      ]);

      // Idempotency guard: avoid duplicate deduction if the same order ID already committed
      if (existingOrderSnap.exists()) {
        return {
          order: existingOrderSnap.data() as TOrder,
          updatedStocks: {} as Record<string, number>,
        };
      }

      const now = new Date().toISOString();
      const updatedStocks: Record<string, number> = {};
      const productWrites: Array<{ ref: ReturnType<typeof doc>; nextStock: number }> = [];

      // Phase 2: Verify live stock & compute deductions
      for (let i = 0; i < productEntries.length; i += 1) {
        const [prodId, req] = productEntries[i];
        const snap = productSnaps[i];
        if (!snap.exists()) continue;
        const data = snap.data() as { stock?: unknown; available?: unknown; name?: unknown };
        if (data.available === false) {
          throw new StockConflictError(
            `"${req.name}" अभी उपलब्ध नहीं है / "${req.name}" is currently unavailable`
          );
        }
        if (typeof data.stock === 'number' && Number.isFinite(data.stock)) {
          if (data.stock < req.qty) {
            throw new StockConflictError(
              `"${req.name}" का केवल ${Math.max(0, data.stock)} स्टॉक बचा है (माँगी गई मात्रा: ${req.qty}) / Only ${Math.max(0, data.stock)} left in stock for "${req.name}"`
            );
          }
          const nextStock = Math.max(0, Math.floor(data.stock) - req.qty);
          updatedStocks[prodId] = nextStock;
          productWrites.push({
            ref: doc(db, FIRESTORE_COLLECTIONS.products, prodId),
            nextStock,
          });
        }
      }

      const prevCounterVal =
        counterSnap.exists() && typeof counterSnap.data()?.value === 'number'
          ? Math.floor(counterSnap.data().value as number)
          : 0;
      const nextSeq = prevCounterVal + 1;
      const receiptNo = `DB-${year}-${compactDate}-${shard}${String(nextSeq).padStart(3, '0')}`;
      const finalOrder: TOrder = {
        ...order,
        receiptNo,
        updatedAt: now,
      };

      // Phase 3: Atomic writes (sharded counter + stock updates + order document)
      tx.set(counterRef, {
        id: counterId,
        kind: 'order_shard',
        scopeId: order.shopkeeperId,
        dateKey,
        shard,
        value: nextSeq,
        updatedAt: now,
      });

      for (const pw of productWrites) {
        tx.update(pw.ref, {
          stock: pw.nextStock,
          updatedAt: now,
        });
      }

      tx.set(orderRef, stripUndefinedDeep(finalOrder) as DocumentData);

      return {
        order: finalOrder,
        updatedStocks,
      };
    });

    invalidateFirestoreHydrationCache(FIRESTORE_COLLECTIONS.orders);
    invalidateFirestoreHydrationCache(FIRESTORE_COLLECTIONS.products);
    clearLastFirestoreError();

    return {
      committedInCloud: true,
      order: txResult.order,
      updatedStocks: txResult.updatedStocks,
    };
  } catch (err) {
    if (err instanceof StockConflictError) {
      throw err;
    }
    // Graceful fallback when offline or if updated rules are not yet published in Firebase Console
    return {
      committedInCloud: false,
      order,
      updatedStocks: {},
    };
  }
}

export interface AllocateTokenTransactionResult<TToken> {
  committedInCloud: boolean;
  token: TToken;
}

/**
 * Atomically allocates the next daily queue token number for a Salon/CSC center
 * using a per-target, per-day counter (`counters/tkn_{targetId}_{tokenDate}`) so
 * concurrent token requests never receive duplicate token numbers or hit global hotspots.
 */
export async function allocateQueueTokenWithTransaction<
  TToken extends { id: string; targetId: string; tokenDate: string; tokenNumber: number; updatedAt: string }
>(params: {
  token: TToken;
  localMaxTokenNumber: number;
}): Promise<AllocateTokenTransactionResult<TToken>> {
  const { token, localMaxTokenNumber } = params;
  const counterId = `tkn_${sanitizeCounterKey(token.targetId)}_${sanitizeCounterKey(token.tokenDate)}`;
  const counterRef = doc(db, FIRESTORE_COLLECTIONS.counters, counterId);
  const tokenRef = doc(db, FIRESTORE_COLLECTIONS.tokens, token.id);

  try {
    const committedToken = await runTransaction(db, async (tx) => {
      const [existingTokenSnap, counterSnap] = await Promise.all([
        tx.get(tokenRef),
        tx.get(counterRef),
      ]);

      if (existingTokenSnap.exists()) {
        return existingTokenSnap.data() as TToken;
      }

      const prevCounterVal =
        counterSnap.exists() && typeof counterSnap.data()?.value === 'number'
          ? Math.floor(counterSnap.data().value as number)
          : 0;
      const baseMax = Math.max(prevCounterVal, Math.max(0, Math.floor(localMaxTokenNumber)));
      const nextTokenNumber = baseMax + 1;
      const now = new Date().toISOString();

      const finalToken: TToken = {
        ...token,
        tokenNumber: nextTokenNumber,
        updatedAt: now,
      };

      tx.set(counterRef, {
        id: counterId,
        kind: 'token_daily',
        scopeId: token.targetId,
        dateKey: token.tokenDate,
        value: nextTokenNumber,
        updatedAt: now,
      });
      tx.set(tokenRef, stripUndefinedDeep(finalToken) as DocumentData);

      return finalToken;
    });

    invalidateFirestoreHydrationCache(FIRESTORE_COLLECTIONS.tokens);
    clearLastFirestoreError();

    return {
      committedInCloud: true,
      token: committedToken,
    };
  } catch {
    return {
      committedInCloud: false,
      token,
    };
  }
}

/**
 * Atomically adjusts a product's stock in Firestore using `runTransaction`,
 * preventing negative inventory or lost updates under concurrent writes.
 */
export async function adjustProductStockWithTransaction(
  productId: string,
  delta: number
): Promise<{ committedInCloud: boolean; stock?: number }> {
  if (!productId || !Number.isFinite(delta) || delta === 0) {
    return { committedInCloud: false };
  }
  const prodRef = doc(db, FIRESTORE_COLLECTIONS.products, productId);
  try {
    const nextStock = await runTransaction(db, async (tx) => {
      const snap = await tx.get(prodRef);
      if (!snap.exists()) return undefined;
      const current = typeof snap.data()?.stock === 'number' ? Math.floor(snap.data().stock as number) : 0;
      const updated = Math.max(0, current + Math.trunc(delta));
      tx.update(prodRef, {
        stock: updated,
        updatedAt: new Date().toISOString(),
      });
      return updated;
    });
    invalidateFirestoreHydrationCache(FIRESTORE_COLLECTIONS.products);
    clearLastFirestoreError();
    return { committedInCloud: nextStock !== undefined, stock: nextStock };
  } catch {
    return { committedInCloud: false };
  }
}


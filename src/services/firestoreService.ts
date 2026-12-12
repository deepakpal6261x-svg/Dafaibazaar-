import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentData,
  type QueryConstraint,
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
} as const;

export type FirestoreCollectionName =
  (typeof FIRESTORE_COLLECTIONS)[keyof typeof FIRESTORE_COLLECTIONS];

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
 * READ (list) documents from a Firestore collection with optional QueryConstraints.
 */
export async function listDocuments<T>(
  collectionName: string,
  constraints: QueryConstraint[] = []
): Promise<Array<T & { id: string }>> {
  try {
    const colRef = collection(db, collectionName);
    const q = constraints.length > 0 ? query(colRef, ...constraints) : colRef;
    const snap = await getDocs(q);
    clearLastFirestoreError();
    return snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
  } catch (err) {
    handleError(err, 'list', collectionName);
  }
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
    clearLastFirestoreError();
  } catch (err) {
    handleError(err, 'delete', collectionName);
  }
}

/**
 * REALTIME SUBSCRIBE to a Firestore collection with clean security-rule error handling.
 */
export function subscribeToCollection<T>(
  collectionName: string,
  onData: (items: Array<T & { id: string }>) => void,
  onError?: (details: FirestoreErrorDetails) => void,
  constraints: QueryConstraint[] = []
): Unsubscribe {
  const colRef = collection(db, collectionName);
  const q = constraints.length > 0 ? query(colRef, ...constraints) : colRef;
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
    list: (constraints?: QueryConstraint[]) => listDocuments<T>(collectionName, constraints),
    update: (id: string, updates: Partial<T>) =>
      updateDocument(collectionName, id, updates as Record<string, unknown>),
    remove: (id: string) => deleteDocument(collectionName, id),
    subscribe: (
      onData: (items: Array<T & { id: string }>) => void,
      onError?: (details: FirestoreErrorDetails) => void,
      constraints?: QueryConstraint[]
    ) => subscribeToCollection<T>(collectionName, onData, onError, constraints),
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
 * Fetches all DafaiBazaar collections from Firebase Firestore in parallel.
 * Returns `{ snapshot, hasCloudData }` or throws a classified FirestoreServiceError.
 */
export async function hydrateDatabaseFromFirestore(): Promise<{
  snapshot: Partial<CloudDatabaseShape>;
  hasCloudData: boolean;
}> {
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
      listDocuments<Record<string, unknown>>(FIRESTORE_COLLECTIONS.users),
      listDocuments<Record<string, unknown>>(FIRESTORE_COLLECTIONS.categories),
      listDocuments<Record<string, unknown>>(FIRESTORE_COLLECTIONS.categoryRequests),
      listDocuments<Record<string, unknown>>(FIRESTORE_COLLECTIONS.products),
      listDocuments<Record<string, unknown>>(FIRESTORE_COLLECTIONS.orders),
      listDocuments<Record<string, unknown>>(FIRESTORE_COLLECTIONS.bookings),
      listDocuments<Record<string, unknown>>(FIRESTORE_COLLECTIONS.tokens),
      listDocuments<Record<string, unknown>>(FIRESTORE_COLLECTIONS.ledger),
      listDocuments<Record<string, unknown>>(FIRESTORE_COLLECTIONS.complaints),
      listDocuments<Record<string, unknown>>(FIRESTORE_COLLECTIONS.masterAdminReceipts),
      listDocuments<Record<string, unknown>>(FIRESTORE_COLLECTIONS.auditLogs),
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

    return {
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
  } catch (err) {
    if (err instanceof FirestoreServiceError) throw err;
    handleError(err, 'hydrate', 'dafaibazaar');
  }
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
    clearLastFirestoreError();
    return ops.length;
  } catch (err) {
    handleError(err, 'batch-write', ops[0]?.collectionName || 'dafaibazaar');
  }
}

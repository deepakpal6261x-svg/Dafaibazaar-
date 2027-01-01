import { INITIAL_SHOP_CATEGORIES } from '../data/constants';
import { computeRegisteredCategoryCounts } from './categoryCounts';
import { sortLatestFirst } from './sortByLatest';
import {
  FIRESTORE_HYDRATE_TTL_MS,
  allocateQueueTokenWithTransaction,
  commitOrderWithStockTransaction,
  hydrateDatabaseFromFirestore,
  syncDatabaseDiffToFirestore,
  type CloudDatabaseShape,
} from '../services/firestoreService';
import { triggerServerPushNotification } from '../services/fcmService';
import type {
  AccountStatus,
  AuditLogEntry,
  BankUpiDetails,
  CategoryRequest,
  ChatMessage,
  Complaint,
  DeliveryMethod,
  EmployeeCategory,
  IndiaAddress,
  MasterAdminFinanceSummary,
  MasterAdminReceiptRecord,
  Order,
  OrderStatus,
  PaymentLedgerEntry,
  PaymentMethod,
  PrivateDocuments,
  Product,
  QueueToken,
  ServiceBooking,
  ShopCategory,
  SubscriptionConfig,
  SubscriptionPayeeInfo,
  TokenQueueSummary,
  TokenStatus,
  UserAccount,
} from '../types';

const LOCAL_ADMIN_DB_KEY = 'dafaibazaar_local_admin_db_v1';
const LOCAL_ACTIVE_USER_KEY = 'dafaibazaar_local_active_user_v1';
const MASTER_PASSCODE_DOMAIN = 'dafaibazaar:master-admin:v1:';
// Salted SHA-256 digest for client-side verification when deployed as a static Vite app without /api routes
const MASTER_PASSCODE_SHA256 =
  '1aa943bc52440380697250b09862cb4513d7daf14c0a993dd0cf67985f8e7aef';

const VALID_EMPLOYEE_CATEGORIES: EmployeeCategory[] = [
  'shopkeeper',
  'csc_operator',
  'labour',
  'vehicle_driver',
  'cycle_rider',
  'divyang_tricycle_delivery',
  'delivery_partner',
  'mechanic',
  'beauty_parlour',
  'boys_salon',
  'goat_herder',
  'cow_herder',
  'tuition_teacher',
  'lawyer',
  'thela_rental',
  'cycle_rickshaw',
  'wedding_tent_house',
  'wedding_cook',
  'catering_labour',
  'thela_delivery',
  'jcb_machine',
  'borewell_machine',
  'doctor',
  'other_provider',
];

// Strict Aadhaar Photo-Only Categories (Rider & Delivery Man ONLY; NEVER Aadhaar Number)
const AADHAAR_PHOTO_ONLY_CATEGORIES: EmployeeCategory[] = [
  'vehicle_driver',
  'cycle_rider',
  'cycle_rickshaw',
  'delivery_partner',
  'divyang_tricycle_delivery',
  'thela_delivery',
];

interface LocalStoredUser extends UserAccount {
  pinHash?: string;
  pinSalt?: string;
}

interface LocalAdminDatabase {
  users: LocalStoredUser[];
  categories: ShopCategory[];
  categoryRequests: CategoryRequest[];
  products: Product[];
  orders: Order[];
  bookings: ServiceBooking[];
  tokens: QueueToken[];
  ledger: PaymentLedgerEntry[];
  complaints: Complaint[];
  masterAdminBank?: BankUpiDetails;
  masterAdminReceipts: MasterAdminReceiptRecord[];
  subscriptionConfig: SubscriptionConfig;
  auditLogs: AuditLogEntry[];
}

interface LocalActiveUserRef {
  userId: string;
  role: UserAccount['role'];
  createdAt?: string;
}

// Active client-side account pointer (persists non-secret userId + role in localStorage; zero secrets/PINs/tokens)
let activeLocalSessionUser: LocalStoredUser | null = null;

function persistActiveLocalUserRef(user: LocalStoredUser | null) {
  if (typeof window === 'undefined') return;
  try {
    if (!user) {
      window.localStorage.removeItem(LOCAL_ACTIVE_USER_KEY);
      return;
    }
    const ref: LocalActiveUserRef = {
      userId: user.id,
      role: user.role,
      createdAt: user.createdAt,
    };
    window.localStorage.setItem(LOCAL_ACTIVE_USER_KEY, JSON.stringify(ref));
  } catch {
    // ignore storage restrictions
  }
}

function readActiveLocalUserRef(): LocalActiveUserRef | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_ACTIVE_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalActiveUserRef>;
    if (
      typeof parsed?.userId === 'string' &&
      parsed.userId.trim().length > 0 &&
      (parsed.role === 'customer' ||
        parsed.role === 'employee' ||
        parsed.role === 'sub_admin' ||
        parsed.role === 'master_admin')
    ) {
      return {
        userId: parsed.userId,
        role: parsed.role,
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function setActiveLocalUser(user: LocalStoredUser) {
  activeLocalSessionUser = user;
  persistActiveLocalUserRef(user);
}

function createMasterAdminAccount(createdAt: string): LocalStoredUser {
  return {
    id: 'master_admin_root',
    name: 'Master Admin (DafaiBazaar)',
    mobile: '',
    role: 'master_admin',
    address: { state: '', district: '', city: '', village: '' },
    status: 'active',
    createdAt,
  };
}

function createInitialSubscriptionConfig(now: string): SubscriptionConfig {
  return {
    mode: 'ON',
    defaultMonthlyFee: 100,
    categoryFees: {
      shopkeeper: 100,
      csc_operator: 100,
      labour: 100,
      vehicle_driver: 100,
      cycle_rider: 50,
      divyang_tricycle_delivery: 50,
      delivery_partner: 100,
      mechanic: 100,
      beauty_parlour: 100,
      boys_salon: 100,
      goat_herder: 100,
      cow_herder: 100,
      tuition_teacher: 100,
      lawyer: 100,
      thela_rental: 100,
      cycle_rickshaw: 50,
      wedding_tent_house: 100,
      wedding_cook: 100,
      catering_labour: 100,
      thela_delivery: 50,
      jcb_machine: 100,
      borewell_machine: 100,
      doctor: 100,
      other_provider: 100,
    },
    updatedAt: now,
  };
}

function createDefaultLocalDb(): LocalAdminDatabase {
  const now = new Date().toISOString();
  return {
    users: [],
    categories: [...INITIAL_SHOP_CATEGORIES],
    categoryRequests: [],
    products: [],
    orders: [],
    bookings: [],
    tokens: [],
    ledger: [],
    complaints: [],
    masterAdminBank: undefined,
    masterAdminReceipts: [],
    subscriptionConfig: createInitialSubscriptionConfig(now),
    auditLogs: [],
  };
}

function loadLocalDb(): LocalAdminDatabase {
  const fallback = createDefaultLocalDb();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(LOCAL_ADMIN_DB_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<LocalAdminDatabase>;
    const existingCats = Array.isArray(parsed.categories) ? parsed.categories : [];
    const existingIds = new Set(existingCats.map((c) => c.id));
    const mergedCategories = [
      ...existingCats,
      ...INITIAL_SHOP_CATEGORIES.filter((c) => !existingIds.has(c.id)),
    ];
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      categories: mergedCategories.length > 0 ? mergedCategories : [...INITIAL_SHOP_CATEGORIES],
      categoryRequests: Array.isArray(parsed.categoryRequests) ? parsed.categoryRequests : [],
      products: Array.isArray(parsed.products) ? parsed.products : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      bookings: Array.isArray(parsed.bookings) ? parsed.bookings : [],
      tokens: Array.isArray(parsed.tokens) ? parsed.tokens : [],
      ledger: Array.isArray(parsed.ledger) ? parsed.ledger : [],
      complaints: Array.isArray(parsed.complaints) ? parsed.complaints : [],
      masterAdminBank: parsed.masterAdminBank,
      masterAdminReceipts: Array.isArray(parsed.masterAdminReceipts)
        ? parsed.masterAdminReceipts
        : [],
      subscriptionConfig: parsed.subscriptionConfig
        ? {
            ...fallback.subscriptionConfig,
            ...parsed.subscriptionConfig,
            categoryFees: {
              ...fallback.subscriptionConfig.categoryFees,
              ...(parsed.subscriptionConfig.categoryFees || {}),
            },
          }
        : fallback.subscriptionConfig,
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
    };
  } catch {
    return fallback;
  }
}

let lastSyncedCloudSnapshot: LocalAdminDatabase | null = null;
let lastFirestoreHydrateAt = 0;
let firestoreHydrateInFlight: Promise<void> | null = null;
let pendingCloudSync: Promise<void> = Promise.resolve();
let cloudSyncDirty = false;

function cloneLocalDb(db: LocalAdminDatabase): LocalAdminDatabase {
  return JSON.parse(JSON.stringify(db)) as LocalAdminDatabase;
}

function mergeSnapshotIntoDb(
  base: LocalAdminDatabase,
  snapshot: Partial<CloudDatabaseShape>
): LocalAdminDatabase {
  const cloudCats = Array.isArray(snapshot.categories)
    ? (snapshot.categories as unknown as ShopCategory[])
    : [];
  const existingCatIds = new Set(cloudCats.map((c) => c.id));
  const mergedCategories = [
    ...cloudCats,
    ...INITIAL_SHOP_CATEGORIES.filter((c) => !existingCatIds.has(c.id)),
  ];

  const cloudSub = snapshot.subscriptionConfig as Partial<SubscriptionConfig> | undefined;

  return {
    users: Array.isArray(snapshot.users)
      ? (snapshot.users as unknown as LocalStoredUser[])
      : base.users,
    categories: mergedCategories.length > 0 ? mergedCategories : [...INITIAL_SHOP_CATEGORIES],
    categoryRequests: Array.isArray(snapshot.categoryRequests)
      ? (snapshot.categoryRequests as unknown as CategoryRequest[])
      : base.categoryRequests,
    products: Array.isArray(snapshot.products)
      ? (snapshot.products as unknown as Product[])
      : base.products,
    orders: Array.isArray(snapshot.orders)
      ? (snapshot.orders as unknown as Order[])
      : base.orders,
    bookings: Array.isArray(snapshot.bookings)
      ? (snapshot.bookings as unknown as ServiceBooking[])
      : base.bookings,
    tokens: Array.isArray(snapshot.tokens)
      ? (snapshot.tokens as unknown as QueueToken[])
      : base.tokens,
    ledger: Array.isArray(snapshot.ledger)
      ? (snapshot.ledger as unknown as PaymentLedgerEntry[])
      : base.ledger,
    complaints: Array.isArray(snapshot.complaints)
      ? (snapshot.complaints as unknown as Complaint[])
      : base.complaints,
    masterAdminBank: snapshot.masterAdminBank
      ? (snapshot.masterAdminBank as unknown as BankUpiDetails)
      : base.masterAdminBank,
    masterAdminReceipts: Array.isArray(snapshot.masterAdminReceipts)
      ? (snapshot.masterAdminReceipts as unknown as MasterAdminReceiptRecord[])
      : base.masterAdminReceipts,
    subscriptionConfig: cloudSub
      ? {
          ...base.subscriptionConfig,
          ...cloudSub,
          categoryFees: {
            ...base.subscriptionConfig.categoryFees,
            ...(cloudSub.categoryFees || {}),
          },
        }
      : base.subscriptionConfig,
    auditLogs: Array.isArray(snapshot.auditLogs)
      ? (snapshot.auditLogs as unknown as AuditLogEntry[])
      : base.auditLogs,
  };
}

function writeLocalStorageCache(db: LocalAdminDatabase) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_ADMIN_DB_KEY, JSON.stringify(db));
  } catch {
    // Trim older audit logs and retry once if localStorage is near quota
    try {
      db.auditLogs = db.auditLogs.slice(0, 80);
      window.localStorage.setItem(LOCAL_ADMIN_DB_KEY, JSON.stringify(db));
    } catch {
      throw new Error(
        'ब्राउज़र स्टोरेज भर गया है — कृपया छोटी फ़ोटो चुनें या पुराना डेटा साफ़ करें / Browser storage is full — please choose a smaller photo'
      );
    }
  }
}

export async function ensureFirestoreHydrated(force = false): Promise<void> {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (!force && lastFirestoreHydrateAt > 0 && now - lastFirestoreHydrateAt < FIRESTORE_HYDRATE_TTL_MS) {
    return;
  }
  if (firestoreHydrateInFlight) {
    return firestoreHydrateInFlight;
  }

  firestoreHydrateInFlight = (async () => {
    try {
      if (cloudSyncDirty) {
        await flushPendingCloudSync();
      }
      const { snapshot, hasCloudData } = await hydrateDatabaseFromFirestore({ force });
      const base = createDefaultLocalDb();
      if (hasCloudData) {
        const hydrated = mergeSnapshotIntoDb(base, snapshot);
        writeLocalStorageCache(hydrated);
        lastSyncedCloudSnapshot = cloneLocalDb(hydrated);
      } else {
        // First run against an empty Firestore project: keep local defaults ready to seed on first write
        const localCurrent = loadLocalDb();
        lastSyncedCloudSnapshot = null;
        if (localCurrent.users.length > 0 || localCurrent.products.length > 0) {
          await syncDatabaseDiffToFirestore(
            null,
            localCurrent as unknown as CloudDatabaseShape
          );
          lastSyncedCloudSnapshot = cloneLocalDb(localCurrent);
        }
      }
      lastFirestoreHydrateAt = Date.now();
    } catch {
      // Firestore error (e.g. production security rules permission-denied or offline)
      // is already broadcast to UI subscribers via firestoreService; gracefully continue with local cache.
    } finally {
      firestoreHydrateInFlight = null;
    }
  })();

  return firestoreHydrateInFlight;
}

function saveLocalDb(db: LocalAdminDatabase) {
  writeLocalStorageCache(db);
  cloudSyncDirty = true;
  const nextSnapshot = cloneLocalDb(db);
  pendingCloudSync = pendingCloudSync
    .catch(() => undefined)
    .then(async () => {
      try {
        await syncDatabaseDiffToFirestore(
          lastSyncedCloudSnapshot as unknown as CloudDatabaseShape | null,
          nextSnapshot as unknown as CloudDatabaseShape
        );
        lastSyncedCloudSnapshot = nextSnapshot;
        lastFirestoreHydrateAt = Date.now();
        cloudSyncDirty = false;
      } catch {
        // Production security-rule / network error is already surfaced via subscribeToFirestoreErrors;
        // keep local cache intact so the user does not lose their in-progress view.
      }
    });
}

async function flushPendingCloudSync(): Promise<void> {
  if (!cloudSyncDirty) return;
  await pendingCloudSync;
}

function generateId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
      ? Array.from(crypto.getRandomValues(new Uint8Array(6)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function generateSalt(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
}

// Pure-JS SHA-256 fallback for environments where crypto.subtle is unavailable (e.g. non-HTTPS local LAN)
function sha256FallbackHex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(7, W[i - 15]) ^ rotr(18, W[i - 15]) ^ (W[i - 15] >>> 3);
      const s1 = rotr(17, W[i - 2]) ^ rotr(19, W[i - 2]) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return H.map((v) => v.toString(16).padStart(8, '0')).join('');
}

async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return sha256FallbackHex(input);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hashLocalPin(pin: string, existingSalt?: string): Promise<{ hash: string; salt: string }> {
  const salt = existingSalt || generateSalt();
  const hash = await sha256Hex(`dafaibazaar:pin:v1:${salt}:${pin}`);
  return { hash, salt };
}

async function verifyLocalPin(pin: string, hash?: string, salt?: string): Promise<boolean> {
  if (!hash || !salt) return false;
  const computed = await hashLocalPin(pin, salt);
  return constantTimeEqual(computed.hash, hash);
}

function sanitizeSelfOrAdminUser(u: LocalStoredUser): UserAccount {
  const cleanPrivateDocs: PrivateDocuments | undefined = u.privateDocs
    ? {
        aadhaarPhoto:
          u.employeeCategory && AADHAAR_PHOTO_ONLY_CATEGORIES.includes(u.employeeCategory)
            ? u.privateDocs.aadhaarPhoto
            : undefined,
        drivingLicenseNo: u.privateDocs.drivingLicenseNo,
        drivingLicensePhoto: u.privateDocs.drivingLicensePhoto,
        vehicleNumber: u.privateDocs.vehicleNumber,
      }
    : undefined;

  return {
    id: u.id,
    name: u.name,
    mobile: u.mobile,
    role: u.role,
    employeeCategory: u.employeeCategory,
    customCategoryName: u.customCategoryName,
    status: u.status,
    contactEnabled: u.contactEnabled !== false,
    callingStartTime: u.callingStartTime || '10:00',
    callingEndTime: u.callingEndTime || '22:00',
    photo: u.photo,
    address: u.address,
    createdAt: u.createdAt,
    shopProfile: u.shopProfile
      ? {
          ...u.shopProfile,
          isOpen: u.shopProfile.isOpen !== false,
        }
      : undefined,
    serviceProfile: u.serviceProfile,
    bankUpi: u.bankUpi,
    privateDocs: cleanPrivateDocs,
    subscriptionFreeOverride: u.subscriptionFreeOverride,
    subscriptionValidUntil: u.subscriptionValidUntil,
    subAdminPermissions: u.subAdminPermissions,
    favoriteShopIds: Array.isArray(u.favoriteShopIds) ? u.favoriteShopIds : [],
    favoriteProductIds: Array.isArray(u.favoriteProductIds) ? u.favoriteProductIds : [],
    ratingAvg: typeof u.ratingAvg === 'number' ? u.ratingAvg : undefined,
    ratingCount: typeof u.ratingCount === 'number' ? u.ratingCount : undefined,
    ratingSum: typeof u.ratingSum === 'number' ? u.ratingSum : undefined,
    ratingsByUser: u.ratingsByUser && typeof u.ratingsByUser === 'object' ? u.ratingsByUser : undefined,
  };
}

function sanitizePublicUser(u: LocalStoredUser): UserAccount {
  const isContactOn = u.contactEnabled !== false;
  return {
    id: u.id,
    name: u.name,
    mobile: isContactOn ? u.mobile : '',
    role: u.role,
    employeeCategory: u.employeeCategory,
    customCategoryName: u.customCategoryName,
    status: u.status,
    contactEnabled: isContactOn,
    callingStartTime: u.callingStartTime || '10:00',
    callingEndTime: u.callingEndTime || '22:00',
    photo: u.photo,
    address: u.address,
    createdAt: u.createdAt,
    shopProfile: u.shopProfile
      ? {
          ...u.shopProfile,
          isOpen: u.shopProfile.isOpen !== false,
          publicUpiId: u.bankUpi?.upiId || undefined,
          publicQrImage: u.bankUpi?.qrImage || undefined,
        }
      : undefined,
    serviceProfile: u.serviceProfile
      ? {
          ...u.serviceProfile,
          publicUpiId: u.bankUpi?.upiId || undefined,
          publicQrImage: u.bankUpi?.qrImage || undefined,
        }
      : undefined,
    ratingAvg: typeof u.ratingAvg === 'number' ? u.ratingAvg : undefined,
    ratingCount: typeof u.ratingCount === 'number' ? u.ratingCount : undefined,
    ratingSum: typeof u.ratingSum === 'number' ? u.ratingSum : undefined,
    ratingsByUser: u.ratingsByUser && typeof u.ratingsByUser === 'object' ? u.ratingsByUser : undefined,
  };
}

function mergeLocalAddressWithFallback(
  primary: IndiaAddress | undefined,
  fallback: IndiaAddress | undefined
): IndiaAddress {
  return {
    state: primary?.state || fallback?.state || '',
    district: primary?.district || fallback?.district || '',
    city: primary?.city || fallback?.city || '',
    village: primary?.village || fallback?.village || '',
    pincode: primary?.pincode || fallback?.pincode || '',
    street: primary?.street || fallback?.street || '',
    street2: primary?.street2 || fallback?.street2 || '',
    landmark: primary?.landmark || fallback?.landmark || '',
    gpsCoords: primary?.gpsCoords || fallback?.gpsCoords,
    lat: primary?.lat ?? fallback?.lat,
    lng: primary?.lng ?? fallback?.lng,
  };
}

function findLocalCustomerAccount(
  users: LocalStoredUser[],
  customerId: string,
  customerName?: string,
  excludeProviderId?: string
): LocalStoredUser | undefined {
  const byId = users.find((u) => u.id === customerId);
  if (byId) return byId;
  const cleanName = (customerName || '').trim().toLowerCase();
  if (!cleanName) return undefined;
  return users.find(
    (u) =>
      u.id !== excludeProviderId &&
      u.name.trim().toLowerCase() === cleanName &&
      Boolean(u.mobile)
  );
}

function sanitizeOrderForViewer(
  o: Order,
  viewer: LocalStoredUser,
  users: LocalStoredUser[] = []
): Order {
  const isAuthorizedParticipant =
    viewer.role === 'master_admin' ||
    viewer.role === 'sub_admin' ||
    o.customerId === viewer.id ||
    o.shopkeeperId === viewer.id ||
    o.deliveryPartnerId === viewer.id ||
    (viewer.role === 'employee' && o.deliveryMethod === 'delivery_partner' && !o.deliveryPartnerId);

  if (!isAuthorizedParticipant) {
    return { ...o, customerMobile: '' };
  }

  const exactCustomerAccount = users.find((u) => u.id === o.customerId);
  const customerAccount =
    exactCustomerAccount ||
    findLocalCustomerAccount(
      users,
      o.customerId,
      o.customerName,
      o.customerId !== o.shopkeeperId ? o.shopkeeperId : undefined
    );
  const shopAccount = o.customerId !== o.shopkeeperId ? users.find((u) => u.id === o.shopkeeperId) : undefined;
  const storedMob = normalizeOrderMobile(o.customerMobile);
  const exactMob = normalizeOrderMobile(exactCustomerAccount?.mobile);
  const shopMob = normalizeOrderMobile(shopAccount?.mobile);
  const resolvedMobile =
    storedMob && shopMob && storedMob === shopMob && exactMob && exactMob !== shopMob
      ? exactMob
      : storedMob || exactMob || normalizeOrderMobile(customerAccount?.mobile) || '';
  return {
    ...o,
    customerMobile: resolvedMobile,
    deliveryAddress: mergeLocalAddressWithFallback(o.deliveryAddress, customerAccount?.address),
  };
}

function sanitizeBookingForViewer(
  b: ServiceBooking,
  viewer: LocalStoredUser,
  users: LocalStoredUser[] = []
): ServiceBooking {
  const isAuthorizedParticipant =
    viewer.role === 'master_admin' ||
    viewer.role === 'sub_admin' ||
    b.customerId === viewer.id ||
    b.providerId === viewer.id;

  if (!isAuthorizedParticipant) {
    return { ...b, customerMobile: '' };
  }

  const exactCustomerAccount = users.find((u) => u.id === b.customerId);
  const customerAccount =
    exactCustomerAccount ||
    findLocalCustomerAccount(
      users,
      b.customerId,
      b.customerName,
      b.customerId !== b.providerId ? b.providerId : undefined
    );
  const providerAccount = b.customerId !== b.providerId ? users.find((u) => u.id === b.providerId) : undefined;
  const storedMob = normalizeOrderMobile(b.customerMobile);
  const exactMob = normalizeOrderMobile(exactCustomerAccount?.mobile);
  const provMob = normalizeOrderMobile(providerAccount?.mobile);
  const resolvedMobile =
    storedMob && provMob && storedMob === provMob && exactMob && exactMob !== provMob
      ? exactMob
      : storedMob || exactMob || normalizeOrderMobile(customerAccount?.mobile) || '';
  return {
    ...b,
    customerMobile: resolvedMobile,
    customerAddress: mergeLocalAddressWithFallback(b.customerAddress, customerAccount?.address),
  };
}

function normalizeOrderMobile(m: unknown): string {
  if (typeof m !== 'string') return '';
  let digits = m.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return /^\d{10}$/.test(digits) ? digits : '';
}

function isValidMobile(m: unknown): m is string {
  return typeof m === 'string' && /^\d{10}$/.test(m.trim());
}

function isValidPin(p: unknown): p is string {
  return typeof p === 'string' && /^\d{4}$/.test(p.trim());
}

function isValidImageUrl(url: unknown): url is string {
  if (typeof url !== 'string' || url.trim().length < 5) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('data:image/')) return trimmed.length < 8_000_000;
  if (trimmed.startsWith('/shop-photos/') || trimmed.startsWith('/src/assets/')) return true;
  return false;
}

function maskAccountNumber(acc?: string): string {
  const digits = (acc || '').replace(/\D/g, '');
  if (digits.length <= 4) return digits ? `XXXX${digits}` : 'N/A';
  return `${'X'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

function getTodayIstDate(): string {
  const istMs = Date.now() + 330 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function getSalonOrCscKind(u: Pick<UserAccount, 'employeeCategory' | 'shopProfile'>): 'salon' | 'csc' | null {
  if (
    u.employeeCategory === 'boys_salon' ||
    u.employeeCategory === 'beauty_parlour' ||
    u.shopProfile?.categoryId === 'all_beauty_parlour_shop'
  ) {
    return 'salon';
  }
  if (
    u.employeeCategory === 'csc_operator' ||
    u.shopProfile?.categoryId === 'all_csc_center_shop'
  ) {
    return 'csc';
  }
  return null;
}

function buildTokenQueueSummary(db: LocalAdminDatabase, targetId: string): TokenQueueSummary {
  const todayDate = getTodayIstDate();
  const list = (db.tokens || []).filter((tk) => tk.targetId === targetId && tk.tokenDate === todayDate);
  const calledTokens = list.filter((tk) => tk.status === 'called');
  const waitingTokens = list.filter((tk) => tk.status === 'waiting');
  const completedTokens = list.filter((tk) => tk.status === 'completed');
  const currentTokenNumber =
    calledTokens.length > 0
      ? Math.max(...calledTokens.map((tk) => tk.tokenNumber))
      : waitingTokens.length > 0
      ? Math.min(...waitingTokens.map((tk) => tk.tokenNumber))
      : completedTokens.length > 0
      ? Math.max(...completedTokens.map((tk) => tk.tokenNumber))
      : 0;
  return {
    todayDate,
    currentTokenNumber,
    totalToday: list.length,
    waitingCount: waitingTokens.length + calledTokens.length,
  };
}

function addAudit(
  db: LocalAdminDatabase,
  actor: { id: string; name: string; role: string },
  action: string,
  details: string,
  target?: string
) {
  const entry: AuditLogEntry = {
    id: generateId('audit'),
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action,
    target,
    details,
    createdAt: new Date().toISOString(),
  };
  db.auditLogs.unshift(entry);
  if (db.auditLogs.length > 500) {
    db.auditLogs = db.auditLogs.slice(0, 500);
  }
}

function buildMasterAdminFinance(db: LocalAdminDatabase): MasterAdminFinanceSummary {
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const monthStr = now.toISOString().slice(0, 7);

  const subRecords: MasterAdminReceiptRecord[] = db.ledger
    .filter((entry) => entry.direction === 'subscription')
    .map((entry) => {
      const payer = db.users.find((u) => u.id === entry.userId);
      return {
        id: entry.id,
        source: 'subscription' as const,
        payerName: payer?.name || entry.userName || 'कर्मचारी सदस्यता',
        payerMobile: payer?.mobile,
        amount: entry.amount,
        method: entry.method || 'UPI',
        referenceNo: entry.transactionId || entry.id,
        note: entry.note,
        receivedAt: entry.createdAt,
      };
    });

  const directRecords: MasterAdminReceiptRecord[] = Array.isArray(db.masterAdminReceipts)
    ? db.masterAdminReceipts
    : [];

  const allRecords = [...directRecords, ...subRecords].sort((a, b) =>
    b.receivedAt.localeCompare(a.receivedAt)
  );

  const subscriptionReceived = subRecords.reduce((sum, r) => sum + r.amount, 0);
  const directReceived = directRecords.reduce((sum, r) => sum + r.amount, 0);
  const totalReceived = subscriptionReceived + directReceived;
  const monthlyReceived = allRecords
    .filter((r) => r.receivedAt.startsWith(monthStr))
    .reduce((sum, r) => sum + r.amount, 0);
  const todayReceived = allRecords
    .filter((r) => r.receivedAt.startsWith(todayStr))
    .reduce((sum, r) => sum + r.amount, 0);

  return {
    totalReceived,
    monthlyReceived,
    todayReceived,
    subscriptionReceived,
    directReceived,
    totalCount: allRecords.length,
    records: allRecords,
  };
}

const DEFAULT_SUBSCRIPTION_PAYEE_NAME = 'Mr Deepak Pal';
const DEFAULT_SUBSCRIPTION_PAYEE_UPI = '6261921302@ptyes';

function normalizeUtr(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().replace(/\s+/g, '') : '';
}

function isValidUtrNumber(raw: unknown): boolean {
  const clean = normalizeUtr(raw);
  if (!/^[A-Za-z0-9]{10,24}$/.test(clean)) return false;
  const digitCount = (clean.match(/\d/g) || []).length;
  return digitCount >= 8;
}

function isEmployeeVisibleInListings(u: LocalStoredUser, db: LocalAdminDatabase): boolean {
  if (u.role !== 'employee' || u.status !== 'active') return false;
  if (db.subscriptionConfig.mode === 'FREE' || db.subscriptionConfig.mode === 'OFF') return true;
  if (u.subscriptionFreeOverride) return true;
  const today = new Date().toISOString().slice(0, 10);
  return Boolean(u.subscriptionValidUntil && u.subscriptionValidUntil >= today);
}

function buildSubscriptionPayee(db: LocalAdminDatabase): SubscriptionPayeeInfo {
  const b = db.masterAdminBank;
  return {
    accountHolder: b?.accountHolder?.trim() || DEFAULT_SUBSCRIPTION_PAYEE_NAME,
    upiId: b?.upiId?.trim() || DEFAULT_SUBSCRIPTION_PAYEE_UPI,
    qrImage: b?.qrImage || undefined,
  };
}

function resolveActiveLocalUser(db: LocalAdminDatabase): LocalStoredUser | null {
  if (!activeLocalSessionUser) {
    const savedRef = readActiveLocalUserRef();
    if (!savedRef) return null;
    if (savedRef.role === 'master_admin' && savedRef.userId === 'master_admin_root') {
      activeLocalSessionUser = createMasterAdminAccount(
        savedRef.createdAt || new Date().toISOString()
      );
      return activeLocalSessionUser;
    }
    const restored = db.users.find((u) => u.id === savedRef.userId);
    if (!restored || restored.status !== 'active') {
      activeLocalSessionUser = null;
      persistActiveLocalUserRef(null);
      return null;
    }
    activeLocalSessionUser = restored;
    return restored;
  }
  if (activeLocalSessionUser.role === 'master_admin') {
    return activeLocalSessionUser;
  }
  const fresh = db.users.find((u) => u.id === activeLocalSessionUser!.id);
  if (!fresh || fresh.status !== 'active') {
    activeLocalSessionUser = null;
    persistActiveLocalUserRef(null);
    return null;
  }
  activeLocalSessionUser = fresh;
  return fresh;
}

function requireLocalAuth(db: LocalAdminDatabase): LocalStoredUser {
  const user = resolveActiveLocalUser(db);
  if (!user) {
    throw new Error('कृपया पहले लॉगिन करें / Please login first');
  }
  return user;
}

function requireLocalAdmin(db: LocalAdminDatabase): LocalStoredUser {
  const user = resolveActiveLocalUser(db);
  if (!user || (user.role !== 'master_admin' && user.role !== 'sub_admin')) {
    throw new Error('Master Admin अनुमति आवश्यक है / Master Admin authorization required');
  }
  return user;
}

export function clearLocalAdminSession() {
  activeLocalSessionUser = null;
  persistActiveLocalUserRef(null);
}

export function getLocalAdminSessionUser(): UserAccount | null {
  const db = loadLocalDb();
  const fresh = resolveActiveLocalUser(db);
  return fresh ? sanitizeSelfOrAdminUser(fresh) : null;
}

export async function handleLocalApiRequest<T = any>(
  rawUrl: string,
  method: string,
  body?: any
): Promise<T> {
  const upperMethod = method.toUpperCase();
  const forceHydrate = !lastSyncedCloudSnapshot && upperMethod !== 'GET';
  await ensureFirestoreHydrated(forceHydrate);
  const result = await executeLocalApiRequest<T>(rawUrl, method, body);
  if (upperMethod !== 'GET') {
    await flushPendingCloudSync();
  }
  return result;
}

async function executeLocalApiRequest<T = any>(
  rawUrl: string,
  method: string,
  body?: any
): Promise<T> {
  const [pathname, queryStr = ''] = rawUrl.split('?');
  const params = new URLSearchParams(queryStr);
  const upperMethod = method.toUpperCase();
  const db = loadLocalDb();

  // --- Bootstrap ---
  if (pathname === '/api/bootstrap' && upperMethod === 'GET') {
    const activeShops = db.users.filter(
      (u) => isEmployeeVisibleInListings(u, db) && u.employeeCategory === 'shopkeeper'
    );
    const activeProviders = db.users.filter(
      (u) => isEmployeeVisibleInListings(u, db) && u.employeeCategory !== 'shopkeeper'
    );
    const {
      categoryRegisteredShopCounts,
      serviceRegisteredCounts,
      serviceSubRegisteredCounts,
      vehicleGroupRegisteredCounts,
      vehicleSubRegisteredCounts,
    } = computeRegisteredCategoryCounts(db.users);
    const current = resolveActiveLocalUser(db);
    return {
      user: current ? sanitizeSelfOrAdminUser(current) : null,
      categories: db.categories,
      categoryRegisteredShopCounts,
      serviceRegisteredCounts,
      serviceSubRegisteredCounts,
      vehicleGroupRegisteredCounts,
      vehicleSubRegisteredCounts,
      subscriptionConfig: db.subscriptionConfig,
      subscriptionPayee: buildSubscriptionPayee(db),
      stats: {
        activeShopCount: activeShops.length,
        activeProviderCount: activeProviders.length,
        totalProducts: db.products.length,
      },
      integrations: {
        paymentGatewayConfigured: false,
      },
    } as T;
  }

  // --- Customer & Employee Registration (100% client-side fallback, never 404) ---
  if (pathname === '/api/auth/register' && upperMethod === 'POST') {
    const {
      name,
      mobile,
      pin,
      role,
      employeeCategory,
      customCategoryName,
      photo,
      address,
      shopProfile,
      serviceProfile,
      bankUpi,
      privateDocs,
    } = body || {};

    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      throw new Error('कृपया पूरा नाम लिखें / Please enter your full name');
    }
    if (!isValidMobile(mobile)) {
      throw new Error('कृपया सही 10 अंकों का मोबाइल नंबर डालें / Enter a valid 10-digit mobile number');
    }
    if (!isValidPin(pin)) {
      throw new Error('कृपया 4 अंकों का पासवर्ड (PIN) डालें / Enter a 4-digit PIN');
    }
    if (role !== 'customer' && role !== 'employee') {
      throw new Error('अमान्य खाता प्रकार / Invalid role');
    }
    const cleanMobile = mobile.trim();
    if (db.users.some((u) => u.mobile === cleanMobile)) {
      throw new Error('यह मोबाइल नंबर पहले से पंजीकृत है, कृपया लॉगिन करें / Mobile number already registered');
    }
    if (role === 'employee' && !VALID_EMPLOYEE_CATEGORIES.includes(employeeCategory)) {
      throw new Error('कृपया कर्मचारी श्रेणी चुनें / Please select an employee category');
    }

    let sanitizedPrivateDocs: PrivateDocuments | undefined;
    if (role === 'employee' && privateDocs && typeof privateDocs === 'object') {
      if (
        employeeCategory === 'cycle_rider' ||
        employeeCategory === 'cycle_rickshaw' ||
        employeeCategory === 'divyang_tricycle_delivery' ||
        employeeCategory === 'thela_delivery'
      ) {
        const photoUrl = isValidImageUrl(privateDocs.aadhaarPhoto) ? privateDocs.aadhaarPhoto : undefined;
        if (photoUrl) {
          sanitizedPrivateDocs = { aadhaarPhoto: photoUrl };
        }
      } else if (employeeCategory === 'vehicle_driver' || employeeCategory === 'delivery_partner') {
        const photoUrl = isValidImageUrl(privateDocs.aadhaarPhoto) ? privateDocs.aadhaarPhoto : undefined;
        const dlNo =
          typeof privateDocs.drivingLicenseNo === 'string'
            ? privateDocs.drivingLicenseNo.trim().slice(0, 40)
            : undefined;
        const dlPhoto = isValidImageUrl(privateDocs.drivingLicensePhoto)
          ? privateDocs.drivingLicensePhoto
          : undefined;
        const vehNo =
          typeof privateDocs.vehicleNumber === 'string'
            ? privateDocs.vehicleNumber.trim().slice(0, 30)
            : undefined;
        if (photoUrl || dlNo || dlPhoto || vehNo) {
          sanitizedPrivateDocs = {
            aadhaarPhoto: photoUrl,
            drivingLicenseNo: dlNo || undefined,
            drivingLicensePhoto: dlPhoto,
            vehicleNumber: vehNo || undefined,
          };
        }
      }
    }

    const sec = await hashLocalPin(pin.trim());
    const now = new Date().toISOString();
    const cleanCustomCategory =
      typeof customCategoryName === 'string' && customCategoryName.trim().length >= 2
        ? customCategoryName.trim().slice(0, 80)
        : undefined;

    const newUser: LocalStoredUser = {
      id: generateId(role === 'customer' ? 'cust' : 'emp'),
      name: name.trim().slice(0, 80),
      mobile: cleanMobile,
      role,
      employeeCategory: role === 'employee' ? employeeCategory : undefined,
      customCategoryName: cleanCustomCategory,
      status: 'active',
      contactEnabled: true,
      callingStartTime: '10:00',
      callingEndTime: '22:00',
      photo: isValidImageUrl(photo) ? photo : undefined,
      address: {
        state: String(address?.state || '').slice(0, 80),
        district: String(address?.district || '').slice(0, 80),
        city: String(address?.city || '').slice(0, 80),
        village: String(address?.village || '').slice(0, 80),
        pincode: typeof address?.pincode === 'string' ? address.pincode.replace(/\D/g, '').slice(0, 6) : undefined,
        street: typeof address?.street === 'string' && address.street.trim() ? address.street.trim().slice(0, 120) : undefined,
        street2: typeof address?.street2 === 'string' && address.street2.trim() ? address.street2.trim().slice(0, 120) : undefined,
        landmark: typeof address?.landmark === 'string' && address.landmark.trim() ? address.landmark.trim().slice(0, 120) : undefined,
        gpsCoords: typeof address?.gpsCoords === 'string' ? address.gpsCoords.slice(0, 60) : undefined,
        lat: typeof address?.lat === 'number' && Number.isFinite(address.lat) ? address.lat : undefined,
        lng: typeof address?.lng === 'number' && Number.isFinite(address.lng) ? address.lng : undefined,
      },
      shopProfile:
        role === 'employee' && employeeCategory === 'shopkeeper'
          ? {
              shopName: String(shopProfile?.shopName || `${name.trim()} स्टोर`).slice(0, 100),
              shopPhoto: isValidImageUrl(shopProfile?.shopPhoto) ? shopProfile.shopPhoto : undefined,
              categoryId:
                shopProfile?.categoryId && shopProfile.categoryId !== '__custom__'
                  ? String(shopProfile.categoryId)
                  : 'kirana',
              openTime: String(shopProfile?.openTime || '08:00'),
              closeTime: String(shopProfile?.closeTime || '21:00'),
              deliveryArea: String(
                shopProfile?.deliveryArea || address?.village || address?.city || 'आसपास का क्षेत्र'
              ).slice(0, 120),
              codEnabled: shopProfile?.codEnabled !== false,
              isOpen: true,
              subTypes: Array.isArray(shopProfile?.subTypes)
                ? shopProfile.subTypes.slice(0, 10).map(String)
                : undefined,
              description: typeof shopProfile?.description === 'string' ? shopProfile.description.slice(0, 300) : '',
            }
          : undefined,
      serviceProfile:
        role === 'employee' && employeeCategory !== 'shopkeeper'
          ? {
              serviceTitle: String(serviceProfile?.serviceTitle || cleanCustomCategory || name.trim()).slice(0, 120),
              subTypes: Array.isArray(serviceProfile?.subTypes)
                ? serviceProfile.subTypes.slice(0, 10).map(String)
                : [],
              rateAmount: Math.max(0, Number(serviceProfile?.rateAmount) || 100),
              rateUnit: serviceProfile?.rateUnit || 'per_visit',
              availability: 'available',
              experience: typeof serviceProfile?.experience === 'string' ? serviceProfile.experience.slice(0, 80) : '',
              timings: typeof serviceProfile?.timings === 'string' ? serviceProfile.timings.slice(0, 60) : '08:00 - 20:00',
              subjects: Array.isArray(serviceProfile?.subjects) ? serviceProfile.subjects.map(String) : undefined,
              classes: Array.isArray(serviceProfile?.classes) ? serviceProfile.classes.map(String) : undefined,
              teachingModes: Array.isArray(serviceProfile?.teachingModes) ? serviceProfile.teachingModes : undefined,
              cscServices: Array.isArray(serviceProfile?.cscServices) ? serviceProfile.cscServices : undefined,
              aadhaarAuthorized: Boolean(serviceProfile?.aadhaarAuthorized),
              vehicleType: typeof serviceProfile?.vehicleType === 'string' ? serviceProfile.vehicleType.slice(0, 50) : undefined,
              bio: typeof serviceProfile?.bio === 'string' ? serviceProfile.bio.slice(0, 300) : '',
            }
          : undefined,
      bankUpi:
        role === 'employee' && bankUpi && typeof bankUpi === 'object'
          ? {
              accountHolder: typeof bankUpi.accountHolder === 'string' ? bankUpi.accountHolder.slice(0, 80) : name.trim(),
              bankName: typeof bankUpi.bankName === 'string' ? bankUpi.bankName.slice(0, 80) : '',
              accountNumber: typeof bankUpi.accountNumber === 'string' ? bankUpi.accountNumber.slice(0, 30) : '',
              ifsc: typeof bankUpi.ifsc === 'string' ? bankUpi.ifsc.slice(0, 20) : '',
              upiId: typeof bankUpi.upiId === 'string' ? bankUpi.upiId.slice(0, 80) : '',
              qrImage: isValidImageUrl(bankUpi.qrImage) ? bankUpi.qrImage : undefined,
              updatedAt: now,
            }
          : undefined,
      privateDocs: sanitizedPrivateDocs,
      createdAt: now,
      pinHash: sec.hash,
      pinSalt: sec.salt,
    };

    db.users.push(newUser);
    if (cleanCustomCategory) {
      const duplicate = db.categoryRequests.some(
        (r) => r.status === 'pending' && r.requestedName.toLowerCase() === cleanCustomCategory.toLowerCase()
      );
      if (!duplicate) {
        db.categoryRequests.unshift({
          id: generateId('catreq'),
          requestedName: cleanCustomCategory,
          requestedByUserId: newUser.id,
          requestedByName: newUser.name,
          requestedByMobile: newUser.mobile,
          status: 'pending',
          createdAt: now,
        });
      }
    }
    addAudit(
      db,
      { id: newUser.id, name: newUser.name, role: newUser.role },
      'USER_REGISTERED',
      `नया ${role === 'customer' ? 'ग्राहक (मुफ्त ₹0)' : `कर्मचारी (${employeeCategory}${cleanCustomCategory ? ` · ${cleanCustomCategory}` : ''})`} पंजीकृत: ${cleanMobile}`
    );
    saveLocalDb(db);
    setActiveLocalUser(newUser);
    return { user: sanitizeSelfOrAdminUser(newUser) } as T;
  }

  // --- Existing Account Login (10-digit mobile + 4-digit PIN, 100% client-side fallback, never 404) ---
  if (pathname === '/api/auth/login' && upperMethod === 'POST') {
    const { mobile, pin } = body || {};
    if (!isValidMobile(mobile) || !isValidPin(pin)) {
      throw new Error('10 अंकों का मोबाइल नंबर और 4 अंकों का पासवर्ड डालें / Enter 10-digit mobile and 4-digit PIN');
    }
    const cleanMobile = mobile.trim();
    const user = db.users.find((u) => u.mobile === cleanMobile && u.role !== 'master_admin');
    if (!user) {
      throw new Error('मोबाइल नंबर या 4-अंक पासवर्ड गलत है / Invalid mobile number or 4-digit PIN');
    }
    const validPin = await verifyLocalPin(pin.trim(), user.pinHash, user.pinSalt);
    if (!validPin) {
      throw new Error('मोबाइल नंबर या 4-अंक पासवर्ड गलत है / Invalid mobile number or 4-digit PIN');
    }
    if (user.status !== 'active') {
      throw new Error(
        'आपका अकाउंट Master Admin द्वारा रोका/बंद किया गया है / Your account is suspended or blocked by Master Admin'
      );
    }
    setActiveLocalUser(user);
    return { user: sanitizeSelfOrAdminUser(user) } as T;
  }

  // --- Logout ---
  if (pathname === '/api/auth/logout' && upperMethod === 'POST') {
    clearLocalAdminSession();
    return { ok: true } as T;
  }

  // --- Master Admin & Limited Sub-Admin Login ---
  if (pathname === '/api/admin/login' && upperMethod === 'POST') {
    const { passcode, mobile, pin } = body || {};

    if (mobile !== undefined || pin !== undefined) {
      const cleanMobile = String(mobile || '').trim();
      const cleanPin = String(pin || '').trim();
      if (!isValidMobile(cleanMobile) || !isValidPin(cleanPin)) {
        throw new Error('कृपया 10-अंक मोबाइल नंबर और 4-अंक PIN डालें / Enter valid 10-digit mobile and 4-digit PIN');
      }

      const subAdmins = db.users.filter((u) => u.role === 'sub_admin');
      if (subAdmins.length === 0) {
        throw new Error(
          'इस डिवाइस पर अभी कोई Sub-Admin पंजीकृत नहीं है — पहले Master Admin पैनल से Sub-Admin जोड़ें / No Sub-Admin found — create one in Master Admin panel first'
        );
      }

      const subAdmin = subAdmins.find((u) => u.mobile === cleanMobile);
      if (!subAdmin) {
        throw new Error('अमान्य Sub-Admin विवरण / Invalid Sub-Admin credentials');
      }
      if (subAdmin.status !== 'active') {
        throw new Error(
          'यह Sub-Admin अकाउंट Master Admin द्वारा रोका/बंद किया गया है / This Sub-Admin account is suspended or blocked'
        );
      }
      const pinValid = await verifyLocalPin(cleanPin, subAdmin.pinHash, subAdmin.pinSalt);
      if (!pinValid) {
        throw new Error('अमान्य Sub-Admin विवरण / Invalid Sub-Admin credentials');
      }

      setActiveLocalUser(subAdmin);
      addAudit(
        db,
        { id: subAdmin.id, name: subAdmin.name, role: 'sub_admin' },
        'SUB_ADMIN_LOGIN',
        'Sub-Admin पैनल लॉगिन'
      );
      saveLocalDb(db);
      return { user: sanitizeSelfOrAdminUser(subAdmin) } as T;
    }

    if (typeof passcode !== 'string' || passcode.trim().length < 4) {
      throw new Error('कृपया Master Admin पासकोड डालें / Enter Master Admin passcode');
    }

    const cleanPass = passcode.trim();
    const rawDigest = await sha256Hex(`${MASTER_PASSCODE_DOMAIN}${cleanPass}`);
    const lowerDigest =
      cleanPass.length >= 8
        ? await sha256Hex(`${MASTER_PASSCODE_DOMAIN}${cleanPass.toLowerCase()}`)
        : '';

    const isValidMaster =
      constantTimeEqual(rawDigest, MASTER_PASSCODE_SHA256) ||
      (lowerDigest.length > 0 && constantTimeEqual(lowerDigest, MASTER_PASSCODE_SHA256));

    if (!isValidMaster) {
      throw new Error('गलत Master Admin पासकोड / Incorrect Master Admin passcode');
    }

    const masterUser = createMasterAdminAccount(new Date().toISOString());
    setActiveLocalUser(masterUser);
    addAudit(
      db,
      { id: masterUser.id, name: masterUser.name, role: 'master_admin' },
      'MASTER_ADMIN_LOGIN',
      'Master Admin पैनल खोला गया'
    );
    saveLocalDb(db);
    return { user: sanitizeSelfOrAdminUser(masterUser) } as T;
  }

  // --- Profile Update (Self-Only: Bank/UPI/QR, Shop, Service, Calling Hours, Address, Favorites) ---
  if (pathname === '/api/profile' && upperMethod === 'PATCH') {
    const user = requireLocalAuth(db);
    const {
      userId,
      name,
      photo,
      address,
      shopProfile,
      serviceProfile,
      bankUpi,
      contactEnabled,
      callingStartTime,
      callingEndTime,
      privateDocs,
      favoriteShopIds,
      favoriteProductIds,
    } = body || {};
    const now = new Date().toISOString();

    if (typeof userId === 'string' && userId.trim() && userId.trim() !== user.id) {
      throw new Error(
        'आप केवल अपना खुद का प्रोफ़ाइल व बैंक/UPI बदल सकते हैं, किसी दूसरे का नहीं / You can only modify your own profile and Bank/UPI'
      );
    }

    if (Array.isArray(favoriteShopIds)) {
      user.favoriteShopIds = Array.from(
        new Set(
          favoriteShopIds
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .map((id) => id.trim().slice(0, 80))
        )
      ).slice(0, 200);
    }
    if (Array.isArray(favoriteProductIds)) {
      user.favoriteProductIds = Array.from(
        new Set(
          favoriteProductIds
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .map((id) => id.trim().slice(0, 80))
        )
      ).slice(0, 200);
    }

    if (typeof contactEnabled === 'boolean') {
      user.contactEnabled = contactEnabled;
      addAudit(
        db,
        { id: user.id, name: user.name, role: user.role },
        'CONTACT_TOGGLE_UPDATED',
        `ग्राहक कॉल व WhatsApp संपर्क ${contactEnabled ? 'चालू (ON)' : 'बंद (OFF)'} किया गया`,
        user.id
      );
    }

    const hhmmRe = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (typeof callingStartTime === 'string' && hhmmRe.test(callingStartTime.trim())) {
      user.callingStartTime = callingStartTime.trim();
    }
    if (typeof callingEndTime === 'string' && hhmmRe.test(callingEndTime.trim())) {
      user.callingEndTime = callingEndTime.trim();
    }

    if (privateDocs && typeof privateDocs === 'object') {
      if (
        user.role === 'employee' &&
        user.employeeCategory &&
        AADHAAR_PHOTO_ONLY_CATEGORIES.includes(user.employeeCategory)
      ) {
        if (privateDocs.aadhaarPhoto === '') {
          user.privateDocs = { ...(user.privateDocs || {}), aadhaarPhoto: undefined };
        } else if (typeof privateDocs.aadhaarPhoto === 'string' && privateDocs.aadhaarPhoto.trim()) {
          if (!isValidImageUrl(privateDocs.aadhaarPhoto)) {
            throw new Error('अमान्य आधार कार्ड फ़ोटो फ़ॉर्मेट / Invalid Aadhaar card photo format');
          }
          user.privateDocs = { ...(user.privateDocs || {}), aadhaarPhoto: privateDocs.aadhaarPhoto.trim() };
          addAudit(
            db,
            { id: user.id, name: user.name, role: user.role },
            'AADHAAR_PHOTO_UPDATED',
            'राइडर / डिलीवरी मैन द्वारा आधार कार्ड फ़ोटो अपडेट की गई',
            user.id
          );
        }
      }
    }

    if (typeof name === 'string' && name.trim().length >= 2) {
      user.name = name.trim().slice(0, 80);
    }
    if (photo === '') {
      user.photo = undefined;
    } else if (photo && isValidImageUrl(photo)) {
      user.photo = photo;
    }
    if (address && typeof address === 'object') {
      user.address = {
        ...user.address,
        state: String(address.state || user.address.state).slice(0, 80),
        district: String(address.district || user.address.district).slice(0, 80),
        city: String(address.city ?? user.address.city).slice(0, 80),
        village: String(address.village ?? user.address.village).slice(0, 80),
        pincode: typeof address.pincode === 'string' ? address.pincode.replace(/\D/g, '').slice(0, 6) : user.address.pincode,
        street: typeof address.street === 'string' ? address.street.trim().slice(0, 120) : user.address.street,
        street2: typeof address.street2 === 'string' ? address.street2.trim().slice(0, 120) : user.address.street2,
        landmark: typeof address.landmark === 'string' ? address.landmark.trim().slice(0, 120) : user.address.landmark,
        gpsCoords: typeof address.gpsCoords === 'string' ? address.gpsCoords.slice(0, 60) : user.address.gpsCoords,
        lat: typeof address.lat === 'number' && Number.isFinite(address.lat) ? address.lat : user.address.lat,
        lng: typeof address.lng === 'number' && Number.isFinite(address.lng) ? address.lng : user.address.lng,
      };
    }

    if (user.employeeCategory === 'shopkeeper' && shopProfile && typeof shopProfile === 'object') {
      const prevShopName = user.shopProfile?.shopName;
      const prevIsOpen = user.shopProfile?.isOpen !== false;
      const nextIsOpen = typeof shopProfile.isOpen === 'boolean' ? shopProfile.isOpen : prevIsOpen;
      user.shopProfile = {
        shopName: String(shopProfile.shopName || user.shopProfile?.shopName || user.name).slice(0, 100),
        shopPhoto:
          shopProfile.shopPhoto === ''
            ? undefined
            : isValidImageUrl(shopProfile.shopPhoto)
            ? shopProfile.shopPhoto
            : user.shopProfile?.shopPhoto,
        itemPhoto:
          shopProfile.itemPhoto === ''
            ? undefined
            : isValidImageUrl(shopProfile.itemPhoto)
            ? shopProfile.itemPhoto
            : user.shopProfile?.itemPhoto,
        categoryId: String(shopProfile.categoryId || user.shopProfile?.categoryId || 'kirana'),
        openTime: String(shopProfile.openTime || user.shopProfile?.openTime || '08:00'),
        closeTime: String(shopProfile.closeTime || user.shopProfile?.closeTime || '21:00'),
        deliveryArea: String(shopProfile.deliveryArea || user.shopProfile?.deliveryArea || '').slice(0, 120),
        codEnabled: typeof shopProfile.codEnabled === 'boolean' ? shopProfile.codEnabled : (user.shopProfile?.codEnabled ?? true),
        isOpen: nextIsOpen,
        subTypes: Array.isArray(shopProfile.subTypes)
          ? shopProfile.subTypes.slice(0, 10).map(String)
          : user.shopProfile?.subTypes,
        description: typeof shopProfile.description === 'string' ? shopProfile.description.slice(0, 300) : user.shopProfile?.description,
      };
      if (typeof shopProfile.isOpen === 'boolean' && shopProfile.isOpen !== prevIsOpen) {
        addAudit(
          db,
          { id: user.id, name: user.name, role: user.role },
          'SHOP_OPEN_STATUS_UPDATED',
          `दुकानदार ने दुकान "${user.shopProfile.shopName}" को ${nextIsOpen ? 'चालू (ON)' : 'बंद (OFF)'} किया`,
          user.id
        );
      }
      if (prevShopName !== user.shopProfile.shopName) {
        db.products.forEach((p) => {
          if (p.shopkeeperId === user.id) {
            p.shopName = user.shopProfile!.shopName;
            p.categoryId = user.shopProfile!.categoryId;
          }
        });
      }
    }

    if (user.role === 'employee' && serviceProfile && typeof serviceProfile === 'object') {
      const prevServiceTitle = user.serviceProfile?.serviceTitle;
      const nextFrontPhoto =
        serviceProfile.frontPhoto === ''
          ? undefined
          : isValidImageUrl(serviceProfile.frontPhoto)
          ? serviceProfile.frontPhoto
          : user.serviceProfile?.frontPhoto;
      const nextItemPhoto =
        serviceProfile.itemPhoto === ''
          ? undefined
          : isValidImageUrl(serviceProfile.itemPhoto)
          ? serviceProfile.itemPhoto
          : user.serviceProfile?.itemPhoto;
      const nextServiceProfile = {
        ...(user.serviceProfile || {
          serviceTitle: user.shopProfile?.shopName || user.name,
          subTypes: [],
          rateAmount: 100,
          rateUnit: 'per_visit' as const,
          availability: 'available' as const,
        }),
        ...serviceProfile,
        frontPhoto: nextFrontPhoto,
        itemPhoto: nextItemPhoto,
        availability: serviceProfile.availability === 'busy' ? ('busy' as const) : ('available' as const),
        rateAmount: Math.max(0, Math.round(Number(serviceProfile.rateAmount ?? user.serviceProfile?.rateAmount ?? 100))),
      };
      user.serviceProfile = nextServiceProfile;
      if (user.employeeCategory !== 'shopkeeper' && nextServiceProfile.serviceTitle && prevServiceTitle !== nextServiceProfile.serviceTitle) {
        db.products.forEach((p) => {
          if (p.shopkeeperId === user.id) {
            p.shopName = nextServiceProfile.serviceTitle;
          }
        });
      }
    }

    if (bankUpi && typeof bankUpi === 'object') {
      const cleanHolder = typeof bankUpi.accountHolder === 'string' ? bankUpi.accountHolder.trim().slice(0, 100) : '';
      const cleanBank = typeof bankUpi.bankName === 'string' ? bankUpi.bankName.trim().slice(0, 100) : '';
      const cleanAccount = typeof bankUpi.accountNumber === 'string' ? bankUpi.accountNumber.replace(/\D/g, '').trim() : '';
      const cleanIfsc = typeof bankUpi.ifsc === 'string' ? bankUpi.ifsc.replace(/\s+/g, '').trim().toUpperCase() : '';
      const cleanBranch = typeof bankUpi.branchName === 'string' ? bankUpi.branchName.trim().slice(0, 120) : '';
      const cleanNotes = typeof bankUpi.notes === 'string' ? bankUpi.notes.trim().slice(0, 240) : '';
      const cleanUpi = typeof bankUpi.upiId === 'string' ? bankUpi.upiId.replace(/\s+/g, '').trim().slice(0, 100) : '';

      let validatedQr = user.bankUpi?.qrImage;
      if (bankUpi.qrImage === '') {
        validatedQr = undefined;
      } else if (typeof bankUpi.qrImage === 'string' && bankUpi.qrImage.trim()) {
        if (!isValidImageUrl(bankUpi.qrImage)) {
          throw new Error('अमान्य QR कोड इमेज फ़ॉर्मेट / Invalid QR code image format');
        }
        validatedQr = bankUpi.qrImage.trim();
      }

      if (!cleanAccount && !cleanUpi && !validatedQr) {
        throw new Error(
          'कृपया अपना बैंक खाता नंबर, UPI ID या QR कोड में से कम से कम एक विवरण जोड़ें / Enter Bank Account, UPI ID, or QR image'
        );
      }
      if (cleanAccount && !/^\d{6,20}$/.test(cleanAccount)) {
        throw new Error('कृपया सही बैंक खाता नंबर (6 से 20 अंक) लिखें / Enter valid account number (6–20 digits)');
      }
      if (cleanIfsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
        throw new Error('कृपया सही 11-अक्षर का IFSC कोड लिखें / Enter valid 11-character IFSC code');
      }
      if (cleanUpi && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,}$/.test(cleanUpi)) {
        throw new Error('कृपया सही UPI ID लिखें (जैसे name@upi) / Enter valid UPI ID');
      }

      const nextBank: BankUpiDetails = {
        accountHolder: cleanHolder || user.name,
        bankName: cleanBank || undefined,
        accountNumber: cleanAccount || undefined,
        ifsc: cleanIfsc || undefined,
        branchName: cleanBranch || undefined,
        notes: cleanNotes || undefined,
        upiId: cleanUpi || undefined,
        qrImage: validatedQr,
        updatedAt: now,
      };
      user.bankUpi = nextBank;
      addAudit(
        db,
        { id: user.id, name: user.name, role: user.role },
        'SELF_BANK_UPI_UPDATED',
        `स्वयं का बैंक/UPI विवरण अपडेट किया गया (बैंक: ${nextBank.bankName || 'N/A'}, खाता: ${maskAccountNumber(nextBank.accountNumber)}, UPI: ${nextBank.upiId || 'N/A'})`,
        user.id
      );
    }

    saveLocalDb(db);
    await flushPendingCloudSync();
    setActiveLocalUser(user);
    return { user: sanitizeSelfOrAdminUser(user) } as T;
  }

  // --- Self Mobile Number Change ---
  if (pathname === '/api/account/change-mobile' && upperMethod === 'POST') {
    const user = requireLocalAuth(db);
    if (user.role === 'master_admin') {
      throw new Error('Master Admin खाता मोबाइल नंबर से नहीं जुड़ा है');
    }
    const { currentPin, newMobile } = body || {};
    if (!isValidPin(currentPin)) {
      throw new Error('कृपया अपना वर्तमान 4-अंक पासवर्ड (PIN) डालें / Enter your current 4-digit PIN');
    }
    if (!(await verifyLocalPin(currentPin.trim(), user.pinHash, user.pinSalt))) {
      throw new Error('वर्तमान 4-अंक पासवर्ड गलत है / Current 4-digit PIN is incorrect');
    }
    if (!isValidMobile(newMobile)) {
      throw new Error('कृपया सही 10 अंकों का नया मोबाइल नंबर लिखें / Enter a valid 10-digit new mobile number');
    }
    const cleanMobile = newMobile.trim();
    if (cleanMobile === user.mobile) {
      throw new Error('नया मोबाइल नंबर पहले जैसा ही है / New mobile number is same as current');
    }
    if (db.users.some((u) => u.id !== user.id && u.mobile === cleanMobile)) {
      throw new Error('यह मोबाइल नंबर किसी दूसरे खाते में पहले से पंजीकृत है / Mobile number already in use');
    }
    const oldMobile = user.mobile;
    user.mobile = cleanMobile;
    addAudit(
      db,
      { id: user.id, name: user.name, role: user.role },
      'SELF_MOBILE_CHANGED',
      `पासवर्ड सत्यापन के बाद मोबाइल नंबर बदला गया: ${oldMobile} → ${cleanMobile}`,
      user.id
    );
    saveLocalDb(db);
    setActiveLocalUser(user);
    return { user: sanitizeSelfOrAdminUser(user) } as T;
  }

  // --- Self Category Change ---
  if (pathname === '/api/account/change-category' && upperMethod === 'POST') {
    const user = requireLocalAuth(db);
    if (user.role === 'master_admin') {
      throw new Error('Master Admin की श्रेणी बदली नहीं जा सकती');
    }
    const { currentPin, employeeCategory, shopCategoryId, customCategoryName } = body || {};
    if (!isValidPin(currentPin)) {
      throw new Error('कृपया अपना वर्तमान 4-अंक पासवर्ड (PIN) डालें / Enter your current 4-digit PIN');
    }
    if (!(await verifyLocalPin(currentPin.trim(), user.pinHash, user.pinSalt))) {
      throw new Error('वर्तमान 4-अंक पासवर्ड गलत है / Current 4-digit PIN is incorrect');
    }

    const cleanCustom =
      typeof customCategoryName === 'string' && customCategoryName.trim().length >= 2
        ? customCategoryName.trim().slice(0, 80)
        : '';
    const prevSummary = `${user.employeeCategory || user.role}${user.shopProfile?.categoryId ? `/${user.shopProfile.categoryId}` : ''}`;

    if (typeof employeeCategory === 'string' && employeeCategory.trim()) {
      if (!VALID_EMPLOYEE_CATEGORIES.includes(employeeCategory as EmployeeCategory)) {
        throw new Error('कृपया सही श्रेणी चुनें / Invalid employee category');
      }
      const nextEmpCat = employeeCategory as EmployeeCategory;
      if (user.role === 'customer') {
        user.role = 'employee';
      }
      user.employeeCategory = nextEmpCat;
      if (!AADHAAR_PHOTO_ONLY_CATEGORIES.includes(nextEmpCat) && user.privateDocs?.aadhaarPhoto) {
        user.privateDocs = { ...user.privateDocs, aadhaarPhoto: undefined };
      }

      if (nextEmpCat === 'shopkeeper') {
        if (!user.shopProfile) {
          user.shopProfile = {
            shopName: `${user.name} स्टोर`,
            categoryId:
              typeof shopCategoryId === 'string' && shopCategoryId && shopCategoryId !== '__custom__'
                ? shopCategoryId
                : 'kirana',
            openTime: '08:00',
            closeTime: '21:00',
            deliveryArea: user.address.village || user.address.city || 'आसपास का क्षेत्र',
            codEnabled: true,
            isOpen: true,
          };
        }
      } else {
        const defaultVehicleType =
          nextEmpCat === 'cycle_rider'
            ? 'साइकिल'
            : nextEmpCat === 'cycle_rickshaw'
            ? 'साइकिल रिक्शा'
            : nextEmpCat === 'divyang_tricycle_delivery'
            ? 'दिव्यांग मोटरराइज़्ड ट्राइसाइकिल'
            : nextEmpCat === 'vehicle_driver' || nextEmpCat === 'delivery_partner'
            ? user.serviceProfile?.vehicleType || 'बाइक'
            : user.serviceProfile?.vehicleType;
        if (!user.serviceProfile) {
          user.serviceProfile = {
            serviceTitle: cleanCustom || (defaultVehicleType ? `${defaultVehicleType} (${user.name})` : user.name),
            subTypes: defaultVehicleType ? [defaultVehicleType] : [],
            vehicleType: defaultVehicleType,
            rateAmount: 100,
            rateUnit:
              nextEmpCat === 'vehicle_driver' ||
              nextEmpCat === 'cycle_rider' ||
              nextEmpCat === 'cycle_rickshaw' ||
              nextEmpCat === 'delivery_partner' ||
              nextEmpCat === 'divyang_tricycle_delivery'
                ? 'per_trip'
                : 'per_visit',
            availability: 'available',
            timings: '08:00 - 20:00',
          };
        } else if (defaultVehicleType && !user.serviceProfile.vehicleType) {
          user.serviceProfile.vehicleType = defaultVehicleType;
          if (!user.serviceProfile.subTypes || user.serviceProfile.subTypes.length === 0) {
            user.serviceProfile.subTypes = [defaultVehicleType];
          }
        }
      }
    }

    if (
      user.employeeCategory === 'shopkeeper' &&
      typeof shopCategoryId === 'string' &&
      shopCategoryId.trim() &&
      shopCategoryId !== '__custom__'
    ) {
      if (!user.shopProfile) {
        user.shopProfile = {
          shopName: `${user.name} स्टोर`,
          categoryId: shopCategoryId.trim(),
          openTime: '08:00',
          closeTime: '21:00',
          deliveryArea: user.address.village || user.address.city || 'आसपास का क्षेत्र',
          codEnabled: true,
          isOpen: true,
        };
      } else {
        user.shopProfile.categoryId = shopCategoryId.trim();
      }
      db.products.forEach((p) => {
        if (p.shopkeeperId === user.id) {
          p.categoryId = user.shopProfile!.categoryId;
        }
      });
    }

    let createdRequest: CategoryRequest | null = null;
    if (cleanCustom) {
      user.customCategoryName = cleanCustom;
      if (user.serviceProfile && user.employeeCategory !== 'shopkeeper') {
        user.serviceProfile.serviceTitle = cleanCustom;
      }
      const alreadyPending = db.categoryRequests.some(
        (r) => r.status === 'pending' && r.requestedName.toLowerCase() === cleanCustom.toLowerCase()
      );
      if (!alreadyPending) {
        createdRequest = {
          id: generateId('catreq'),
          requestedName: cleanCustom,
          requestedByUserId: user.id,
          requestedByName: user.name,
          requestedByMobile: user.mobile,
          status: 'pending',
          createdAt: new Date().toISOString(),
        };
        db.categoryRequests.unshift(createdRequest);
      }
    } else if (typeof customCategoryName === 'string' && customCategoryName.trim() === '') {
      user.customCategoryName = undefined;
    }

    const nextSummary = `${user.employeeCategory || user.role}${user.shopProfile?.categoryId ? `/${user.shopProfile.categoryId}` : ''}${user.customCategoryName ? ` (${user.customCategoryName})` : ''}`;
    addAudit(
      db,
      { id: user.id, name: user.name, role: user.role },
      'SELF_CATEGORY_CHANGED',
      `पासवर्ड सत्यापन के बाद श्रेणी बदली गई: ${prevSummary} → ${nextSummary}`,
      user.id
    );
    saveLocalDb(db);
    setActiveLocalUser(user);
    return { user: sanitizeSelfOrAdminUser(user), categoryRequest: createdRequest } as T;
  }

  // --- Customer Become Employee ---
  if (pathname === '/api/account/become-employee' && upperMethod === 'POST') {
    const user = requireLocalAuth(db);
    if (user.role === 'master_admin' || user.role === 'sub_admin') {
      throw new Error('Admin खाते को बदला नहीं जा सकता / Admin account cannot be converted');
    }
    if (user.role !== 'customer') {
      throw new Error(
        'आपका खाता पहले से कर्मचारी / दुकानदार है — श्रेणी बदलने के लिए नीचे श्रेणी बदलाव विकल्प का उपयोग करें।'
      );
    }

    const {
      currentPin,
      employeeCategory,
      shopProfile,
      serviceProfile,
      customCategoryName,
      bankUpi,
      privateDocs,
    } = body || {};

    if (!isValidPin(currentPin)) {
      throw new Error('कृपया अपना वर्तमान 4-अंक पासवर्ड (PIN) डालें / Enter your current 4-digit PIN');
    }
    if (!(await verifyLocalPin(currentPin.trim(), user.pinHash, user.pinSalt))) {
      throw new Error('वर्तमान 4-अंक पासवर्ड गलत है / Current 4-digit PIN is incorrect');
    }
    if (typeof employeeCategory !== 'string' || !VALID_EMPLOYEE_CATEGORIES.includes(employeeCategory as EmployeeCategory)) {
      throw new Error('कृपया दुकानदार या कर्मचारी की सही श्रेणी चुनें / Select a valid employee category');
    }

    const nextEmpCat = employeeCategory as EmployeeCategory;
    const cleanCustom =
      typeof customCategoryName === 'string' && customCategoryName.trim().length >= 2
        ? customCategoryName.trim().slice(0, 80)
        : undefined;

    let nextAadhaarPhoto: string | undefined;
    if (AADHAAR_PHOTO_ONLY_CATEGORIES.includes(nextEmpCat) && privateDocs?.aadhaarPhoto) {
      if (!isValidImageUrl(privateDocs.aadhaarPhoto)) {
        throw new Error('अमान्य आधार फ़ोटो फ़ॉर्मेट / Invalid Aadhaar photo format');
      }
      nextAadhaarPhoto = privateDocs.aadhaarPhoto.trim();
    }

    let validatedQr = user.bankUpi?.qrImage;
    if (bankUpi && typeof bankUpi === 'object' && typeof bankUpi.qrImage === 'string' && bankUpi.qrImage.trim()) {
      if (!isValidImageUrl(bankUpi.qrImage)) {
        throw new Error('अमान्य QR स्कैनर फ़ोटो फ़ॉर्मेट / Invalid QR scanner photo format');
      }
      validatedQr = bankUpi.qrImage.trim();
    }

    const now = new Date().toISOString();
    user.role = 'employee';
    user.employeeCategory = nextEmpCat;
    user.contactEnabled = true;
    if (cleanCustom) user.customCategoryName = cleanCustom;

    if (nextEmpCat === 'shopkeeper') {
      user.shopProfile = {
        shopName:
          typeof shopProfile?.shopName === 'string' && shopProfile.shopName.trim()
            ? shopProfile.shopName.trim().slice(0, 100)
            : `${user.name} स्टोर`,
        shopPhoto: isValidImageUrl(shopProfile?.shopPhoto) ? shopProfile.shopPhoto : undefined,
        categoryId:
          typeof shopProfile?.categoryId === 'string' &&
          shopProfile.categoryId.trim() &&
          shopProfile.categoryId !== '__custom__'
            ? shopProfile.categoryId.trim()
            : 'kirana',
        openTime: String(shopProfile?.openTime || '08:00').slice(0, 10),
        closeTime: String(shopProfile?.closeTime || '21:00').slice(0, 10),
        deliveryArea: String(
          shopProfile?.deliveryArea || user.address.village || user.address.city || 'आसपास का क्षेत्र'
        ).slice(0, 120),
        codEnabled: shopProfile?.codEnabled !== false,
        isOpen: true,
        subTypes: Array.isArray(shopProfile?.subTypes) ? shopProfile.subTypes.slice(0, 10).map(String) : undefined,
        description: typeof shopProfile?.description === 'string' ? shopProfile.description.slice(0, 300) : '',
      };
      user.serviceProfile = undefined;
    } else {
      user.shopProfile = undefined;
      user.serviceProfile = {
        serviceTitle: String(serviceProfile?.serviceTitle || cleanCustom || user.name).slice(0, 120),
        subTypes: Array.isArray(serviceProfile?.subTypes) ? serviceProfile.subTypes.slice(0, 12).map(String) : [],
        rateAmount: Math.max(0, Number(serviceProfile?.rateAmount) || 100),
        rateUnit: serviceProfile?.rateUnit || 'per_visit',
        availability: 'available',
        experience: typeof serviceProfile?.experience === 'string' ? serviceProfile.experience.slice(0, 80) : '',
        timings: typeof serviceProfile?.timings === 'string' ? serviceProfile.timings.slice(0, 60) : '08:00 - 20:00',
        classes: Array.isArray(serviceProfile?.classes) ? serviceProfile.classes.slice(0, 10).map(String) : undefined,
        vehicleType: typeof serviceProfile?.vehicleType === 'string' ? serviceProfile.vehicleType.slice(0, 60) : undefined,
        bio: typeof serviceProfile?.bio === 'string' ? serviceProfile.bio.slice(0, 300) : '',
      };
    }

    if (AADHAAR_PHOTO_ONLY_CATEGORIES.includes(nextEmpCat)) {
      user.privateDocs = {
        ...user.privateDocs,
        aadhaarPhoto: nextAadhaarPhoto || user.privateDocs?.aadhaarPhoto,
      };
    } else if (user.privateDocs?.aadhaarPhoto) {
      user.privateDocs = { ...user.privateDocs, aadhaarPhoto: undefined };
    }

    if (bankUpi && typeof bankUpi === 'object') {
      const cleanUpi = typeof bankUpi.upiId === 'string' ? bankUpi.upiId.trim().slice(0, 80) : user.bankUpi?.upiId || '';
      if (cleanUpi || validatedQr) {
        user.bankUpi = {
          ...user.bankUpi,
          accountHolder:
            typeof bankUpi.accountHolder === 'string' && bankUpi.accountHolder.trim()
              ? bankUpi.accountHolder.trim().slice(0, 80)
              : user.bankUpi?.accountHolder || user.name,
          upiId: cleanUpi,
          qrImage: validatedQr,
          updatedAt: now,
        };
      }
    }

    if (cleanCustom) {
      const alreadyPending = db.categoryRequests.some(
        (r) => r.status === 'pending' && r.requestedName.toLowerCase() === cleanCustom.toLowerCase()
      );
      if (!alreadyPending) {
        db.categoryRequests.unshift({
          id: generateId('catreq'),
          requestedName: cleanCustom,
          requestedByUserId: user.id,
          requestedByName: user.name,
          requestedByMobile: user.mobile,
          status: 'pending',
          createdAt: now,
        });
      }
    }

    addAudit(
      db,
      { id: user.id, name: user.name, role: user.role },
      'CUSTOMER_BECAME_EMPLOYEE',
      `ग्राहक ने अपने Account से ${nextEmpCat === 'shopkeeper' ? `दुकानदार (${user.shopProfile?.shopName})` : `कर्मचारी (${nextEmpCat})`} खाता बनाया`,
      user.id
    );
    saveLocalDb(db);
    setActiveLocalUser(user);
    return { user: sanitizeSelfOrAdminUser(user) } as T;
  }

  // --- Categories & Category Requests ---
  if (pathname === '/api/categories' && upperMethod === 'GET') {
    return { categories: db.categories } as T;
  }
  if (pathname === '/api/category-requests' && upperMethod === 'POST') {
    const { requestedName, requesterName } = body || {};
    if (!requestedName || typeof requestedName !== 'string' || requestedName.trim().length < 2) {
      throw new Error('कृपया नई श्रेणी का नाम लिखें या बोलें / Enter a category name');
    }
    const current = resolveActiveLocalUser(db);
    const item: CategoryRequest = {
      id: generateId('catreq'),
      requestedName: requestedName.trim().slice(0, 80),
      requestedByUserId: current?.id,
      requestedByName:
        current?.name ||
        (typeof requesterName === 'string' && requesterName.trim() ? requesterName.trim().slice(0, 60) : 'अतिथि यूज़र'),
      requestedByMobile: current?.mobile,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    db.categoryRequests.unshift(item);
    addAudit(
      db,
      { id: current?.id || 'guest', name: item.requestedByName, role: current?.role || 'guest' },
      'CATEGORY_REQUESTED',
      `नई श्रेणी जोड़ने का अनुरोध: "${item.requestedName}"`
    );
    saveLocalDb(db);
    return { request: item } as T;
  }

  // --- Shops & Products ---
  if (pathname === '/api/shops' && upperMethod === 'GET') {
    const categoryId = (params.get('categoryId') || '').trim();
    const q = (params.get('q') || '').trim().toLowerCase();
    const district = (params.get('district') || '').trim().toLowerCase();

    const shopkeepers = db.users
      .filter((u) => {
        if (!isEmployeeVisibleInListings(u, db)) return false;
        const isDirectShop = u.employeeCategory === 'shopkeeper' && Boolean(u.shopProfile);
        const isBridgedParlour = u.employeeCategory === 'beauty_parlour';
        const isBridgedCsc = u.employeeCategory === 'csc_operator';
        if (!isDirectShop && !isBridgedParlour && !isBridgedCsc) return false;

        const effectiveCatId = isDirectShop
          ? u.shopProfile!.categoryId
          : isBridgedParlour
          ? 'all_beauty_parlour_shop'
          : 'all_csc_center_shop';

        if (categoryId && effectiveCatId !== categoryId) return false;
        if (
          district &&
          !u.address.district.toLowerCase().includes(district) &&
          !u.address.village.toLowerCase().includes(district) &&
          !u.address.city.toLowerCase().includes(district)
        ) {
          return false;
        }
        return true;
      })
      .map((u) => {
        const pub = sanitizePublicUser(u);
        if (!pub.shopProfile) {
          pub.shopProfile = {
            shopName: u.serviceProfile?.serviceTitle || u.name,
            categoryId:
              u.employeeCategory === 'beauty_parlour' ? 'all_beauty_parlour_shop' : 'all_csc_center_shop',
            openTime: '09:00',
            closeTime: '21:00',
            deliveryArea: u.address.village || u.address.district || 'आसपास का क्षेत्र',
            codEnabled: true,
            isOpen: true,
            subTypes: u.serviceProfile?.subTypes,
            description: u.serviceProfile?.bio || '',
            publicUpiId: u.bankUpi?.upiId || undefined,
            publicQrImage: u.bankUpi?.qrImage || undefined,
          };
        }
        if (getSalonOrCscKind(pub)) {
          pub.tokenQueue = buildTokenQueueSummary(db, u.id);
        }
        return pub;
      });

    const activeShopIds = new Set(shopkeepers.map((s) => s.id));
    const products = db.products.filter((p) => {
      if (!activeShopIds.has(p.shopkeeperId)) return false;
      if (categoryId && p.categoryId !== categoryId) return false;
      if (q) {
        const hay = `${p.name} ${p.description} ${p.shopName} ${p.unitWeight}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });

    const filteredShops = q
      ? shopkeepers.filter((s) => {
          const hay = `${s.shopProfile?.shopName} ${s.shopProfile?.description} ${s.name} ${s.address.village} ${s.address.city}`.toLowerCase();
          return hay.includes(q) || products.some((p) => p.shopkeeperId === s.id);
        })
      : shopkeepers;

    return { shops: filteredShops, products } as T;
  }

  if (pathname === '/api/my-products' && upperMethod === 'GET') {
    const user = requireLocalAuth(db);
    return { products: db.products.filter((p) => p.shopkeeperId === user.id) } as T;
  }

  if (pathname === '/api/products' && upperMethod === 'POST') {
    const user = requireLocalAuth(db);
    if (user.role !== 'employee') {
      throw new Error('केवल पंजीकृत कर्मचारी / दुकानदार ही सामान जोड़ सकते हैं / Only registered employees can add products');
    }
    const existingCount = db.products.filter((p) => p.shopkeeperId === user.id).length;
    if (existingCount >= 5) {
      throw new Error(
        'अधिकतम 5 सामान की सीमा पूरी हो गई है। नया सामान जोड़ने के लिए पहले कोई आइटम हटाएँ (Delete)। / Maximum 5 items allowed. Please delete an existing item first.'
      );
    }
    const { name, price, mrp, unitWeight, description, stock, available, photoData } = body || {};
    if (!isValidImageUrl(photoData)) {
      throw new Error(
        'बिना फोटो के सामान नहीं जोड़ा जा सकता — कृपया कैमरे से फोटो खींचें या गैलरी से चुनें / Photo from camera or gallery is required'
      );
    }
    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      throw new Error('सामान का नाम आवश्यक है / Product name is required');
    }
    const numPrice = Number(price);
    const numMrp = Number(mrp) || numPrice;
    if (!Number.isFinite(numPrice) || numPrice <= 0) {
      throw new Error('सही कीमत दर्ज करें / Enter a valid price');
    }

    const now = new Date().toISOString();
    const product: Product = {
      id: generateId('prod'),
      shopkeeperId: user.id,
      shopName: user.shopProfile?.shopName || user.serviceProfile?.serviceTitle || user.name,
      categoryId: user.shopProfile?.categoryId || user.employeeCategory || 'other_provider',
      name: name.trim().slice(0, 100),
      price: Math.round(numPrice),
      mrp: Math.max(Math.round(numPrice), Math.round(numMrp)),
      unitWeight: String(unitWeight || '1 पीस').slice(0, 40),
      description: String(description || '').slice(0, 300),
      stock: Math.max(0, Math.round(Number(stock) || 10)),
      available: available !== false,
      photoData,
      createdAt: now,
      updatedAt: now,
    };
    db.products.unshift(product);
    saveLocalDb(db);
    return { product } as T;
  }

  const productIdMatch = pathname.match(/^\/api\/products\/([^/]+)$/);
  if (productIdMatch && upperMethod === 'PATCH') {
    const user = requireLocalAuth(db);
    const prod = db.products.find((p) => p.id === productIdMatch[1]);
    if (!prod) throw new Error('सामान नहीं मिला / Product not found');
    if (prod.shopkeeperId !== user.id && user.role !== 'master_admin') {
      throw new Error('अनुमति नहीं है / Forbidden');
    }
    const { name, price, mrp, unitWeight, description, stock, available, photoData } = body || {};
    if (typeof name === 'string' && name.trim().length >= 2) prod.name = name.trim().slice(0, 100);
    if (price !== undefined && Number(price) > 0) {
      prod.price = Math.round(Number(price));
      if (prod.mrp < prod.price) prod.mrp = prod.price;
    }
    if (mrp !== undefined && Number(mrp) > 0) {
      prod.mrp = Math.max(prod.price, Math.round(Number(mrp)));
    }
    if (typeof unitWeight === 'string') prod.unitWeight = unitWeight.slice(0, 40);
    if (typeof description === 'string') prod.description = description.slice(0, 300);
    if (stock !== undefined && Number(stock) >= 0) prod.stock = Math.round(Number(stock));
    if (typeof available === 'boolean') prod.available = available;
    if (photoData && isValidImageUrl(photoData)) prod.photoData = photoData;
    prod.updatedAt = new Date().toISOString();
    saveLocalDb(db);
    await flushPendingCloudSync();
    return { product: prod } as T;
  }

  if (productIdMatch && upperMethod === 'DELETE') {
    const user = requireLocalAuth(db);
    const idx = db.products.findIndex((p) => p.id === productIdMatch[1]);
    if (idx === -1) throw new Error('सामान नहीं मिला / Product not found');
    if (db.products[idx].shopkeeperId !== user.id && user.role !== 'master_admin') {
      throw new Error('अनुमति नहीं है / Forbidden');
    }
    db.products.splice(idx, 1);
    saveLocalDb(db);
    return { ok: true } as T;
  }

  // --- 1-5 Star Rating for Shops (/api/shops/:id/rate) ---
  const shopRateMatch = pathname.match(/^\/api\/shops\/([^/]+)\/rate$/);
  if (shopRateMatch && upperMethod === 'POST') {
    const user = requireLocalAuth(db);
    const numRating = Math.round(Number(body?.rating));
    if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
      throw new Error('कृपया 1 से 5 के बीच स्टार चुनें / Please select 1 to 5 stars');
    }
    const shop = db.users.find((u) => u.id === shopRateMatch[1]);
    if (!shop) {
      throw new Error('दुकान नहीं मिली / Shop not found');
    }
    if (shop.id === user.id) {
      throw new Error('आप अपनी ही दुकान को रेटिंग नहीं दे सकते / Cannot rate your own shop');
    }
    const nextRatings: Record<string, number> =
      shop.ratingsByUser && typeof shop.ratingsByUser === 'object' ? { ...shop.ratingsByUser } : {};
    const prevRating = Number(nextRatings[user.id] || 0);
    const hadPrev = prevRating >= 1 && prevRating <= 5;
    const prevCount =
      typeof shop.ratingCount === 'number' ? shop.ratingCount : Object.keys(nextRatings).length;
    const prevSum =
      typeof shop.ratingSum === 'number'
        ? shop.ratingSum
        : Object.values(nextRatings).reduce((acc, v) => acc + Number(v || 0), 0);

    const nextCount = hadPrev ? prevCount : prevCount + 1;
    const nextSum = hadPrev ? prevSum - prevRating + numRating : prevSum + numRating;
    const nextAvg = nextCount > 0 ? Number((nextSum / nextCount).toFixed(1)) : 0;

    nextRatings[user.id] = numRating;
    shop.ratingsByUser = nextRatings;
    shop.ratingCount = nextCount;
    shop.ratingSum = nextSum;
    shop.ratingAvg = nextAvg;
    saveLocalDb(db);
    await flushPendingCloudSync();
    return {
      shop: sanitizePublicUser(shop),
      ratingAvg: nextAvg,
      ratingCount: nextCount,
      userRating: numRating,
    } as T;
  }

  // --- 1-5 Star Rating for Products (/api/products/:id/rate) ---
  const productRateMatch = pathname.match(/^\/api\/products\/([^/]+)\/rate$/);
  if (productRateMatch && upperMethod === 'POST') {
    const user = requireLocalAuth(db);
    const numRating = Math.round(Number(body?.rating));
    if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
      throw new Error('कृपया 1 से 5 के बीच स्टार चुनें / Please select 1 to 5 stars');
    }
    const prod = db.products.find((p) => p.id === productRateMatch[1]);
    if (!prod) {
      throw new Error('प्रोडक्ट नहीं मिला / Product not found');
    }
    if (prod.shopkeeperId === user.id) {
      throw new Error('आप अपने ही प्रोडक्ट को रेटिंग नहीं दे सकते / Cannot rate your own product');
    }
    const nextRatings: Record<string, number> =
      prod.ratingsByUser && typeof prod.ratingsByUser === 'object' ? { ...prod.ratingsByUser } : {};
    const prevRating = Number(nextRatings[user.id] || 0);
    const hadPrev = prevRating >= 1 && prevRating <= 5;
    const prevCount =
      typeof prod.ratingCount === 'number' ? prod.ratingCount : Object.keys(nextRatings).length;
    const prevSum =
      typeof prod.ratingSum === 'number'
        ? prod.ratingSum
        : Object.values(nextRatings).reduce((acc, v) => acc + Number(v || 0), 0);

    const nextCount = hadPrev ? prevCount : prevCount + 1;
    const nextSum = hadPrev ? prevSum - prevRating + numRating : prevSum + numRating;
    const nextAvg = nextCount > 0 ? Number((nextSum / nextCount).toFixed(1)) : 0;

    nextRatings[user.id] = numRating;
    prod.ratingsByUser = nextRatings;
    prod.ratingCount = nextCount;
    prod.ratingSum = nextSum;
    prod.ratingAvg = nextAvg;
    prod.updatedAt = new Date().toISOString();
    saveLocalDb(db);
    await flushPendingCloudSync();
    return {
      product: prod,
      ratingAvg: nextAvg,
      ratingCount: nextCount,
      userRating: numRating,
    } as T;
  }

  // --- Providers (Services & Vehicles) ---
  if (pathname === '/api/providers' && upperMethod === 'GET') {
    const category = (params.get('category') || '').trim();
    const q = (params.get('q') || '').trim().toLowerCase();
    const district = (params.get('district') || '').trim().toLowerCase();

    const providers = db.users
      .filter((u) => {
        if (!isEmployeeVisibleInListings(u, db)) return false;
        const isDirectProvider = u.employeeCategory && u.employeeCategory !== 'shopkeeper';
        const isBridgedParlourShop =
          u.employeeCategory === 'shopkeeper' && u.shopProfile?.categoryId === 'all_beauty_parlour_shop';
        const isBridgedCscShop =
          u.employeeCategory === 'shopkeeper' && u.shopProfile?.categoryId === 'all_csc_center_shop';
        if (!isDirectProvider && !isBridgedParlourShop && !isBridgedCscShop) return false;

        const effectiveCat: EmployeeCategory = isBridgedParlourShop
          ? 'beauty_parlour'
          : isBridgedCscShop
          ? 'csc_operator'
          : u.employeeCategory!;

        if (category && effectiveCat !== category) return false;
        if (
          district &&
          !u.address.district.toLowerCase().includes(district) &&
          !u.address.village.toLowerCase().includes(district) &&
          !u.address.city.toLowerCase().includes(district)
        ) {
          return false;
        }
        if (q) {
          const hay = `${u.name} ${u.shopProfile?.shopName || ''} ${u.serviceProfile?.serviceTitle || ''} ${u.serviceProfile?.subTypes?.join(' ') || ''} ${u.shopProfile?.subTypes?.join(' ') || ''} ${u.serviceProfile?.subjects?.join(' ') || ''} ${u.serviceProfile?.vehicleType || ''} ${u.address.village} ${u.address.city}`.toLowerCase();
          return hay.includes(q);
        }
        return true;
      })
      .map((u) => {
        const pub = sanitizePublicUser(u);
        const isBridgedParlourShop =
          u.employeeCategory === 'shopkeeper' && u.shopProfile?.categoryId === 'all_beauty_parlour_shop';
        const isBridgedCscShop =
          u.employeeCategory === 'shopkeeper' && u.shopProfile?.categoryId === 'all_csc_center_shop';

        if (isBridgedParlourShop || isBridgedCscShop) {
          pub.employeeCategory = isBridgedParlourShop ? 'beauty_parlour' : 'csc_operator';
          if (!pub.serviceProfile) {
            pub.serviceProfile = {
              serviceTitle: u.shopProfile?.shopName || u.name,
              subTypes: u.shopProfile?.subTypes || [],
              rateAmount: 100,
              rateUnit: 'per_visit',
              availability: u.shopProfile?.isOpen === false ? 'busy' : 'available',
              timings: `${u.shopProfile?.openTime || '09:00'} - ${u.shopProfile?.closeTime || '21:00'}`,
              bio: u.shopProfile?.description || '',
              publicUpiId: u.bankUpi?.upiId || undefined,
              publicQrImage: u.bankUpi?.qrImage || undefined,
            };
          }
        }
        if (getSalonOrCscKind(pub)) {
          pub.tokenQueue = buildTokenQueueSummary(db, u.id);
        }
        return pub;
      });

    const activeProviderIds = new Set(providers.map((p) => p.id));
    const providerProducts = db.products.filter((prod) => activeProviderIds.has(prod.shopkeeperId));
    return { providers, providerProducts } as T;
  }

  // --- Orders ---
  if (pathname === '/api/orders' && upperMethod === 'GET') {
    const user = requireLocalAuth(db);
    let orders: Order[] = [];
    if (user.role === 'master_admin' || user.role === 'sub_admin') {
      orders = db.orders;
    } else if (user.role === 'customer') {
      orders = db.orders.filter((o) => o.customerId === user.id);
    } else if (
      user.employeeCategory === 'delivery_partner' ||
      user.employeeCategory === 'cycle_rider' ||
      user.employeeCategory === 'divyang_tricycle_delivery' ||
      user.employeeCategory === 'thela_delivery'
    ) {
      orders = db.orders.filter(
        (o) =>
          o.shopkeeperId === user.id ||
          o.customerId === user.id ||
          o.deliveryPartnerId === user.id ||
          (o.deliveryMethod === 'delivery_partner' && !o.deliveryPartnerId && o.status !== 'cancelled' && o.status !== 'delivered')
      );
    } else {
      orders = db.orders.filter((o) => o.shopkeeperId === user.id || o.customerId === user.id);
    }
    return {
      orders: sortLatestFirst(orders).map((o) => sanitizeOrderForViewer(o, user, db.users)),
    } as T;
  }

  if (pathname === '/api/orders' && upperMethod === 'POST') {
    const user = requireLocalAuth(db);
    const { items, deliveryMethod, paymentMethod, deliveryAddress, upiReference } = body || {};
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('कार्ट खाली है / Cart is empty');
    }
    const accountMob = normalizeOrderMobile(user.mobile);
    if (!accountMob) {
      throw new Error(
        'ऑर्डर करने के लिए आपके खाते में 10 अंकों का मान्य मोबाइल नंबर दर्ज होना अनिवार्य है। बिना मोबाइल नंबर वाले खाते से ऑर्डर नहीं किया जा सकता / Your account must have a valid 10-digit mobile number to place an order.'
      );
    }

    const byShop = new Map<string, { prod: Product; qty: number }[]>();
    for (const row of items) {
      const prod = db.products.find((p) => p.id === row.productId && p.available);
      if (!prod) continue;
      const qty = Math.max(1, Math.min(50, Math.round(Number(row.qty) || 1)));
      const list = byShop.get(prod.shopkeeperId) || [];
      list.push({ prod, qty });
      byShop.set(prod.shopkeeperId, list);
    }
    if (byShop.size === 0) {
      throw new Error('कोई उपलब्ध सामान नहीं मिला / No available items found');
    }

    const createdOrders: Order[] = [];
    const now = new Date().toISOString();
    const validDelivery: DeliveryMethod = deliveryMethod === 'shopkeeper_self' ? 'shopkeeper_self' : 'delivery_partner';
    const validPay: PaymentMethod =
      paymentMethod === 'upi_on_delivery' || paymentMethod === 'upi_direct' || paymentMethod === 'online_demo'
        ? paymentMethod
        : 'cod';
    const cleanUpiRef = typeof upiReference === 'string' ? upiReference.trim().slice(0, 60) : '';

    for (const [shopkeeperId, shopItems] of byShop.entries()) {
      if (shopkeeperId === user.id) {
        throw new Error(
          'आप अपनी खुद की दुकान से ऑर्डर नहीं कर सकते — किसी दूसरे दुकानदार से सामान खरीदें / You cannot order from your own shop; you can buy from any other shopkeeper.'
        );
      }
      const shopUser = db.users.find((u) => u.id === shopkeeperId);
      if (!shopUser || shopUser.status !== 'active') continue;
      const sellerDisplayName =
        shopUser.shopProfile?.shopName || shopUser.serviceProfile?.serviceTitle || shopUser.name;
      if (shopUser.shopProfile?.isOpen === false) {
        throw new Error(
          `${sellerDisplayName} अभी दुकानदार द्वारा बंद (Off) की गई है — कृपया दुकान चालू (On) होने पर ऑर्डर करें`
        );
      }
      if (validPay === 'cod' && shopUser.shopProfile && !shopUser.shopProfile.codEnabled) {
        throw new Error(`${sellerDisplayName} में अभी COD बंद है, कृपया UPI चुनें / COD disabled at this shop`);
      }

      const subtotal = shopItems.reduce((acc, r) => acc + r.prod.price * r.qty, 0);
      const deliveryFee = validDelivery === 'shopkeeper_self' ? 0 : 20;
      const totalAmount = subtotal + deliveryFee;
      const assignedPartner =
        validDelivery === 'delivery_partner'
          ? db.users.find(
              (u) =>
                (u.employeeCategory === 'delivery_partner' ||
                  u.employeeCategory === 'divyang_tricycle_delivery' ||
                  u.employeeCategory === 'thela_delivery' ||
                  u.employeeCategory === 'cycle_rider') &&
                u.status === 'active'
            )
          : undefined;

      const receiptNo = `DB-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const order: Order = {
        id: generateId('ord'),
        receiptNo,
        customerId: user.id,
        customerName: user.name,
        customerMobile: accountMob,
        deliveryAddress: deliveryAddress || user.address,
        shopkeeperId,
        shopName: sellerDisplayName,
        items: shopItems.map((r) => ({
          productId: r.prod.id,
          name: r.prod.name,
          price: r.prod.price,
          mrp: r.prod.mrp,
          unitWeight: r.prod.unitWeight,
          qty: r.qty,
          photoData: r.prod.photoData,
        })),
        subtotal,
        commissionAmount: 0,
        deliveryFee,
        totalAmount,
        deliveryMethod: validDelivery,
        deliveryPartnerId: assignedPartner?.id,
        deliveryPartnerName: assignedPartner?.name,
        paymentMethod: validPay,
        paymentStatus: validPay === 'online_demo' ? 'paid_demo' : 'pending',
        transactionId:
          validPay === 'upi_direct'
            ? cleanUpiRef || 'UPI-DIRECT-PENDING'
            : validPay === 'online_demo'
            ? `DEMO-ONL-${Date.now().toString().slice(-6)}`
            : undefined,
        settlementStatus: 'not_applicable',
        status: 'placed',
        timeline: [
          {
            status: 'placed',
            at: now,
            note:
              validPay === 'upi_direct'
                ? `ग्राहक द्वारा सीधा UPI/QR ऑर्डर (संदर्भ: ${cleanUpiRef || 'दुकानदार पुष्टि लंबित'}, 0% कमीशन)`
                : 'ग्राहक द्वारा ऑर्डर किया गया (0% कमीशन)',
          },
        ],
        createdAt: now,
        updatedAt: now,
      };
      for (const r of shopItems) {
        if (typeof r.prod.stock === 'number' && r.prod.stock < r.qty) {
          throw new Error(
            `"${r.prod.name}" का केवल ${Math.max(0, r.prod.stock)} स्टॉक बचा है (माँगी गई मात्रा: ${r.qty}) / Only ${Math.max(0, r.prod.stock)} left in stock for "${r.prod.name}"`
          );
        }
      }

      const txResult = await commitOrderWithStockTransaction({
        order,
        items: shopItems.map((r) => ({
          productId: r.prod.id,
          name: r.prod.name,
          qty: r.qty,
        })),
      });

      const finalOrder = txResult.order;
      db.orders.unshift(finalOrder);
      createdOrders.push(finalOrder);
      for (const r of shopItems) {
        const cloudStock = txResult.updatedStocks[r.prod.id];
        r.prod.stock =
          typeof cloudStock === 'number' ? cloudStock : Math.max(0, r.prod.stock - r.qty);
        if (txResult.committedInCloud) {
          r.prod.updatedAt = finalOrder.updatedAt;
        }
      }

      // Avoid redundant batch re-write when the order & product stock already committed atomically
      if (txResult.committedInCloud && lastSyncedCloudSnapshot) {
        const clonedOrder = JSON.parse(JSON.stringify(finalOrder)) as Order;
        if (!lastSyncedCloudSnapshot.orders.some((o) => o.id === clonedOrder.id)) {
          lastSyncedCloudSnapshot.orders.unshift(clonedOrder);
        }
        for (const r of shopItems) {
          const syncedProd = lastSyncedCloudSnapshot.products.find((p) => p.id === r.prod.id);
          if (syncedProd) {
            syncedProd.stock = r.prod.stock;
            syncedProd.updatedAt = r.prod.updatedAt;
          }
        }
      }
    }

    saveLocalDb(db);
    return { orders: createdOrders } as T;
  }

  const orderStatusMatch = pathname.match(/^\/api\/orders\/([^/]+)\/status$/);
  if (orderStatusMatch && upperMethod === 'PATCH') {
    const user = requireLocalAuth(db);
    const order = db.orders.find((o) => o.id === orderStatusMatch[1]);
    if (!order) throw new Error('ऑर्डर नहीं मिला / Order not found');
    const isDeliveryWorker =
      user.employeeCategory === 'delivery_partner' ||
      user.employeeCategory === 'cycle_rider' ||
      user.employeeCategory === 'divyang_tricycle_delivery' ||
      user.employeeCategory === 'thela_delivery';
    const canUpdate =
      user.role === 'master_admin' ||
      user.role === 'sub_admin' ||
      order.shopkeeperId === user.id ||
      order.deliveryPartnerId === user.id ||
      (isDeliveryWorker && order.deliveryMethod === 'delivery_partner');
    if (!canUpdate) throw new Error('अनुमति नहीं है / Forbidden');

    const { status, note, deliveryMethod, confirmPayment, transactionId } = body || {};
    const allowed: OrderStatus[] = [
      'placed',
      'accepted',
      'preparing',
      'out_for_delivery',
      'on_the_way',
      'delivered',
      'cancelled',
    ];
    const now = new Date().toISOString();
    if (deliveryMethod === 'shopkeeper_self' || deliveryMethod === 'delivery_partner') {
      order.deliveryMethod = deliveryMethod;
    }
    if (isDeliveryWorker && !order.deliveryPartnerId) {
      order.deliveryPartnerId = user.id;
      order.deliveryPartnerName = user.name;
    }
    if (status && allowed.includes(status)) {
      order.status = status;
      order.timeline.push({
        status,
        at: now,
        note: typeof note === 'string' && note.trim() ? note.trim().slice(0, 140) : `${user.name} द्वारा अपडेट`,
      });
    }
    if (
      confirmPayment &&
      (order.paymentMethod === 'cod' || order.paymentMethod === 'upi_on_delivery' || order.paymentMethod === 'upi_direct')
    ) {
      order.paymentStatus = 'confirmed_at_delivery';
      order.collectedAmount = order.totalAmount;
      order.transactionId =
        typeof transactionId === 'string' && transactionId.trim()
          ? transactionId.trim().slice(0, 60)
          : order.transactionId && !order.transactionId.includes('PENDING')
          ? order.transactionId
          : `${order.paymentMethod === 'cod' ? 'COD' : 'UPI'}-${Date.now().toString().slice(-6)}`;
      order.settlementStatus =
        order.paymentMethod === 'upi_direct'
          ? 'settled'
          : order.deliveryMethod === 'delivery_partner'
          ? 'pending_settlement'
          : 'settled';
      db.ledger.unshift({
        id: generateId('led'),
        userId:
          order.paymentMethod === 'upi_direct'
            ? order.shopkeeperId
            : order.deliveryMethod === 'delivery_partner'
            ? order.deliveryPartnerId || user.id
            : order.shopkeeperId,
        userName:
          order.paymentMethod === 'upi_direct'
            ? order.shopName
            : order.deliveryMethod === 'delivery_partner'
            ? order.deliveryPartnerName || user.name
            : order.shopName,
        direction: 'received',
        amount: order.totalAmount,
        method:
          order.paymentMethod === 'cod'
            ? 'COD'
            : order.paymentMethod === 'upi_direct'
            ? 'Direct UPI / QR'
            : 'UPI on Delivery',
        transactionId: order.transactionId,
        counterparty: `${order.customerName} (${order.receiptNo})`,
        note: `भुगतान पुष्टि (${order.paymentMethod.toUpperCase()})`,
        isDemoMode: true,
        createdAt: now,
      });
    }
    order.updatedAt = now;
    saveLocalDb(db);
    await flushPendingCloudSync();
    return { order: sanitizeOrderForViewer(order, user, db.users) } as T;
  }

  const settleMatch = pathname.match(/^\/api\/orders\/([^/]+)\/settle$/);
  if (settleMatch && upperMethod === 'POST') {
    const user = requireLocalAuth(db);
    const order = db.orders.find((o) => o.id === settleMatch[1]);
    if (!order) throw new Error('ऑर्डर नहीं मिला');
    const canSettle =
      user.role === 'master_admin' ||
      user.role === 'sub_admin' ||
      order.shopkeeperId === user.id ||
      order.deliveryPartnerId === user.id;
    if (!canSettle) throw new Error('अनुमति नहीं है');

    const now = new Date().toISOString();
    const txnId = `SETL-${Date.now().toString().slice(-6)}`;
    order.settlementStatus = 'settled';
    order.settlementTxnId = txnId;
    order.settledAt = now;
    order.updatedAt = now;
    db.ledger.unshift({
      id: generateId('led'),
      userId: order.shopkeeperId,
      userName: order.shopName,
      direction: 'settlement',
      amount: order.subtotal,
      method: order.paymentMethod === 'cod' ? 'COD Settlement' : 'UPI Settlement',
      transactionId: txnId,
      counterparty: `${order.deliveryPartnerName || 'डिलीवरी पार्टनर'} → ${order.shopName}`,
      note: `ऑर्डर ${order.receiptNo} की राशि दुकानदार को सेटल की गई (0% कमीशन)`,
      isDemoMode: true,
      createdAt: now,
    });
    addAudit(
      db,
      { id: user.id, name: user.name, role: user.role },
      'COD_SETTLED',
      `ऑर्डर ${order.receiptNo} का ₹${order.subtotal} सेटलमेंट पूर्ण (Txn: ${txnId})`,
      order.id
    );
    saveLocalDb(db);
    return { order: sanitizeOrderForViewer(order, user, db.users) } as T;
  }

  // --- Bookings ---
  if (pathname === '/api/bookings' && upperMethod === 'GET') {
    const user = requireLocalAuth(db);
    const realBookings = db.bookings.filter((b) => !b.isDirectChat);
    const visible =
      user.role === 'master_admin' || user.role === 'sub_admin'
        ? realBookings
        : user.role === 'customer'
        ? realBookings.filter((b) => b.customerId === user.id)
        : realBookings.filter((b) => b.providerId === user.id || b.customerId === user.id);
    return {
      bookings: sortLatestFirst(visible).map((b) => sanitizeBookingForViewer(b, user, db.users)),
    } as T;
  }

  if (pathname === '/api/bookings' && upperMethod === 'POST') {
    const user = requireLocalAuth(db);
    const { providerId, serviceSummary, scheduledDate, notes, paymentMethod, quotedFee } = body || {};
    const accountMob = normalizeOrderMobile(user.mobile);
    if (!accountMob) {
      throw new Error(
        'बुकिंग करने के लिए आपके खाते में 10 अंकों का मान्य मोबाइल नंबर दर्ज होना अनिवार्य है। बिना मोबाइल नंबर वाले खाते से बुकिंग नहीं हो सकती / Your account must have a valid 10-digit mobile number to make a booking.'
      );
    }
    const provider = db.users.find((u) => u.id === providerId && u.role === 'employee' && u.status === 'active');
    if (!provider || !provider.employeeCategory) {
      throw new Error('सेवा प्रदाता उपलब्ध नहीं है / Provider not found');
    }
    const now = new Date().toISOString();
    const fallbackFee =
      typeof quotedFee === 'number' && Number.isFinite(quotedFee) && quotedFee >= 0
        ? Math.round(quotedFee)
        : provider.employeeCategory === 'shopkeeper'
        ? provider.serviceProfile?.rateAmount || 0
        : provider.serviceProfile?.rateAmount || 100;
    const booking: ServiceBooking = {
      id: generateId('bk'),
      bookingNo: `BK-${Math.floor(10000 + Math.random() * 89999)}`,
      customerId: user.id,
      customerName: user.name,
      customerMobile: accountMob,
      customerAddress: user.address,
      providerId: provider.id,
      providerName: provider.shopProfile?.shopName || provider.name,
      providerCategory: provider.employeeCategory,
      serviceSummary: String(
        serviceSummary ||
          provider.serviceProfile?.serviceTitle ||
          provider.shopProfile?.shopName ||
          'सेवा बुकिंग'
      ).slice(0, 140),
      scheduledDate: String(scheduledDate || new Date().toISOString().slice(0, 10)),
      notes: typeof notes === 'string' ? notes.slice(0, 240) : '',
      quotedFee: fallbackFee,
      paymentMethod: paymentMethod === 'upi_on_delivery' ? 'upi_on_delivery' : 'cod',
      paymentStatus: 'pending',
      status: 'requested',
      createdAt: now,
      updatedAt: now,
    };
    db.bookings.unshift(booking);
    saveLocalDb(db);
    await flushPendingCloudSync();
    void triggerServerPushNotification({
      event: 'new_booking',
      bookingId: booking.id,
      actorId: booking.customerId,
    });
    return { booking } as T;
  }

  const bookingMatch = pathname.match(/^\/api\/bookings\/([^/]+)(?:\/status)?$/);
  if (bookingMatch && upperMethod === 'PATCH') {
    const user = requireLocalAuth(db);
    const booking = db.bookings.find((b) => b.id === bookingMatch[1]);
    if (!booking) throw new Error('बुकिंग नहीं मिली');
    if (booking.providerId !== user.id && booking.customerId !== user.id && user.role !== 'master_admin') {
      throw new Error('अनुमति नहीं है');
    }
    const { status, confirmPayment } = body || {};
    const now = new Date().toISOString();
    if (['requested', 'accepted', 'in_progress', 'completed', 'cancelled'].includes(status)) {
      booking.status = status;
    }
    if (confirmPayment) {
      booking.paymentStatus = 'confirmed_at_delivery';
      booking.transactionId = `SRV-${Date.now().toString().slice(-6)}`;
      db.ledger.unshift({
        id: generateId('led'),
        userId: booking.providerId,
        userName: booking.providerName,
        direction: 'received',
        amount: booking.quotedFee,
        method: booking.paymentMethod === 'cod' ? 'Cash' : 'UPI',
        transactionId: booking.transactionId,
        counterparty: `${booking.customerName} (${booking.bookingNo})`,
        note: `सेवा भुगतान प्राप्त: ${booking.serviceSummary}`,
        isDemoMode: true,
        createdAt: now,
      });
    }
    booking.updatedAt = now;
    saveLocalDb(db);
    await flushPendingCloudSync();
    if (status === 'completed') {
      void triggerServerPushNotification({
        event: 'booking_completed',
        bookingId: booking.id,
        actorId: user.id,
      });
    }
    return { booking: sanitizeBookingForViewer(booking, user, db.users) } as T;
  }

  // --- Direct Shop / Provider Chat Threads (List & Read) ---
  if (pathname === '/api/chat/shop-threads' && upperMethod === 'GET') {
    const user = requireLocalAuth(db);
    const threads = db.bookings
      .filter((b) => b.isDirectChat)
      .filter(
        (b) =>
          user.role === 'master_admin' ||
          user.role === 'sub_admin' ||
          b.customerId === user.id ||
          b.providerId === user.id
      )
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
      .map((b) => ({
        id: b.id,
        customerId: b.customerId,
        customerName: b.customerName,
        providerId: b.providerId,
        providerName: b.providerName,
        shopName: b.shopName || b.providerName,
        chatMessages: Array.isArray(b.chatMessages) ? b.chatMessages : [],
        updatedAt: b.updatedAt,
      }));
    return { threads } as T;
  }

  const shopChatReadMatch = pathname.match(/^\/api\/chat\/shop\/([^/]+)$/);
  if (shopChatReadMatch && upperMethod === 'GET') {
    const user = requireLocalAuth(db);
    const threadId = shopChatReadMatch[1];
    const thread = db.bookings.find((b) => b.id === threadId && b.isDirectChat);
    if (!thread) {
      return { chatMessages: [] } as T;
    }
    const isAllowed =
      thread.customerId === user.id ||
      thread.providerId === user.id ||
      user.role === 'master_admin' ||
      user.role === 'sub_admin';
    if (!isAllowed) {
      throw new Error('इस चैट की अनुमति नहीं है / Not authorized for this chat');
    }
    return { chatMessages: Array.isArray(thread.chatMessages) ? thread.chatMessages : [] } as T;
  }

  // --- In-App Order, Booking & Direct Shop Chat (Customer <-> Shopkeeper / Service Provider) ---
  const chatMatch = pathname.match(/^\/api\/chat\/(order|booking|shop)\/([^/]+)$/);
  if (chatMatch && upperMethod === 'POST') {
    const user = requireLocalAuth(db);
    const kind = chatMatch[1] as 'order' | 'booking' | 'shop';
    const targetId = chatMatch[2];
    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 600) : '';
    const rawImage =
      typeof body?.imageData === 'string' && body.imageData.startsWith('data:image/')
        ? body.imageData
        : '';
    if (rawImage.length > 450_000) {
      throw new Error('फ़ोटो का आकार बहुत बड़ा है, कृपया दूसरी फ़ोटो चुनें / Photo is too large');
    }
    if (!text && !rawImage) {
      throw new Error('कृपया संदेश लिखें या फ़ोटो चुनें / Please enter a message or photo');
    }

    const now = new Date().toISOString();
    const msg: ChatMessage = {
      id: generateId('msg'),
      senderId: user.id,
      senderName:
        user.role === 'employee'
          ? user.shopProfile?.shopName || user.serviceProfile?.serviceTitle || user.name
          : user.name,
      senderRole: user.role,
      text,
      ...(rawImage ? { imageData: rawImage } : {}),
      createdAt: now,
    };

    if (kind === 'order') {
      const order = db.orders.find((o) => o.id === targetId);
      if (!order) throw new Error('ऑर्डर नहीं मिला / Order not found');
      const isAllowed =
        order.customerId === user.id ||
        order.shopkeeperId === user.id ||
        order.deliveryPartnerId === user.id ||
        user.role === 'master_admin' ||
        user.role === 'sub_admin';
      if (!isAllowed) {
        throw new Error('इस ऑर्डर चैट की अनुमति नहीं है / Not authorized for this order chat');
      }
      const nextMsgs = [...(Array.isArray(order.chatMessages) ? order.chatMessages : []), msg].slice(-200);
      order.chatMessages = nextMsgs;
      order.updatedAt = now;
      saveLocalDb(db);
      await flushPendingCloudSync();
      return { message: msg, chatMessages: nextMsgs } as T;
    } else if (kind === 'booking') {
      const booking = db.bookings.find((b) => b.id === targetId);
      if (!booking) throw new Error('बुकिंग नहीं मिली / Booking not found');
      const isAllowed =
        booking.customerId === user.id ||
        booking.providerId === user.id ||
        user.role === 'master_admin' ||
        user.role === 'sub_admin';
      if (!isAllowed) {
        throw new Error('इस बुकिंग चैट की अनुमति नहीं है / Not authorized for this booking chat');
      }
      const nextMsgs = [...(Array.isArray(booking.chatMessages) ? booking.chatMessages : []), msg].slice(-200);
      booking.chatMessages = nextMsgs;
      booking.updatedAt = now;
      saveLocalDb(db);
      await flushPendingCloudSync();
      return { message: msg, chatMessages: nextMsgs } as T;
    } else {
      // Direct Shop / Provider Inquiry Chat (persisted in bookings collection with isDirectChat: true)
      let thread = db.bookings.find((b) => b.id === targetId);
      if (!thread) {
        const partnerId = typeof body?.partnerId === 'string' ? body.partnerId : '';
        const customerId = typeof body?.customerId === 'string' ? body.customerId : user.id;
        const partner = db.users.find((u) => u.id === partnerId);
        const customer = db.users.find((u) => u.id === customerId) || user;
        if (!partner) {
          throw new Error('दुकान / सेवा प्रदाता नहीं मिला / Shop or provider not found');
        }
        const isAllowedCreate =
          user.id === customerId ||
          user.id === partnerId ||
          user.role === 'master_admin' ||
          user.role === 'sub_admin';
        if (!isAllowedCreate) {
          throw new Error('इस चैट की अनुमति नहीं है / Not authorized for this chat');
        }
        const shopLabel =
          partner.shopProfile?.shopName || partner.serviceProfile?.serviceTitle || partner.name;
        thread = {
          id: targetId,
          bookingNo: `CHAT-${Math.floor(10000 + Math.random() * 89999)}`,
          customerId: customer.id,
          customerName: customer.name,
          customerMobile: customer.mobile,
          customerAddress: customer.address,
          providerId: partner.id,
          providerName: shopLabel,
          providerCategory: partner.employeeCategory || 'shopkeeper',
          serviceSummary: shopLabel,
          scheduledDate: now.slice(0, 10),
          notes: '',
          quotedFee: 0,
          paymentMethod: 'cod',
          paymentStatus: 'pending',
          status: 'requested',
          isDirectChat: true,
          shopName: shopLabel,
          chatMessages: [],
          createdAt: now,
          updatedAt: now,
        };
        db.bookings.unshift(thread);
      } else {
        const isAllowed =
          thread.customerId === user.id ||
          thread.providerId === user.id ||
          user.role === 'master_admin' ||
          user.role === 'sub_admin';
        if (!isAllowed) {
          throw new Error('इस दुकान चैट की अनुमति नहीं है / Not authorized for this shop chat');
        }
      }
      const nextMsgs = [...(Array.isArray(thread.chatMessages) ? thread.chatMessages : []), msg].slice(-200);
      thread.chatMessages = nextMsgs;
      thread.updatedAt = now;
      saveLocalDb(db);
      await flushPendingCloudSync();
      return { message: msg, chatMessages: nextMsgs } as T;
    }
  }

  // --- Salon & CSC Tokens ---
  if (pathname === '/api/tokens' && upperMethod === 'GET') {
    const user = requireLocalAuth(db);
    const visible =
      user.role === 'master_admin' || user.role === 'sub_admin'
        ? db.tokens
        : db.tokens.filter((tk) => tk.customerId === user.id || tk.targetId === user.id);
    return { tokens: visible } as T;
  }

  if (pathname === '/api/tokens' && upperMethod === 'POST') {
    const user = requireLocalAuth(db);
    const { targetId, serviceNote } = body || {};
    const target = db.users.find((u) => u.id === targetId && u.role === 'employee' && u.status === 'active');
    if (!target) throw new Error('सैलून या CSC सेंटर नहीं मिला / Salon or CSC Center not found');
    const kind = getSalonOrCscKind(target);
    if (!kind) throw new Error('टोकन सुविधा केवल सैलून / ब्यूटी पार्लर और CSC सेंटर के लिए है');
    if (target.id === user.id) throw new Error('आप अपने ही सेंटर से टोकन नहीं ले सकते');

    const todayDate = getTodayIstDate();
    const todayTokens = db.tokens.filter((tk) => tk.targetId === target.id && tk.tokenDate === todayDate);
    const localMaxTokenNumber =
      todayTokens.length > 0 ? Math.max(...todayTokens.map((tk) => tk.tokenNumber)) : 0;
    const nextNumber = localMaxTokenNumber + 1;
    const now = new Date().toISOString();

    const draftToken: QueueToken = {
      id: generateId('tkn'),
      tokenNumber: nextNumber,
      tokenDate: todayDate,
      targetId: target.id,
      targetName: target.shopProfile?.shopName || target.serviceProfile?.serviceTitle || target.name,
      targetKind: kind,
      customerId: user.id,
      customerName: user.name,
      serviceNote: typeof serviceNote === 'string' && serviceNote.trim() ? serviceNote.trim().slice(0, 120) : undefined,
      status: 'waiting',
      createdAt: now,
      updatedAt: now,
    };

    const txTokenResult = await allocateQueueTokenWithTransaction({
      token: draftToken,
      localMaxTokenNumber,
    });
    const token = txTokenResult.token;
    db.tokens.unshift(token);
    if (txTokenResult.committedInCloud && lastSyncedCloudSnapshot) {
      const clonedToken = JSON.parse(JSON.stringify(token)) as QueueToken;
      if (!lastSyncedCloudSnapshot.tokens.some((tk) => tk.id === clonedToken.id)) {
        lastSyncedCloudSnapshot.tokens.unshift(clonedToken);
      }
    }
    saveLocalDb(db);
    return { token, queueSummary: buildTokenQueueSummary(db, target.id) } as T;
  }

  const tokenStatusMatch = pathname.match(/^\/api\/tokens\/([^/]+)\/status$/);
  if (tokenStatusMatch && upperMethod === 'PATCH') {
    const user = requireLocalAuth(db);
    const token = db.tokens.find((tk) => tk.id === tokenStatusMatch[1]);
    if (!token) throw new Error('टोकन नहीं मिला / Token not found');
    const isOwner = token.targetId === user.id;
    const isCustomer = token.customerId === user.id;
    const isAdmin = user.role === 'master_admin' || user.role === 'sub_admin';
    const nextStatus = body?.status as TokenStatus;
    if (!['waiting', 'called', 'completed', 'cancelled'].includes(nextStatus)) {
      throw new Error('अमान्य टोकन स्थिति');
    }
    if (!isOwner && !isAdmin && !(isCustomer && nextStatus === 'cancelled')) {
      throw new Error('अनुमति नहीं है / Forbidden');
    }
    token.status = nextStatus;
    token.updatedAt = new Date().toISOString();
    saveLocalDb(db);
    return { token, queueSummary: buildTokenQueueSummary(db, token.targetId) } as T;
  }

  // --- Ledger ---
  if (pathname === '/api/ledger' && upperMethod === 'GET') {
    const user = requireLocalAuth(db);
    const entries =
      user.role === 'master_admin' || user.role === 'sub_admin'
        ? db.ledger
        : db.ledger.filter((l) => l.userId === user.id);
    return { ledger: entries } as T;
  }

  if (pathname === '/api/ledger' && upperMethod === 'POST') {
    const user = requireLocalAuth(db);
    const { direction, amount, method: payMethod, counterparty, note, transactionId } = body || {};
    const cleanedAmt = typeof amount === 'number' ? amount : Number(String(amount ?? '').replace(/[^\d.]/g, ''));
    if (!Number.isFinite(cleanedAmt) || cleanedAmt <= 0 || cleanedAmt > 10_000_000) {
      throw new Error('कृपया सही राशि (₹1 या अधिक) दर्ज करें / Enter a valid positive amount');
    }
    const now = new Date().toISOString();
    const resolvedDirection = ['received', 'sent', 'subscription', 'settlement'].includes(direction)
      ? direction
      : 'received';
    let cleanTxId: string;
    if (resolvedDirection === 'subscription') {
      const normalizedUtr = normalizeUtr(transactionId);
      if (!isValidUtrNumber(normalizedUtr)) {
        throw new Error(
          'कृपया भुगतान के बाद 10 से 24 अंकों/अक्षरों का मान्य UTR / Transaction ID दर्ज करें (कम से कम 8 अंक आवश्यक) / Enter a valid UTR / Transaction ID after payment'
        );
      }
      const duplicateOtherUser = db.ledger.some(
        (l) =>
          l.direction === 'subscription' &&
          l.userId !== user.id &&
          normalizeUtr(l.transactionId).toUpperCase() === normalizedUtr.toUpperCase()
      );
      if (duplicateOtherUser) {
        throw new Error(
          'यह UTR नंबर पहले ही किसी अन्य खाते में उपयोग हो चुका है — कृपया अपना सही UTR नंबर लिखें / This UTR has already been used'
        );
      }
      cleanTxId = normalizedUtr.slice(0, 40);
    } else {
      cleanTxId =
        typeof transactionId === 'string' && transactionId.trim()
          ? transactionId.trim().slice(0, 40)
          : `UPI-${Date.now().toString().slice(-6)}`;
    }
    const entry: PaymentLedgerEntry = {
      id: generateId('led'),
      userId: user.id,
      userName: user.name,
      direction: resolvedDirection,
      amount: Math.round(cleanedAmt),
      method: String(payMethod || 'UPI / QR').slice(0, 40),
      transactionId: cleanTxId,
      counterparty: String(counterparty || 'स्थानीय लेन-देन').slice(0, 80),
      note: String(note || '').slice(0, 160),
      isDemoMode: false,
      createdAt: now,
    };
    db.ledger.unshift(entry);
    if (entry.direction === 'subscription') {
      const nextMonth = new Date();
      nextMonth.setDate(nextMonth.getDate() + 30);
      user.subscriptionValidUntil = nextMonth.toISOString().slice(0, 10);
      addAudit(
        db,
        { id: user.id, name: user.name, role: user.role },
        'SUBSCRIPTION_RECORDED',
        `कर्मचारी सदस्यता भुगतान दर्ज: ₹${entry.amount} (${entry.method} · ${entry.transactionId})`,
        user.id
      );
    }
    saveLocalDb(db);
    setActiveLocalUser(user);
    return { entry, user: sanitizeSelfOrAdminUser(user) } as T;
  }

  // --- Complaints ---
  if (pathname === '/api/complaints' && upperMethod === 'GET') {
    const user = requireLocalAuth(db);
    const items =
      user.role === 'master_admin' || user.role === 'sub_admin'
        ? db.complaints
        : db.complaints.filter((c) => c.userId === user.id);
    return { complaints: items } as T;
  }

  if (pathname === '/api/complaints' && upperMethod === 'POST') {
    const user = requireLocalAuth(db);
    const { subject, details, orderOrBookingId } = body || {};
    if (!subject || typeof subject !== 'string' || subject.trim().length < 3) {
      throw new Error('कृपया शिकायत का विषय लिखें');
    }
    const now = new Date().toISOString();
    const complaint: Complaint = {
      id: generateId('cmp'),
      userId: user.id,
      userName: user.name,
      userMobile: user.mobile,
      orderOrBookingId: typeof orderOrBookingId === 'string' ? orderOrBookingId.slice(0, 40) : undefined,
      subject: subject.trim().slice(0, 100),
      details: String(details || '').slice(0, 500),
      status: 'open',
      createdAt: now,
      updatedAt: now,
    };
    db.complaints.unshift(complaint);
    saveLocalDb(db);
    return { complaint } as T;
  }

  // --- Admin Overview ---
  if (pathname === '/api/admin/overview' && upperMethod === 'GET') {
    const admin = requireLocalAdmin(db);
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const monthStr = now.toISOString().slice(0, 7);
    const yearStr = now.toISOString().slice(0, 4);

    const realAdminBookings = db.bookings.filter((b) => !b.isDirectChat);
    const calcStats = (prefix: string) => {
      const matchedOrders = db.orders.filter((o) => o.createdAt.startsWith(prefix));
      const matchedBookings = realAdminBookings.filter((b) => b.createdAt.startsWith(prefix));
      return {
        orderCount: matchedOrders.length,
        orderVolume: matchedOrders.reduce((s, o) => s + o.totalAmount, 0),
        bookingCount: matchedBookings.length,
        commissionEarned: 0,
      };
    };

    const allIndiaUsers =
      admin.role === 'master_admin'
        ? db.users
            .filter((u) => u.role !== 'master_admin')
            .map(sanitizeSelfOrAdminUser)
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        : [];

    return {
      users: allIndiaUsers,
      categories: db.categories,
      categoryRequests: db.categoryRequests,
      products: db.products,
      orders: db.orders,
      bookings: realAdminBookings,
      ledger: db.ledger,
      complaints: db.complaints,
      subscriptionConfig: db.subscriptionConfig,
      auditLogs: db.auditLogs,
      masterAdminBank: admin.role === 'master_admin' ? db.masterAdminBank || null : null,
      masterAdminFinance: admin.role === 'master_admin' ? buildMasterAdminFinance(db) : null,
      analytics: {
        daily: calcStats(todayStr),
        monthly: calcStats(monthStr),
        yearly: calcStats(yearStr),
        pendingCodSettlements: db.orders.filter((o) => o.settlementStatus === 'pending_settlement').length,
        pendingCodAmount: db.orders
          .filter((o) => o.settlementStatus === 'pending_settlement')
          .reduce((s, o) => s + o.subtotal, 0),
      },
    } as T;
  }

  // --- Master Admin Bank Account ---
  if (pathname === '/api/admin/bank-account' && upperMethod === 'PUT') {
    const admin = requireLocalAdmin(db);
    if (admin.role !== 'master_admin') {
      throw new Error('केवल Master Admin अपना बैंक खाता जोड़ या बदल सकते हैं');
    }
    const {
      accountHolder,
      bankName,
      accountNumber,
      ifsc,
      branchName,
      notes,
      upiId,
      qrImage,
    } = body || {};

    const cleanHolder = typeof accountHolder === 'string' ? accountHolder.trim().slice(0, 100) : '';
    const cleanBank = typeof bankName === 'string' ? bankName.trim().slice(0, 100) : '';
    const cleanAccount = typeof accountNumber === 'string' ? accountNumber.replace(/\D/g, '').trim() : '';
    const cleanIfsc = typeof ifsc === 'string' ? ifsc.replace(/\s+/g, '').trim().toUpperCase() : '';
    const cleanBranch = typeof branchName === 'string' ? branchName.trim().slice(0, 120) : '';
    const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 240) : '';
    const cleanUpi = typeof upiId === 'string' ? upiId.replace(/\s+/g, '').trim().slice(0, 100) : '';

    let validatedQr = db.masterAdminBank?.qrImage;
    if (qrImage === '') {
      validatedQr = undefined;
    } else if (typeof qrImage === 'string' && qrImage.trim()) {
      if (!isValidImageUrl(qrImage)) {
        throw new Error('अमान्य QR कोड इमेज फ़ॉर्मेट / Invalid QR code image format');
      }
      validatedQr = qrImage.trim();
    }

    if (!cleanAccount && !cleanUpi && !validatedQr) {
      throw new Error('कृपया बैंक खाता नंबर, UPI ID या QR कोड में से कम से कम एक जोड़ें / Enter Bank Account, UPI ID, or QR code');
    }
    if (cleanAccount && !/^\d{6,20}$/.test(cleanAccount)) {
      throw new Error('कृपया सही बैंक खाता नंबर (6 से 20 अंक) लिखें / Enter valid account number (6–20 digits)');
    }
    if (cleanIfsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
      throw new Error('कृपया सही 11-अक्षर का IFSC कोड लिखें / Enter valid 11-character IFSC code');
    }
    if (cleanUpi && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,}$/.test(cleanUpi)) {
      throw new Error('कृपया सही UPI ID लिखें (जैसे name@upi) / Enter valid UPI ID');
    }

    const hadExisting = Boolean(
      db.masterAdminBank?.accountNumber || db.masterAdminBank?.upiId || db.masterAdminBank?.qrImage
    );
    const updated: BankUpiDetails = {
      accountHolder: cleanHolder || admin.name,
      bankName: cleanBank || undefined,
      accountNumber: cleanAccount || undefined,
      ifsc: cleanIfsc || undefined,
      branchName: cleanBranch || undefined,
      notes: cleanNotes || undefined,
      upiId: cleanUpi || undefined,
      qrImage: validatedQr,
      updatedAt: new Date().toISOString(),
    };

    db.masterAdminBank = updated;
    const maskedNew = maskAccountNumber(cleanAccount);
    addAudit(
      db,
      { id: admin.id, name: admin.name, role: admin.role },
      hadExisting ? 'MASTER_ADMIN_BANK_UPDATED' : 'MASTER_ADMIN_BANK_ADDED',
      `Master Admin बैंक/UPI ${hadExisting ? 'बदला गया' : 'जोड़ा गया'}: ${cleanBank || 'UPI'} (${maskedNew}${cleanUpi ? `, UPI: ${cleanUpi}` : ''})`,
      'master_admin_bank'
    );
    saveLocalDb(db);
    return { masterAdminBank: updated, auditLogs: db.auditLogs } as T;
  }

  // --- Master Admin Direct Received Payment ---
  if (pathname === '/api/admin/received-payments' && upperMethod === 'POST') {
    const admin = requireLocalAdmin(db);
    if (admin.role !== 'master_admin') {
      throw new Error('केवल Master Admin प्राप्त राशि का रिकॉर्ड दर्ज कर सकते हैं');
    }
    const { payerName, payerMobile, amount, method: payMethod, referenceNo, note } = body || {};
    const cleanPayer = typeof payerName === 'string' && payerName.trim() ? payerName.trim().slice(0, 100) : 'सीधी प्राप्ति';
    const numAmount = typeof amount === 'number' ? amount : Number(String(amount ?? '').replace(/[^\d.]/g, ''));
    const cleanMethod = typeof payMethod === 'string' && payMethod.trim() ? payMethod.trim().slice(0, 40) : 'UPI';
    const cleanRef =
      typeof referenceNo === 'string' && referenceNo.trim()
        ? referenceNo.trim().slice(0, 60)
        : `REC-${Date.now().toString(36).toUpperCase()}`;
    const cleanNote =
      typeof note === 'string' && note.trim()
        ? note.trim().slice(0, 200)
        : 'Master Admin द्वारा प्राप्त राशि दर्ज';
    const cleanMobile = typeof payerMobile === 'string' ? payerMobile.replace(/\D/g, '').slice(0, 10) : '';

    if (!Number.isFinite(numAmount) || numAmount < 1 || numAmount > 10_000_000) {
      throw new Error('कृपया सही राशि (₹1 या अधिक) लिखें / Enter a valid positive amount');
    }

    const entry: MasterAdminReceiptRecord = {
      id: generateId('marec'),
      source: 'direct_receipt',
      payerName: cleanPayer,
      payerMobile: cleanMobile || undefined,
      amount: Math.round(numAmount),
      method: cleanMethod,
      referenceNo: cleanRef,
      note: cleanNote,
      receivedAt: new Date().toISOString(),
    };
    db.masterAdminReceipts.unshift(entry);
    addAudit(
      db,
      { id: admin.id, name: admin.name, role: admin.role },
      'MASTER_ADMIN_PAYMENT_RECEIVED',
      `प्राप्त राशि दर्ज: ₹${entry.amount} (${entry.payerName} · ${entry.method} · Ref: ${entry.referenceNo})`,
      entry.id
    );
    saveLocalDb(db);
    return {
      receipt: entry,
      masterAdminFinance: buildMasterAdminFinance(db),
      auditLogs: db.auditLogs,
    } as T;
  }

  // --- Create Limited Sub-Admin ---
  if (pathname === '/api/admin/sub-admins' && upperMethod === 'POST') {
    const admin = requireLocalAdmin(db);
    if (admin.role !== 'master_admin') {
      throw new Error('केवल Master Admin नए सीमित Admin जोड़ सकते हैं');
    }
    const { name, mobile, pin, permissions } = body || {};
    if (!name || !isValidMobile(mobile) || !isValidPin(pin)) {
      throw new Error('सही नाम, 10-अंक मोबाइल और 4-अंक PIN डालें');
    }
    if (db.users.some((u) => u.mobile === mobile.trim())) {
      throw new Error('यह मोबाइल नंबर पहले से पंजीकृत है');
    }
    const sec = await hashLocalPin(pin.trim());
    const sub: LocalStoredUser = {
      id: generateId('subadmin'),
      name: String(name).trim().slice(0, 80),
      mobile: mobile.trim(),
      role: 'sub_admin',
      status: 'active',
      address: { state: '', district: '', city: '', village: '' },
      subAdminPermissions: Array.isArray(permissions) ? permissions.map(String) : ['complaints', 'categories'],
      createdAt: new Date().toISOString(),
      pinHash: sec.hash,
      pinSalt: sec.salt,
    };
    db.users.push(sub);
    addAudit(
      db,
      { id: admin.id, name: admin.name, role: 'master_admin' },
      'SUB_ADMIN_CREATED',
      `सीमित Admin बनाया गया: ${sub.name} (${sub.mobile})`
    );
    saveLocalDb(db);
    return { subAdmin: sanitizeSelfOrAdminUser(sub) } as T;
  }

  // --- User PIN Reset ---
  const resetPinMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/reset-pin$/);
  if (resetPinMatch && upperMethod === 'POST') {
    const admin = requireLocalAdmin(db);
    if (admin.role !== 'master_admin') {
      throw new Error('केवल Master Admin पासवर्ड रीसेट कर सकते हैं');
    }
    const { newPin } = body || {};
    if (!isValidPin(newPin)) {
      throw new Error('नया पासवर्ड ठीक 4 अंकों का होना चाहिए / New PIN must be 4 digits');
    }
    const target = db.users.find((u) => u.id === resetPinMatch[1] && u.role !== 'master_admin');
    if (!target) throw new Error('यूज़र नहीं मिला');
    const sec = await hashLocalPin(newPin.trim());
    target.pinHash = sec.hash;
    target.pinSalt = sec.salt;
    addAudit(
      db,
      { id: admin.id, name: admin.name, role: admin.role },
      'USER_PIN_RESET',
      `${target.name} (${target.mobile}) का 4-अंक पासवर्ड Master Admin द्वारा रीसेट किया गया`,
      target.id
    );
    saveLocalDb(db);
    return { ok: true } as T;
  }

  // --- User Status ---
  const userStatusMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/status$/);
  if (userStatusMatch && upperMethod === 'PATCH') {
    const admin = requireLocalAdmin(db);
    if (admin.role !== 'master_admin') {
      throw new Error('केवल Master Admin खाता स्थिति बदल सकते हैं');
    }
    const { status } = body || {};
    const allowed: AccountStatus[] = ['active', 'suspended', 'blocked'];
    if (!allowed.includes(status)) throw new Error('अमान्य स्थिति');
    const target = db.users.find((u) => u.id === userStatusMatch[1] && u.role !== 'master_admin');
    if (!target) throw new Error('यूज़र नहीं मिला');
    target.status = status;
    if (status === 'active' && target.role === 'employee') {
      if (target.shopProfile) {
        target.shopProfile.isOpen = true;
      } else if (target.employeeCategory === 'shopkeeper') {
        target.shopProfile = {
          shopName: `${target.name} स्टोर`,
          categoryId: 'kirana',
          openTime: '08:00',
          closeTime: '21:00',
          deliveryArea: target.address.village || target.address.city || 'आसपास का क्षेत्र',
          codEnabled: true,
          isOpen: true,
          description: '',
        };
      }
      if (target.serviceProfile) {
        target.serviceProfile.availability = 'available';
      }
      if (!isEmployeeVisibleInListings(target, db)) {
        target.subscriptionFreeOverride = true;
      }
    }
    addAudit(
      db,
      { id: admin.id, name: admin.name, role: admin.role },
      'ACCOUNT_STATUS_CHANGED',
      `${target.name} (${target.mobile}) की स्थिति बदलकर "${status}" की गई`,
      target.id
    );
    saveLocalDb(db);
    return {
      user: sanitizeSelfOrAdminUser(target),
      isLive: target.role === 'employee' ? isEmployeeVisibleInListings(target, db) : target.status === 'active',
    } as T;
  }

  // --- User Subscription Override ---
  const userSubMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/subscription$/);
  if (userSubMatch && upperMethod === 'PATCH') {
    const admin = requireLocalAdmin(db);
    const target = db.users.find((u) => u.id === userSubMatch[1] && u.role === 'employee');
    if (!target) throw new Error('कर्मचारी नहीं मिला');
    const { subscriptionFreeOverride, subscriptionValidUntil } = body || {};
    if (typeof subscriptionFreeOverride === 'boolean') {
      target.subscriptionFreeOverride = subscriptionFreeOverride;
      if (subscriptionFreeOverride) {
        target.status = 'active';
        if (target.shopProfile) {
          target.shopProfile.isOpen = true;
        } else if (target.employeeCategory === 'shopkeeper') {
          target.shopProfile = {
            shopName: `${target.name} स्टोर`,
            categoryId: 'kirana',
            openTime: '08:00',
            closeTime: '21:00',
            deliveryArea: target.address.village || target.address.city || 'आसपास का क्षेत्र',
            codEnabled: true,
            isOpen: true,
            description: '',
          };
        }
        if (target.serviceProfile) {
          target.serviceProfile.availability = 'available';
        }
      }
    }
    if (typeof subscriptionValidUntil === 'string' && subscriptionValidUntil.trim()) {
      target.subscriptionValidUntil = subscriptionValidUntil.trim().slice(0, 20);
    }
    addAudit(
      db,
      { id: admin.id, name: admin.name, role: admin.role },
      'EMPLOYEE_SUBSCRIPTION_UPDATED',
      `${target.name}: मुफ्त सदस्यता=${target.subscriptionFreeOverride ? 'हाँ (तुरंत लाइव)' : 'नहीं'}, वैधता=${target.subscriptionValidUntil || 'नियमित'}`,
      target.id
    );
    saveLocalDb(db);
    return {
      user: sanitizeSelfOrAdminUser(target),
      isLive: isEmployeeVisibleInListings(target, db),
    } as T;
  }

  // --- Subscription Config ---
  if (pathname === '/api/admin/subscription-config' && upperMethod === 'PATCH') {
    const admin = requireLocalAdmin(db);
    if (admin.role !== 'master_admin') {
      throw new Error('केवल Master Admin सदस्यता शुल्क नीति बदल सकते हैं');
    }
    const { mode, defaultMonthlyFee, categoryFees } = body || {};
    if (mode === 'FREE' || mode === 'ON' || mode === 'OFF') {
      db.subscriptionConfig.mode = mode;
    }
    if (defaultMonthlyFee !== undefined && Number(defaultMonthlyFee) >= 0) {
      db.subscriptionConfig.defaultMonthlyFee = Math.round(Number(defaultMonthlyFee));
    }
    if (categoryFees && typeof categoryFees === 'object') {
      db.subscriptionConfig.categoryFees = {
        ...db.subscriptionConfig.categoryFees,
        ...categoryFees,
      };
    }
    db.subscriptionConfig.updatedAt = new Date().toISOString();
    addAudit(
      db,
      { id: admin.id, name: admin.name, role: admin.role },
      'SUBSCRIPTION_POLICY_CHANGED',
      `सदस्यता मोड: ${db.subscriptionConfig.mode}, मासिक शुल्क: ₹${db.subscriptionConfig.defaultMonthlyFee}`
    );
    saveLocalDb(db);
    return { subscriptionConfig: db.subscriptionConfig } as T;
  }

  // --- Category Request Review ---
  const catReqMatch = pathname.match(/^\/api\/admin\/category-requests\/([^/]+)\/review$/);
  if (catReqMatch && upperMethod === 'POST') {
    const admin = requireLocalAdmin(db);
    const item = db.categoryRequests.find((r) => r.id === catReqMatch[1]);
    if (!item) throw new Error('अनुरोध नहीं मिला');
    const { decision, reviewNote } = body || {};
    if (decision !== 'approved' && decision !== 'rejected') {
      throw new Error('कृपया approved या rejected चुनें');
    }
    item.status = decision;
    item.reviewedAt = new Date().toISOString();
    item.reviewNote = typeof reviewNote === 'string' ? reviewNote.slice(0, 140) : undefined;
    if (decision === 'approved') {
      db.categories.push({
        id: `custom_${Date.now().toString(36)}`,
        nameHi: item.requestedName,
        nameEn: item.requestedName,
        sampleDescriptionHi: `${item.requestedName} से जुड़े स्थानीय दुकानदार और सामान`,
        sampleDescriptionEn: `Local shops and items for ${item.requestedName}`,
        accentColor: '#047857',
        iconName: 'Store',
        isCustom: true,
      });
    }
    addAudit(
      db,
      { id: admin.id, name: admin.name, role: admin.role },
      decision === 'approved' ? 'CATEGORY_APPROVED' : 'CATEGORY_REJECTED',
      `नई श्रेणी "${item.requestedName}" ${decision === 'approved' ? 'मंजूर कर लिस्ट में जोड़ी गई' : 'अस्वीकार की गई'}`,
      item.id
    );
    saveLocalDb(db);
    return { request: item, categories: db.categories } as T;
  }

  // --- Add / Delete Category ---
  if (pathname === '/api/admin/categories' && upperMethod === 'POST') {
    const admin = requireLocalAdmin(db);
    const { nameHi, nameEn, sampleDescriptionHi } = body || {};
    if (!nameHi || typeof nameHi !== 'string' || !nameHi.trim()) {
      throw new Error('श्रेणी का नाम लिखें');
    }
    const cat: ShopCategory = {
      id: generateId('cat'),
      nameHi: nameHi.trim().slice(0, 80),
      nameEn: (typeof nameEn === 'string' && nameEn.trim() ? nameEn.trim() : nameHi.trim()).slice(0, 80),
      sampleDescriptionHi: String(sampleDescriptionHi || `${nameHi.trim()} से संबंधित सामान`).slice(0, 160),
      sampleDescriptionEn: `${nameEn || nameHi} local items`,
      accentColor: '#047857',
      iconName: 'Store',
      isCustom: true,
    };
    db.categories.push(cat);
    addAudit(db, { id: admin.id, name: admin.name, role: admin.role }, 'CATEGORY_CREATED', `नई श्रेणी जोड़ी गई: ${cat.nameHi}`);
    saveLocalDb(db);
    return { category: cat, categories: db.categories } as T;
  }

  const delCatMatch = pathname.match(/^\/api\/admin\/categories\/([^/]+)$/);
  if (delCatMatch && upperMethod === 'DELETE') {
    const admin = requireLocalAdmin(db);
    const idx = db.categories.findIndex((c) => c.id === delCatMatch[1]);
    if (idx === -1) throw new Error('श्रेणी नहीं मिली');
    const [removed] = db.categories.splice(idx, 1);
    addAudit(db, { id: admin.id, name: admin.name, role: admin.role }, 'CATEGORY_DELETED', `श्रेणी हटाई गई: ${removed.nameHi}`);
    saveLocalDb(db);
    return { categories: db.categories } as T;
  }

  // --- Resolve Complaint ---
  const cmpMatch = pathname.match(/^\/api\/admin\/complaints\/([^/]+)$/);
  if (cmpMatch && upperMethod === 'PATCH') {
    const admin = requireLocalAdmin(db);
    const cmp = db.complaints.find((c) => c.id === cmpMatch[1]);
    if (!cmp) throw new Error('शिकायत नहीं मिली');
    const { status, adminNote } = body || {};
    if (['open', 'in_review', 'resolved'].includes(status)) cmp.status = status;
    if (typeof adminNote === 'string') cmp.adminNote = adminNote.slice(0, 300);
    cmp.updatedAt = new Date().toISOString();
    addAudit(db, { id: admin.id, name: admin.name, role: admin.role }, 'COMPLAINT_UPDATED', `शिकायत ${cmp.id} -> ${cmp.status}`);
    saveLocalDb(db);
    return { complaint: cmp } as T;
  }

  // --- Admin Backup JSON ---
  if (pathname === '/api/admin/backup' && upperMethod === 'GET') {
    const admin = requireLocalAdmin(db);
    if (admin.role !== 'master_admin') {
      throw new Error('केवल Master Admin डेटा बैकअप डाउनलोड कर सकते हैं');
    }
    addAudit(db, { id: admin.id, name: admin.name, role: admin.role }, 'DATA_BACKUP_DOWNLOADED', 'पूर्ण डेटा बैकअप निर्यात किया गया');
    saveLocalDb(db);
    return {
      exportedAt: new Date().toISOString(),
      masterAdminBank: db.masterAdminBank || null,
      masterAdminReceipts: db.masterAdminReceipts || [],
      users: db.users.filter((u) => u.role !== 'master_admin').map(sanitizeSelfOrAdminUser),
      categories: db.categories,
      categoryRequests: db.categoryRequests,
      products: db.products,
      orders: db.orders,
      bookings: db.bookings,
      ledger: db.ledger,
      complaints: db.complaints,
      subscriptionConfig: db.subscriptionConfig,
      auditLogs: db.auditLogs,
    } as T;
  }

  throw new Error('यह सुविधा इस समय उपलब्ध नहीं है / Service currently unavailable');
}

export function canHandleLocally(rawUrl: string, _method: string): boolean {
  const pathname = rawUrl.split('?')[0];
  return pathname.startsWith('/api/');
}

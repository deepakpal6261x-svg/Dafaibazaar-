import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { INITIAL_SHOP_CATEGORIES, LEGACY_CATEGORY_MERGE_MAP } from './src/data/constants.ts';
import { computeRegisteredCategoryCounts } from './src/utils/categoryCounts.ts';
import { handlePushNotifyRequest } from './server/fcmServer.ts';
import type {
  AccountStatus,
  AuditLogEntry,
  BankUpiDetails,
  CategoryRequest,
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
  TokenQueueSummary,
  TokenStatus,
  UserAccount,
} from './src/types.ts';

dotenv.config();

interface StoredUser extends UserAccount {
  pinHash: string;
  pinSalt: string;
}

interface SessionRecord {
  token: string;
  userId: string;
  role: UserAccount['role'];
  createdAt: string;
}

interface DatabaseSchema {
  masterAdminPinHash: string;
  masterAdminPinSalt: string;
  sessionSigningKey?: string;
  masterAdminBank?: BankUpiDetails;
  masterAdminReceipts?: MasterAdminReceiptRecord[];
  users: StoredUser[];
  sessions: SessionRecord[];
  categories: ShopCategory[];
  categoryRequests: CategoryRequest[];
  products: Product[];
  orders: Order[];
  bookings: ServiceBooking[];
  tokens?: QueueToken[];
  ledger: PaymentLedgerEntry[];
  complaints: Complaint[];
  subscriptionConfig: SubscriptionConfig;
  auditLogs: AuditLogEntry[];
}

const PORT = Number(process.env.PORT) || 3000;
const IS_CLOUD_RUN = Boolean(process.env.K_SERVICE);
const IS_STATELESS_RUNTIME = IS_CLOUD_RUN || process.env.STATELESS_MODE === 'true';
const FIRESTORE_REGION = (process.env.FIRESTORE_REGION || 'asia-south1').trim();
const DATA_DIR = IS_STATELESS_RUNTIME
  ? path.resolve(process.env.CLOUD_RUN_TMP_DIR || '/tmp/dafaibazaar-data')
  : path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'dafaibazaar-db.json');
const LEGACY_DB_FILE = path.join(DATA_DIR, 'apnabazaar-db.json');
const SESSION_COOKIE = 'dafaibazaar_sid';
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
const MAX_CONCURRENT_API_REQUESTS = Math.max(
  50,
  Number(process.env.MAX_CONCURRENT_API_REQUESTS) || 500
);
let inFlightApiRequests = 0;
let isShuttingDown = false;

// Free-mode environment helpers: empty or free/test values NEVER block startup or preview
function isFreeOrTestEnvValue(val: string | undefined, freeMarkers: string[]): boolean {
  const clean = (val || '').trim().toLowerCase();
  if (!clean) return true;
  return freeMarkers.some((m) => clean === m || clean.startsWith('free_') || clean.startsWith('demo') || clean.startsWith('test'));
}

function getPaymentGatewayMode(): { isPaidGateway: boolean; modeLabel: string } {
  const raw = process.env.PAYMENT_GATEWAY_KEY?.trim() || 'free_cod_upi_direct';
  const isFree = isFreeOrTestEnvValue(raw, ['free_cod_upi_direct', 'cod_upi', 'local']);
  return {
    isPaidGateway: !isFree,
    modeLabel: isFree ? 'free_cod_upi_direct' : 'authorized_gateway',
  };
}

function getMapsMode(): { isPaidMaps: boolean; modeLabel: string } {
  const raw = process.env.MAPS_API_KEY?.trim() || 'free_osm_gps_address';
  const isFree = isFreeOrTestEnvValue(raw, ['free_osm_gps_address', 'osm', 'leaflet', 'local']);
  return {
    isPaidMaps: !isFree,
    modeLabel: isFree ? 'free_osm_gps_address' : 'external_maps',
  };
}

function getConfiguredAdminSecret(): string | undefined {
  const raw = process.env.MASTER_ADMIN_SECRET || process.env.MASTER_ADMIN_PASSCODE;
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/^["']|["']$/g, '').trim();
  return cleaned || undefined;
}

// --- Cryptographic PIN hashing (scrypt + timingSafeEqual) ---
function hashPin(pin: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  return { hash: derived, salt };
}

function verifyPin(pin: string, storedHash: string, storedSalt: string): boolean {
  const { hash } = hashPin(pin, storedSalt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

const LEGACY_FAKE_USER_IDS = new Set([
  'cust_demo_1',
  'emp_shop_1',
  'emp_shop_2',
  'emp_shop_3',
  'emp_shop_4',
  'emp_csc_1',
  'emp_labour_1',
  'emp_mech_1',
  'emp_beauty_1',
  'emp_tuition_1',
  'emp_driver_1',
  'emp_cycle_1',
  'emp_delivery_1',
]);

const LEGACY_FAKE_PRODUCT_IDS = new Set([
  'prod_1',
  'prod_2',
  'prod_3',
  'prod_4',
  'prod_5',
  'prod_6',
  'prod_7',
  'prod_8',
  'prod_9',
]);

const DEFAULT_MASTER_ADMIN_PASSCODE = 'deepak5324';

function createInitialDatabase(): DatabaseSchema {
  const now = new Date().toISOString();
  const initialAdminPass = getConfiguredAdminSecret() || DEFAULT_MASTER_ADMIN_PASSCODE;
  const adminSec = hashPin(initialAdminPass);

  const masterUser: StoredUser = {
    id: 'master_admin_root',
    name: 'Master Admin (DafaiBazaar)',
    mobile: '',
    role: 'master_admin',
    address: { state: '', district: '', city: '', village: '' },
    status: 'active',
    createdAt: now,
    pinHash: adminSec.hash,
    pinSalt: adminSec.salt,
  };

  return {
    masterAdminPinHash: adminSec.hash,
    masterAdminPinSalt: adminSec.salt,
    sessionSigningKey: crypto.randomBytes(32).toString('hex'),
    users: [masterUser],
    sessions: [],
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
    subscriptionConfig: {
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
    },
    auditLogs: [],
  };
}

function purgeLegacyFakeRecords(parsed: DatabaseSchema): boolean {
  let changed = false;

  const beforeUsers = parsed.users.length;
  parsed.users = parsed.users.filter((u) => !LEGACY_FAKE_USER_IDS.has(u.id));
  if (parsed.users.length !== beforeUsers) changed = true;

  for (const u of parsed.users) {
    if (u.id === 'master_admin_root') {
      if (u.mobile === '0000000000') {
        u.mobile = '';
        changed = true;
      }
      if (
        u.address &&
        (u.address.district === 'लखनऊ' || u.address.village === 'मुख्यालय')
      ) {
        u.address = { state: '', district: '', city: '', village: '' };
        changed = true;
      }
    }
  }

  const validUserIds = new Set(parsed.users.map((u) => u.id));
  const beforeSessions = (parsed.sessions || []).length;
  parsed.sessions = (parsed.sessions || []).filter((s) => validUserIds.has(s.userId));
  if (parsed.sessions.length !== beforeSessions) changed = true;

  const beforeProducts = (parsed.products || []).length;
  parsed.products = (parsed.products || []).filter(
    (p) => !LEGACY_FAKE_PRODUCT_IDS.has(p.id) && !LEGACY_FAKE_USER_IDS.has(p.shopkeeperId)
  );
  if (parsed.products.length !== beforeProducts) changed = true;

  const beforeOrders = (parsed.orders || []).length;
  parsed.orders = (parsed.orders || []).filter(
    (o) =>
      o.id !== 'ord_seed_1' &&
      !LEGACY_FAKE_USER_IDS.has(o.customerId) &&
      !LEGACY_FAKE_USER_IDS.has(o.shopkeeperId)
  );
  if (parsed.orders.length !== beforeOrders) changed = true;

  const beforeBookings = (parsed.bookings || []).length;
  parsed.bookings = (parsed.bookings || []).filter(
    (b) => !LEGACY_FAKE_USER_IDS.has(b.customerId) && !LEGACY_FAKE_USER_IDS.has(b.providerId)
  );
  if (parsed.bookings.length !== beforeBookings) changed = true;

  const beforeLedger = (parsed.ledger || []).length;
  parsed.ledger = (parsed.ledger || []).filter(
    (l) => l.id !== 'led_seed_1' && !LEGACY_FAKE_USER_IDS.has(l.userId)
  );
  if (parsed.ledger.length !== beforeLedger) changed = true;

  const beforeCatReqs = (parsed.categoryRequests || []).length;
  parsed.categoryRequests = (parsed.categoryRequests || []).filter(
    (r) =>
      r.id !== 'catreq_seed_1' &&
      (!r.requestedByUserId || !LEGACY_FAKE_USER_IDS.has(r.requestedByUserId))
  );
  if (parsed.categoryRequests.length !== beforeCatReqs) changed = true;

  const beforeAudit = (parsed.auditLogs || []).length;
  parsed.auditLogs = (parsed.auditLogs || []).filter((a) => a.id !== 'aud_seed_1');
  if (parsed.auditLogs.length !== beforeAudit) changed = true;

  return changed;
}

function migrateBrandRecords(parsed: DatabaseSchema): boolean {
  let changed = false;
  if (parsed.subscriptionConfig?.categoryFees) {
    if (parsed.subscriptionConfig.categoryFees.boys_salon === undefined) {
      parsed.subscriptionConfig.categoryFees.boys_salon = 100;
      changed = true;
    }
    if (parsed.subscriptionConfig.categoryFees.goat_herder === undefined) {
      parsed.subscriptionConfig.categoryFees.goat_herder = 100;
      changed = true;
    }
    if (parsed.subscriptionConfig.categoryFees.cow_herder === undefined) {
      parsed.subscriptionConfig.categoryFees.cow_herder = 100;
      changed = true;
    }
    if (parsed.subscriptionConfig.categoryFees.lawyer === undefined) {
      parsed.subscriptionConfig.categoryFees.lawyer = 100;
      changed = true;
    }
    const newFeeDefaults: Partial<Record<EmployeeCategory, number>> = {
      thela_rental: 100,
      cycle_rickshaw: 50,
      wedding_tent_house: 100,
      wedding_cook: 100,
      catering_labour: 100,
      thela_delivery: 50,
      jcb_machine: 100,
      borewell_machine: 100,
      doctor: 100,
    };
    for (const [k, v] of Object.entries(newFeeDefaults) as [EmployeeCategory, number][]) {
      if (parsed.subscriptionConfig.categoryFees[k] === undefined) {
        parsed.subscriptionConfig.categoryFees[k] = v;
        changed = true;
      }
    }
  }
  for (const u of parsed.users) {
    if (u.name === 'Master Admin (ApnaBazaar)') {
      u.name = 'Master Admin (DafaiBazaar)';
      changed = true;
    }
    if (u.privateDocs && 'aadhaarRef' in u.privateDocs) {
      delete (u.privateDocs as Record<string, unknown>).aadhaarRef;
      changed = true;
    }
  }
  for (const o of parsed.orders || []) {
    if (o.receiptNo?.startsWith('AB-')) {
      o.receiptNo = o.receiptNo.replace(/^AB-/, 'DB-');
      changed = true;
    }
  }
  for (const l of parsed.ledger || []) {
    if (l.counterparty?.includes('ApnaBazaar')) {
      l.counterparty = l.counterparty.replace(/ApnaBazaar/g, 'DafaiBazaar');
      changed = true;
    }
    if (l.counterparty?.includes('AB-2026-')) {
      l.counterparty = l.counterparty.replace(/AB-2026-/g, 'DB-2026-');
      changed = true;
    }
  }
  for (const a of parsed.auditLogs || []) {
    if (a.details?.includes('ApnaBazaar')) {
      a.details = a.details.replace(/ApnaBazaar/g, 'DafaiBazaar (दफाई बाज़ार)');
      changed = true;
    }
    if (a.actorName === 'Master Admin (ApnaBazaar)') {
      a.actorName = 'Master Admin (DafaiBazaar)';
      changed = true;
    }
  }
  return changed;
}

function consolidateCategories(parsed: DatabaseSchema): boolean {
  let changed = false;

  // 1. Remap any shopkeeper or product referencing merged legacy food/meat categories
  for (const u of parsed.users || []) {
    if (u.shopProfile?.categoryId && LEGACY_CATEGORY_MERGE_MAP[u.shopProfile.categoryId]) {
      u.shopProfile.categoryId = LEGACY_CATEGORY_MERGE_MAP[u.shopProfile.categoryId];
      changed = true;
    }
  }
  for (const p of parsed.products || []) {
    if (p.categoryId && LEGACY_CATEGORY_MERGE_MAP[p.categoryId]) {
      p.categoryId = LEGACY_CATEGORY_MERGE_MAP[p.categoryId];
      changed = true;
    }
  }

  // 2. Build strictly deduplicated categories list: canonical 19 built-ins + unique custom categories
  const canonicalById = new Map(INITIAL_SHOP_CATEGORIES.map((c) => [c.id, c]));
  const mergedIds = new Set(Object.keys(LEGACY_CATEGORY_MERGE_MAP));
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const nextCategories: ShopCategory[] = [];

  for (const baseCat of INITIAL_SHOP_CATEGORIES) {
    nextCategories.push({ ...baseCat });
    seenIds.add(baseCat.id);
    seenNames.add(baseCat.nameHi.trim().toLowerCase());
    seenNames.add(baseCat.nameEn.trim().toLowerCase());
  }

  for (const existing of parsed.categories || []) {
    if (!existing || !existing.id) continue;
    if (mergedIds.has(existing.id) || canonicalById.has(existing.id)) continue;
    const normHi = (existing.nameHi || '').trim().toLowerCase();
    const normEn = (existing.nameEn || '').trim().toLowerCase();
    if (seenIds.has(existing.id) || (normHi && seenNames.has(normHi)) || (normEn && seenNames.has(normEn))) {
      continue;
    }
    seenIds.add(existing.id);
    if (normHi) seenNames.add(normHi);
    if (normEn) seenNames.add(normEn);
    nextCategories.push(existing);
  }

  const prevSnapshot = JSON.stringify(parsed.categories || []);
  const nextSnapshot = JSON.stringify(nextCategories);
  if (prevSnapshot !== nextSnapshot) {
    parsed.categories = nextCategories;
    changed = true;
  }

  // 3. Ensure divyang_tricycle_delivery fee exists in subscriptionConfig
  if (parsed.subscriptionConfig?.categoryFees && parsed.subscriptionConfig.categoryFees.divyang_tricycle_delivery === undefined) {
    parsed.subscriptionConfig.categoryFees.divyang_tricycle_delivery = 50;
    changed = true;
  }

  return changed;
}

function loadDatabase(): DatabaseSchema {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as DatabaseSchema;
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.categories)) {
        if (!Array.isArray(parsed.tokens)) parsed.tokens = [];
        const migrated = migrateBrandRecords(parsed);
        const purged = purgeLegacyFakeRecords(parsed);
        const consolidated = consolidateCategories(parsed);
        if (migrated || purged || consolidated) saveDatabase(parsed);
        return parsed;
      }
    } else if (fs.existsSync(LEGACY_DB_FILE)) {
      const raw = fs.readFileSync(LEGACY_DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as DatabaseSchema;
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.categories)) {
        if (!Array.isArray(parsed.tokens)) parsed.tokens = [];
        migrateBrandRecords(parsed);
        purgeLegacyFakeRecords(parsed);
        consolidateCategories(parsed);
        saveDatabase(parsed);
        try {
          fs.unlinkSync(LEGACY_DB_FILE);
        } catch {
          // ignore cleanup warning
        }
        return parsed;
      }
    }
  } catch (err) {
    console.error('Database load warning, initializing fresh store:', err);
  }
  const initial = createInitialDatabase();
  saveDatabase(initial);
  return initial;
}

function saveDatabase(data: DatabaseSchema): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tempFile = `${DB_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tempFile, DB_FILE);
  } catch (err) {
    if (!IS_STATELESS_RUNTIME) {
      throw err;
    }
    console.warn('Stateless runtime local cache write skipped:', err instanceof Error ? err.message : err);
  }
}

const db = loadDatabase();

// Ensure persistent signing key & updated default Master Admin passcode hash exist on saved DB files
let startupPatched = false;
if (!db.sessionSigningKey) {
  db.sessionSigningKey = crypto.randomBytes(32).toString('hex');
  startupPatched = true;
}
if (
  !getConfiguredAdminSecret() &&
  db.masterAdminPinHash &&
  db.masterAdminPinSalt &&
  verifyPin('5324', db.masterAdminPinHash, db.masterAdminPinSalt)
) {
  const upgraded = hashPin(DEFAULT_MASTER_ADMIN_PASSCODE);
  db.masterAdminPinHash = upgraded.hash;
  db.masterAdminPinSalt = upgraded.salt;
  startupPatched = true;
}
if (startupPatched) {
  saveDatabase(db);
}

const SESSION_TTL_SECONDS = 365 * 24 * 60 * 60; // 1 year persistent session

interface StatelessSessionPayload {
  uid: string;
  role: UserAccount['role'];
  iat: number;
  exp: number;
  jti: string;
}

function getSessionSigningSecret(): string {
  const envVal = process.env.SESSION_SECRET?.trim().replace(/^["']|["']$/g, '').trim();
  return envVal || db.sessionSigningKey || EPHEMERAL_SESSION_SECRET;
}

function createStatelessSignedToken(user: StoredUser): { token: string; jti: string } {
  const nowSec = Math.floor(Date.now() / 1000);
  const jti = crypto.randomBytes(16).toString('hex');
  const payload: StatelessSessionPayload = {
    uid: user.id,
    role: user.role,
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
    jti,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(`v2.${encodedPayload}`)
    .digest('base64url');
  return {
    token: `v2.${encodedPayload}.${sig}`,
    jti,
  };
}

function verifyStatelessSignedToken(presented: string): StatelessSessionPayload | null {
  if (!presented || !presented.startsWith('v2.')) return null;
  const parts = presented.split('.');
  if (parts.length !== 3) return null;
  const [, encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(`v2.${encodedPayload}`)
    .digest('base64url');
  const a = Buffer.from(providedSig, 'utf-8');
  const b = Buffer.from(expectedSig, 'utf-8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf-8')
    ) as StatelessSessionPayload;
    if (
      !parsed ||
      typeof parsed.uid !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function verifyLegacySessionToken(cookieVal: string): string | null {
  if (!cookieVal || cookieVal.startsWith('v2.')) return null;
  if (!cookieVal.includes('.')) {
    return db.sessions.some((s) => s.token === cookieVal) ? cookieVal : null;
  }
  const [rawToken, providedSig] = cookieVal.split('.');
  if (!rawToken || !providedSig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(rawToken)
    .digest('hex')
    .slice(0, 32);
  const a = Buffer.from(providedSig, 'utf-8');
  const b = Buffer.from(expectedSig, 'utf-8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return db.sessions.some((s) => s.token === rawToken) ? rawToken : null;
  }
  return rawToken;
}

// --- Strict Aadhaar Photo-Only Categories (Rider & Delivery Man ONLY; NEVER Aadhaar Number) ---
const AADHAAR_PHOTO_ONLY_CATEGORIES: EmployeeCategory[] = [
  'vehicle_driver',
  'cycle_rider',
  'delivery_partner',
  'divyang_tricycle_delivery',
];

// --- Sanitization Helpers (Strict Privacy & RBAC) ---
function sanitizePublicUser(u: StoredUser): UserAccount {
  // Never leak pinHash, pinSalt, privateDocs (Aadhaar/DL/VehicleNo), or Bank Account/IFSC to public/customers.
  // Also mask mobile when the employee has switched Call & WhatsApp OFF (contactEnabled === false).
  // For direct free UPI/QR shopkeeper payments, expose ONLY publicUpiId & publicQrImage on shopProfile.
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

const VEHICLE_EMPLOYEE_CATEGORIES: EmployeeCategory[] = [
  'vehicle_driver',
  'cycle_rider',
  'delivery_partner',
  'divyang_tricycle_delivery',
];

function getTodayIstDate(): string {
  // IST is UTC+5:30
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

function buildTokenQueueSummary(targetId: string): TokenQueueSummary {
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

function getActiveVehicleBookingCount(providerId: string): number {
  return (db.bookings || []).filter(
    (b) =>
      b.providerId === providerId &&
      (b.status === 'requested' || b.status === 'accepted' || b.status === 'in_progress')
  ).length;
}

function sanitizeSelfOrAdminUser(u: StoredUser): UserAccount {
  // Never expose legacy aadhaarRef anywhere; only aadhaarPhoto for Rider/Delivery Man.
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
  };
}

function mergeAddressWithFallback(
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

function sanitizeOrderForViewer(o: Order, viewer: StoredUser): Order {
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

  const cleanOrderName = (o.customerName || '').trim().toLowerCase();
  const excludeShopId = o.customerId !== o.shopkeeperId ? o.shopkeeperId : undefined;
  const exactCustomerAccount = db.users.find((u) => u.id === o.customerId);
  const customerAccount =
    exactCustomerAccount ||
    (cleanOrderName
      ? db.users.find(
          (u) =>
            u.id !== excludeShopId &&
            u.name.trim().toLowerCase() === cleanOrderName &&
            Boolean(u.mobile)
        )
      : undefined);
  const shopAccount = o.customerId !== o.shopkeeperId ? db.users.find((u) => u.id === o.shopkeeperId) : undefined;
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
    deliveryAddress: mergeAddressWithFallback(o.deliveryAddress, customerAccount?.address),
  };
}

function sanitizeBookingForViewer(b: ServiceBooking, viewer: StoredUser): ServiceBooking {
  const isAuthorizedParticipant =
    viewer.role === 'master_admin' ||
    viewer.role === 'sub_admin' ||
    b.customerId === viewer.id ||
    b.providerId === viewer.id;

  if (!isAuthorizedParticipant) {
    return { ...b, customerMobile: '' };
  }

  const cleanBookingName = (b.customerName || '').trim().toLowerCase();
  const excludeProviderId = b.customerId !== b.providerId ? b.providerId : undefined;
  const exactCustomerAccount = db.users.find((u) => u.id === b.customerId);
  const customerAccount =
    exactCustomerAccount ||
    (cleanBookingName
      ? db.users.find(
          (u) =>
            u.id !== excludeProviderId &&
            u.name.trim().toLowerCase() === cleanBookingName &&
            Boolean(u.mobile)
        )
      : undefined);
  const providerAccount = b.customerId !== b.providerId ? db.users.find((u) => u.id === b.providerId) : undefined;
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
    customerAddress: mergeAddressWithFallback(b.customerAddress, customerAccount?.address),
  };
}

function addAudit(actor: { id: string; name: string; role: string }, action: string, details: string, target?: string) {
  db.auditLogs.unshift({
    id: generateId('aud'),
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action,
    target,
    details,
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 500) {
    db.auditLogs = db.auditLogs.slice(0, 500);
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      out[k] = v;
    }
  }
  return out;
}

function setPersistentSessionCookie(res: Response, token: string, req: Request) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'Max-Age=31536000', // 1 year persistent session — never logs out after 1 hour
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res: Response, req: Request) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function createSession(user: StoredUser): string {
  const { token, jti } = createStatelessSignedToken(user);
  if (!IS_STATELESS_RUNTIME) {
    db.sessions.push({
      token: jti,
      userId: user.id,
      role: user.role,
      createdAt: new Date().toISOString(),
    });
    if (db.sessions.length > 2000) {
      db.sessions = db.sessions.slice(-2000);
    }
    saveDatabase(db);
  }
  return token;
}

function resolveSessionUser(req: Request): { user: StoredUser; token: string } | null {
  const cookies = parseCookies(req);
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  // Try BOTH cookie and Bearer token independently so a stale cookie never shadows a valid persistent token
  const candidates = [cookies[SESSION_COOKIE], bearerToken].filter(Boolean);
  for (const presented of candidates) {
    // 1. Stateless HMAC-SHA256 v2 token (works across all Cloud Run autoscaled instances)
    const statelessPayload = verifyStatelessSignedToken(presented);
    if (statelessPayload) {
      const user = db.users.find((u) => u.id === statelessPayload.uid);
      if (!user) continue;
      if (user.status !== 'active' && user.role !== 'master_admin') {
        return null;
      }
      return { user, token: statelessPayload.jti };
    }

    // 2. Legacy persisted session token fallback (zero disruption for existing sessions)
    const rawToken = verifyLegacySessionToken(presented);
    if (!rawToken) continue;
    const session = db.sessions.find((s) => s.token === rawToken);
    if (!session) continue;
    const user = db.users.find((u) => u.id === session.userId);
    if (!user) continue;
    if (user.status !== 'active' && user.role !== 'master_admin') {
      db.sessions = db.sessions.filter((s) => s.userId !== user.id);
      saveDatabase(db);
      return null;
    }
    return { user, token: rawToken };
  }
  return null;
}

function isValidImageUrl(url: unknown): url is string {
  if (typeof url !== 'string' || url.trim().length < 5) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('data:image/')) return trimmed.length < 8_000_000;
  if (trimmed.startsWith('/shop-photos/') || trimmed.startsWith('/src/assets/')) return true;
  return false;
}

function isValidMobile(m: unknown): m is string {
  return typeof m === 'string' && /^\d{10}$/.test(m.trim());
}

function isValidPin(p: unknown): p is string {
  return typeof p === 'string' && /^\d{4}$/.test(p.trim());
}

// --- Express App Setup (Cloud Run Stateless Ready) ---
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '12mb' }));

// Security headers (no X-Frame-Options so iframe preview & WebView keep working smoothly)
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Optional allowlisted CORS for Vercel SPA -> Cloud Run API calls (supports both ALLOWED_ORIGIN and ALLOWED_ORIGINS)
const rawAllowedOrigins = [process.env.ALLOWED_ORIGIN, process.env.ALLOWED_ORIGINS]
  .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
  .join(',');

const ALLOWED_ORIGINS = new Set(
  (rawAllowedOrigins || 'https://dafaibazaarhai.vercel.app')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);

app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  }
  next();
});

// --- Lightweight Structured Cloud Logging & Peak-Traffic Metrics (Zero PII / Zero Secrets) ---
type CloudLogSeverity = 'INFO' | 'WARNING' | 'ERROR';

const SLOW_REQUEST_MS = Math.max(250, Number(process.env.SLOW_REQUEST_MS) || 1500);

const serverMetrics = {
  startedAt: new Date().toISOString(),
  totalApiRequests: 0,
  peakConcurrentApiRequests: 0,
  rateLimited429: 0,
  loadShed503: 0,
  serverErrors5xx: 0,
  slowRequests: 0,
  lastErrorAt: null as string | null,
};

function logCloudEvent(
  severity: CloudLogSeverity,
  event: string,
  details: Record<string, string | number | boolean | null | undefined> = {}
): void {
  const payload = JSON.stringify({
    severity,
    event,
    service: 'dafaibazaar',
    region: FIRESTORE_REGION,
    timestamp: new Date().toISOString(),
    ...details,
  });
  if (severity === 'ERROR') {
    console.error(payload);
  } else if (severity === 'WARNING') {
    console.warn(payload);
  } else {
    console.log(payload);
  }
}

function resolveRequestId(req: Request): string {
  const traceHeader = req.headers['x-cloud-trace-context'];
  if (typeof traceHeader === 'string' && traceHeader.trim()) {
    return traceHeader.split('/')[0].slice(0, 32);
  }
  const incoming = req.headers['x-request-id'];
  if (typeof incoming === 'string' && /^[a-zA-Z0-9_-]{6,48}$/.test(incoming.trim())) {
    return incoming.trim();
  }
  return crypto.randomBytes(6).toString('hex');
}

function getSafeRoutePath(req: Request): string {
  return (req.originalUrl || req.url || '/').split('?')[0].slice(0, 120);
}

// --- Cloud Run Liveness & Readiness Probes (excluded from rate limiting & auth) ---
app.get('/healthz', (_req: Request, res: Response) => {
  const statusCode = isShuttingDown ? 503 : 200;
  const mem = process.memoryUsage();
  res.setHeader('Cache-Control', 'no-store');
  res.status(statusCode).json({
    status: isShuttingDown ? 'draining' : 'ok',
    service: 'dafaibazaar',
    region: FIRESTORE_REGION,
    runtime: IS_CLOUD_RUN ? 'cloud-run' : 'node',
    stateless: IS_STATELESS_RUNTIME,
    uptimeSec: Math.round(process.uptime()),
    memoryMb: {
      rss: Math.round(mem.rss / (1024 * 1024)),
      heapUsed: Math.round(mem.heapUsed / (1024 * 1024)),
    },
    traffic: {
      inFlightApiRequests,
      maxConcurrentApiRequests: MAX_CONCURRENT_API_REQUESTS,
      peakConcurrentApiRequests: serverMetrics.peakConcurrentApiRequests,
      totalApiRequests: serverMetrics.totalApiRequests,
      rateLimited429: serverMetrics.rateLimited429,
      loadShed503: serverMetrics.loadShed503,
      serverErrors5xx: serverMetrics.serverErrors5xx,
      slowRequests: serverMetrics.slowRequests,
      activeRateBuckets: rateBuckets.size,
    },
    lastErrorAt: serverMetrics.lastErrorAt,
    timestamp: new Date().toISOString(),
  });
});

app.get('/readyz', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (isShuttingDown) {
    res.status(503).json({ ready: false, reason: 'shutting_down' });
    return;
  }
  res.status(200).json({
    ready: true,
    service: 'dafaibazaar',
    region: FIRESTORE_REGION,
    inFlightApiRequests,
  });
});

// --- Live Data Freshness, Request Tracing & Traffic-Peak Concurrency Guard on /api/* ---
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const requestId = resolveRequestId(req);
  const startMs = Date.now();
  res.setHeader('X-Request-Id', requestId);

  // Never cache live orders, bookings, chat, shop ON/OFF, or auth responses on CDN/proxies
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');

  if (isShuttingDown) {
    serverMetrics.loadShed503 += 1;
    res.setHeader('Retry-After', '5');
    res.status(503).json({
      error: 'सर्वर रीस्टार्ट हो रहा है — कृपया कुछ सेकंड बाद पुनः प्रयास करें / Server is restarting — please retry shortly',
      requestId,
    });
    return;
  }

  if (inFlightApiRequests >= MAX_CONCURRENT_API_REQUESTS) {
    serverMetrics.loadShed503 += 1;
    logCloudEvent('WARNING', 'peak_load_shed', {
      requestId,
      method: req.method,
      path: getSafeRoutePath(req),
      inFlightApiRequests,
      maxConcurrentApiRequests: MAX_CONCURRENT_API_REQUESTS,
    });
    res.setHeader('Retry-After', '3');
    res.status(503).json({
      error: 'अभी अत्यधिक ट्रैफ़िक है — कृपया 3 सेकंड बाद पुनः प्रयास करें / High traffic peak — please retry in 3 seconds',
      requestId,
    });
    return;
  }

  serverMetrics.totalApiRequests += 1;
  inFlightApiRequests += 1;
  if (inFlightApiRequests > serverMetrics.peakConcurrentApiRequests) {
    serverMetrics.peakConcurrentApiRequests = inFlightApiRequests;
  }

  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    inFlightApiRequests = Math.max(0, inFlightApiRequests - 1);
    const durationMs = Date.now() - startMs;
    const statusCode = res.statusCode;

    if (statusCode >= 500) {
      serverMetrics.serverErrors5xx += 1;
      serverMetrics.lastErrorAt = new Date().toISOString();
      logCloudEvent('ERROR', 'api_server_error', {
        requestId,
        method: req.method,
        path: getSafeRoutePath(req),
        statusCode,
        durationMs,
      });
    } else if (durationMs >= SLOW_REQUEST_MS) {
      serverMetrics.slowRequests += 1;
      logCloudEvent('WARNING', 'slow_api_request', {
        requestId,
        method: req.method,
        path: getSafeRoutePath(req),
        statusCode,
        durationMs,
      });
    }
  };
  res.on('finish', release);
  res.on('close', release);
  next();
});

// --- Sliding-Window Memory-Bounded Rate Limiter for High-Traffic Protection ---
interface RateBucket {
  count: number;
  resetAt: number;
}

const RATE_LIMIT_WINDOW_MS = Math.max(
  10_000,
  Number(process.env.RATE_LIMIT_WINDOW_MS) || 60_000
);
const MAX_RATE_BUCKET_KEYS = 20_000;
const rateBuckets = new Map<string, RateBucket>();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function pruneExpiredRateBuckets(now: number): void {
  if (rateBuckets.size < MAX_RATE_BUCKET_KEYS) return;
  for (const [key, bucket] of rateBuckets.entries()) {
    if (bucket.resetAt <= now) {
      rateBuckets.delete(key);
    }
  }
  // Hard cap protection under high-cardinality IP floods
  if (rateBuckets.size >= MAX_RATE_BUCKET_KEYS) {
    let removed = 0;
    const dropTarget = Math.floor(MAX_RATE_BUCKET_KEYS * 0.2);
    for (const key of rateBuckets.keys()) {
      rateBuckets.delete(key);
      removed += 1;
      if (removed >= dropTarget) break;
    }
  }
}

function createRateLimiter(tier: string, maxRequests: number, windowMs = RATE_LIMIT_WINDOW_MS) {
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    pruneExpiredRateBuckets(now);
    const key = `${tier}:${getClientIp(req)}`;
    let bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      rateBuckets.set(key, bucket);
    }
    bucket.count += 1;

    const remaining = Math.max(0, maxRequests - bucket.count);
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    res.setHeader('RateLimit-Limit', String(maxRequests));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(retryAfterSec));

    if (bucket.count > maxRequests) {
      serverMetrics.rateLimited429 += 1;
      logCloudEvent('WARNING', 'rate_limit_exceeded', {
        tier,
        method: req.method,
        path: getSafeRoutePath(req),
        retryAfterSec,
      });
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `बहुत अधिक अनुरोध प्राप्त हुए हैं — कृपया ${retryAfterSec} सेकंड बाद पुनः प्रयास करें / Too many requests — please retry in ${retryAfterSec}s`,
      });
      return;
    }
    next();
  };
}

const authRateLimiter = createRateLimiter('auth', 25);
const writeRateLimiter = createRateLimiter('write', 80);
const readRateLimiter = createRateLimiter('read', 240);

app.use(['/api/auth/login', '/api/auth/register', '/api/admin/login'], authRateLimiter);
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (req.method === 'OPTIONS') {
    next();
    return;
  }
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    writeRateLimiter(req, res, next);
    return;
  }
  readRateLimiter(req, res, next);
});

// CSRF protection for mutating API routes
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const customHeader = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
    const originOk = origin
      ? origin.includes(host.split(',')[0].trim()) || ALLOWED_ORIGINS.has(origin)
      : false;
    if (customHeader !== 'DafaiBazaar' && !originOk) {
      res.status(403).json({ error: 'अमान्य अनुरोध स्रोत / Invalid request origin' });
      return;
    }
  }
  next();
});

interface AuthedRequest extends Request {
  authUser?: StoredUser;
  authToken?: string;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const resolved = resolveSessionUser(req);
  if (!resolved) {
    res.status(401).json({ error: 'कृपया पहले लॉगिन करें / Please login first' });
    return;
  }
  req.authUser = resolved.user;
  req.authToken = resolved.token;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  const resolved = resolveSessionUser(req);
  if (!resolved || (resolved.user.role !== 'master_admin' && resolved.user.role !== 'sub_admin')) {
    res.status(403).json({ error: 'Master Admin अनुमति आवश्यक है / Master Admin authorization required' });
    return;
  }
  req.authUser = resolved.user;
  req.authToken = resolved.token;
  next();
}

// --- API Routes ---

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

function isEmployeeVisibleInListings(u: StoredUser): boolean {
  if (u.role !== 'employee' || u.status !== 'active') return false;
  if (db.subscriptionConfig.mode === 'FREE' || db.subscriptionConfig.mode === 'OFF') return true;
  if (u.subscriptionFreeOverride) return true;
  const today = new Date().toISOString().slice(0, 10);
  return Boolean(u.subscriptionValidUntil && u.subscriptionValidUntil >= today);
}

app.get('/api/bootstrap', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const resolved = resolveSessionUser(req);
  const activeShopCount = db.users.filter(
    (u) => isEmployeeVisibleInListings(u) && u.employeeCategory === 'shopkeeper'
  ).length;
  const activeProviderCount = db.users.filter(
    (u) => isEmployeeVisibleInListings(u) && u.employeeCategory !== 'shopkeeper'
  ).length;

  const {
    categoryRegisteredShopCounts,
    serviceRegisteredCounts,
    serviceSubRegisteredCounts,
    vehicleGroupRegisteredCounts,
    vehicleSubRegisteredCounts,
  } = computeRegisteredCategoryCounts(db.users);

  res.json({
    user: resolved ? sanitizeSelfOrAdminUser(resolved.user) : null,
    categories: db.categories,
    categoryRegisteredShopCounts,
    serviceRegisteredCounts,
    serviceSubRegisteredCounts,
    vehicleGroupRegisteredCounts,
    vehicleSubRegisteredCounts,
    subscriptionConfig: db.subscriptionConfig,
    subscriptionPayee: {
      accountHolder: db.masterAdminBank?.accountHolder?.trim() || DEFAULT_SUBSCRIPTION_PAYEE_NAME,
      upiId: db.masterAdminBank?.upiId?.trim() || DEFAULT_SUBSCRIPTION_PAYEE_UPI,
      qrImage: db.masterAdminBank?.qrImage || undefined,
    },
    stats: {
      activeShopCount,
      activeProviderCount,
      totalProducts: db.products.filter((p) => p.available).length,
      totalOrders: db.orders.length,
    },
    integrations: {
      paymentGatewayConfigured: getPaymentGatewayMode().isPaidGateway,
      paymentMode: getPaymentGatewayMode().modeLabel,
      mapsApiConfigured: getMapsMode().isPaidMaps,
      mapsMode: getMapsMode().modeLabel,
    },
  });
});

// Registration: 10-digit mobile + single 4-digit PIN (NO confirm password, NO SMS OTP)
app.post('/api/auth/register', (req, res) => {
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
  } = req.body || {};

  if (!name || typeof name !== 'string' || name.trim().length < 2) {
    res.status(400).json({ error: 'कृपया पूरा नाम लिखें / Please enter your full name' });
    return;
  }
  if (!isValidMobile(mobile)) {
    res.status(400).json({ error: 'कृपया सही 10 अंकों का मोबाइल नंबर डालें / Enter a valid 10-digit mobile number' });
    return;
  }
  if (!isValidPin(pin)) {
    res.status(400).json({ error: 'कृपया 4 अंकों का पासवर्ड (PIN) डालें / Enter a 4-digit PIN' });
    return;
  }
  if (role !== 'customer' && role !== 'employee') {
    res.status(400).json({ error: 'अमान्य खाता प्रकार / Invalid role' });
    return;
  }
  const cleanMobile = mobile.trim();
  if (db.users.some((u) => u.mobile === cleanMobile)) {
    res.status(409).json({ error: 'यह मोबाइल नंबर पहले से पंजीकृत है, कृपया लॉगिन करें / Mobile number already registered' });
    return;
  }

  const validEmpCategories: EmployeeCategory[] = [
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

  if (role === 'employee' && !validEmpCategories.includes(employeeCategory)) {
    res.status(400).json({ error: 'कृपया कर्मचारी श्रेणी चुनें / Please select an employee category' });
    return;
  }

  // Strict Aadhaar Rule:
  // - ONLY Rider & Delivery Man categories allow Aadhaar Card Photo (aadhaarPhoto).
  // - NEVER store Aadhaar Card Number (aadhaarRef) in ANY category.
  // - Non-Rider / Non-Delivery categories store NO Aadhaar field at all.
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
      const dlNo = typeof privateDocs.drivingLicenseNo === 'string' ? privateDocs.drivingLicenseNo.trim().slice(0, 40) : undefined;
      const dlPhoto = isValidImageUrl(privateDocs.drivingLicensePhoto) ? privateDocs.drivingLicensePhoto : undefined;
      const vehNo = typeof privateDocs.vehicleNumber === 'string' ? privateDocs.vehicleNumber.trim().slice(0, 30) : undefined;
      if (photoUrl || dlNo || dlPhoto || vehNo) {
        sanitizedPrivateDocs = {
          aadhaarPhoto: photoUrl,
          drivingLicenseNo: dlNo || undefined,
          drivingLicensePhoto: dlPhoto,
          vehicleNumber: vehNo || undefined,
        };
      }
    }
    // All other categories (shopkeeper, beauty_parlour, csc_operator, boys_salon, labour, mechanic, tuition_teacher, other_provider):
    // strictly no Aadhaar photo or number collected or stored.
  }

  const sec = hashPin(pin.trim());
  const now = new Date().toISOString();
  const cleanCustomCategory =
    typeof customCategoryName === 'string' && customCategoryName.trim().length >= 2
      ? customCategoryName.trim().slice(0, 80)
      : undefined;
  const newUser: StoredUser = {
    id: generateId(role === 'customer' ? 'cust' : 'emp'),
    name: name.trim().slice(0, 80),
    mobile: cleanMobile,
    role,
    employeeCategory: role === 'employee' ? employeeCategory : undefined,
    customCategoryName: cleanCustomCategory,
    status: 'active', // Auto-active on registration; Master Admin can inspect/block later
    contactEnabled: true, // Default ON for employees; toggleable OFF/ON anytime in Account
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
            deliveryArea: String(shopProfile?.deliveryArea || address?.village || address?.city || 'आसपास का क्षेत्र').slice(0, 120),
            codEnabled: shopProfile?.codEnabled !== false,
            isOpen: true,
            subTypes: Array.isArray(shopProfile?.subTypes) ? shopProfile.subTypes.slice(0, 10).map(String) : undefined,
            description: typeof shopProfile?.description === 'string' ? shopProfile.description.slice(0, 300) : '',
          }
        : undefined,
    serviceProfile:
      role === 'employee' && employeeCategory !== 'shopkeeper'
        ? {
            serviceTitle: String(serviceProfile?.serviceTitle || cleanCustomCategory || name.trim()).slice(0, 120),
            subTypes: Array.isArray(serviceProfile?.subTypes) ? serviceProfile.subTypes.slice(0, 10).map(String) : [],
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
  saveDatabase(db);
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
    { id: newUser.id, name: newUser.name, role: newUser.role },
    'USER_REGISTERED',
    `नया ${role === 'customer' ? 'ग्राहक (मुफ्त ₹0)' : `कर्मचारी (${employeeCategory}${cleanCustomCategory ? ` · ${cleanCustomCategory}` : ''})`} पंजीकृत: ${cleanMobile}`
  );
  const token = createSession(newUser);
  saveDatabase(db);
  setPersistentSessionCookie(res, token, req);
  res.status(201).json({ user: sanitizeSelfOrAdminUser(newUser), token });
});

// Login: 10-digit mobile + 4-digit PIN
app.post('/api/auth/login', (req, res) => {
  const { mobile, pin } = req.body || {};
  if (!isValidMobile(mobile) || !isValidPin(pin)) {
    res.status(400).json({ error: '10 अंकों का मोबाइल नंबर और 4 अंकों का पासवर्ड डालें / Enter 10-digit mobile and 4-digit PIN' });
    return;
  }
  const user = db.users.find((u) => u.mobile === mobile.trim() && u.role !== 'master_admin');
  if (!user || !verifyPin(pin.trim(), user.pinHash, user.pinSalt)) {
    res.status(401).json({ error: 'मोबाइल नंबर या 4-अंक पासवर्ड गलत है / Invalid mobile number or 4-digit PIN' });
    return;
  }
  if (user.status !== 'active') {
    res.status(403).json({
      error: 'आपका अकाउंट Master Admin द्वारा रोका/बंद किया गया है / Your account is suspended or blocked by Master Admin',
    });
    return;
  }
  const token = createSession(user);
  setPersistentSessionCookie(res, token, req);
  res.json({ user: sanitizeSelfOrAdminUser(user), token });
});

// Master Admin Login (Passcode verified exclusively on server)
app.post('/api/admin/login', (req, res) => {
  const { passcode, mobile, pin } = req.body || {};

  // Sub-admin login path
  if (mobile && pin) {
    const subAdmin = db.users.find((u) => u.mobile === String(mobile).trim() && u.role === 'sub_admin');
    if (!subAdmin || subAdmin.status !== 'active' || !verifyPin(String(pin).trim(), subAdmin.pinHash, subAdmin.pinSalt)) {
      res.status(401).json({ error: 'अमान्य Sub-Admin विवरण / Invalid Sub-Admin credentials' });
      return;
    }
    const token = createSession(subAdmin);
    setPersistentSessionCookie(res, token, req);
    addAudit({ id: subAdmin.id, name: subAdmin.name, role: 'sub_admin' }, 'SUB_ADMIN_LOGIN', 'Sub-Admin पैनल लॉगिन');
    res.json({ user: sanitizeSelfOrAdminUser(subAdmin), token });
    return;
  }

  if (typeof passcode !== 'string' || passcode.trim().length < 4) {
    res.status(400).json({ error: 'कृपया Master Admin पासकोड डालें / Enter Master Admin passcode' });
    return;
  }

  const cleanPass = passcode.trim();
  const envPass = getConfiguredAdminSecret();
  const safeEqualStr = (left: string, right: string) => {
    const a = Buffer.from(left, 'utf-8');
    const b = Buffer.from(right, 'utf-8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  const valid = envPass
    ? safeEqualStr(cleanPass, envPass) ||
      (envPass.length >= 8 && safeEqualStr(cleanPass.toLowerCase(), envPass.toLowerCase()))
    : verifyPin(cleanPass, db.masterAdminPinHash, db.masterAdminPinSalt) ||
      (cleanPass.length >= 8 && verifyPin(cleanPass.toLowerCase(), db.masterAdminPinHash, db.masterAdminPinSalt));

  if (!valid) {
    res.status(401).json({ error: 'गलत Master Admin पासकोड / Incorrect Master Admin passcode' });
    return;
  }

  let masterUser = db.users.find((u) => u.role === 'master_admin');
  if (!masterUser) {
    const sec = hashPin(envPass || DEFAULT_MASTER_ADMIN_PASSCODE);
    masterUser = {
      id: 'master_admin_root',
      name: 'Master Admin (DafaiBazaar)',
      mobile: '',
      role: 'master_admin',
      status: 'active',
      address: { state: '', district: '', city: '', village: '' },
      createdAt: new Date().toISOString(),
      pinHash: sec.hash,
      pinSalt: sec.salt,
    };
    db.users.push(masterUser);
  }
  const token = createSession(masterUser);
  setPersistentSessionCookie(res, token, req);
  addAudit({ id: masterUser.id, name: masterUser.name, role: 'master_admin' }, 'MASTER_ADMIN_LOGIN', 'Master Admin पैनल खोला गया');
  res.json({ user: sanitizeSelfOrAdminUser(masterUser), token });
});

app.post('/api/auth/logout', (req, res) => {
  const resolved = resolveSessionUser(req);
  if (resolved) {
    db.sessions = db.sessions.filter((s) => s.token !== resolved.token);
    saveDatabase(db);
  }
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

// Profile Update (Strictly Self-Only: every customer, employee, shopkeeper can ONLY add/change their OWN Bank/UPI/QR)
app.patch('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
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
  } = req.body || {};
  const now = new Date().toISOString();

  // Strictly block any attempt to modify another user's profile or bank/UPI
  if (typeof userId === 'string' && userId.trim() && userId.trim() !== user.id) {
    res.status(403).json({
      error: 'आप केवल अपना खुद का प्रोफ़ाइल व बैंक/UPI बदल सकते हैं, किसी दूसरे का नहीं / You can only modify your own profile and Bank/UPI',
    });
    return;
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
      { id: user.id, name: user.name, role: user.role },
      'CONTACT_TOGGLE_UPDATED',
      `ग्राहक कॉल व WhatsApp संपर्क ${contactEnabled ? 'चालू (ON)' : 'बंद (OFF)'} किया गया`,
      user.id
    );
  }

  // Shopkeeper/employee can set calling time preference after account creation,
  // while the platform's fixed 10:00 AM – 10:00 PM IST window ALWAYS remains binding.
  const hhmmRe = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (typeof callingStartTime === 'string' && hhmmRe.test(callingStartTime.trim())) {
    user.callingStartTime = callingStartTime.trim();
  }
  if (typeof callingEndTime === 'string' && hhmmRe.test(callingEndTime.trim())) {
    user.callingEndTime = callingEndTime.trim();
  }

  // Strict Aadhaar Card Photo-Only update: ONLY for Rider & Delivery Man categories; NEVER Aadhaar Number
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
          res.status(400).json({ error: 'अमान्य आधार कार्ड फ़ोटो फ़ॉर्मेट / Invalid Aadhaar card photo format' });
          return;
        }
        user.privateDocs = { ...(user.privateDocs || {}), aadhaarPhoto: privateDocs.aadhaarPhoto.trim() };
        addAudit(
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
    const nextIsOpen =
      typeof shopProfile.isOpen === 'boolean' ? shopProfile.isOpen : prevIsOpen;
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
  if (user.role === 'employee' && user.employeeCategory !== 'shopkeeper' && serviceProfile && typeof serviceProfile === 'object') {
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
        serviceTitle: user.name,
        subTypes: [],
        rateAmount: 100,
        rateUnit: 'per_visit' as const,
        availability: 'available' as const,
      }),
      ...serviceProfile,
      frontPhoto: nextFrontPhoto,
      itemPhoto: nextItemPhoto,
      availability: serviceProfile.availability === 'busy' ? ('busy' as const) : ('available' as const),
      rateAmount: Math.max(0, Number(serviceProfile.rateAmount ?? user.serviceProfile?.rateAmount ?? 100)),
    };
    user.serviceProfile = nextServiceProfile;
    if (nextServiceProfile.serviceTitle && prevServiceTitle !== nextServiceProfile.serviceTitle) {
      db.products.forEach((p) => {
        if (p.shopkeeperId === user.id) {
          p.shopName = nextServiceProfile.serviceTitle;
        }
      });
    }
  }
  // Every logged-in user (customer, employee, shopkeeper, etc.) can add/update ONLY their OWN Bank / UPI / QR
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
        res.status(400).json({ error: 'अमान्य QR कोड इमेज फ़ॉर्मेट / Invalid QR code image format' });
        return;
      }
      validatedQr = bankUpi.qrImage.trim();
    }

    if (!cleanAccount && !cleanUpi && !validatedQr) {
      res.status(400).json({
        error: 'कृपया अपना बैंक खाता नंबर, UPI ID या QR कोड में से कम से कम एक विवरण जोड़ें / Enter Bank Account, UPI ID, or QR image',
      });
      return;
    }
    if (cleanAccount && !/^\d{6,20}$/.test(cleanAccount)) {
      res.status(400).json({
        error: 'कृपया सही बैंक खाता नंबर (6 से 20 अंक) लिखें / Enter valid account number (6–20 digits)',
      });
      return;
    }
    if (cleanIfsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
      res.status(400).json({
        error: 'कृपया सही 11-अक्षर का IFSC कोड लिखें / Enter valid 11-character IFSC code',
      });
      return;
    }
    if (cleanUpi && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,}$/.test(cleanUpi)) {
      res.status(400).json({
        error: 'कृपया सही UPI ID लिखें (जैसे name@upi) / Enter valid UPI ID',
      });
      return;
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
      { id: user.id, name: user.name, role: user.role },
      'SELF_BANK_UPI_UPDATED',
      `स्वयं का बैंक/UPI विवरण अपडेट किया गया (बैंक: ${nextBank.bankName || 'N/A'}, खाता: ${maskAccountNumber(nextBank.accountNumber)}, UPI: ${nextBank.upiId || 'N/A'})`,
      user.id
    );
  }

  saveDatabase(db);
  res.json({ user: sanitizeSelfOrAdminUser(user) });
});

// PIN-Verified Self Mobile Number Change
app.post('/api/account/change-mobile', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role === 'master_admin') {
    res.status(400).json({ error: 'Master Admin खाता मोबाइल नंबर से नहीं जुड़ा है' });
    return;
  }
  const { currentPin, newMobile } = req.body || {};
  if (!isValidPin(currentPin)) {
    res.status(400).json({ error: 'कृपया अपना वर्तमान 4-अंक पासवर्ड (PIN) डालें / Enter your current 4-digit PIN' });
    return;
  }
  if (!verifyPin(currentPin.trim(), user.pinHash, user.pinSalt)) {
    res.status(401).json({ error: 'वर्तमान 4-अंक पासवर्ड गलत है / Current 4-digit PIN is incorrect' });
    return;
  }
  if (!isValidMobile(newMobile)) {
    res.status(400).json({ error: 'कृपया सही 10 अंकों का नया मोबाइल नंबर लिखें / Enter a valid 10-digit new mobile number' });
    return;
  }
  const cleanMobile = newMobile.trim();
  if (cleanMobile === user.mobile) {
    res.status(400).json({ error: 'नया मोबाइल नंबर पहले जैसा ही है / New mobile number is same as current' });
    return;
  }
  if (db.users.some((u) => u.id !== user.id && u.mobile === cleanMobile)) {
    res.status(409).json({ error: 'यह मोबाइल नंबर किसी दूसरे खाते में पहले से पंजीकृत है / Mobile number already in use' });
    return;
  }

  const oldMobile = user.mobile;
  user.mobile = cleanMobile;
  addAudit(
    { id: user.id, name: user.name, role: user.role },
    'SELF_MOBILE_CHANGED',
    `पासवर्ड सत्यापन के बाद मोबाइल नंबर बदला गया: ${oldMobile} → ${cleanMobile}`,
    user.id
  );
  saveDatabase(db);
  res.json({ user: sanitizeSelfOrAdminUser(user) });
});

// PIN-Verified Self Category Change (Employee Role Category, Shop Category, or Custom Written Category)
app.post('/api/account/change-category', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role === 'master_admin') {
    res.status(400).json({ error: 'Master Admin की श्रेणी बदली नहीं जा सकती' });
    return;
  }
  const { currentPin, employeeCategory, shopCategoryId, customCategoryName } = req.body || {};
  if (!isValidPin(currentPin)) {
    res.status(400).json({ error: 'कृपया अपना वर्तमान 4-अंक पासवर्ड (PIN) डालें / Enter your current 4-digit PIN' });
    return;
  }
  if (!verifyPin(currentPin.trim(), user.pinHash, user.pinSalt)) {
    res.status(401).json({ error: 'वर्तमान 4-अंक पासवर्ड गलत है / Current 4-digit PIN is incorrect' });
    return;
  }

  const validEmpCategories: EmployeeCategory[] = [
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

  const cleanCustom =
    typeof customCategoryName === 'string' && customCategoryName.trim().length >= 2
      ? customCategoryName.trim().slice(0, 80)
      : '';

  const prevSummary = `${user.employeeCategory || user.role}${user.shopProfile?.categoryId ? `/${user.shopProfile.categoryId}` : ''}`;

  if (typeof employeeCategory === 'string' && employeeCategory.trim()) {
    if (!validEmpCategories.includes(employeeCategory as EmployeeCategory)) {
      res.status(400).json({ error: 'कृपया सही श्रेणी चुनें / Invalid employee category' });
      return;
    }
    const nextEmpCat = employeeCategory as EmployeeCategory;
    if (user.role === 'customer') {
      user.role = 'employee';
    }
    user.employeeCategory = nextEmpCat;
    // Clear Aadhaar photo if switching away from Rider / Delivery Man categories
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

  if (user.employeeCategory === 'shopkeeper' && typeof shopCategoryId === 'string' && shopCategoryId.trim() && shopCategoryId !== '__custom__') {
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
    { id: user.id, name: user.name, role: user.role },
    'SELF_CATEGORY_CHANGED',
    `पासवर्ड सत्यापन के बाद श्रेणी बदली गई: ${prevSummary} → ${nextSummary}`,
    user.id
  );
  saveDatabase(db);
  res.json({ user: sanitizeSelfOrAdminUser(user), categoryRequest: createdRequest });
});

// Customer Self-Upgrade Inside "Account": Create a Shopkeeper or Employee Account (PIN-Verified)
app.post('/api/account/become-employee', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role === 'master_admin' || user.role === 'sub_admin') {
    res.status(400).json({ error: 'Admin खाते को बदला नहीं जा सकता / Admin account cannot be converted' });
    return;
  }
  if (user.role !== 'customer') {
    res.status(400).json({
      error: 'आपका खाता पहले से कर्मचारी / दुकानदार है — श्रेणी बदलने के लिए नीचे श्रेणी बदलाव विकल्प का उपयोग करें।',
    });
    return;
  }

  const {
    currentPin,
    employeeCategory,
    shopProfile,
    serviceProfile,
    customCategoryName,
    bankUpi,
    privateDocs,
  } = req.body || {};

  if (!isValidPin(currentPin)) {
    res.status(400).json({ error: 'कृपया अपना वर्तमान 4-अंक पासवर्ड (PIN) डालें / Enter your current 4-digit PIN' });
    return;
  }
  if (!verifyPin(currentPin.trim(), user.pinHash, user.pinSalt)) {
    res.status(401).json({ error: 'वर्तमान 4-अंक पासवर्ड गलत है / Current 4-digit PIN is incorrect' });
    return;
  }

  const validEmpCategories: EmployeeCategory[] = [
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

  if (typeof employeeCategory !== 'string' || !validEmpCategories.includes(employeeCategory as EmployeeCategory)) {
    res.status(400).json({ error: 'कृपया दुकानदार या कर्मचारी की सही श्रेणी चुनें / Select a valid employee category' });
    return;
  }

  const nextEmpCat = employeeCategory as EmployeeCategory;
  const cleanCustom =
    typeof customCategoryName === 'string' && customCategoryName.trim().length >= 2
      ? customCategoryName.trim().slice(0, 80)
      : undefined;

  // Validate optional Aadhaar photo (STRICTLY ONLY for Rider / Delivery Man; NEVER Aadhaar number)
  let nextAadhaarPhoto: string | undefined;
  if (AADHAAR_PHOTO_ONLY_CATEGORIES.includes(nextEmpCat) && privateDocs?.aadhaarPhoto) {
    if (!isValidImageUrl(privateDocs.aadhaarPhoto)) {
      res.status(400).json({ error: 'अमान्य आधार फ़ोटो फ़ॉर्मेट / Invalid Aadhaar photo format' });
      return;
    }
    nextAadhaarPhoto = privateDocs.aadhaarPhoto.trim();
  }

  // Validate optional QR scanner photo inside bankUpi
  let validatedQr = user.bankUpi?.qrImage;
  if (bankUpi && typeof bankUpi === 'object' && typeof bankUpi.qrImage === 'string' && bankUpi.qrImage.trim()) {
    if (!isValidImageUrl(bankUpi.qrImage)) {
      res.status(400).json({ error: 'अमान्य QR स्कैनर फ़ोटो फ़ॉर्मेट / Invalid QR scanner photo format' });
      return;
    }
    validatedQr = bankUpi.qrImage.trim();
  }

  const now = new Date().toISOString();
  user.role = 'employee';
  user.employeeCategory = nextEmpCat;
  user.contactEnabled = true; // Default ON on becoming employee; toggleable anytime
  if (cleanCustom) {
    user.customCategoryName = cleanCustom;
  }

  if (nextEmpCat === 'shopkeeper') {
    const cleanShopName =
      typeof shopProfile?.shopName === 'string' && shopProfile.shopName.trim()
        ? shopProfile.shopName.trim().slice(0, 100)
        : `${user.name} स्टोर`;
    const cleanCatId =
      typeof shopProfile?.categoryId === 'string' &&
      shopProfile.categoryId.trim() &&
      shopProfile.categoryId !== '__custom__'
        ? shopProfile.categoryId.trim()
        : 'kirana';
    user.shopProfile = {
      shopName: cleanShopName,
      shopPhoto: isValidImageUrl(shopProfile?.shopPhoto) ? shopProfile.shopPhoto : undefined,
      categoryId: cleanCatId,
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
    { id: user.id, name: user.name, role: user.role },
    'CUSTOMER_BECAME_EMPLOYEE',
    `ग्राहक ने अपने Account से ${nextEmpCat === 'shopkeeper' ? `दुकानदार (${user.shopProfile?.shopName})` : `कर्मचारी (${nextEmpCat})`} खाता बनाया`,
    user.id
  );
  saveDatabase(db);
  res.json({ user: sanitizeSelfOrAdminUser(user) });
});

// --- Categories & New Category Requests ---
app.get('/api/categories', (_req, res) => {
  res.json({ categories: db.categories });
});

app.post('/api/category-requests', (req, res) => {
  const { requestedName, requesterName } = req.body || {};
  if (!requestedName || typeof requestedName !== 'string' || requestedName.trim().length < 2) {
    res.status(400).json({ error: 'कृपया नई श्रेणी का नाम लिखें या बोलें / Enter a category name' });
    return;
  }
  const resolved = resolveSessionUser(req);
  const item: CategoryRequest = {
    id: generateId('catreq'),
    requestedName: requestedName.trim().slice(0, 80),
    requestedByUserId: resolved?.user.id,
    requestedByName: resolved?.user.name || (typeof requesterName === 'string' && requesterName.trim() ? requesterName.trim().slice(0, 60) : 'अतिथि यूज़र'),
    requestedByMobile: resolved?.user.mobile,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  db.categoryRequests.unshift(item);
  addAudit(
    { id: resolved?.user.id || 'guest', name: item.requestedByName, role: resolved?.user.role || 'guest' },
    'CATEGORY_REQUESTED',
    `नई श्रेणी जोड़ने का अनुरोध: "${item.requestedName}"`
  );
  saveDatabase(db);
  res.status(201).json({ request: item });
});

// --- Shops & Products (Inside category: STRICTLY shopkeepers & their captured photos only!) ---
app.get('/api/shops', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId.trim() : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const district = typeof req.query.district === 'string' ? req.query.district.trim().toLowerCase() : '';

  const shopkeepers = db.users
    .filter((u) => {
      if (!isEmployeeVisibleInListings(u)) return false;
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
            u.employeeCategory === 'beauty_parlour'
              ? 'all_beauty_parlour_shop'
              : 'all_csc_center_shop',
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
        pub.tokenQueue = buildTokenQueueSummary(u.id);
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

  // If searching by query, keep shops that match either shop metadata or have matching products
  const filteredShops = q
    ? shopkeepers.filter((s) => {
        const hay = `${s.shopProfile?.shopName} ${s.shopProfile?.description} ${s.name} ${s.address.village} ${s.address.city}`.toLowerCase();
        return hay.includes(q) || products.some((p) => p.shopkeeperId === s.id);
      })
    : shopkeepers;

  res.json({ shops: filteredShops, products });
});

app.get('/api/my-products', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const items = db.products.filter((p) => p.shopkeeperId === user.id);
  res.json({ products: items });
});

// Unlimited Products across ALL Employee Categories: Camera or Phone Gallery Photo!
app.post('/api/products', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  if (user.role !== 'employee') {
    res.status(403).json({ error: 'केवल पंजीकृत कर्मचारी / दुकानदार ही सामान जोड़ सकते हैं / Only registered employees can add products' });
    return;
  }
  const existingCount = db.products.filter((p) => p.shopkeeperId === user.id).length;
  if (existingCount >= 5) {
    res.status(400).json({
      error: 'अधिकतम 5 सामान की सीमा पूरी हो गई है। नया सामान जोड़ने के लिए पहले कोई आइटम हटाएँ (Delete)। / Maximum 5 items allowed. Please delete an existing item first.',
    });
    return;
  }
  const { name, price, mrp, unitWeight, description, stock, available, photoData } = req.body || {};
  if (!isValidImageUrl(photoData)) {
    res.status(400).json({ error: 'बिना फोटो के सामान नहीं जोड़ा जा सकता — कृपया कैमरे से फोटो खींचें या गैलरी से चुनें / Photo from camera or gallery is required' });
    return;
  }
  if (!name || typeof name !== 'string' || name.trim().length < 2) {
    res.status(400).json({ error: 'सामान का नाम आवश्यक है / Product name is required' });
    return;
  }
  const numPrice = Number(price);
  const numMrp = Number(mrp) || numPrice;
  if (!Number.isFinite(numPrice) || numPrice <= 0) {
    res.status(400).json({ error: 'सही कीमत दर्ज करें / Enter a valid price' });
    return;
  }

  const now = new Date().toISOString();
  const displayShopName =
    user.shopProfile?.shopName ||
    user.serviceProfile?.serviceTitle ||
    user.name;
  const resolvedCategoryId =
    user.shopProfile?.categoryId ||
    user.employeeCategory ||
    'other_provider';

  const product: Product = {
    id: generateId('prod'),
    shopkeeperId: user.id,
    shopName: displayShopName,
    categoryId: resolvedCategoryId,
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
  saveDatabase(db);
  res.status(201).json({ product });
});

app.patch('/api/products/:id', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const prod = db.products.find((p) => p.id === req.params.id);
  if (!prod) {
    res.status(404).json({ error: 'सामान नहीं मिला / Product not found' });
    return;
  }
  if (prod.shopkeeperId !== user.id && user.role !== 'master_admin') {
    res.status(403).json({ error: 'अनुमति नहीं है / Forbidden' });
    return;
  }
  const { name, price, mrp, unitWeight, description, stock, available, photoData } = req.body || {};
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
  saveDatabase(db);
  res.json({ product: prod });
});

app.delete('/api/products/:id', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const idx = db.products.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'सामान नहीं मिला / Product not found' });
    return;
  }
  if (db.products[idx].shopkeeperId !== user.id && user.role !== 'master_admin') {
    res.status(403).json({ error: 'अनुमति नहीं है / Forbidden' });
    return;
  }
  db.products.splice(idx, 1);
  saveDatabase(db);
  res.json({ ok: true });
});

app.post('/api/shops/:id/rate', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const numRating = Math.round(Number(req.body?.rating));
  if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
    res.status(400).json({ error: 'कृपया 1 से 5 के बीच स्टार चुनें / Please select 1 to 5 stars' });
    return;
  }
  const shop = db.users.find((u) => u.id === req.params.id);
  if (!shop) {
    res.status(404).json({ error: 'दुकान नहीं मिली / Shop not found' });
    return;
  }
  if (shop.id === user.id) {
    res.status(400).json({ error: 'आप अपनी ही दुकान को रेटिंग नहीं दे सकते / Cannot rate your own shop' });
    return;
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
  saveDatabase(db);
  res.json({
    shop: sanitizePublicUser(shop),
    ratingAvg: nextAvg,
    ratingCount: nextCount,
    userRating: numRating,
  });
});

app.post('/api/products/:id/rate', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const numRating = Math.round(Number(req.body?.rating));
  if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
    res.status(400).json({ error: 'कृपया 1 से 5 के बीच स्टार चुनें / Please select 1 to 5 stars' });
    return;
  }
  const prod = db.products.find((p) => p.id === req.params.id);
  if (!prod) {
    res.status(404).json({ error: 'प्रोडक्ट नहीं मिला / Product not found' });
    return;
  }
  if (prod.shopkeeperId === user.id) {
    res.status(400).json({ error: 'आप अपने ही प्रोडक्ट को रेटिंग नहीं दे सकते / Cannot rate your own product' });
    return;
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
      : Object.values(prod.ratingsByUser || {}).reduce((acc, v) => acc + Number(v || 0), 0);

  const nextCount = hadPrev ? prevCount : prevCount + 1;
  const nextSum = hadPrev ? prevSum - prevRating + numRating : prevSum + numRating;
  const nextAvg = nextCount > 0 ? Number((nextSum / nextCount).toFixed(1)) : 0;

  nextRatings[user.id] = numRating;
  prod.ratingsByUser = nextRatings;
  prod.ratingCount = nextCount;
  prod.ratingSum = nextSum;
  prod.ratingAvg = nextAvg;
  prod.updatedAt = new Date().toISOString();
  saveDatabase(db);
  res.json({
    product: prod,
    ratingAvg: nextAvg,
    ratingCount: nextCount,
    userRating: numRating,
  });
});

// --- Services & Vehicles Providers (Sanitized: NEVER exposes privateDocs or bank details!) ---
app.get('/api/providers', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const district = typeof req.query.district === 'string' ? req.query.district.trim().toLowerCase() : '';

  const providers = db.users
    .filter((u) => {
      if (!isEmployeeVisibleInListings(u)) return false;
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
        pub.tokenQueue = buildTokenQueueSummary(u.id);
      }

      return pub;
    });

  const activeProviderIds = new Set(providers.map((p) => p.id));
  const providerProducts = db.products.filter((prod) => activeProviderIds.has(prod.shopkeeperId));

  res.json({ providers, providerProducts });
});

// --- Orders, Delivery, COD / UPI on Delivery & Settlement ---
app.get('/api/orders', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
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
    // All employees (shopkeepers & all other categories) see both orders received for their items AND orders they placed
    orders = db.orders.filter((o) => o.shopkeeperId === user.id || o.customerId === user.id);
  }
  const sortedOrders = [...orders].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  res.json({ orders: sortedOrders.map((o) => sanitizeOrderForViewer(o, user)) });
});

app.post('/api/orders', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const { items, deliveryMethod, paymentMethod, deliveryAddress, upiReference } = req.body || {};
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'कार्ट खाली है / Cart is empty' });
    return;
  }
  const accountMob = normalizeOrderMobile(user.mobile);
  if (!accountMob) {
    res.status(400).json({
      error: 'ऑर्डर करने के लिए आपके खाते में 10 अंकों का मान्य मोबाइल नंबर दर्ज होना अनिवार्य है। बिना मोबाइल नंबर वाले खाते से ऑर्डर नहीं किया जा सकता / Your account must have a valid 10-digit mobile number to place an order.',
    });
    return;
  }

  // Group items by shopkeeper so each shop gets its own clean order with 0% commission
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
    res.status(400).json({ error: 'कोई उपलब्ध सामान नहीं मिला / No available items found' });
    return;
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
      res.status(400).json({
        error: 'आप अपनी खुद की दुकान से ऑर्डर नहीं कर सकते — किसी दूसरे दुकानदार से सामान खरीदें / You cannot order from your own shop; you can buy from any other shopkeeper.',
      });
      return;
    }
    const shopUser = db.users.find((u) => u.id === shopkeeperId);
    if (!shopUser || shopUser.status !== 'active') continue;
    const sellerDisplayName =
      shopUser.shopProfile?.shopName ||
      shopUser.serviceProfile?.serviceTitle ||
      shopUser.name;
    if (shopUser.shopProfile?.isOpen === false) {
      res.status(400).json({
        error: `${sellerDisplayName} अभी दुकानदार द्वारा बंद (Off) की गई है — कृपया दुकान चालू (On) होने पर ऑर्डर करें / This shop is currently Closed (Off) by the shopkeeper.`,
      });
      return;
    }
    if (validPay === 'cod' && shopUser.shopProfile && !shopUser.shopProfile.codEnabled) {
      res.status(400).json({ error: `${sellerDisplayName} में अभी COD बंद है, कृपया UPI चुनें / COD disabled at this shop` });
      return;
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
      commissionAmount: 0, // Strictly 0% DafaiBazaar commission
      deliveryFee,
      totalAmount,
      deliveryMethod: validDelivery,
      deliveryPartnerId: assignedPartner?.id,
      deliveryPartnerName: assignedPartner?.name,
      paymentMethod: validPay,
      paymentStatus: validPay === 'online_demo' ? 'paid_demo' : 'pending',
      transactionId:
        validPay === 'upi_direct'
          ? cleanUpiRef || `UPI-DIRECT-PENDING`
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
    db.orders.unshift(order);
    createdOrders.push(order);

    // Deduct stock cleanly
    for (const r of shopItems) {
      r.prod.stock = Math.max(0, r.prod.stock - r.qty);
    }
  }

  saveDatabase(db);
  res.status(201).json({ orders: createdOrders });
});

app.patch('/api/orders/:id/status', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const order = db.orders.find((o) => o.id === req.params.id);
  if (!order) {
    res.status(404).json({ error: 'ऑर्डर नहीं मिला / Order not found' });
    return;
  }
  const isDeliveryWorker =
    user.employeeCategory === 'delivery_partner' ||
    user.employeeCategory === 'cycle_rider' ||
    user.employeeCategory === 'divyang_tricycle_delivery';

  const canUpdate =
    user.role === 'master_admin' ||
    user.role === 'sub_admin' ||
    order.shopkeeperId === user.id ||
    order.deliveryPartnerId === user.id ||
    (isDeliveryWorker && order.deliveryMethod === 'delivery_partner');

  if (!canUpdate) {
    res.status(403).json({ error: 'अनुमति नहीं है / Forbidden' });
    return;
  }

  const { status, note, deliveryMethod, confirmPayment, transactionId } = req.body || {};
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
      isDemoMode: !getPaymentGatewayMode().isPaidGateway,
      createdAt: now,
    });
  }

  order.updatedAt = now;
  saveDatabase(db);
  res.json({ order: sanitizeOrderForViewer(order, user) });
});

app.post('/api/orders/:id/settle', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const order = db.orders.find((o) => o.id === req.params.id);
  if (!order) {
    res.status(404).json({ error: 'ऑर्डर नहीं मिला' });
    return;
  }
  const canSettle =
    user.role === 'master_admin' ||
    user.role === 'sub_admin' ||
    order.shopkeeperId === user.id ||
    order.deliveryPartnerId === user.id;

  if (!canSettle) {
    res.status(403).json({ error: 'अनुमति नहीं है' });
    return;
  }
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
    isDemoMode: !getPaymentGatewayMode().isPaidGateway,
    createdAt: now,
  });

  addAudit(
    { id: user.id, name: user.name, role: user.role },
    'COD_SETTLED',
    `ऑर्डर ${order.receiptNo} का ₹${order.subtotal} सेटलमेंट पूर्ण (Txn: ${txnId})`,
    order.id
  );
  saveDatabase(db);
  res.json({ order: sanitizeOrderForViewer(order, user) });
});

// --- Service & Vehicle Bookings ---
app.get('/api/bookings', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  let bookings: ServiceBooking[] = [];
  if (user.role === 'master_admin' || user.role === 'sub_admin') {
    bookings = db.bookings;
  } else if (user.role === 'customer') {
    bookings = db.bookings.filter((b) => b.customerId === user.id);
  } else {
    bookings = db.bookings.filter((b) => b.providerId === user.id || b.customerId === user.id);
  }
  const sortedBookings = [...bookings].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  res.json({ bookings: sortedBookings.map((b) => sanitizeBookingForViewer(b, user)) });
});

app.post('/api/bookings', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const { providerId, serviceSummary, scheduledDate, notes, paymentMethod } = req.body || {};
  const accountMob = normalizeOrderMobile(user.mobile);
  if (!accountMob) {
    res.status(400).json({
      error: 'बुकिंग करने के लिए आपके खाते में 10 अंकों का मान्य मोबाइल नंबर दर्ज होना अनिवार्य है। बिना मोबाइल नंबर वाले खाते से बुकिंग नहीं हो सकती / Your account must have a valid 10-digit mobile number to make a booking.',
    });
    return;
  }
  const provider = db.users.find((u) => u.id === providerId && u.role === 'employee' && u.status === 'active');
  if (!provider || !provider.employeeCategory) {
    res.status(404).json({ error: 'सेवा प्रदाता उपलब्ध नहीं है / Provider not found' });
    return;
  }
  const now = new Date().toISOString();
  const booking: ServiceBooking = {
    id: generateId('bk'),
    bookingNo: `BK-${Math.floor(10000 + Math.random() * 89999)}`,
    customerId: user.id,
    customerName: user.name,
    customerMobile: accountMob,
    customerAddress: user.address,
    providerId: provider.id,
    providerName: provider.name,
    providerCategory: provider.employeeCategory,
    serviceSummary: String(serviceSummary || provider.serviceProfile?.serviceTitle || 'सेवा बुकिंग').slice(0, 140),
    scheduledDate: String(scheduledDate || new Date().toISOString().slice(0, 10)),
    notes: typeof notes === 'string' ? notes.slice(0, 240) : '',
    quotedFee: provider.serviceProfile?.rateAmount || 100,
    paymentMethod: paymentMethod === 'upi_on_delivery' ? 'upi_on_delivery' : 'cod',
    paymentStatus: 'pending',
    status: 'requested',
    createdAt: now,
    updatedAt: now,
  };
  db.bookings.unshift(booking);
  saveDatabase(db);
  res.status(201).json({ booking });
});

app.patch('/api/bookings/:id', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const booking = db.bookings.find((b) => b.id === req.params.id);
  if (!booking) {
    res.status(404).json({ error: 'बुकिंग नहीं मिली' });
    return;
  }
  if (booking.providerId !== user.id && booking.customerId !== user.id && user.role !== 'master_admin') {
    res.status(403).json({ error: 'अनुमति नहीं है' });
    return;
  }
  const { status, confirmPayment } = req.body || {};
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
      isDemoMode: !getPaymentGatewayMode().isPaidGateway,
      createdAt: now,
    });
  }
  booking.updatedAt = now;
  saveDatabase(db);
  res.json({ booking: sanitizeBookingForViewer(booking, user) });
});

// --- Salon & CSC Center Daily Token Queue System ---
app.get('/api/tokens', requireAuth, (req: AuthedRequest, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = req.authUser!;
  const all = db.tokens || [];
  let visible: QueueToken[];
  if (user.role === 'master_admin' || user.role === 'sub_admin') {
    visible = all;
  } else {
    visible = all.filter((tk) => tk.customerId === user.id || tk.targetId === user.id);
  }
  res.json({ tokens: visible });
});

app.post('/api/tokens', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const { targetId, serviceNote } = req.body || {};
  const target = db.users.find((u) => u.id === targetId && u.role === 'employee' && u.status === 'active');
  if (!target) {
    res.status(404).json({ error: 'सैलून या CSC सेंटर नहीं मिला / Salon or CSC Center not found' });
    return;
  }
  const kind = getSalonOrCscKind(target);
  if (!kind) {
    res.status(400).json({ error: 'टोकन सुविधा केवल सैलून / ब्यूटी पार्लर और CSC सेंटर के लिए है' });
    return;
  }
  if (target.id === user.id) {
    res.status(400).json({ error: 'आप अपने ही सेंटर से टोकन नहीं ले सकते' });
    return;
  }
  if (!Array.isArray(db.tokens)) db.tokens = [];
  const todayDate = getTodayIstDate();
  const todayTokens = db.tokens.filter((tk) => tk.targetId === target.id && tk.tokenDate === todayDate);
  const nextNumber =
    todayTokens.length > 0 ? Math.max(...todayTokens.map((tk) => tk.tokenNumber)) + 1 : 1;
  const now = new Date().toISOString();

  const token: QueueToken = {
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

  db.tokens.unshift(token);
  saveDatabase(db);
  res.status(201).json({
    token,
    queueSummary: buildTokenQueueSummary(target.id),
  });
});

app.patch('/api/tokens/:id/status', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const list = db.tokens || [];
  const token = list.find((tk) => tk.id === req.params.id);
  if (!token) {
    res.status(404).json({ error: 'टोकन नहीं मिला / Token not found' });
    return;
  }
  const isOwner = token.targetId === user.id;
  const isCustomer = token.customerId === user.id;
  const isAdmin = user.role === 'master_admin' || user.role === 'sub_admin';
  const nextStatus = req.body?.status as TokenStatus;

  if (!['waiting', 'called', 'completed', 'cancelled'].includes(nextStatus)) {
    res.status(400).json({ error: 'अमान्य टोकन स्थिति' });
    return;
  }
  if (!isOwner && !isAdmin && !(isCustomer && nextStatus === 'cancelled')) {
    res.status(403).json({ error: 'अनुमति नहीं है / Forbidden' });
    return;
  }

  token.status = nextStatus;
  token.updatedAt = new Date().toISOString();
  saveDatabase(db);
  res.json({ token, queueSummary: buildTokenQueueSummary(token.targetId) });
});

// --- Payment Ledger & Employee Subscription Payment Recording ---
app.get('/api/ledger', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const entries =
    user.role === 'master_admin' || user.role === 'sub_admin'
      ? db.ledger
      : db.ledger.filter((l) => l.userId === user.id);
  res.json({ ledger: entries });
});

app.post('/api/ledger', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const { direction, amount, method, counterparty, note, transactionId } = req.body || {};
  const cleanedAmt = typeof amount === 'number' ? amount : Number(String(amount ?? '').replace(/[^\d.]/g, ''));
  if (!Number.isFinite(cleanedAmt) || cleanedAmt <= 0 || cleanedAmt > 10_000_000) {
    res.status(400).json({ error: 'कृपया सही राशि (₹1 या अधिक) दर्ज करें / Enter a valid positive amount' });
    return;
  }
  const numAmt = cleanedAmt;
  const now = new Date().toISOString();
  const resolvedDirection = ['received', 'sent', 'subscription', 'settlement'].includes(direction)
    ? direction
    : 'received';
  let cleanTxId: string;
  if (resolvedDirection === 'subscription') {
    const normalizedUtr = normalizeUtr(transactionId);
    if (!isValidUtrNumber(normalizedUtr)) {
      res.status(400).json({
        error:
          'कृपया भुगतान के बाद 10 से 24 अंकों/अक्षरों का मान्य UTR / Transaction ID दर्ज करें (कम से कम 8 अंक आवश्यक) / Enter a valid UTR / Transaction ID after payment',
      });
      return;
    }
    const duplicateOtherUser = db.ledger.some(
      (l) =>
        l.direction === 'subscription' &&
        l.userId !== user.id &&
        normalizeUtr(l.transactionId).toUpperCase() === normalizedUtr.toUpperCase()
    );
    if (duplicateOtherUser) {
      res.status(409).json({
        error:
          'यह UTR नंबर पहले ही किसी अन्य खाते में उपयोग हो चुका है — कृपया अपना सही UTR नंबर लिखें / This UTR has already been used',
      });
      return;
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
    amount: Math.round(numAmt),
    method: String(method || 'UPI / QR').slice(0, 40),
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
      { id: user.id, name: user.name, role: user.role },
      'SUBSCRIPTION_RECORDED',
      `कर्मचारी सदस्यता भुगतान दर्ज: ₹${entry.amount} (${entry.method} · ${entry.transactionId})`,
      user.id
    );
  }
  saveDatabase(db);
  res.status(201).json({ entry, user: sanitizeSelfOrAdminUser(user) });
});

// --- Complaints ---
app.get('/api/complaints', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const items =
    user.role === 'master_admin' || user.role === 'sub_admin'
      ? db.complaints
      : db.complaints.filter((c) => c.userId === user.id);
  res.json({ complaints: items });
});

app.post('/api/complaints', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const { subject, details, orderOrBookingId } = req.body || {};
  if (!subject || typeof subject !== 'string' || subject.trim().length < 3) {
    res.status(400).json({ error: 'कृपया शिकायत का विषय लिखें' });
    return;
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
  saveDatabase(db);
  res.status(201).json({ complaint });
});

// Helper: compute Master Admin's authoritative total received money summary (subscriptions + direct Bank/UPI receipts)
function buildMasterAdminFinance(): MasterAdminFinanceSummary {
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const monthStr = now.toISOString().slice(0, 7);

  const subRecords: MasterAdminReceiptRecord[] = db.ledger
    .filter((l) => l.direction === 'subscription' && l.amount > 0)
    .map((l) => {
      const payer = db.users.find((u) => u.id === l.userId);
      return {
        id: l.id,
        source: 'subscription',
        payerName: l.userName,
        payerMobile: payer?.mobile,
        amount: l.amount,
        method: l.method,
        referenceNo: l.transactionId,
        note: l.note,
        receivedAt: l.createdAt,
      };
    });

  const directRecords: MasterAdminReceiptRecord[] = (db.masterAdminReceipts || []).map((r) => ({
    ...r,
    source: 'direct_receipt',
  }));

  const allRecords = [...subRecords, ...directRecords].sort(
    (a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime()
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

// --- Master Admin APIs ---
app.get('/api/admin/overview', requireAdmin, (req: AuthedRequest, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const admin = req.authUser!;
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const monthStr = now.toISOString().slice(0, 7);
  const yearStr = now.toISOString().slice(0, 4);

  const calcStats = (prefix: string) => {
    const matchedOrders = db.orders.filter((o) => o.createdAt.startsWith(prefix));
    const matchedBookings = db.bookings.filter((b) => b.createdAt.startsWith(prefix));
    return {
      orderCount: matchedOrders.length,
      orderVolume: matchedOrders.reduce((s, o) => s + o.totalAmount, 0),
      bookingCount: matchedBookings.length,
      commissionEarned: 0, // Always 0%
    };
  };

  // Master Admin sees ALL accounts from across all of India (no region/pincode limit); non-master roles never see the full user list
  const allIndiaUsers =
    admin.role === 'master_admin'
      ? db.users
          .filter((u) => u.role !== 'master_admin')
          .map(sanitizeSelfOrAdminUser)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      : [];

  res.json({
    users: allIndiaUsers,
    categories: db.categories,
    categoryRequests: db.categoryRequests,
    products: db.products,
    orders: db.orders,
    bookings: db.bookings,
    ledger: db.ledger,
    complaints: db.complaints,
    subscriptionConfig: db.subscriptionConfig,
    auditLogs: db.auditLogs,
    masterAdminBank: admin.role === 'master_admin' ? db.masterAdminBank || null : null,
    masterAdminFinance: admin.role === 'master_admin' ? buildMasterAdminFinance() : null,
    analytics: {
      daily: calcStats(todayStr),
      monthly: calcStats(monthStr),
      yearly: calcStats(yearStr),
      pendingCodSettlements: db.orders.filter((o) => o.settlementStatus === 'pending_settlement').length,
      pendingCodAmount: db.orders
        .filter((o) => o.settlementStatus === 'pending_settlement')
        .reduce((s, o) => s + o.subtotal, 0),
    },
  });
});

// Master Admin Only: Get / Add / Change Master Admin's Own Bank Account, UPI ID & QR
function maskAccountNumber(acc?: string): string {
  const digits = (acc || '').replace(/\D/g, '');
  if (digits.length <= 4) return digits ? `XXXX${digits}` : 'N/A';
  return `${'X'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

app.get('/api/admin/bank-account', requireAdmin, (req: AuthedRequest, res) => {
  const admin = req.authUser!;
  if (admin.role !== 'master_admin') {
    res.status(403).json({ error: 'केवल Master Admin अपना बैंक खाता देख सकते हैं' });
    return;
  }
  res.json({
    masterAdminBank: db.masterAdminBank || null,
    masterAdminFinance: buildMasterAdminFinance(),
  });
});

app.put('/api/admin/bank-account', requireAdmin, (req: AuthedRequest, res) => {
  const admin = req.authUser!;
  if (admin.role !== 'master_admin') {
    res.status(403).json({ error: 'केवल Master Admin अपना बैंक खाता जोड़ या बदल सकते हैं' });
    return;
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
  } = req.body || {};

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
      res.status(400).json({ error: 'अमान्य QR कोड इमेज फ़ॉर्मेट / Invalid QR code image format' });
      return;
    }
    validatedQr = qrImage.trim();
  }

  if (!cleanAccount && !cleanUpi && !validatedQr) {
    res.status(400).json({ error: 'कृपया बैंक खाता नंबर, UPI ID या QR कोड में से कम से कम एक जोड़ें / Enter Bank Account, UPI ID, or QR code' });
    return;
  }
  if (cleanAccount && !/^\d{6,20}$/.test(cleanAccount)) {
    res.status(400).json({ error: 'कृपया सही बैंक खाता नंबर (6 से 20 अंक) लिखें / Enter valid account number (6–20 digits)' });
    return;
  }
  if (cleanIfsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
    res.status(400).json({ error: 'कृपया सही 11-अक्षर का IFSC कोड लिखें / Enter valid 11-character IFSC code' });
    return;
  }
  if (cleanUpi && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,}$/.test(cleanUpi)) {
    res.status(400).json({ error: 'कृपया सही UPI ID लिखें (जैसे name@upi) / Enter valid UPI ID' });
    return;
  }

  const hadExisting = Boolean(db.masterAdminBank?.accountNumber || db.masterAdminBank?.upiId || db.masterAdminBank?.qrImage);
  const previousSummary = hadExisting
    ? `${db.masterAdminBank?.bankName || 'UPI'} (${maskAccountNumber(db.masterAdminBank?.accountNumber)}${db.masterAdminBank?.upiId ? `, ${db.masterAdminBank.upiId}` : ''})`
    : '';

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
  const action = hadExisting ? 'MASTER_ADMIN_BANK_UPDATED' : 'MASTER_ADMIN_BANK_ADDED';
  const details = hadExisting
    ? `Master Admin बैंक/UPI बदला गया: ${previousSummary} → ${cleanBank || 'UPI'} (${maskedNew}${cleanIfsc ? `, IFSC: ${cleanIfsc}` : ''}${cleanBranch ? `, शाखा: ${cleanBranch}` : ''}${cleanUpi ? `, UPI: ${cleanUpi}` : ''})`
    : `Master Admin बैंक/UPI जोड़ा गया: ${cleanBank || 'UPI'} (${maskedNew}${cleanIfsc ? `, IFSC: ${cleanIfsc}` : ''}${cleanBranch ? `, शाखा: ${cleanBranch}` : ''}${cleanUpi ? `, UPI: ${cleanUpi}` : ''})`;

  addAudit({ id: admin.id, name: admin.name, role: admin.role }, action, details, 'master_admin_bank');
  saveDatabase(db);
  res.json({ masterAdminBank: updated, auditLogs: db.auditLogs });
});

// Master Admin Only: Record Direct Payment Received into Master Admin Bank/UPI
app.post('/api/admin/received-payments', requireAdmin, (req: AuthedRequest, res) => {
  const admin = req.authUser!;
  if (admin.role !== 'master_admin') {
    res.status(403).json({ error: 'केवल Master Admin प्राप्त राशि का रिकॉर्ड दर्ज कर सकते हैं' });
    return;
  }
  const { payerName, payerMobile, amount, method, referenceNo, note } = req.body || {};
  const cleanPayer = typeof payerName === 'string' && payerName.trim() ? payerName.trim().slice(0, 100) : 'सीधी प्राप्ति';
  const numAmount = typeof amount === 'number' ? amount : Number(String(amount ?? '').replace(/[^\d.]/g, ''));
  const cleanMethod = typeof method === 'string' && method.trim() ? method.trim().slice(0, 40) : 'UPI';
  const cleanRef =
    typeof referenceNo === 'string' && referenceNo.trim()
      ? referenceNo.trim().slice(0, 60)
      : `REC-${Date.now().toString(36).toUpperCase()}`;
  const cleanNote = typeof note === 'string' && note.trim() ? note.trim().slice(0, 200) : 'Master Admin द्वारा प्राप्त राशि दर्ज';
  const cleanMobile = typeof payerMobile === 'string' ? payerMobile.replace(/\D/g, '').slice(0, 10) : '';

  if (!Number.isFinite(numAmount) || numAmount < 1 || numAmount > 10_000_000) {
    res.status(400).json({ error: 'कृपया सही राशि (₹1 या अधिक) लिखें / Enter a valid positive amount' });
    return;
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

  if (!Array.isArray(db.masterAdminReceipts)) {
    db.masterAdminReceipts = [];
  }
  db.masterAdminReceipts.unshift(entry);

  addAudit(
    { id: admin.id, name: admin.name, role: admin.role },
    'MASTER_ADMIN_PAYMENT_RECEIVED',
    `प्राप्त राशि दर्ज: ₹${entry.amount} (${entry.payerName} · ${entry.method} · Ref: ${entry.referenceNo})`,
    entry.id
  );
  saveDatabase(db);
  res.status(201).json({
    receipt: entry,
    masterAdminFinance: buildMasterAdminFinance(),
    auditLogs: db.auditLogs,
  });
});

// Master Admin: Reset forgotten 4-digit PIN for any user/employee
app.post('/api/admin/users/:id/reset-pin', requireAdmin, (req: AuthedRequest, res) => {
  const admin = req.authUser!;
  if (admin.role !== 'master_admin') {
    res.status(403).json({ error: 'केवल Master Admin पासवर्ड रीसेट कर सकते हैं' });
    return;
  }
  const { newPin } = req.body || {};
  if (!isValidPin(newPin)) {
    res.status(400).json({ error: 'नया पासवर्ड ठीक 4 अंकों का होना चाहिए / New PIN must be 4 digits' });
    return;
  }
  const target = db.users.find((u) => u.id === req.params.id && u.role !== 'master_admin');
  if (!target) {
    res.status(404).json({ error: 'यूज़र नहीं मिला' });
    return;
  }
  const sec = hashPin(newPin.trim());
  target.pinHash = sec.hash;
  target.pinSalt = sec.salt;
  addAudit(
    { id: admin.id, name: admin.name, role: admin.role },
    'USER_PIN_RESET',
    `${target.name} (${target.mobile}) का 4-अंक पासवर्ड Master Admin द्वारा रीसेट किया गया`,
    target.id
  );
  saveDatabase(db);
  res.json({ ok: true });
});

// Master Admin: Activate / Suspend / Block Account (revokes persistent session immediately!)
app.patch('/api/admin/users/:id/status', requireAdmin, (req: AuthedRequest, res) => {
  const admin = req.authUser!;
  if (admin.role !== 'master_admin') {
    res.status(403).json({ error: 'केवल Master Admin खाता स्थिति बदल सकते हैं' });
    return;
  }
  const { status } = req.body || {};
  const allowed: AccountStatus[] = ['active', 'suspended', 'blocked'];
  if (!allowed.includes(status)) {
    res.status(400).json({ error: 'अमान्य स्थिति' });
    return;
  }
  const target = db.users.find((u) => u.id === req.params.id && u.role !== 'master_admin');
  if (!target) {
    res.status(404).json({ error: 'यूज़र नहीं मिला' });
    return;
  }
  target.status = status;
  if (status !== 'active') {
    db.sessions = db.sessions.filter((s) => s.userId !== target.id);
  } else if (target.role === 'employee') {
    // When Master Admin approves/activates an employee/shop, make it LIVE immediately for all users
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
    if (!isEmployeeVisibleInListings(target)) {
      target.subscriptionFreeOverride = true;
    }
  }
  addAudit(
    { id: admin.id, name: admin.name, role: admin.role },
    'ACCOUNT_STATUS_CHANGED',
    `${target.name} (${target.mobile}) की स्थिति बदलकर "${status}" की गई`,
    target.id
  );
  saveDatabase(db);
  res.json({
    user: sanitizeSelfOrAdminUser(target),
    isLive: target.role === 'employee' ? isEmployeeVisibleInListings(target) : target.status === 'active',
  });
});

// Master Admin: Grant individual free subscription & make shop/account LIVE immediately
app.patch('/api/admin/users/:id/subscription', requireAdmin, (req: AuthedRequest, res) => {
  const admin = req.authUser!;
  const target = db.users.find((u) => u.id === req.params.id && u.role === 'employee');
  if (!target) {
    res.status(404).json({ error: 'कर्मचारी नहीं मिला' });
    return;
  }
  const { subscriptionFreeOverride, subscriptionValidUntil } = req.body || {};
  if (typeof subscriptionFreeOverride === 'boolean') {
    target.subscriptionFreeOverride = subscriptionFreeOverride;
    if (subscriptionFreeOverride) {
      // Immediately activate & open shop/provider so it is LIVE and visible to everyone right away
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
    { id: admin.id, name: admin.name, role: admin.role },
    'EMPLOYEE_SUBSCRIPTION_UPDATED',
    `${target.name}: मुफ्त सदस्यता=${target.subscriptionFreeOverride ? 'हाँ (तुरंत लाइव)' : 'नहीं'}, वैधता=${target.subscriptionValidUntil || 'नियमित'}`,
    target.id
  );
  saveDatabase(db);
  res.json({
    user: sanitizeSelfOrAdminUser(target),
    isLive: isEmployeeVisibleInListings(target),
  });
});

// Master Admin: Global Subscription Policy (FREE / ON / OFF — OFF never auto-blocks!)
app.patch('/api/admin/subscription-config', requireAdmin, (req: AuthedRequest, res) => {
  const admin = req.authUser!;
  if (admin.role !== 'master_admin') {
    res.status(403).json({ error: 'केवल Master Admin सदस्यता शुल्क नीति बदल सकते हैं' });
    return;
  }
  const { mode, defaultMonthlyFee, categoryFees } = req.body || {};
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
    { id: admin.id, name: admin.name, role: admin.role },
    'SUBSCRIPTION_POLICY_CHANGED',
    `सदस्यता मोड: ${db.subscriptionConfig.mode}, मासिक शुल्क: ₹${db.subscriptionConfig.defaultMonthlyFee} (OFF होने पर कोई खाता बंद नहीं होता)`
  );
  saveDatabase(db);
  res.json({ subscriptionConfig: db.subscriptionConfig });
});

// Master Admin: Approve / Reject User Category Request
app.post('/api/admin/category-requests/:id/review', requireAdmin, (req: AuthedRequest, res) => {
  const admin = req.authUser!;
  const item = db.categoryRequests.find((r) => r.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'अनुरोध नहीं मिला' });
    return;
  }
  const { decision, reviewNote } = req.body || {};
  if (decision !== 'approved' && decision !== 'rejected') {
    res.status(400).json({ error: 'कृपया approved या rejected चुनें' });
    return;
  }
  item.status = decision;
  item.reviewedAt = new Date().toISOString();
  item.reviewNote = typeof reviewNote === 'string' ? reviewNote.slice(0, 140) : undefined;

  if (decision === 'approved') {
    const slug = `custom_${Date.now().toString(36)}`;
    db.categories.push({
      id: slug,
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
    { id: admin.id, name: admin.name, role: admin.role },
    decision === 'approved' ? 'CATEGORY_APPROVED' : 'CATEGORY_REJECTED',
    `नई श्रेणी "${item.requestedName}" ${decision === 'approved' ? 'मंजूर कर लिस्ट में जोड़ी गई' : 'अस्वीकार की गई'}`,
    item.id
  );
  saveDatabase(db);
  res.json({ request: item, categories: db.categories });
});

// Master Admin: Add / Delete Category directly
app.post('/api/admin/categories', requireAdmin, (req: AuthedRequest, res) => {
  const admin = req.authUser!;
  const { nameHi, nameEn, sampleDescriptionHi } = req.body || {};
  if (!nameHi || typeof nameHi !== 'string') {
    res.status(400).json({ error: 'श्रेणी का नाम लिखें' });
    return;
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
  addAudit({ id: admin.id, name: admin.name, role: admin.role }, 'CATEGORY_CREATED', `नई श्रेणी जोड़ी गई: ${cat.nameHi}`);
  saveDatabase(db);
  res.status(201).json({ category: cat, categories: db.categories });
});

app.delete('/api/admin/categories/:id', requireAdmin, (req: AuthedRequest, res) => {
  const admin = req.authUser!;
  const idx = db.categories.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'श्रेणी नहीं मिली' });
    return;
  }
  const [removed] = db.categories.splice(idx, 1);
  addAudit({ id: admin.id, name: admin.name, role: admin.role }, 'CATEGORY_DELETED', `श्रेणी हटाई गई: ${removed.nameHi}`);
  saveDatabase(db);
  res.json({ categories: db.categories });
});

// Master Admin: Resolve Complaint
app.patch('/api/admin/complaints/:id', requireAdmin, (req: AuthedRequest, res) => {
  const admin = req.authUser!;
  const cmp = db.complaints.find((c) => c.id === req.params.id);
  if (!cmp) {
    res.status(404).json({ error: 'शिकायत नहीं मिली' });
    return;
  }
  const { status, adminNote } = req.body || {};
  if (['open', 'in_review', 'resolved'].includes(status)) cmp.status = status;
  if (typeof adminNote === 'string') cmp.adminNote = adminNote.slice(0, 300);
  cmp.updatedAt = new Date().toISOString();
  addAudit({ id: admin.id, name: admin.name, role: admin.role }, 'COMPLAINT_UPDATED', `शिकायत ${cmp.id} -> ${cmp.status}`);
  saveDatabase(db);
  res.json({ complaint: cmp });
});

// Master Admin: Create Limited Sub-Admin
app.post('/api/admin/sub-admins', requireAdmin, (req: AuthedRequest, res) => {
  const admin = req.authUser!;
  if (admin.role !== 'master_admin') {
    res.status(403).json({ error: 'केवल Master Admin नए सीमित Admin जोड़ सकते हैं' });
    return;
  }
  const { name, mobile, pin, permissions } = req.body || {};
  if (!name || !isValidMobile(mobile) || !isValidPin(pin)) {
    res.status(400).json({ error: 'सही नाम, 10-अंक मोबाइल और 4-अंक PIN डालें' });
    return;
  }
  if (db.users.some((u) => u.mobile === mobile.trim())) {
    res.status(409).json({ error: 'यह मोबाइल नंबर पहले से पंजीकृत है' });
    return;
  }
  const sec = hashPin(pin.trim());
  const sub: StoredUser = {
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
  addAudit({ id: admin.id, name: admin.name, role: 'master_admin' }, 'SUB_ADMIN_CREATED', `सीमित Admin बनाया गया: ${sub.name} (${sub.mobile})`);
  saveDatabase(db);
  res.status(201).json({ subAdmin: sanitizeSelfOrAdminUser(sub) });
});

// Master Admin: Download Safe JSON Data Backup (excluding secret hashes & session tokens)
app.get('/api/admin/backup', requireAdmin, (req: AuthedRequest, res) => {
  const admin = req.authUser!;
  if (admin.role !== 'master_admin') {
    res.status(403).json({ error: 'केवल Master Admin डेटा बैकअप डाउनलोड कर सकते हैं' });
    return;
  }
  addAudit({ id: admin.id, name: admin.name, role: admin.role }, 'DATA_BACKUP_DOWNLOADED', 'पूर्ण डेटा बैकअप निर्यात किया गया');
  saveDatabase(db);
  res.setHeader('Content-Disposition', `attachment; filename="dafaibazaar-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json({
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
  });
});

// --- Push Notification Dispatch (FCM HTTP v1 via Server Credentials Only) ---
app.post('/api/push/notify', async (req, res) => {
  const result = await handlePushNotifyRequest(req.body || {});
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.status(result.status).json(result.body);
});

// --- Direct Android Build Downloads (.apk & .aab) ---
const DOWNLOADS_DIR = path.resolve(process.cwd(), 'public', 'downloads');
app.use('/downloads', (req, res, next) => {
  if (req.path.endsWith('.apk')) {
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${path.basename(req.path)}"`);
  } else if (req.path.endsWith('.aab')) {
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${path.basename(req.path)}"`);
  }
  next();
}, express.static(DOWNLOADS_DIR));

// --- Frontend Serving (Vite Dev Middleware or Static Production Dist) ---
async function startServer() {
  const distDir = path.resolve(process.cwd(), 'dist');
  const hasDist = fs.existsSync(path.join(distDir, 'index.html'));
  const isProd =
    hasDist && (process.env.NODE_ENV === 'production' || Boolean(process.env.K_SERVICE));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(
      express.static(distDir, {
        etag: true,
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (normalized.endsWith('/sw.js')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (normalized.endsWith('.html')) {
            res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
          } else if (
            normalized.includes('/shop-photos/') ||
            /\.(png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(normalized)
          ) {
            res.setHeader(
              'Cache-Control',
              'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400'
            );
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Global Express error middleware (structured Cloud Logging, zero stack/PII leakage to clients)
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const requestId = String(res.getHeader('X-Request-Id') || resolveRequestId(req));
    serverMetrics.serverErrors5xx += 1;
    serverMetrics.lastErrorAt = new Date().toISOString();
    const safeMsg = err instanceof Error ? err.message.slice(0, 200) : 'Unexpected server error';
    logCloudEvent('ERROR', 'unhandled_express_error', {
      requestId,
      method: req.method,
      path: getSafeRoutePath(req),
      errorMessage: safeMsg,
    });
    if (res.headersSent) return;
    res.status(500).json({
      error: 'सर्वर में अस्थायी त्रुटि हुई — कृपया पुनः प्रयास करें / Temporary server error — please try again',
      requestId,
    });
  });

  const server = app.listen(PORT, '0.0.0.0', () => {
    logCloudEvent('INFO', 'server_started', {
      port: PORT,
      runtime: IS_CLOUD_RUN ? 'cloud-run' : 'node',
      stateless: IS_STATELESS_RUNTIME,
      maxConcurrentApiRequests: MAX_CONCURRENT_API_REQUESTS,
      slowRequestMs: SLOW_REQUEST_MS,
    });
  });
  // Align keep-alive timeout above Google Cloud Load Balancer's 60s idle timeout to prevent peak 502s
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  // Cloud Run graceful shutdown (SIGTERM / SIGINT drain window)
  const gracefulShutdown = (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    logCloudEvent('WARNING', 'server_draining', { signal, inFlightApiRequests });
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => {
      process.exit(0);
    }, 9000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    serverMetrics.serverErrors5xx += 1;
    serverMetrics.lastErrorAt = new Date().toISOString();
    logCloudEvent('ERROR', 'unhandled_promise_rejection', {
      errorMessage: reason instanceof Error ? reason.message.slice(0, 200) : String(reason).slice(0, 200),
    });
  });
  process.on('uncaughtException', (err) => {
    serverMetrics.serverErrors5xx += 1;
    serverMetrics.lastErrorAt = new Date().toISOString();
    logCloudEvent('ERROR', 'uncaught_exception', {
      errorMessage: err.message.slice(0, 200),
    });
  });
}

startServer();

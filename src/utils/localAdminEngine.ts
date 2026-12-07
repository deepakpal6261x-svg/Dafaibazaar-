import { INITIAL_SHOP_CATEGORIES } from '../data/constants';
import type {
  AccountStatus,
  AuditLogEntry,
  BankUpiDetails,
  CategoryRequest,
  Complaint,
  MasterAdminFinanceSummary,
  MasterAdminReceiptRecord,
  Order,
  PaymentLedgerEntry,
  Product,
  QueueToken,
  ServiceBooking,
  ShopCategory,
  SubscriptionConfig,
  SubscriptionPayeeInfo,
  UserAccount,
} from '../types';

const LOCAL_ADMIN_DB_KEY = 'dafaibazaar_local_admin_db_v1';
const MASTER_PASSCODE_DOMAIN = 'dafaibazaar:master-admin:v1:';
// Salted SHA-256 digest for client-side verification when deployed as a static Vite app without /api routes
const MASTER_PASSCODE_SHA256 =
  '1aa943bc52440380697250b09862cb4513d7daf14c0a993dd0cf67985f8e7aef';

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

// Keep active client-side admin session strictly in JS memory (never stored in localStorage)
let activeLocalAdmin: LocalStoredUser | null = null;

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

function saveLocalDb(db: LocalAdminDatabase) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_ADMIN_DB_KEY, JSON.stringify(db));
  } catch {
    // ignore storage quota restrictions
  }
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

function sanitizeUser(u: LocalStoredUser): UserAccount {
  const { pinHash: _h, pinSalt: _s, ...safe } = u;
  return safe;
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

function addAudit(
  db: LocalAdminDatabase,
  actor: { id: string; name: string; role: UserAccount['role'] },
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

function buildSubscriptionPayee(db: LocalAdminDatabase): SubscriptionPayeeInfo | null {
  const b = db.masterAdminBank;
  if (!b || (!b.upiId && !b.qrImage)) return null;
  return {
    accountHolder: b.accountHolder || 'Master Admin (DafaiBazaar)',
    upiId: b.upiId,
    qrImage: b.qrImage,
  };
}

function requireLocalAdmin(): LocalStoredUser {
  if (!activeLocalAdmin || (activeLocalAdmin.role !== 'master_admin' && activeLocalAdmin.role !== 'sub_admin')) {
    throw new Error('Master Admin अनुमति आवश्यक है / Master Admin authorization required');
  }
  return activeLocalAdmin;
}

export function clearLocalAdminSession() {
  activeLocalAdmin = null;
}

export function getLocalAdminSessionUser(): UserAccount | null {
  return activeLocalAdmin ? sanitizeUser(activeLocalAdmin) : null;
}

export async function handleLocalApiRequest<T = any>(
  rawUrl: string,
  method: string,
  body?: any
): Promise<T> {
  const pathname = rawUrl.split('?')[0];
  const upperMethod = method.toUpperCase();
  const db = loadLocalDb();

  // --- Bootstrap (keeps all categories, subscription config & active local admin session intact) ---
  if (pathname === '/api/bootstrap' && upperMethod === 'GET') {
    const activeShops = db.users.filter(
      (u) => u.role === 'employee' && u.employeeCategory === 'shopkeeper' && u.status === 'active'
    );
    const activeProviders = db.users.filter(
      (u) => u.role === 'employee' && u.employeeCategory !== 'shopkeeper' && u.status === 'active'
    );
    return {
      user: getLocalAdminSessionUser(),
      categories: db.categories,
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

  // --- Logout ---
  if (pathname === '/api/auth/logout' && upperMethod === 'POST') {
    clearLocalAdminSession();
    return { ok: true } as T;
  }

  // --- Master Admin & Limited Sub-Admin Login (100% client-side, never 404) ---
  if (pathname === '/api/admin/login' && upperMethod === 'POST') {
    const { passcode, mobile, pin } = body || {};

    // Limited Sub-Admin login path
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

      activeLocalAdmin = subAdmin;
      addAudit(
        db,
        { id: subAdmin.id, name: subAdmin.name, role: 'sub_admin' },
        'SUB_ADMIN_LOGIN',
        'Sub-Admin पैनल लॉगिन'
      );
      saveLocalDb(db);
      return { user: sanitizeUser(subAdmin) } as T;
    }

    // Master Admin login path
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
    activeLocalAdmin = masterUser;
    addAudit(
      db,
      { id: masterUser.id, name: masterUser.name, role: 'master_admin' },
      'MASTER_ADMIN_LOGIN',
      'Master Admin पैनल खोला गया'
    );
    saveLocalDb(db);
    return { user: sanitizeUser(masterUser) } as T;
  }

  // --- Admin Overview ---
  if (pathname === '/api/admin/overview' && upperMethod === 'GET') {
    const admin = requireLocalAdmin();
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
        commissionEarned: 0,
      };
    };

    return {
      users: db.users.filter((u) => u.role !== 'master_admin').map(sanitizeUser),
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
    const admin = requireLocalAdmin();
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
    const admin = requireLocalAdmin();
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
    const admin = requireLocalAdmin();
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
    return { subAdmin: sanitizeUser(sub) } as T;
  }

  // --- User PIN Reset ---
  const resetPinMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/reset-pin$/);
  if (resetPinMatch && upperMethod === 'POST') {
    const admin = requireLocalAdmin();
    if (admin.role !== 'master_admin') {
      throw new Error('केवल Master Admin पासवर्ड रीसेट कर सकते हैं');
    }
    const { newPin } = body || {};
    if (!isValidPin(newPin)) {
      throw new Error('नया पासवर्ड ठीक 4 अंकों का होना चाहिए / New PIN must be 4 digits');
    }
    const target = db.users.find((u) => u.id === resetPinMatch[1] && u.role !== 'master_admin');
    if (!target) {
      throw new Error('यूज़र नहीं मिला');
    }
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
    const admin = requireLocalAdmin();
    if (admin.role !== 'master_admin') {
      throw new Error('केवल Master Admin खाता स्थिति बदल सकते हैं');
    }
    const { status } = body || {};
    const allowed: AccountStatus[] = ['active', 'suspended', 'blocked'];
    if (!allowed.includes(status)) {
      throw new Error('अमान्य स्थिति');
    }
    const target = db.users.find((u) => u.id === userStatusMatch[1] && u.role !== 'master_admin');
    if (!target) {
      throw new Error('यूज़र नहीं मिला');
    }
    target.status = status;
    addAudit(
      db,
      { id: admin.id, name: admin.name, role: admin.role },
      'ACCOUNT_STATUS_CHANGED',
      `${target.name} (${target.mobile}) की स्थिति बदलकर "${status}" की गई`,
      target.id
    );
    saveLocalDb(db);
    return { user: sanitizeUser(target) } as T;
  }

  // --- User Subscription Override ---
  const userSubMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/subscription$/);
  if (userSubMatch && upperMethod === 'PATCH') {
    const admin = requireLocalAdmin();
    const target = db.users.find((u) => u.id === userSubMatch[1] && u.role === 'employee');
    if (!target) {
      throw new Error('कर्मचारी नहीं मिला');
    }
    const { subscriptionFreeOverride, subscriptionValidUntil } = body || {};
    if (typeof subscriptionFreeOverride === 'boolean') {
      target.subscriptionFreeOverride = subscriptionFreeOverride;
    }
    if (typeof subscriptionValidUntil === 'string') {
      target.subscriptionValidUntil = subscriptionValidUntil.slice(0, 20);
    }
    addAudit(
      db,
      { id: admin.id, name: admin.name, role: admin.role },
      'EMPLOYEE_SUBSCRIPTION_UPDATED',
      `${target.name}: मुफ्त सदस्यता=${target.subscriptionFreeOverride ? 'हाँ' : 'नहीं'}, वैधता=${target.subscriptionValidUntil || 'नियमित'}`,
      target.id
    );
    saveLocalDb(db);
    return { user: sanitizeUser(target) } as T;
  }

  // --- Subscription Config ---
  if (pathname === '/api/admin/subscription-config' && upperMethod === 'PATCH') {
    const admin = requireLocalAdmin();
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
    const admin = requireLocalAdmin();
    const item = db.categoryRequests.find((r) => r.id === catReqMatch[1]);
    if (!item) {
      throw new Error('अनुरोध नहीं मिला');
    }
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
    const admin = requireLocalAdmin();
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
    const admin = requireLocalAdmin();
    const idx = db.categories.findIndex((c) => c.id === delCatMatch[1]);
    if (idx === -1) {
      throw new Error('श्रेणी नहीं मिली');
    }
    const [removed] = db.categories.splice(idx, 1);
    addAudit(db, { id: admin.id, name: admin.name, role: admin.role }, 'CATEGORY_DELETED', `श्रेणी हटाई गई: ${removed.nameHi}`);
    saveLocalDb(db);
    return { categories: db.categories } as T;
  }

  // --- Resolve Complaint ---
  const cmpMatch = pathname.match(/^\/api\/admin\/complaints\/([^/]+)$/);
  if (cmpMatch && upperMethod === 'PATCH') {
    const admin = requireLocalAdmin();
    const cmp = db.complaints.find((c) => c.id === cmpMatch[1]);
    if (!cmp) {
      throw new Error('शिकायत नहीं मिली');
    }
    const { status, adminNote } = body || {};
    if (['open', 'in_review', 'resolved'].includes(status)) cmp.status = status;
    if (typeof adminNote === 'string') cmp.adminNote = adminNote.slice(0, 300);
    cmp.updatedAt = new Date().toISOString();
    addAudit(db, { id: admin.id, name: admin.name, role: admin.role }, 'COMPLAINT_UPDATED', `शिकायत ${cmp.id} -> ${cmp.status}`);
    saveLocalDb(db);
    return { complaint: cmp } as T;
  }

  // --- Settle Order ---
  const settleMatch = pathname.match(/^\/api\/orders\/([^/]+)\/settle$/);
  if (settleMatch && upperMethod === 'POST') {
    const admin = requireLocalAdmin();
    const order = db.orders.find((o) => o.id === settleMatch[1]);
    if (!order) {
      throw new Error('ऑर्डर नहीं मिला');
    }
    order.settlementStatus = 'settled';
    order.updatedAt = new Date().toISOString();
    addAudit(db, { id: admin.id, name: admin.name, role: admin.role }, 'ORDER_SETTLED', `ऑर्डर ${order.receiptNo} सेटल किया गया`, order.id);
    saveLocalDb(db);
    return { order } as T;
  }

  // --- Admin Backup JSON ---
  if (pathname === '/api/admin/backup' && upperMethod === 'GET') {
    const admin = requireLocalAdmin();
    if (admin.role !== 'master_admin') {
      throw new Error('केवल Master Admin डेटा बैकअप डाउनलोड कर सकते हैं');
    }
    addAudit(db, { id: admin.id, name: admin.name, role: admin.role }, 'DATA_BACKUP_DOWNLOADED', 'पूर्ण डेटा बैकअप निर्यात किया गया');
    saveLocalDb(db);
    return {
      exportedAt: new Date().toISOString(),
      masterAdminBank: db.masterAdminBank || null,
      masterAdminReceipts: db.masterAdminReceipts || [],
      users: db.users.filter((u) => u.role !== 'master_admin').map(sanitizeUser),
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

  // --- Read-only catalog & user data endpoints when running on static host ---
  if (pathname === '/api/shops' && upperMethod === 'GET') {
    return { shops: [], products: db.products } as T;
  }
  if (pathname === '/api/providers' && upperMethod === 'GET') {
    return { providers: [], providerProducts: [] } as T;
  }
  if (pathname === '/api/orders' && upperMethod === 'GET') {
    return { orders: db.orders } as T;
  }
  if (pathname === '/api/bookings' && upperMethod === 'GET') {
    return { bookings: db.bookings } as T;
  }
  if (pathname === '/api/tokens' && upperMethod === 'GET') {
    return { tokens: db.tokens } as T;
  }
  if (pathname === '/api/ledger' && upperMethod === 'GET') {
    return { ledger: db.ledger } as T;
  }
  if (pathname === '/api/complaints' && upperMethod === 'GET') {
    return { complaints: db.complaints } as T;
  }

  throw new Error('यह सुविधा इस समय उपलब्ध नहीं है / Service currently unavailable');
}

export function canHandleLocally(rawUrl: string, method: string): boolean {
  const pathname = rawUrl.split('?')[0];
  const upperMethod = method.toUpperCase();
  if (pathname.startsWith('/api/admin/')) return true;
  if (pathname === '/api/bootstrap' && upperMethod === 'GET') return true;
  if (pathname === '/api/auth/logout' && upperMethod === 'POST') return true;
  if (/^\/api\/orders\/[^/]+\/settle$/.test(pathname) && upperMethod === 'POST') return true;
  if (
    upperMethod === 'GET' &&
    [
      '/api/shops',
      '/api/providers',
      '/api/orders',
      '/api/bookings',
      '/api/tokens',
      '/api/ledger',
      '/api/complaints',
    ].includes(pathname)
  ) {
    return true;
  }
  return false;
}

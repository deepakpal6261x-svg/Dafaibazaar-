export type Language =
  | 'hi'
  | 'mr'
  | 'bn'
  | 'ta'
  | 'te'
  | 'kn'
  | 'ml'
  | 'gu'
  | 'pa'
  | 'or'
  | 'as'
  | 'ur'
  | 'mai'
  | 'bho'
  | 'en';

export type UserRole = 'customer' | 'employee' | 'master_admin' | 'sub_admin';

export type EmployeeCategory =
  | 'shopkeeper'
  | 'csc_operator'
  | 'labour'
  | 'vehicle_driver'
  | 'cycle_rider'
  | 'divyang_tricycle_delivery'
  | 'delivery_partner'
  | 'mechanic'
  | 'beauty_parlour'
  | 'boys_salon'
  | 'goat_herder'
  | 'cow_herder'
  | 'tuition_teacher'
  | 'lawyer'
  | 'thela_rental'
  | 'cycle_rickshaw'
  | 'wedding_tent_house'
  | 'wedding_cook'
  | 'catering_labour'
  | 'thela_delivery'
  | 'jcb_machine'
  | 'borewell_machine'
  | 'doctor'
  | 'other_provider';

export type AccountStatus = 'active' | 'suspended' | 'blocked';

export type SubscriptionMode = 'FREE' | 'ON' | 'OFF';

export type OrderStatus =
  | 'placed'
  | 'accepted'
  | 'preparing'
  | 'out_for_delivery'
  | 'on_the_way'
  | 'delivered'
  | 'cancelled';

export type DeliveryMethod = 'shopkeeper_self' | 'delivery_partner';

export type PaymentMethod = 'cod' | 'upi_on_delivery' | 'upi_direct' | 'online_demo';

export type PaymentStatus = 'pending' | 'confirmed_at_delivery' | 'paid_demo' | 'paid_verified';

export type SettlementStatus = 'not_applicable' | 'pending_settlement' | 'settled';

export interface IndiaAddress {
  state: string;
  district: string;
  city: string;
  village: string;
  pincode?: string;
  street?: string;
  street2?: string;
  landmark?: string;
  gpsCoords?: string;
  lat?: number;
  lng?: number;
}

export interface BankUpiDetails {
  accountHolder?: string;
  bankName?: string;
  accountNumber?: string;
  ifsc?: string;
  branchName?: string;
  notes?: string;
  upiId?: string;
  qrImage?: string;
  updatedAt?: string;
}

export interface SubscriptionPayeeInfo {
  accountHolder: string;
  upiId?: string;
  qrImage?: string;
}

export interface PrivateDocuments {
  aadhaarPhoto?: string; // ONLY for Rider & Delivery Man — NEVER Aadhaar Number
  drivingLicenseNo?: string;
  drivingLicensePhoto?: string;
  vehicleNumber?: string;
}

export interface ShopProfile {
  shopName: string;
  shopPhoto?: string;
  itemPhoto?: string;
  categoryId: string;
  openTime: string;
  closeTime: string;
  deliveryArea: string;
  codEnabled: boolean;
  isOpen?: boolean; // Default ALWAYS true (On); only false when shopkeeper explicitly turns shop Off
  subTypes?: string[];
  description?: string;
  publicUpiId?: string;
  publicQrImage?: string;
}

export interface ServiceProfile {
  serviceTitle: string;
  frontPhoto?: string;
  itemPhoto?: string;
  subTypes: string[];
  rateAmount: number;
  rateUnit: 'per_day' | 'per_month' | 'per_hour' | 'per_visit' | 'per_trip';
  availability: 'available' | 'busy';
  experience?: string;
  timings?: string;
  // Tuition specific
  subjects?: string[];
  classes?: string[];
  teachingModes?: ('student_home' | 'teacher_home' | 'online')[];
  // CSC specific
  cscServices?: { name: string; fee: number }[];
  aadhaarAuthorized?: boolean;
  // Vehicle specific
  vehicleType?: string;
  bio?: string;
  publicUpiId?: string;
  publicQrImage?: string;
}

export interface UserAccount {
  id: string;
  name: string;
  mobile: string;
  role: UserRole;
  employeeCategory?: EmployeeCategory;
  customCategoryName?: string;
  status: AccountStatus;
  contactEnabled?: boolean; // Employee Call & WhatsApp visibility (default ON, toggleable anytime)
  callingStartTime?: string; // Employee/shopkeeper optional calling start time (platform 10:00-22:00 always binding)
  callingEndTime?: string;   // Employee/shopkeeper optional calling end time (platform 10:00-22:00 always binding)
  photo?: string;
  address: IndiaAddress;
  createdAt: string;
  shopProfile?: ShopProfile;
  serviceProfile?: ServiceProfile;
  // Private / Admin-only or Self-only fields
  bankUpi?: BankUpiDetails;
  privateDocs?: PrivateDocuments;
  // Subscription info for employees
  subscriptionFreeOverride?: boolean;
  subscriptionValidUntil?: string;
  // Sub-admin permissions
  subAdminPermissions?: string[];
  // Saved Favorites / Like List (Shops & Products)
  favoriteShopIds?: string[];
  favoriteProductIds?: string[];
  // Vehicle booked status (derived from active vehicle bookings)
  isVehicleBooked?: boolean;
  activeBookingCount?: number;
  // Live Salon / CSC Center daily token queue summary
  tokenQueue?: TokenQueueSummary;
  // 1-5 Star Ratings summary (Shop / Store)
  ratingAvg?: number;
  ratingCount?: number;
  ratingSum?: number;
  ratingsByUser?: Record<string, number>;
}

export type TokenStatus = 'waiting' | 'called' | 'completed' | 'cancelled';

export interface TokenQueueSummary {
  todayDate: string;
  currentTokenNumber: number;
  totalToday: number;
  waitingCount: number;
}

export interface QueueToken {
  id: string;
  tokenNumber: number;
  tokenDate: string;
  targetId: string;
  targetName: string;
  targetKind: 'salon' | 'csc';
  customerId: string;
  customerName: string;
  serviceNote?: string;
  status: TokenStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ShopCategory {
  id: string;
  nameHi: string;
  nameEn: string;
  sampleDescriptionHi: string;
  sampleDescriptionEn: string;
  sampleImage?: string;
  accentColor: string;
  iconName: string;
  isCustom?: boolean;
}

export interface CategoryRequest {
  id: string;
  requestedName: string;
  requestedByUserId?: string;
  requestedByName: string;
  requestedByMobile?: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  reviewedAt?: string;
  reviewNote?: string;
}

export interface Product {
  id: string;
  shopkeeperId: string;
  shopName: string;
  categoryId: string;
  name: string;
  price: number;
  mrp: number;
  unitWeight: string;
  description: string;
  stock: number;
  available: boolean;
  photoData: string; // Mandatory shopkeeper-captured photo
  createdAt: string;
  updatedAt: string;
  // 1-5 Star Ratings summary (Product)
  ratingAvg?: number;
  ratingCount?: number;
  ratingSum?: number;
  ratingsByUser?: Record<string, number>;
}

export interface OrderItem {
  productId: string;
  name: string;
  price: number;
  mrp: number;
  unitWeight: string;
  qty: number;
  photoData: string;
}

export interface OrderTimelineEntry {
  status: OrderStatus;
  at: string;
  note?: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: 'customer' | 'employee' | 'sub_admin' | 'master_admin';
  text: string;
  imageData?: string;
  createdAt: string;
}

export interface Order {
  id: string;
  receiptNo: string;
  customerId: string;
  customerName: string;
  customerMobile: string;
  deliveryAddress: IndiaAddress;
  shopkeeperId: string;
  shopName: string;
  items: OrderItem[];
  subtotal: number;
  commissionAmount: number; // Always 0
  deliveryFee: number;
  totalAmount: number;
  deliveryMethod: DeliveryMethod;
  deliveryPartnerId?: string;
  deliveryPartnerName?: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  transactionId?: string;
  collectedAmount?: number;
  settlementStatus: SettlementStatus;
  settlementTxnId?: string;
  settledAt?: string;
  status: OrderStatus;
  timeline: OrderTimelineEntry[];
  chatMessages?: ChatMessage[];
  chatReadBy?: Record<string, string>;
  lastChatMessageAt?: string;
  lastChatSenderId?: string;
  lastChatSenderName?: string;
  lastChatPreview?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceBooking {
  id: string;
  bookingNo: string;
  customerId: string;
  customerName: string;
  customerMobile: string;
  customerAddress: IndiaAddress;
  providerId: string;
  providerName: string;
  providerCategory: EmployeeCategory;
  serviceSummary: string;
  scheduledDate: string;
  notes?: string;
  quotedFee: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  transactionId?: string;
  status: 'requested' | 'accepted' | 'in_progress' | 'completed' | 'cancelled';
  chatMessages?: ChatMessage[];
  chatReadBy?: Record<string, string>;
  lastChatMessageAt?: string;
  lastChatSenderId?: string;
  lastChatSenderName?: string;
  lastChatPreview?: string;
  isDirectChat?: boolean;
  shopName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentLedgerEntry {
  id: string;
  userId: string;
  userName: string;
  direction: 'received' | 'sent' | 'subscription' | 'settlement';
  amount: number;
  method: string;
  transactionId: string;
  counterparty: string;
  note: string;
  isDemoMode: boolean;
  createdAt: string;
}

export interface SubscriptionConfig {
  mode: SubscriptionMode; // FREE = no fees for anyone, ON = billing active, OFF = collection paused without auto-blocking
  defaultMonthlyFee: number;
  categoryFees: Partial<Record<EmployeeCategory, number>>;
  updatedAt: string;
}

export interface Complaint {
  id: string;
  userId: string;
  userName: string;
  userMobile: string;
  orderOrBookingId?: string;
  subject: string;
  details: string;
  status: 'open' | 'in_review' | 'resolved';
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  target?: string;
  details: string;
  createdAt: string;
}

export interface CartItem {
  product: Product;
  qty: number;
}

export interface MasterAdminReceiptRecord {
  id: string;
  source: 'subscription' | 'direct_receipt';
  payerName: string;
  payerMobile?: string;
  amount: number;
  method: string;
  referenceNo: string;
  note: string;
  receivedAt: string;
}

export interface MasterAdminFinanceSummary {
  totalReceived: number;
  monthlyReceived: number;
  todayReceived: number;
  subscriptionReceived: number;
  directReceived: number;
  totalCount: number;
  records: MasterAdminReceiptRecord[];
}

export interface OrderNotification {
  id: string;
  orderId: string;
  receiptNo: string;
  titleHi: string;
  titleEn: string;
  messageHi: string;
  messageEn: string;
  shopName: string;
  customerName: string;
  totalAmount: number;
  itemCount: number;
  status: OrderStatus;
  createdAt: string;
  read: boolean;
  readAt?: string;
  shopkeeperId?: string;
  customerId?: string;
  deliveryPartnerId?: string;
  eventType?: 'new_order' | 'order_completed' | 'new_booking' | 'booking_completed';
  bookingId?: string;
}


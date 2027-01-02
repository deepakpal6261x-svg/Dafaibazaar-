import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { ActionToolbar } from './components/ActionToolbar';
import { AuthModal } from './components/AuthModal';
import { BookingTopBannerPopup, type BookingPopupData } from './components/BookingTopBannerPopup';
import { CartAndOrdersView } from './components/CartAndOrdersView';
import { EmployeeDashboard } from './components/EmployeeDashboard';
import { FavoritesModal } from './components/FavoritesModal';
import { MarketplaceView } from './components/MarketplaceView';
import { MasterAdminPanel } from './components/MasterAdminPanel';
import { NotificationsModal } from './components/NotificationsModal';
import { ServicesAndVehiclesView } from './components/ServicesAndVehiclesView';
import { TopBar, type ActiveTab } from './components/TopBar';
import { type VehicleMainGroupId } from './data/constants';
import { useVoice } from './hooks/useVoice';
import { apiRequest, clearPersistedClientSession, setInMemoryToken } from './utils/api';
import { enableWebPushNotifications } from './firebase';
import { getLocalAdminSessionUser } from './utils/localAdminEngine';
import { DEFAULT_INDIA_CENTER, resolveAddressPoint, type GeoPoint } from './utils/geo';
import { BACK_PRIORITY, useBackHandler } from './utils/backNavigation';
import { getLanguageMeta, isIndicLanguage, t } from './utils/i18n';
import { sortLatestFirst } from './utils/sortByLatest';
import {
  clearPendingOrderIntent,
  loadPendingOrderIntent,
  loadSavedCart,
  saveCartToStorage,
  savePendingOrderIntent,
  type PendingOrderIntent,
} from './utils/pendingIntent';
import {
  buildForegroundPushNotification,
  buildOrderNotification,
  dispatchOrderPushHook,
  filterNotificationsForUser,
  getNotificationPermissionState,
  loadAllOrderNotifications,
  saveAllOrderNotifications,
  triggerBrowserOrderNotification,
} from './utils/orderNotifications';
import {
  enablePushNotificationsWithStatus,
  installAndroidNativeTokenListener,
  subscribeToForegroundFcmMessages,
  syncUserFcmToken,
  syncUserFcmTokenWithStatus,
  unregisterCurrentDeviceFcmToken,
  type PushEnableResult,
} from './services/fcmService';
import {
  clearLastFirestoreError,
  subscribeToFirestoreErrors,
} from './services/firestoreService';
import type { FirestoreErrorDetails } from './firebase';
import type {
  CartItem,
  Complaint,
  EmployeeCategory,
  Language,
  Order,
  OrderNotification,
  PaymentLedgerEntry,
  Product,
  QueueToken,
  ServiceBooking,
  ShopCategory,
  SubscriptionConfig,
  SubscriptionPayeeInfo,
  UserAccount,
} from './types';

export default function App() {
  // Opens in Hindi by default; Bhojpuri and all Indian languages available anytime
  const [lang, setLang] = useState<Language>('hi');
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    const restored = getLocalAdminSessionUser();
    if (restored?.role === 'master_admin' || restored?.role === 'sub_admin') {
      return 'admin';
    }
    try {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'orders' || tabParam === 'dashboard') {
        return tabParam;
      }
    } catch {
      // ignore
    }
    return 'market';
  });

  // Persistent authenticated user (restored synchronously from local storage / server HttpOnly session on load)
  const [user, setUser] = useState<UserAccount | null>(() => getLocalAdminSessionUser());
  const [bootLoading, setBootLoading] = useState(() => !getLocalAdminSessionUser());

  // Full-screen Auth view state (Register Customer / Register Employee / Login Existing Account)
  const [authOpen, setAuthOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register'>('login');
  const [authInitialRole, setAuthInitialRole] = useState<'customer' | 'employee'>('customer');
  const [authLoginOnly, setAuthLoginOnly] = useState(false);
  const [authCustomerOnly, setAuthCustomerOnly] = useState(false);

  // Search, location (100% free phone GPS + Haversine + pincode + OpenStreetMap) & category navigation
  const [searchQuery, setSearchQuery] = useState('');
  const [searchSubmitNonce, setSearchSubmitNonce] = useState(0);
  const [selectedDistrict, setSelectedDistrict] = useState('');
  const [selectedPincode, setSelectedPincode] = useState('');
  const [userPoint, setUserPoint] = useState<GeoPoint>(DEFAULT_INDIA_CENTER);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [deepLinkServiceCat, setDeepLinkServiceCat] = useState<EmployeeCategory | null>(null);
  const [deepLinkVehicleGroup, setDeepLinkVehicleGroup] = useState<VehicleMainGroupId | null>(null);
  const [deepLinkVehicleSubId, setDeepLinkVehicleSubId] = useState<string | null>(null);
  const [navigatedFromHome, setNavigatedFromHome] = useState(false);

  // Core data from server
  const [categories, setCategories] = useState<ShopCategory[]>([]);
  const [shops, setShops] = useState<UserAccount[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [allCatalogShops, setAllCatalogShops] = useState<UserAccount[]>([]);
  const [allCatalogProducts, setAllCatalogProducts] = useState<Product[]>([]);
  const [allCatalogProviders, setAllCatalogProviders] = useState<UserAccount[]>([]);
  const [providers, setProviders] = useState<UserAccount[]>([]);
  const [myProducts, setMyProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [userDataLoading, setUserDataLoading] = useState(false);
  const [bookings, setBookings] = useState<ServiceBooking[]>([]);
  const [tokens, setTokens] = useState<QueueToken[]>([]);
  const [ledger, setLedger] = useState<PaymentLedgerEntry[]>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [subscriptionConfig, setSubscriptionConfig] = useState<SubscriptionConfig>({
    mode: 'ON',
    defaultMonthlyFee: 100,
    categoryFees: {},
    updatedAt: '',
  });
  const [subscriptionPayee, setSubscriptionPayee] = useState<SubscriptionPayeeInfo | null>(null);
  const [paymentGatewayConfigured, setPaymentGatewayConfigured] = useState(false);

  // Shopping Cart (persisted so guest items survive login and reload)
  const [cart, setCart] = useState<CartItem[]>(() => loadSavedCart());
  const [pendingIntent, setPendingIntent] = useState<PendingOrderIntent | null>(() =>
    loadPendingOrderIntent()
  );
  const [restoredIntent, setRestoredIntent] = useState<PendingOrderIntent | null>(null);
  const pendingCartProductRef = useRef<Product | null>(null);

  useEffect(() => {
    saveCartToStorage(cart);
  }, [cart]);

  // Favorites / Like List (for BOTH Shops & Products)
  const [favoriteShopIds, setFavoriteShopIds] = useState<string[]>([]);
  const [favoriteProductIds, setFavoriteProductIds] = useState<string[]>([]);
  const [showFavoritesModal, setShowFavoritesModal] = useState(false);

  // In-App Order Notifications + Browser/Push Notification Hook
  const [allNotifications, setAllNotifications] = useState<OrderNotification[]>(() =>
    loadAllOrderNotifications()
  );
  const [showNotificationsModal, setShowNotificationsModal] = useState(false);
  const [isNotificationsOnlyView, setIsNotificationsOnlyView] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return new URLSearchParams(window.location.search).get('view') === 'notifications';
    } catch {
      return false;
    }
  });
  const [lastPushResult, setLastPushResult] = useState<PushEnableResult | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getNotificationPermissionState());
  const [enablingNotifications, setEnablingNotifications] = useState(false);
  const [liveToastNotification, setLiveToastNotification] = useState<OrderNotification | null>(
    null
  );
  // OTP-style top banner popup shown strictly when a user creates a booking
  const [bookingBannerData, setBookingBannerData] = useState<BookingPopupData | null>(null);
  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const ordersHydratedRef = useRef(false);
  const knownBookingNotifKeysRef = useRef<Set<string>>(new Set());
  const bookingsHydratedRef = useRef(false);
  const recentPushKeysRef = useRef<Map<string, number>>(new Map());
  const toastTimerRef = useRef<number | null>(null);
  const [firestoreError, setFirestoreError] = useState<FirestoreErrorDetails | null>(null);

  useEffect(() => {
    return subscribeToFirestoreErrors((err) => {
      setFirestoreError(err);
    });
  }, []);

  useBackHandler(showFavoritesModal, () => setShowFavoritesModal(false), BACK_PRIORITY.MODAL + 2);
  useBackHandler(
    showNotificationsModal,
    () => setShowNotificationsModal(false),
    BACK_PRIORITY.MODAL + 2
  );
  useBackHandler(
    authOpen,
    () => {
      setAuthOpen(false);
      setAuthCustomerOnly(false);
      setPendingIntent(null);
      pendingCartProductRef.current = null;
      clearPendingOrderIntent();
    },
    BACK_PRIORITY.MODAL + 1
  );
  useBackHandler(
    activeTab !== 'market',
    () => {
      setDeepLinkServiceCat(null);
      setDeepLinkVehicleGroup(null);
      setDeepLinkVehicleSubId(null);
      setNavigatedFromHome(false);
      setSelectedCategoryId(null);
      setActiveTab('market');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    BACK_PRIORITY.TAB
  );

  const [providerProducts, setProviderProducts] = useState<Product[]>([]);
  const [categoryRegisteredShopCounts, setCategoryRegisteredShopCounts] = useState<
    Record<string, number>
  >({});
  const [serviceRegisteredCounts, setServiceRegisteredCounts] = useState<Record<string, number>>(
    {}
  );
  const [serviceSubRegisteredCounts, setServiceSubRegisteredCounts] = useState<
    Record<string, number>
  >({});
  const [vehicleGroupRegisteredCounts, setVehicleGroupRegisteredCounts] = useState<
    Partial<Record<VehicleMainGroupId, number>>
  >({});
  const [vehicleSubRegisteredCounts, setVehicleSubRegisteredCounts] = useState<
    Record<string, number>
  >({});
  const [deepLinkShopId, setDeepLinkShopId] = useState<string | null>(null);
  const [deepLinkProduct, setDeepLinkProduct] = useState<Product | null>(null);

  // Fast 1-2s Text-to-Speech (Voice Search disabled)
  const {
    isSpeaking,
    speak,
    stopSpeaking,
  } = useVoice(lang);

  const fetchBootstrap = useCallback(async () => {
    try {
      const boot = await apiRequest<{
        user: UserAccount | null;
        categories: ShopCategory[];
        categoryRegisteredShopCounts?: Record<string, number>;
        serviceRegisteredCounts?: Record<string, number>;
        serviceSubRegisteredCounts?: Record<string, number>;
        vehicleGroupRegisteredCounts?: Partial<Record<VehicleMainGroupId, number>>;
        vehicleSubRegisteredCounts?: Record<string, number>;
        subscriptionConfig: SubscriptionConfig;
        subscriptionPayee?: SubscriptionPayeeInfo | null;
        stats: { activeShopCount: number; activeProviderCount: number; totalProducts: number };
        integrations: { paymentGatewayConfigured: boolean };
      }>('/api/bootstrap');
      if (boot.user) {
        setUser(boot.user);
        if (boot.user.address) {
          const pt = resolveAddressPoint(boot.user.address);
          if (pt) setUserPoint(pt);
          if (boot.user.address.pincode) setSelectedPincode(boot.user.address.pincode);
        }
      } else {
        const persistedLocal = getLocalAdminSessionUser();
        if (persistedLocal) {
          setUser(persistedLocal);
          if (persistedLocal.address) {
            const pt = resolveAddressPoint(persistedLocal.address);
            if (pt) setUserPoint(pt);
            if (persistedLocal.address.pincode) setSelectedPincode(persistedLocal.address.pincode);
          }
        } else {
          setUser(null);
          setInMemoryToken(null);
        }
      }
      setCategories(boot.categories);
      if (boot.categoryRegisteredShopCounts) {
        setCategoryRegisteredShopCounts(boot.categoryRegisteredShopCounts);
      }
      if (boot.serviceRegisteredCounts) {
        setServiceRegisteredCounts(boot.serviceRegisteredCounts);
      }
      if (boot.serviceSubRegisteredCounts) {
        setServiceSubRegisteredCounts(boot.serviceSubRegisteredCounts);
      }
      if (boot.vehicleGroupRegisteredCounts) {
        setVehicleGroupRegisteredCounts(boot.vehicleGroupRegisteredCounts);
      }
      if (boot.vehicleSubRegisteredCounts) {
        setVehicleSubRegisteredCounts(boot.vehicleSubRegisteredCounts);
      }
      setSubscriptionConfig(boot.subscriptionConfig);
      setSubscriptionPayee(boot.subscriptionPayee || null);
      setPaymentGatewayConfigured(Boolean(boot.integrations?.paymentGatewayConfigured));
    } catch {
      // keep existing state if offline
    } finally {
      setBootLoading(false);
    }
  }, []);

  const fetchCatalog = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (selectedCategoryId) qs.set('categoryId', selectedCategoryId);
      if (searchQuery.trim()) qs.set('q', searchQuery.trim());
      if (selectedDistrict.trim()) qs.set('district', selectedDistrict.trim());

      const [shopRes, provRes] = await Promise.all([
        apiRequest<{ shops: UserAccount[]; products: Product[] }>(`/api/shops?${qs.toString()}`),
        apiRequest<{ providers: UserAccount[]; providerProducts?: Product[] }>(`/api/providers?${qs.toString()}`),
      ]);
      const provProds = provRes.providerProducts || [];
      setShops(shopRes.shops);
      setProducts(shopRes.products);
      setProviders(provRes.providers);
      setProviderProducts(provProds);
      const combinedProducts = [...shopRes.products, ...provProds];
      if (!selectedCategoryId && !searchQuery.trim() && !selectedDistrict.trim()) {
        setAllCatalogShops(shopRes.shops);
        setAllCatalogProducts(combinedProducts);
        setAllCatalogProviders(provRes.providers);
      } else {
        setAllCatalogShops((prev) => {
          const map = new Map(prev.map((s) => [s.id, s]));
          for (const s of shopRes.shops) map.set(s.id, s);
          return Array.from(map.values());
        });
        setAllCatalogProducts((prev) => {
          const map = new Map(prev.map((p) => [p.id, p]));
          for (const p of combinedProducts) map.set(p.id, p);
          return Array.from(map.values());
        });
        setAllCatalogProviders((prev) => {
          const map = new Map(prev.map((p) => [p.id, p]));
          for (const p of provRes.providers) map.set(p.id, p);
          return Array.from(map.values());
        });
      }
    } catch {
      // ignore transient network errors
    }
  }, [selectedCategoryId, searchQuery, selectedDistrict]);

  const fetchUserData = useCallback(async (currentUser: UserAccount | null) => {
    if (!currentUser) {
      setOrders([]);
      setBookings([]);
      setTokens([]);
      setLedger([]);
      setComplaints([]);
      setMyProducts([]);
      return;
    }
    setUserDataLoading(true);
    try {
      const reqs: Promise<any>[] = [
        apiRequest<{ orders: Order[] }>('/api/orders'),
        apiRequest<{ bookings: ServiceBooking[] }>('/api/bookings'),
        apiRequest<{ ledger: PaymentLedgerEntry[] }>('/api/ledger'),
        apiRequest<{ complaints: Complaint[] }>('/api/complaints'),
        apiRequest<{ tokens: QueueToken[] }>('/api/tokens'),
      ];
      if (currentUser.role === 'employee') {
        reqs.push(apiRequest<{ products: Product[] }>('/api/my-products'));
      }
      const results = await Promise.all(reqs);
      setOrders(sortLatestFirst(results[0].orders || []));
      setBookings(sortLatestFirst(results[1].bookings || []));
      setLedger(results[2].ledger || []);
      setComplaints(results[3].complaints || []);
      setTokens(results[4].tokens || []);
      if (results[5]) setMyProducts(results[5].products || []);
    } catch {
      // ignore
    } finally {
      setUserDataLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBootstrap();
  }, [fetchBootstrap]);

  useEffect(() => {
    fetchCatalog();
  }, [fetchCatalog]);

  useEffect(() => {
    if (activeTab === 'market' || activeTab === 'services' || activeTab === 'vehicles') {
      fetchBootstrap();
      fetchCatalog();
    }
  }, [activeTab, fetchBootstrap, fetchCatalog]);

  useEffect(() => {
    ordersHydratedRef.current = false;
    knownOrderIdsRef.current = new Set();
    fetchUserData(user);
  }, [user, fetchUserData]);

  const allNotificationsRef = useRef<OrderNotification[]>(allNotifications);
  allNotificationsRef.current = allNotifications;
  const userRef = useRef<UserAccount | null>(user);
  userRef.current = user;

  useEffect(() => {
    setNotificationPermission(getNotificationPermissionState());
    if (!user) return;
    void syncUserFcmToken(user);
  }, [user]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncPermissionState = () => {
      setNotificationPermission(getNotificationPermissionState());
    };
    document.addEventListener('visibilitychange', syncPermissionState);
    return () => {
      document.removeEventListener('visibilitychange', syncPermissionState);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showInAppOrderToast = useCallback((notif: OrderNotification) => {
    setLiveToastNotification(notif);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setLiveToastNotification(null);
      toastTimerRef.current = null;
    }, 6500);
  }, []);

  const pushNewOrdersToNotifications = useCallback(
    (incomingOrders: Order[], notifyPopup: boolean) => {
      if (!incomingOrders.length) return;
      const prev = allNotificationsRef.current;
      const existingOrderIds = new Set(prev.map((n) => n.orderId));
      const newlyAdded: { notif: OrderNotification; order: Order }[] = [];
      const nextList = [...prev];

      for (const ord of incomingOrders) {
        knownOrderIdsRef.current.add(ord.id);
        if (!existingOrderIds.has(ord.id)) {
          const notif = buildOrderNotification(ord);
          nextList.unshift(notif);
          existingOrderIds.add(ord.id);
          newlyAdded.push({ notif, order: ord });
        }
      }

      if (newlyAdded.length === 0) return;

      allNotificationsRef.current = nextList;
      saveAllOrderNotifications(nextList);
      setAllNotifications(nextList);

      if (notifyPopup) {
        const latest = newlyAdded[0];
        showInAppOrderToast(latest.notif);
        for (const item of newlyAdded) {
          void triggerBrowserOrderNotification(item.notif, lang);
          void dispatchOrderPushHook(item.notif, item.order);
        }
      }
    },
    [lang, showInAppOrderToast]
  );

  const pushNewBookingsToNotifications = useCallback(
    (incomingBookings: ServiceBooking[], notifyPopup: boolean) => {
      const realBookings = incomingBookings.filter((b) => b && b.id && !b.isDirectChat);
      if (!realBookings.length) return;
      const prev = allNotificationsRef.current;
      const existingIds = new Set(prev.map((n) => n.id));
      const existingBookingEvents = new Set(
        prev
          .filter((n) => Boolean(n.bookingId))
          .map((n) => `${n.eventType || 'new_booking'}:${n.bookingId}`)
      );
      const newlyAdded: OrderNotification[] = [];
      const nextList = [...prev];

      for (const bk of realBookings) {
        const eventType: 'new_booking' | 'booking_completed' =
          bk.status === 'completed' ? 'booking_completed' : 'new_booking';
        const key = `${eventType}:${bk.id}`;
        knownBookingNotifKeysRef.current.add(key);
        const notifId = `notif_fcm_${eventType}_${bk.id}`;
        if (existingIds.has(notifId) || existingBookingEvents.has(key)) {
          continue;
        }
        const refNo = bk.bookingNo || bk.id;
        const customerName = bk.customerName || 'ग्राहक';
        const providerName = bk.providerName || 'सेवा प्रदाता';
        const summary = bk.serviceSummary || 'सेवा बुकिंग';
        const fee = Number(bk.quotedFee || 0);
        const notif: OrderNotification = {
          id: notifId,
          orderId: bk.id,
          bookingId: bk.id,
          receiptNo: refNo,
          titleHi:
            eventType === 'booking_completed'
              ? `बुकिंग पूरी हो गई · ${refNo}`
              : `नई बुकिंग प्राप्त · ${refNo}`,
          titleEn:
            eventType === 'booking_completed'
              ? `Booking Completed · ${refNo}`
              : `New Booking · ${refNo}`,
          messageHi:
            eventType === 'booking_completed'
              ? `${providerName} की "${summary}" सेवा बुकिंग पूरी हो गई है।`
              : `${customerName} ने "${summary}" बुक किया है${fee > 0 ? ` (₹${fee})` : ''}।`,
          messageEn:
            eventType === 'booking_completed'
              ? `Service booking "${summary}" with ${providerName} is completed.`
              : `${customerName} booked "${summary}"${fee > 0 ? ` (₹${fee})` : ''}.`,
          shopName: providerName,
          customerName,
          totalAmount: fee,
          itemCount: 1,
          status: eventType === 'booking_completed' ? 'delivered' : 'placed',
          createdAt:
            eventType === 'booking_completed'
              ? bk.updatedAt || bk.createdAt || new Date().toISOString()
              : bk.createdAt || new Date().toISOString(),
          read: false,
          shopkeeperId: bk.providerId,
          customerId: bk.customerId,
          eventType,
        };
        nextList.push(notif);
        existingIds.add(notifId);
        existingBookingEvents.add(key);
        newlyAdded.push(notif);
      }

      if (newlyAdded.length === 0) return;

      nextList.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      allNotificationsRef.current = nextList;
      saveAllOrderNotifications(nextList);
      setAllNotifications(nextList);

      if (notifyPopup) {
        const latest = newlyAdded[0];
        const dedupKey = `${latest.eventType || 'new_booking'}:${latest.bookingId || latest.id}`;
        const now = Date.now();
        const prevPopupAt = recentPushKeysRef.current.get(dedupKey);
        if (!prevPopupAt || prevPopupAt <= now) {
          recentPushKeysRef.current.set(dedupKey, now + 60_000);
          showInAppOrderToast(latest);
        }
      }
    },
    [showInAppOrderToast]
  );

  // Sync incoming/placed orders into the notifications list automatically
  useEffect(() => {
    if (!user) return;
    if (!ordersHydratedRef.current) {
      ordersHydratedRef.current = true;
      for (const ord of orders) {
        knownOrderIdsRef.current.add(ord.id);
      }
      if (orders.length > 0) {
        // Ensure existing recent orders are present in notification history without firing old pop-ups
        pushNewOrdersToNotifications(orders, false);
      }
      return;
    }

    const unseen = orders.filter((ord) => !knownOrderIdsRef.current.has(ord.id));
    if (unseen.length > 0) {
      pushNewOrdersToNotifications(unseen, true);
    }
  }, [orders, user, pushNewOrdersToNotifications]);

  // Sync Firestore bookings into the in-app notifications list automatically (works even if PWA was closed)
  useEffect(() => {
    if (!user) {
      bookingsHydratedRef.current = false;
      knownBookingNotifKeysRef.current.clear();
      return;
    }
    const realBookings = bookings.filter((bk) => bk && bk.id && !bk.isDirectChat);
    if (!bookingsHydratedRef.current) {
      if (userDataLoading) return;
      bookingsHydratedRef.current = true;
      if (realBookings.length > 0) {
        pushNewBookingsToNotifications(realBookings, false);
      }
      return;
    }

    const unseen = realBookings.filter((bk) => {
      const eventType = bk.status === 'completed' ? 'booking_completed' : 'new_booking';
      return !knownBookingNotifKeysRef.current.has(`${eventType}:${bk.id}`);
    });
    if (unseen.length > 0) {
      pushNewBookingsToNotifications(unseen, true);
    }
  }, [bookings, user, userDataLoading, pushNewBookingsToNotifications]);

  // Listen for live foreground FCM push notifications, SW push broadcasts & SW click navigation
  useEffect(() => {
    const upsertIncomingPushNotification = (
      payload: {
        title?: string;
        body?: string;
        eventType?: string;
        orderId?: string;
        bookingId?: string;
        receiptNo?: string;
        createdAt?: string;
      },
      options: { showToast: boolean; triggerBrowserPopup: boolean }
    ) => {
      const currentUser = userRef.current;
      const notif = buildForegroundPushNotification({
        title: payload.title || 'दफ़ाई बाज़ार · नया अपडेट',
        body: payload.body || 'आपके ऑर्डर या बुकिंग का नया अपडेट आया है।',
        eventType: payload.eventType,
        orderId: payload.orderId,
        bookingId: payload.bookingId,
        receiptNo: payload.receiptNo,
        userId: currentUser?.id,
        role: currentUser?.role,
      });
      if (payload.createdAt) {
        notif.createdAt = payload.createdAt;
      }

      const refKey = notif.bookingId || notif.orderId || notif.id;
      const dedupKey = `${notif.eventType || 'new_order'}:${refKey}`;
      if (notif.bookingId) {
        knownBookingNotifKeysRef.current.add(`${notif.eventType || 'new_booking'}:${notif.bookingId}`);
      } else if (notif.orderId) {
        knownOrderIdsRef.current.add(notif.orderId);
      }

      const prev = allNotificationsRef.current;
      const alreadyExists = prev.some(
        (n) =>
          n.id === notif.id ||
          (Boolean(notif.bookingId) &&
            n.bookingId === notif.bookingId &&
            (n.eventType || 'new_booking') === (notif.eventType || 'new_booking')) ||
          (!notif.bookingId &&
            Boolean(notif.orderId) &&
            n.orderId === notif.orderId &&
            (n.eventType || 'new_order') === (notif.eventType || 'new_order'))
      );
      if (!alreadyExists) {
        const nextList = [notif, ...prev].sort((a, b) =>
          String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
        );
        allNotificationsRef.current = nextList;
        saveAllOrderNotifications(nextList);
        setAllNotifications(nextList);
      }

      const now = Date.now();
      if (recentPushKeysRef.current.size > 100) {
        for (const [k, exp] of recentPushKeysRef.current.entries()) {
          if (exp <= now) recentPushKeysRef.current.delete(k);
        }
      }
      const prevAlertAt = recentPushKeysRef.current.get(dedupKey);
      const isDuplicateAlert = Boolean(prevAlertAt && prevAlertAt > now);
      if (!isDuplicateAlert) {
        recentPushKeysRef.current.set(dedupKey, now + 60_000);
        if (options.showToast) {
          showInAppOrderToast(notif);
        }
        if (options.triggerBrowserPopup) {
          void triggerBrowserOrderNotification(notif, lang);
        }
      }

      if (currentUser) {
        void fetchUserData(currentUser);
      }
    };

    const unsubNative = installAndroidNativeTokenListener(() => userRef.current);
    const unsubForeground = subscribeToForegroundFcmMessages((payload) => {
      upsertIncomingPushNotification(payload, {
        showToast: true,
        triggerBrowserPopup: true,
      });
    });

    const handleSwMessage = (event: MessageEvent) => {
      const data = event?.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'FCM_PUSH_RECEIVED' && data.payload) {
        upsertIncomingPushNotification(data.payload, {
          showToast: true,
          triggerBrowserPopup: false,
        });
        return;
      }
      if (data.type !== 'FCM_NOTIFICATION_CLICK') return;
      const currentUser = userRef.current;
      if (data.title || data.body || data.bookingId || data.orderId) {
        upsertIncomingPushNotification(
          {
            title: data.title,
            body: data.body,
            eventType: data.eventType,
            orderId: data.orderId,
            bookingId: data.bookingId,
            receiptNo: data.receiptNo,
          },
          {
            showToast: false,
            triggerBrowserPopup: false,
          }
        );
      }
      if (typeof data.url === 'string' && data.url.includes('tab=dashboard') && currentUser?.role === 'employee') {
        setActiveTab('dashboard');
      } else if (currentUser) {
        setActiveTab('orders');
      }
      if (currentUser) {
        void fetchUserData(currentUser);
      }
    };

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    return () => {
      unsubNative();
      unsubForeground();
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, [fetchUserData, lang, showInAppOrderToast]);

  const visibleNotifications = useMemo(
    () => filterNotificationsForUser(allNotifications, user?.id, user?.role),
    [allNotifications, user?.id, user?.role]
  );

  const unreadNotificationCount = useMemo(
    () => visibleNotifications.filter((n) => !n.read).length,
    [visibleNotifications]
  );

  const handleEnableNotificationsDirect = useCallback(async () => {
    setEnablingNotifications(true);
    try {
      const res = await enablePushNotificationsWithStatus(user);
      setNotificationPermission(res.permission);
      setLastPushResult(res);
      if (res.permission === 'granted' && res.tokenSaved) {
        showInAppOrderToast({
          id: `notif_perm_ok_${Date.now()}`,
          orderId: '',
          receiptNo: '',
          titleHi: 'नोटिफ़िकेशन चालू हो गए',
          titleEn: 'Notifications Enabled',
          messageHi: 'अब आपको नए ऑर्डर और अपडेट की सूचना तुरंत मिलेगी।',
          messageEn: 'You will now receive instant order and update alerts.',
          shopName: 'DafaiBazaar',
          customerName: '',
          totalAmount: 0,
          itemCount: 0,
          status: 'placed',
          createdAt: new Date().toISOString(),
          read: true,
        });
      } else {
        if (!res.tokenSaved && (res.errorCode || res.errorMessage)) {
          console.error('[DafaiBazaar FCM Enable Error]', {
            code: res.errorCode,
            path: res.firestorePath,
            message: res.errorMessage,
            authUid: res.authUid,
            userId: res.userId,
          });
        }
        setShowNotificationsModal(true);
      }
    } finally {
      setEnablingNotifications(false);
    }
  }, [showInAppOrderToast, user]);

  const handleMarkNotificationRead = useCallback((notifId: string) => {
    setAllNotifications((prev) => {
      const next = prev.map((n) =>
        n.id === notifId && !n.read
          ? { ...n, read: true, readAt: new Date().toISOString() }
          : n
      );
      saveAllOrderNotifications(next);
      return next;
    });
  }, []);

  const handleMarkAllNotificationsRead = useCallback(() => {
    const nowIso = new Date().toISOString();
    const visibleIds = new Set(visibleNotifications.map((n) => n.id));
    setAllNotifications((prev) => {
      const next = prev.map((n) =>
        visibleIds.has(n.id) && !n.read ? { ...n, read: true, readAt: nowIso } : n
      );
      saveAllOrderNotifications(next);
      return next;
    });
  }, [visibleNotifications]);

  // Restore and merge Favorites / Like List from localStorage + authenticated user profile
  const favStorageKey = `dafaibazaar_favorites_${user?.id || 'guest'}`;

  useEffect(() => {
    let localShops: string[] = [];
    let localProducts: string[] = [];
    try {
      const raw = window.localStorage.getItem(favStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.shopIds)) {
          localShops = parsed.shopIds.filter((v: unknown): v is string => typeof v === 'string');
        }
        if (Array.isArray(parsed?.productIds)) {
          localProducts = parsed.productIds.filter((v: unknown): v is string => typeof v === 'string');
        }
      }
    } catch {
      // ignore localStorage read errors
    }
    const serverShops = Array.isArray(user?.favoriteShopIds) ? user.favoriteShopIds : [];
    const serverProducts = Array.isArray(user?.favoriteProductIds) ? user.favoriteProductIds : [];
    const mergedShops = Array.from(new Set([...serverShops, ...localShops]));
    const mergedProducts = Array.from(new Set([...serverProducts, ...localProducts]));
    setFavoriteShopIds(mergedShops);
    setFavoriteProductIds(mergedProducts);
  }, [favStorageKey, user?.id, user?.favoriteShopIds, user?.favoriteProductIds]);

  const persistFavorites = useCallback(
    (nextShops: string[], nextProducts: string[]) => {
      try {
        window.localStorage.setItem(
          favStorageKey,
          JSON.stringify({ shopIds: nextShops, productIds: nextProducts })
        );
      } catch {
        // ignore storage quota errors
      }
      if (user) {
        apiRequest<{ user: UserAccount }>('/api/profile', {
          method: 'PATCH',
          body: {
            favoriteShopIds: nextShops,
            favoriteProductIds: nextProducts,
          },
        }).catch(() => {});
      }
    },
    [favStorageKey, user]
  );

  const handleToggleFavoriteShop = useCallback(
    (shopId: string) => {
      setFavoriteShopIds((prev) => {
        const next = prev.includes(shopId) ? prev.filter((id) => id !== shopId) : [shopId, ...prev];
        persistFavorites(next, favoriteProductIds);
        return next;
      });
    },
    [favoriteProductIds, persistFavorites]
  );

  const handleToggleFavoriteProduct = useCallback(
    (productId: string) => {
      setFavoriteProductIds((prev) => {
        const next = prev.includes(productId) ? prev.filter((id) => id !== productId) : [productId, ...prev];
        persistFavorites(favoriteShopIds, next);
        return next;
      });
    },
    [favoriteShopIds, persistFavorites]
  );

  const handleConsumeDeepLink = useCallback(() => {
    setDeepLinkShopId(null);
    setDeepLinkProduct(null);
  }, []);

  const refreshAll = useCallback(() => {
    fetchBootstrap();
    fetchCatalog();
    fetchUserData(user);
  }, [fetchBootstrap, fetchCatalog, fetchUserData, user]);

  // Inside-app login trigger (Account or prompt)
  const handleOpenInsideLogin = () => {
    setAuthInitialMode('login');
    setAuthInitialRole('customer');
    setAuthLoginOnly(true);
    setAuthCustomerOnly(false);
    setAuthOpen(true);
  };

  // Guest attempted a buy/order/booking/cart/token action: save intent, open ONLY customer login/signup, and restore after sign-in
  const handleRequireAuthForIntent = useCallback((intent: PendingOrderIntent) => {
    savePendingOrderIntent(intent);
    setPendingIntent(intent);
    setAuthInitialMode('login');
    setAuthInitialRole('customer');
    setAuthLoginOnly(false);
    setAuthCustomerOnly(true);
    setAuthOpen(true);
  }, []);

  const handleCloseAuthModal = useCallback(() => {
    setAuthOpen(false);
    setAuthCustomerOnly(false);
    setPendingIntent(null);
    pendingCartProductRef.current = null;
    clearPendingOrderIntent();
  }, []);

  const handleConsumeRestoredIntent = useCallback(() => {
    setRestoredIntent(null);
  }, []);

  // Account-section 2: "ग्राहक का अकाउंट" -> Customer account registration
  const handleGateCustomerAccount = () => {
    setAuthInitialMode('register');
    setAuthInitialRole('customer');
    setAuthLoginOnly(false);
    setAuthCustomerOnly(true);
    setAuthOpen(true);
  };

  // Account-section 3: "दुकान / सेवा जोड़ें" -> Employee account registration
  const handleGateEmployeeAccount = () => {
    setAuthInitialMode('register');
    setAuthInitialRole('employee');
    setAuthLoginOnly(false);
    setAuthCustomerOnly(false);
    setAuthOpen(true);
  };

  const handleAuthSuccess = (loggedUser: UserAccount) => {
    const savedIntent = pendingIntent ?? loadPendingOrderIntent();
    const savedCartProduct = pendingCartProductRef.current;
    pendingCartProductRef.current = null;
    clearPendingOrderIntent();
    setPendingIntent(null);
    setAuthCustomerOnly(false);

    setUser(loggedUser);
    const pt = resolveAddressPoint(loggedUser.address);
    if (pt) setUserPoint(pt);
    if (loggedUser.address?.pincode) setSelectedPincode(loggedUser.address.pincode);
    setAuthOpen(false);

    if (savedIntent) {
      if (savedIntent.type === 'cart_add') {
        const matchedProduct =
          (savedCartProduct && savedCartProduct.id === savedIntent.productId
            ? savedCartProduct
            : null) ||
          allCatalogProducts.find((p) => p.id === savedIntent.productId) ||
          products.find((p) => p.id === savedIntent.productId) ||
          providerProducts.find((p) => p.id === savedIntent.productId) ||
          null;
        if (matchedProduct && matchedProduct.shopkeeperId !== loggedUser.id) {
          setCart((prev) => {
            const existing = prev.find((c) => c.product.id === matchedProduct.id);
            if (existing) {
              return prev.map((c) =>
                c.product.id === matchedProduct.id ? { ...c, qty: c.qty + 1 } : c
              );
            }
            return [...prev, { product: matchedProduct, qty: 1 }];
          });
        }
        setShowFavoritesModal(false);
        setActiveTab('orders');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (savedIntent.type === 'cart_checkout') {
        setShowFavoritesModal(false);
        setActiveTab('orders');
        setRestoredIntent(savedIntent);
      } else if (savedIntent.type === 'shop_booking' || savedIntent.type === 'shop_token') {
        setShowFavoritesModal(false);
        setActiveTab('market');
        setRestoredIntent(savedIntent);
      } else if (savedIntent.type === 'service_booking' || savedIntent.type === 'token') {
        setShowFavoritesModal(false);
        setActiveTab(savedIntent.mode);
        setRestoredIntent(savedIntent);
      }
    } else {
      setSelectedDistrict('');
      setSearchQuery('');
      setSelectedCategoryId(null);
      if (loggedUser.role === 'employee') {
        setActiveTab('dashboard');
      } else if (loggedUser.role === 'master_admin' || loggedUser.role === 'sub_admin') {
        setActiveTab('admin');
      } else {
        setActiveTab('market');
      }
    }
    fetchBootstrap();
    fetchCatalog();
    fetchUserData(loggedUser);
  };

  const handleLogout = async () => {
    void unregisterCurrentDeviceFcmToken();
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    clearPersistedClientSession();
    clearPendingOrderIntent();
    pendingCartProductRef.current = null;
    setPendingIntent(null);
    setRestoredIntent(null);
    setAuthCustomerOnly(false);
    setUser(null);
    setAuthOpen(false);
    setShowFavoritesModal(false);
    setOrders([]);
    setBookings([]);
    setTokens([]);
    setLedger([]);
    setComplaints([]);
    setMyProducts([]);
    setActiveTab('market');
  };

  const handleAddToCart = (product: Product) => {
    if (!user) {
      pendingCartProductRef.current = product;
      handleRequireAuthForIntent({
        type: 'cart_add',
        productId: product.id,
        createdAt: Date.now(),
      });
      return;
    }
    if (product.shopkeeperId === user.id) return;
    setCart((prev) => {
      const existing = prev.find((c) => c.product.id === product.id);
      if (existing) {
        return prev.map((c) => (c.product.id === product.id ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { product, qty: 1 }];
    });
  };

  const handleUpdateCartQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.product.id === productId ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0)
    );
  };

  const handleSpeakSummary = () => {
    if (lang === 'bho') {
      speak(
        `दफाई बाज़ार में राउर स्वागत बा। हर गाँव के दुकान, हर शहर के दफाई बाज़ार। ऊपर होम स्क्रीन, सेवा, वाहन, ऑर्डर आ Account के विकल्प उपलब्ध बा।`
      );
    } else if (isIndicLanguage(lang)) {
      speak(
        `${t(lang, 'brandShort')} — ${t(lang, 'tagline')}. ऊपर होम स्क्रीन, सेवा, वाहन, ऑर्डर और Account के सभी विकल्प उपलब्ध हैं।`
      );
    } else {
      speak(
        `Welcome to DafaiBazaar. Every village shop, every city's DafaiBazaar. Browse Home Screen, Services, Vehicles, Orders, and Account above.`
      );
    }
  };

  const totalCartCount = cart.reduce((acc, c) => acc + c.qty, 0);
  const incomingOrderCount =
    user?.role === 'employee'
      ? orders.filter((o) => o.shopkeeperId === user.id || o.deliveryPartnerId === user.id).length +
        bookings.filter((b) => b.providerId === user.id).length
      : 0;

  // Show clean loading state briefly while restoring persistent session cookie
  if (bootLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-sm">
        {t(lang, 'loadingApp')}
      </div>
    );
  }

  if (isNotificationsOnlyView) {
    return (
      <div
        dir={getLanguageMeta(lang).dir || 'ltr'}
        className="min-h-screen bg-slate-50 text-slate-900"
      >
        <NotificationsModal
          fullPage
          lang={lang}
          user={user}
          notifications={visibleNotifications}
          orders={orders}
          onClose={() => {
            setIsNotificationsOnlyView(false);
            setShowNotificationsModal(false);
            setLastPushResult(null);
            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              url.searchParams.delete('view');
              window.history.replaceState({}, '', url.pathname + url.search + url.hash);
            }
          }}
          onMarkRead={handleMarkNotificationRead}
          onMarkAllRead={handleMarkAllNotificationsRead}
          onOpenOrderDetails={(orderId) => {
            setIsNotificationsOnlyView(false);
            setShowNotificationsModal(false);
            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              url.searchParams.delete('view');
              window.history.replaceState({}, '', url.pathname + url.search + url.hash);
            }
            const matched = orders.find((o) => o.id === orderId);
            const matchedBooking = bookings.find((b) => b.id === orderId);
            if (
              user &&
              ((matched && (matched.shopkeeperId === user.id || matched.deliveryPartnerId === user.id)) ||
                (matchedBooking && matchedBooking.providerId === user.id))
            ) {
              setActiveTab('dashboard');
            } else {
              setActiveTab('orders');
            }
          }}
          onPermissionChanged={(perm) => setNotificationPermission(perm)}
          initialPushResult={lastPushResult}
        />
      </div>
    );
  }

  // Direct Home Access: guests land immediately on Home; login/signup lives inside Account or on order/booking intent
  return (
    <div
      dir={getLanguageMeta(lang).dir || 'ltr'}
      className="min-h-screen flex flex-col bg-slate-50 text-slate-900 overflow-x-clip pb-[calc(60px+env(safe-area-inset-bottom,0px))] md:pb-0"
    >
      <TopBar
        lang={lang}
        onChangeLang={setLang}
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setDeepLinkServiceCat(null);
          setDeepLinkVehicleGroup(null);
          setDeepLinkVehicleSubId(null);
          setNavigatedFromHome(false);
          if (tab === 'market') setSelectedCategoryId(null);
          if ((tab === 'orders' || tab === 'dashboard') && user) {
            void fetchUserData(user);
          }
        }}
        user={user}
        cartCount={totalCartCount}
        incomingOrderCount={incomingOrderCount}
        unreadNotificationCount={unreadNotificationCount}
        notificationPermission={notificationPermission}
        onOpenNotifications={() => setShowNotificationsModal(true)}
      />

      {activeTab !== 'admin' && (
        <ActionToolbar
          lang={lang}
          searchQuery={searchQuery}
          onChangeSearch={setSearchQuery}
          onSubmitSearch={(q) => {
            setSearchQuery(q);
            setSelectedCategoryId(null);
            setSearchSubmitNonce((n) => n + 1);
            if (activeTab !== 'market' && activeTab !== 'services' && activeTab !== 'vehicles') {
              setActiveTab('market');
            }
            if (q.trim()) {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }}
          selectedDistrict={selectedDistrict}
          onChangeDistrict={setSelectedDistrict}
          userPoint={userPoint}
          onChangeUserPoint={setUserPoint}
          selectedPincode={selectedPincode}
          onChangePincode={setSelectedPincode}
          isSpeaking={isSpeaking}
          onSpeakSummary={handleSpeakSummary}
          onStopSpeaking={stopSpeaking}
          favoritesCount={favoriteShopIds.length + favoriteProductIds.length}
          onOpenFavorites={() => setShowFavoritesModal(true)}
          notificationPermission={notificationPermission}
          enablingNotifications={enablingNotifications}
          onEnableNotifications={() => {
            void handleEnableNotificationsDirect();
          }}
        />
      )}

      {firestoreError && (
        <div
          role="alert"
          className="bg-amber-50 border-b border-amber-300 text-amber-950 px-4 py-2.5"
        >
          <div className="max-w-7xl mx-auto flex items-start justify-between gap-3 text-xs sm:text-sm">
            <div className="space-y-0.5">
              <div className="font-bold">
                {lang === 'en'
                  ? 'Firebase Firestore Access Notice'
                  : 'Firebase Firestore सुरक्षा नियम सूचना'}
              </div>
              <p className="text-amber-900">
                {lang === 'en' ? firestoreError.messageEn : firestoreError.messageHi}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                clearLastFirestoreError();
                setFirestoreError(null);
              }}
              aria-label={lang === 'en' ? 'Dismiss notice' : 'बंद करें'}
              className="p-1 rounded-lg hover:bg-amber-200/70 shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        {activeTab === 'market' && (
          <MarketplaceView
            lang={lang}
            user={user}
            categories={categories}
            shops={shops}
            providers={providers}
            products={products}
            providerProducts={providerProducts}
            selectedCategoryId={selectedCategoryId}
            onSelectCategory={setSelectedCategoryId}
            onOpenHomeServiceCategory={(catId) => {
              setDeepLinkServiceCat(catId);
              setDeepLinkVehicleGroup(null);
              setDeepLinkVehicleSubId(null);
              setNavigatedFromHome(true);
              setActiveTab('services');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenHomeVehicleTarget={(groupId, subId = null) => {
              setDeepLinkServiceCat(null);
              setDeepLinkVehicleGroup(groupId);
              setDeepLinkVehicleSubId(subId || null);
              setNavigatedFromHome(true);
              setActiveTab('vehicles');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            searchQuery={searchQuery}
            searchSubmitNonce={searchSubmitNonce}
            onClearSearch={() => setSearchQuery('')}
            cart={cart}
            onAddToCart={handleAddToCart}
            onUpdateCartQty={handleUpdateCartQty}
            onSpeak={speak}
            userPoint={userPoint}
            favoriteShopIds={favoriteShopIds}
            favoriteProductIds={favoriteProductIds}
            onToggleFavoriteShop={handleToggleFavoriteShop}
            onToggleFavoriteProduct={handleToggleFavoriteProduct}
            deepLinkShopId={deepLinkShopId}
            deepLinkProduct={deepLinkProduct}
            onConsumeDeepLink={handleConsumeDeepLink}
            onRefreshData={refreshAll}
            onOpenAuth={handleOpenInsideLogin}
            onRequireAuthForIntent={handleRequireAuthForIntent}
            restoredShopBookingIntent={
              restoredIntent?.type === 'shop_booking' || restoredIntent?.type === 'shop_token'
                ? restoredIntent
                : null
            }
            onConsumeRestoredShopBookingIntent={handleConsumeRestoredIntent}
            onBookingCreated={(popupData) => {
              refreshAll();
              if (popupData) setBookingBannerData(popupData);
            }}
            categoryRegisteredShopCounts={categoryRegisteredShopCounts}
            serviceRegisteredCounts={serviceRegisteredCounts}
            vehicleGroupRegisteredCounts={vehicleGroupRegisteredCounts}
          />
        )}

        {(activeTab === 'services' || activeTab === 'vehicles') && (
          <ServicesAndVehiclesView
            mode={activeTab}
            lang={lang}
            user={user}
            providers={providers}
            providerProducts={providerProducts}
            cart={cart}
            onAddToCart={handleAddToCart}
            onUpdateCartQty={handleUpdateCartQty}
            userPoint={userPoint}
            initialServiceCat={deepLinkServiceCat}
            initialVehicleGroup={deepLinkVehicleGroup}
            initialVehicleSubId={deepLinkVehicleSubId}
            cameFromHome={navigatedFromHome}
            searchQuery={searchQuery}
            searchSubmitNonce={searchSubmitNonce}
            onOpenAuth={handleOpenInsideLogin}
            onRequireAuthForIntent={handleRequireAuthForIntent}
            restoredProviderIntent={
              restoredIntent?.type === 'service_booking' || restoredIntent?.type === 'token'
                ? restoredIntent
                : null
            }
            onConsumeRestoredProviderIntent={handleConsumeRestoredIntent}
            onBookingCreated={(popupData) => {
              refreshAll();
              if (popupData) setBookingBannerData(popupData);
            }}
            onRefreshData={refreshAll}
            onSpeak={speak}
            serviceRegisteredCounts={serviceRegisteredCounts}
            serviceSubRegisteredCounts={serviceSubRegisteredCounts}
            vehicleGroupRegisteredCounts={vehicleGroupRegisteredCounts}
            vehicleSubRegisteredCounts={vehicleSubRegisteredCounts}
            onBackToHome={() => {
              setDeepLinkServiceCat(null);
              setDeepLinkVehicleGroup(null);
              setDeepLinkVehicleSubId(null);
              setNavigatedFromHome(false);
              setSelectedCategoryId(null);
              setActiveTab('market');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {activeTab === 'orders' && (
          <CartAndOrdersView
            lang={lang}
            user={user}
            shops={Array.from(
              new Map(
                [...allCatalogShops, ...allCatalogProviders, ...shops, ...providers].map((item) => [
                  item.id,
                  item,
                ])
              ).values()
            )}
            cart={cart}
            onUpdateCartQty={handleUpdateCartQty}
            onClearCart={() => setCart([])}
            orders={orders}
            bookings={bookings}
            tokens={tokens}
            complaints={complaints}
            onRefreshData={refreshAll}
            onOrderPlaced={(newOrders) => pushNewOrdersToNotifications(newOrders, true)}
            onOpenAuth={handleOpenInsideLogin}
            onRequireAuthForIntent={handleRequireAuthForIntent}
            restoredCartIntent={
              restoredIntent?.type === 'cart_checkout' ? restoredIntent : null
            }
            onConsumeRestoredCartIntent={handleConsumeRestoredIntent}
            onSpeak={speak}
            paymentGatewayConfigured={paymentGatewayConfigured}
            loadingOrders={userDataLoading}
            onBackToHome={() => {
              setSelectedCategoryId(null);
              setActiveTab('market');
            }}
          />
        )}

        {activeTab === 'dashboard' && (
          <EmployeeDashboard
            lang={lang}
            user={user}
            categories={categories}
            subscriptionConfig={subscriptionConfig}
            subscriptionPayee={subscriptionPayee}
            myProducts={myProducts}
            orders={orders}
            bookings={bookings}
            tokens={tokens}
            ledger={ledger}
            onRefreshAll={refreshAll}
            onUserUpdated={(updated) => {
              setUser(updated);
              fetchCatalog();
            }}
            onLogout={handleLogout}
            onOpenAuth={handleOpenInsideLogin}
            onOpenRegisterCustomer={handleGateCustomerAccount}
            onOpenRegisterEmployee={handleGateEmployeeAccount}
            onOpenOrders={() => {
              setSelectedCategoryId(null);
              setActiveTab('orders');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenFavorites={() => setShowFavoritesModal(true)}
            favoriteCount={favoriteShopIds.length + favoriteProductIds.length}
            paymentGatewayConfigured={paymentGatewayConfigured}
            loadingOrders={userDataLoading}
            onBackToHome={() => {
              setSelectedCategoryId(null);
              setActiveTab('market');
            }}
          />
        )}

        {activeTab === 'admin' && (
          <MasterAdminPanel
            lang={lang}
            user={user}
            onAdminAuthenticated={handleAuthSuccess}
            onLogout={handleLogout}
            onGlobalRefresh={refreshAll}
            onBack={() => setActiveTab('market')}
          />
        )}
      </main>

      {/* Quiet, clean Footer (NO Register buttons!) */}
      <footer className="border-t border-slate-200 bg-white mt-4">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs text-slate-500">
          <div>
            <span className="font-bold text-slate-800">{t(lang, 'brandShort')}</span> —{' '}
            {t(lang, 'tagline')} ·{' '}
            {isIndicLanguage(lang)
              ? 'ग्राहक ₹0 मुफ्त · 0% ऑर्डर कमीशन'
              : 'Free for Customers · 0% Commission'}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => {
                setSelectedCategoryId(null);
                setActiveTab('market');
              }}
              className="hover:text-slate-900 cursor-pointer"
            >
              {t(lang, 'navMarket')}
            </button>
            <button
              type="button"
              onClick={() => {
                setDeepLinkServiceCat(null);
                setDeepLinkVehicleGroup(null);
                setDeepLinkVehicleSubId(null);
                setNavigatedFromHome(false);
                setActiveTab('services');
              }}
              className="hover:text-slate-900 cursor-pointer"
            >
              {t(lang, 'navServices')}
            </button>
            <button
              type="button"
              onClick={() => {
                setDeepLinkServiceCat(null);
                setDeepLinkVehicleGroup(null);
                setDeepLinkVehicleSubId(null);
                setNavigatedFromHome(false);
                setActiveTab('vehicles');
              }}
              className="hover:text-slate-900 cursor-pointer"
            >
              {t(lang, 'navVehicles')}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className="hover:text-slate-900 cursor-pointer"
            >
              {t(lang, 'navAccount')}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              className="hover:text-slate-900 cursor-pointer"
            >
              Master Admin
            </button>
          </div>
        </div>
      </footer>

      {showFavoritesModal && (
        <FavoritesModal
          lang={lang}
          user={user}
          favoriteShopIds={favoriteShopIds}
          favoriteProductIds={favoriteProductIds}
          shops={allCatalogShops.length > 0 ? allCatalogShops : shops}
          products={allCatalogProducts.length > 0 ? allCatalogProducts : products}
          cart={cart}
          userPoint={userPoint}
          onClose={() => setShowFavoritesModal(false)}
          onRemoveShop={handleToggleFavoriteShop}
          onRemoveProduct={handleToggleFavoriteProduct}
          onOpenShop={(shopId) => {
            setShowFavoritesModal(false);
            if (allCatalogShops.length > 0) setShops(allCatalogShops);
            if (allCatalogProducts.length > 0) setProducts(allCatalogProducts);
            setSearchQuery('');
            setSelectedCategoryId(null);
            setActiveTab('market');
            setDeepLinkProduct(null);
            setDeepLinkShopId(shopId);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onOpenProduct={(prod) => {
            setShowFavoritesModal(false);
            if (allCatalogShops.length > 0) setShops(allCatalogShops);
            if (allCatalogProducts.length > 0) setProducts(allCatalogProducts);
            setSearchQuery('');
            setSelectedCategoryId(null);
            setActiveTab('market');
            setDeepLinkShopId(null);
            setDeepLinkProduct(prod);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onAddToCart={handleAddToCart}
          onUpdateCartQty={handleUpdateCartQty}
        />
      )}

      {showNotificationsModal && (
        <NotificationsModal
          lang={lang}
          user={user}
          notifications={visibleNotifications}
          orders={orders}
          onClose={() => {
            setShowNotificationsModal(false);
            setLastPushResult(null);
          }}
          onMarkRead={handleMarkNotificationRead}
          onMarkAllRead={handleMarkAllNotificationsRead}
          onOpenOrderDetails={(orderId) => {
            setShowNotificationsModal(false);
            const matched = orders.find((o) => o.id === orderId);
            const matchedBooking = bookings.find((b) => b.id === orderId);
            if (
              user &&
              ((matched && (matched.shopkeeperId === user.id || matched.deliveryPartnerId === user.id)) ||
                (matchedBooking && matchedBooking.providerId === user.id))
            ) {
              setActiveTab('dashboard');
            } else {
              setActiveTab('orders');
            }
          }}
          onPermissionChanged={(perm) => setNotificationPermission(perm)}
          initialPushResult={lastPushResult}
        />
      )}

      {liveToastNotification && (
        <div className="fixed bottom-20 md:bottom-5 right-3 sm:right-5 z-50 w-[calc(100%-1.5rem)] max-w-sm rounded-2xl bg-slate-900 text-white shadow-2xl border border-emerald-500/40 p-3.5 flex items-start gap-3">
          <button
            type="button"
            onClick={() => {
              handleMarkNotificationRead(liveToastNotification.id);
              setLiveToastNotification(null);
              setShowNotificationsModal(true);
            }}
            className="flex-1 min-w-0 text-left flex items-start gap-2.5 cursor-pointer"
          >
            <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
              <Bell className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-emerald-300 truncate">
                {isIndicLanguage(lang)
                  ? liveToastNotification.titleHi
                  : liveToastNotification.titleEn}
              </div>
              <div className="text-xs text-slate-100 leading-snug mt-0.5 line-clamp-2">
                {isIndicLanguage(lang)
                  ? liveToastNotification.messageHi
                  : liveToastNotification.messageEn}
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setLiveToastNotification(null)}
            aria-label={isIndicLanguage(lang) ? 'बंद करें' : 'Close'}
            className="w-7 h-7 rounded-lg hover:bg-white/10 text-slate-300 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <BookingTopBannerPopup
        lang={lang}
        booking={bookingBannerData}
        onDismiss={() => setBookingBannerData(null)}
        onViewInOrders={() => {
          setSelectedCategoryId(null);
          setActiveTab('orders');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />

      {authOpen && (
        <>
          <AuthModal
            lang={lang}
            categories={categories}
            initialMode={authInitialMode}
            initialRole={authInitialRole}
            loginOnly={authLoginOnly}
            customerOnly={authCustomerOnly}
            onClose={handleCloseAuthModal}
            onSuccess={handleAuthSuccess}
            onSwitchToRegister={
              !authCustomerOnly && authInitialMode === 'login'
                ? handleGateCustomerAccount
                : undefined
            }
            intentNotice={
              pendingIntent
                ? isIndicLanguage(lang)
                  ? 'खरीदने, ऑर्डर या बुकिंग के लिए ग्राहक अकाउंट से लॉग-इन करें या नया ग्राहक अकाउंट बनाएँ — लॉग-इन होते ही आपका ऑर्डर/बुकिंग वहीं से आगे बढ़ेगा।'
                  : 'Sign in or create a Customer account to buy, order, or book — your pending order/booking will resume right away.'
                : null
            }
          />
          <button
            type="button"
            onClick={async () => {
              const token = await enableWebPushNotifications();
              setNotificationPermission(getNotificationPermissionState());
              if (user) {
                const res = await syncUserFcmTokenWithStatus(user, {
                  forceSync: true,
                  providedToken: token || undefined,
                });
                setLastPushResult(res);
                setNotificationPermission(res.permission);
                if (!res.tokenSaved) {
                  console.error('[DafaiBazaar FCM Sync Error]', {
                    code: res.errorCode,
                    path: res.firestorePath,
                    message: res.errorMessage,
                    authUid: res.authUid,
                    userId: res.userId,
                  });
                  setShowNotificationsModal(true);
                }
              }
            }}
            className="fixed bottom-4 right-4 z-[60] min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold shadow-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Bell className="w-4 h-4 shrink-0" />
            <span>Notifications On करें</span>
          </button>
        </>
      )}
    </div>
  );
}

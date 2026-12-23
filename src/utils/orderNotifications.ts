import type { Language, Order, OrderNotification } from '../types';

const STORAGE_KEY = 'dafaibazaar_order_notifications_v1';
const MAX_STORED_NOTIFICATIONS = 100;

export interface OrderPushPayload {
  notification: OrderNotification;
  order?: Order;
}

export type OrderPushHandler = (payload: OrderPushPayload) => void | Promise<void>;

const registeredPushHandlers = new Set<OrderPushHandler>();

/**
 * Register a custom backend / FCM / WebPush / native bridge handler for new order notifications.
 * Returns an unsubscribe function.
 */
export function registerOrderPushHandler(handler: OrderPushHandler): () => void {
  registeredPushHandlers.add(handler);
  return () => {
    registeredPushHandlers.delete(handler);
  };
}

export function loadAllOrderNotifications(): OrderNotification[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is OrderNotification =>
        Boolean(item && typeof item.id === 'string' && typeof item.orderId === 'string')
    );
  } catch {
    return [];
  }
}

export function saveAllOrderNotifications(items: OrderNotification[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_STORED_NOTIFICATIONS))
    );
  } catch {
    // ignore quota or storage restriction errors
  }
}

export function filterNotificationsForUser(
  all: OrderNotification[],
  userId?: string | null,
  role?: string | null
): OrderNotification[] {
  if (!userId) return [];
  if (role === 'master_admin' || role === 'sub_admin') {
    return all;
  }
  return all.filter(
    (n) =>
      n.shopkeeperId === userId ||
      n.customerId === userId ||
      n.deliveryPartnerId === userId ||
      (!n.shopkeeperId && !n.customerId && !n.deliveryPartnerId)
  );
}

export function buildOrderNotification(order: Order): OrderNotification {
  const itemCount = Array.isArray(order.items)
    ? order.items.reduce((sum, item) => sum + (Number(item.qty) || 1), 0)
    : 1;
  const orderRef = order.receiptNo || order.id;
  return {
    id: `notif_${order.id}`,
    orderId: order.id,
    receiptNo: orderRef,
    titleHi: `नया ऑर्डर प्राप्त · ${orderRef}`,
    titleEn: `New Order · ${orderRef}`,
    messageHi: `${order.shopName} पर ${order.customerName} का नया ऑर्डर (${itemCount} आइटम · ₹${order.totalAmount})`,
    messageEn: `New order from ${order.customerName} at ${order.shopName} (${itemCount} items · ₹${order.totalAmount})`,
    shopName: order.shopName,
    customerName: order.customerName,
    totalAmount: order.totalAmount,
    itemCount,
    status: order.status,
    createdAt: order.createdAt || new Date().toISOString(),
    read: false,
    shopkeeperId: order.shopkeeperId,
    customerId: order.customerId,
    deliveryPartnerId: order.deliveryPartnerId,
  };
}

export function buildForegroundPushNotification(payload: {
  title: string;
  body: string;
  eventType?: string;
  orderId?: string;
  bookingId?: string;
  receiptNo?: string;
  userId?: string;
  role?: string;
}): OrderNotification {
  const refId = payload.orderId || payload.bookingId || `push_${Date.now()}`;
  const isShopkeeper = payload.role === 'employee';
  const eventType =
    payload.eventType === 'new_order' ||
    payload.eventType === 'order_completed' ||
    payload.eventType === 'new_booking' ||
    payload.eventType === 'booking_completed'
      ? payload.eventType
      : 'new_order';
  return {
    id: `notif_fcm_${eventType}_${refId}`,
    orderId: payload.orderId || payload.bookingId || refId,
    receiptNo: payload.receiptNo || refId,
    titleHi: payload.title,
    titleEn: payload.title,
    messageHi: payload.body,
    messageEn: payload.body,
    shopName: 'DafaiBazaar',
    customerName: '',
    totalAmount: 0,
    itemCount: 1,
    status: eventType === 'new_order' || eventType === 'new_booking' ? 'placed' : 'delivered',
    createdAt: new Date().toISOString(),
    read: false,
    shopkeeperId: isShopkeeper ? payload.userId : undefined,
    customerId: !isShopkeeper ? payload.userId : undefined,
    eventType,
    bookingId: payload.bookingId || undefined,
  };
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  try {
    const w = window as unknown as Record<string, any>;
    if (typeof w.DafaiBazaarPush?.requestNotificationPermission === 'function') {
      w.DafaiBazaarPush.requestNotificationPermission();
    }
  } catch {
    // ignore
  }
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    if (Notification.permission === 'granted' || Notification.permission === 'denied') {
      return Notification.permission;
    }
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/**
 * Triggers a browser / ServiceWorker / Android WebView bridge pop-up notification when permitted.
 */
const RECENT_ORDER_POPUPS = new Map<string, number>();
const ORDER_POPUP_DEDUP_MS = 60_000;

function shouldThrottleOrderPopup(key: string): boolean {
  const now = Date.now();
  if (RECENT_ORDER_POPUPS.size > 100) {
    for (const [k, expiresAt] of RECENT_ORDER_POPUPS.entries()) {
      if (expiresAt <= now) RECENT_ORDER_POPUPS.delete(k);
    }
  }
  const prev = RECENT_ORDER_POPUPS.get(key);
  if (prev && prev > now) {
    return true;
  }
  RECENT_ORDER_POPUPS.set(key, now + ORDER_POPUP_DEDUP_MS);
  return false;
}

export async function triggerBrowserOrderNotification(
  notif: OrderNotification,
  lang: Language
): Promise<boolean> {
  const isHi = lang !== 'en';
  const title = isHi ? notif.titleHi : notif.titleEn;
  const body = isHi ? notif.messageHi : notif.messageEn;

  const dedupKey = `${notif.orderId || notif.id}:${title}`;
  if (shouldThrottleOrderPopup(dedupKey)) {
    return false;
  }

  // 1. Optional Native Android WebView bridge hook if app wrapper exposes one
  try {
    const w = window as unknown as Record<string, any>;
    if (typeof w.DafaiBazaarPush?.showNotification === 'function') {
      w.DafaiBazaarPush.showNotification(title, body, notif.orderId);
      return true;
    }
    if (typeof w.AndroidNotification?.showNotification === 'function') {
      w.AndroidNotification.showNotification(title, body, notif.orderId);
      return true;
    }
  } catch {
    // fall through to standard Web Notification API
  }

  // 2. Standard Web Notification API / ServiceWorker showNotification
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        const options: NotificationOptions & { renotify?: boolean } = {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: `order-${notif.orderId}`,
          renotify: false,
          requireInteraction: false,
          data: { orderId: notif.orderId, receiptNo: notif.receiptNo },
        };
        await reg.showNotification(title, options);
        return true;
      }
    }
  } catch {
    // Fallback to direct Notification constructor below
  }

  try {
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: `order-${notif.orderId}`,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Dispatches the new order notification to:
 * 1) Any registered client push handlers (`registerOrderPushHandler`)
 * 2) Standard DOM event (`dafaibazaar:new-order-notification`) for external/WebView listeners
 * 3) Optional backend push server webhook (`VITE_PUSH_WEBHOOK_URL`) when configured
 */
export async function dispatchOrderPushHook(
  notification: OrderNotification,
  order?: Order
): Promise<void> {
  const payload: OrderPushPayload = { notification, order };

  // Invoke registered handlers safely
  for (const handler of registeredPushHandlers) {
    try {
      await handler(payload);
    } catch {
      // keep other handlers isolated
    }
  }

  // Broadcast window event for external integrations / WebView bridges
  try {
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('dafaibazaar:new-order-notification', { detail: payload })
      );
    }
  } catch {
    // ignore
  }

  // Optional backend push webhook endpoint (strictly optional & non-blocking; app works fully without any env var)
  try {
    const runtimeWin =
      typeof window !== 'undefined'
        ? (window as unknown as { __DAFAIBAZAAR_PUSH_WEBHOOK_URL__?: string })
        : undefined;
    const envObj = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const envKey = 'VITE_PUSH_WEBHOOK_URL';
    const rawUrl = runtimeWin?.__DAFAIBAZAAR_PUSH_WEBHOOK_URL__ || envObj?.[envKey] || '';
    const webhookUrl = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (webhookUrl && (/^https:\/\//i.test(webhookUrl) || webhookUrl.startsWith('/api/'))) {
      void fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'new_order',
          orderId: notification.orderId,
          receiptNo: notification.receiptNo,
          shopName: notification.shopName,
          customerName: notification.customerName,
          totalAmount: notification.totalAmount,
          createdAt: notification.createdAt,
        }),
      }).catch(() => {
        // Non-blocking: ignore optional webhook delivery failures
      });
    }
  } catch {
    // Non-blocking: backend push server is completely optional
  }
}

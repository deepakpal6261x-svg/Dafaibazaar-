import { deleteDoc, doc, setDoc } from 'firebase/firestore';
import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';
import { db, firebaseApp } from '../firebase';
import type { UserAccount } from '../types';
import { FIRESTORE_COLLECTIONS } from './firestoreService';

export type FcmPlatform = 'web' | 'android' | 'pwa';
export type PushEventType = 'new_order' | 'order_completed' | 'booking_completed';

export interface ForegroundPushEvent {
  title: string;
  body: string;
  url: string;
  eventType: string;
  orderId: string;
  bookingId: string;
  receiptNo: string;
}

const TOKEN_CACHE_KEY = 'dafaibazaar_fcm_registration_v1';
const PERM_PROMPTED_KEY = 'dafaibazaar_notif_prompted_v1';
const TOKEN_REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;

interface CachedTokenState {
  docId: string;
  userId: string;
  token: string;
  syncedAt: number;
}

function getVapIdKey(): string {
  const envMap = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const raw = envMap?.VITE_FIREBASE_VAPID_KEY;
  return typeof raw === 'string' ? raw.trim() : '';
}

function detectPushPlatform(): FcmPlatform {
  if (typeof window === 'undefined') return 'web';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const w = window as unknown as Record<string, any>;
  if (/DafaiBazaarApp\//i.test(ua) || w.DafaiBazaarPush?.isNativeWebView === true) {
    return 'android';
  }
  const isStandalone =
    (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) ||
    Boolean((navigator as unknown as { standalone?: boolean }).standalone) ||
    (typeof document !== 'undefined' && document.referrer.startsWith('android-app://'));
  return isStandalone ? 'pwa' : 'web';
}

function hashTokenShort(token: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < token.length; i += 1) {
    const ch = token.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2 ^ ch, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}

function sanitizeDocIdPart(val: string): string {
  return val.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}

function loadCachedToken(): CachedTokenState | null {
  try {
    const raw = window.localStorage.getItem(TOKEN_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedTokenState>;
    if (
      typeof parsed.docId === 'string' &&
      typeof parsed.userId === 'string' &&
      typeof parsed.token === 'string' &&
      typeof parsed.syncedAt === 'number'
    ) {
      return parsed as CachedTokenState;
    }
    return null;
  } catch {
    return null;
  }
}

function saveCachedToken(state: CachedTokenState): void {
  try {
    window.localStorage.setItem(TOKEN_CACHE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

function clearCachedToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_CACHE_KEY);
  } catch {
    // ignore
  }
}

async function resolveServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return undefined;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (existing) {
      return existing;
    }
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    return undefined;
  }
}

async function persistFcmTokenToFirestore(user: UserAccount, token: string): Promise<boolean> {
  const cleanToken = token.trim();
  if (!user?.id || cleanToken.length < 20) return false;

  const docId = `tok_${sanitizeDocIdPart(user.id)}_${hashTokenShort(cleanToken)}`;
  const cached = loadCachedToken();
  const now = Date.now();
  if (
    cached &&
    cached.docId === docId &&
    cached.userId === user.id &&
    cached.token === cleanToken &&
    now - cached.syncedAt < TOKEN_REFRESH_INTERVAL_MS
  ) {
    return true;
  }

  // If the user switched accounts or rotated token on this device, remove old binding first
  if (cached && cached.docId !== docId) {
    await deleteDoc(doc(db, FIRESTORE_COLLECTIONS.fcmTokens, cached.docId)).catch(() => undefined);
  }

  const platform = detectPushPlatform();
  await setDoc(doc(db, FIRESTORE_COLLECTIONS.fcmTokens, docId), {
    id: docId,
    userId: user.id,
    token: cleanToken,
    platform,
    role: user.role,
    enabled: true,
    updatedAt: new Date().toISOString(),
  });

  saveCachedToken({
    docId,
    userId: user.id,
    token: cleanToken,
    syncedAt: now,
  });
  return true;
}

export async function syncUserFcmToken(user: UserAccount | null): Promise<string | null> {
  if (!user || typeof window === 'undefined') return null;

  // 1. Optional Native Android WebView bridge FCM token if provided by APK wrapper
  try {
    const w = window as unknown as Record<string, any>;
    const nativeToken =
      typeof w.DafaiBazaarPush?.getFcmToken === 'function'
        ? String(w.DafaiBazaarPush.getFcmToken() || '').trim()
        : '';
    if (nativeToken.length >= 20) {
      await persistFcmTokenToFirestore(user, nativeToken);
      return nativeToken;
    }
  } catch {
    // continue to Web Push / PWA FCM
  }

  // 2. Web / Android Chrome PWA / TWA FCM via Firebase Messaging
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return null;
  }

  const vapidKey = getVapIdKey();
  if (!vapidKey) {
    return null;
  }

  try {
    const supported = await isSupported();
    if (!supported) return null;

    const swReg = await resolveServiceWorkerRegistration();
    const messaging = getMessaging(firebaseApp);
    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: swReg,
    });
    if (!token) return null;

    await persistFcmTokenToFirestore(user, token);
    return token;
  } catch {
    return null;
  }
}

export async function requestPushPermissionAndSync(
  user: UserAccount | null,
  options?: { onlyOncePrompt?: boolean }
): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined') return 'unsupported';

  // Trigger native Android 13+ POST_NOTIFICATIONS runtime request if inside WebView wrapper
  try {
    const w = window as unknown as Record<string, any>;
    if (typeof w.DafaiBazaarPush?.requestNotificationPermission === 'function') {
      w.DafaiBazaarPush.requestNotificationPermission();
    }
  } catch {
    // ignore
  }

  if (typeof Notification === 'undefined') {
    if (user) {
      await syncUserFcmToken(user).catch(() => undefined);
    }
    return 'unsupported';
  }

  if (Notification.permission === 'granted') {
    if (user) {
      await syncUserFcmToken(user).catch(() => undefined);
    }
    return 'granted';
  }

  if (Notification.permission === 'denied') {
    return 'denied';
  }

  if (options?.onlyOncePrompt) {
    try {
      if (window.localStorage.getItem(PERM_PROMPTED_KEY) === '1') {
        return Notification.permission;
      }
      window.localStorage.setItem(PERM_PROMPTED_KEY, '1');
    } catch {
      // ignore
    }
  }

  try {
    const result = await Notification.requestPermission();
    if (result === 'granted' && user) {
      await syncUserFcmToken(user).catch(() => undefined);
    }
    return result;
  } catch {
    return Notification.permission;
  }
}

export async function unregisterCurrentDeviceFcmToken(): Promise<void> {
  const cached = loadCachedToken();
  clearCachedToken();
  if (!cached?.docId) return;
  try {
    await deleteDoc(doc(db, FIRESTORE_COLLECTIONS.fcmTokens, cached.docId));
  } catch {
    // ignore
  }
}

export function subscribeToForegroundFcmMessages(
  onReceive: (event: ForegroundPushEvent) => void
): () => void {
  if (typeof window === 'undefined') return () => undefined;

  let active = true;
  let unsubMessaging: (() => void) | null = null;

  void (async () => {
    try {
      const supported = await isSupported();
      if (!supported || !active) return;
      const messaging = getMessaging(firebaseApp);
      unsubMessaging = onMessage(messaging, (payload: MessagePayload) => {
        if (!active) return;
        const data = payload.data || {};
        const notif = payload.notification || {};
        onReceive({
          title: notif.title || data.title || 'दफ़ाई बाज़ार · नया अपडेट',
          body: notif.body || data.body || 'आपके ऑर्डर या बुकिंग का अपडेट आया है।',
          url: data.url || '/',
          eventType: data.eventType || '',
          orderId: data.orderId || '',
          bookingId: data.bookingId || '',
          receiptNo: data.receiptNo || '',
        });
      });
    } catch {
      // ignore on browsers without PushManager/Messaging support
    }
  })();

  return () => {
    active = false;
    if (unsubMessaging) {
      unsubMessaging();
      unsubMessaging = null;
    }
  };
}

export function installAndroidNativeTokenListener(getCurrentUser: () => UserAccount | null): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const w = window as unknown as Record<string, any>;
  const prevHandler = w.__onDafaiBazaarFcmToken;
  w.__onDafaiBazaarFcmToken = (token: string) => {
    const user = getCurrentUser();
    if (user && typeof token === 'string' && token.trim().length >= 20) {
      void persistFcmTokenToFirestore(user, token).catch(() => undefined);
    }
  };
  return () => {
    w.__onDafaiBazaarFcmToken = prevHandler;
  };
}

export async function triggerServerPushNotification(params: {
  event: PushEventType;
  orderId?: string;
  bookingId?: string;
  actorId?: string;
}): Promise<void> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  try {
    await fetch('/api/push/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify(params),
    });
  } catch {
    // Non-blocking: never break order or booking flows on offline/network glitch
  }
}

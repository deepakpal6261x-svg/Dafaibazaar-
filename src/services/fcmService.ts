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

export interface PushEnableResult {
  permission: NotificationPermission | 'unsupported';
  tokenSaved: boolean;
  token: string | null;
  reason?:
    | 'missing_vapid_key'
    | 'not_supported'
    | 'permission_denied'
    | 'permission_dismissed'
    | 'sw_unavailable'
    | 'token_empty'
    | 'firestore_write_failed'
    | 'no_user'
    | 'error';
  errorHi?: string;
  errorEn?: string;
}

async function waitForServiceWorkerReady(timeoutMs = 5000): Promise<ServiceWorkerRegistration | undefined> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return undefined;
  }
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(undefined);
      }
    }, timeoutMs);
    navigator.serviceWorker.ready
      .then((reg) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(reg);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(undefined);
        }
      });
  });
}

async function resolveServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return undefined;
  }
  try {
    let reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) {
      reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    }
    if (reg.active) {
      return reg;
    }
    const readyReg = await waitForServiceWorkerReady(5000);
    return readyReg || reg;
  } catch {
    return undefined;
  }
}

async function persistFcmTokenToFirestore(
  user: UserAccount,
  token: string,
  options?: { forceSync?: boolean }
): Promise<boolean> {
  const cleanToken = token.trim();
  if (!user?.id || cleanToken.length < 20) return false;

  const docId = `tok_${sanitizeDocIdPart(user.id)}_${hashTokenShort(cleanToken)}`;
  const cached = loadCachedToken();
  const now = Date.now();
  if (
    !options?.forceSync &&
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

export async function syncUserFcmTokenWithStatus(
  user: UserAccount | null,
  options?: { forceSync?: boolean }
): Promise<PushEnableResult> {
  if (!user || typeof window === 'undefined') {
    return {
      permission: typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
      tokenSaved: false,
      token: null,
      reason: 'no_user',
      errorHi: 'पहले अपने खाते में लॉगिन करें।',
      errorEn: 'Please log in to your account first.',
    };
  }

  // 1. Optional Native Android WebView bridge FCM token if provided by APK wrapper
  try {
    const w = window as unknown as Record<string, any>;
    const nativeToken =
      typeof w.DafaiBazaarPush?.getFcmToken === 'function'
        ? String(w.DafaiBazaarPush.getFcmToken() || '').trim()
        : '';
    if (nativeToken.length >= 20) {
      await persistFcmTokenToFirestore(user, nativeToken, options);
      return {
        permission: typeof Notification === 'undefined' ? 'granted' : Notification.permission,
        tokenSaved: true,
        token: nativeToken,
      };
    }
  } catch {
    // continue to Web Push / PWA FCM
  }

  // 2. Web / Android Chrome PWA / TWA FCM via Firebase Messaging
  if (typeof Notification === 'undefined') {
    return {
      permission: 'unsupported',
      tokenSaved: false,
      token: null,
      reason: 'not_supported',
      errorHi: 'यह ब्राउज़र Push Notification सपोर्ट नहीं करता।',
      errorEn: 'This browser does not support push notifications.',
    };
  }

  if (Notification.permission === 'denied') {
    return {
      permission: 'denied',
      tokenSaved: false,
      token: null,
      reason: 'permission_denied',
      errorHi: 'ब्राउज़र में नोटिफ़िकेशन ब्लॉक हैं — साइट सेटिंग्स में Allow करें।',
      errorEn: 'Notifications are blocked — allow them in browser site settings.',
    };
  }

  if (Notification.permission !== 'granted') {
    return {
      permission: Notification.permission,
      tokenSaved: false,
      token: null,
      reason: 'permission_dismissed',
      errorHi: 'नोटिफ़िकेशन की अनुमति नहीं मिली।',
      errorEn: 'Notification permission was not granted.',
    };
  }

  const vapidKey = getVapIdKey();
  if (!vapidKey) {
    return {
      permission: 'granted',
      tokenSaved: false,
      token: null,
      reason: 'missing_vapid_key',
      errorHi: 'FCM VAPID Key उपलब्ध नहीं है — कृपया Vercel सेटिंग्स जांचें।',
      errorEn: 'FCM VAPID key is missing — please verify Vercel configuration.',
    };
  }

  let supported = false;
  try {
    supported = await isSupported();
  } catch {
    supported = false;
  }
  if (!supported) {
    return {
      permission: 'granted',
      tokenSaved: false,
      token: null,
      reason: 'not_supported',
      errorHi: 'यह ब्राउज़र या डिवाइस FCM Web Push सपोर्ट नहीं करता।',
      errorEn: 'This browser or device does not support FCM web push.',
    };
  }

  const swReg = await resolveServiceWorkerRegistration();
  if (!swReg) {
    return {
      permission: 'granted',
      tokenSaved: false,
      token: null,
      reason: 'sw_unavailable',
      errorHi: 'Service Worker तैयार नहीं हो सका — पेज रीलोड करके दोबारा प्रयास करें।',
      errorEn: 'Service worker is not ready — reload the page and try again.',
    };
  }

  let token = '';
  try {
    const messaging = getMessaging(firebaseApp);
    token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: swReg,
    });
  } catch {
    return {
      permission: 'granted',
      tokenSaved: false,
      token: null,
      reason: 'error',
      errorHi: 'FCM टोकन प्राप्त नहीं हो सका — इंटरनेट/ब्राउज़र सेटिंग्स जांचें।',
      errorEn: 'Could not retrieve FCM token — check connection and browser settings.',
    };
  }

  if (!token) {
    return {
      permission: 'granted',
      tokenSaved: false,
      token: null,
      reason: 'token_empty',
      errorHi: 'FCM टोकन खाली मिला — दोबारा प्रयास करें।',
      errorEn: 'Received an empty FCM token — please retry.',
    };
  }

  try {
    const saved = await persistFcmTokenToFirestore(user, token, options);
    return {
      permission: 'granted',
      tokenSaved: saved,
      token,
      ...(saved
        ? {}
        : {
            reason: 'firestore_write_failed' as const,
            errorHi: 'टोकन Firestore में सेव नहीं हो सका।',
            errorEn: 'Could not save token to Firestore.',
          }),
    };
  } catch {
    return {
      permission: 'granted',
      tokenSaved: false,
      token,
      reason: 'firestore_write_failed',
      errorHi: 'FCM टोकन मिला लेकिन Firestore में सेव नहीं हुआ — दोबारा सिंक करें।',
      errorEn: 'FCM token received, but saving to Firestore failed — retry sync.',
    };
  }
}

export async function syncUserFcmToken(user: UserAccount | null): Promise<string | null> {
  const res = await syncUserFcmTokenWithStatus(user);
  return res.tokenSaved ? res.token : null;
}

export async function enablePushNotificationsWithStatus(
  user: UserAccount | null,
  options?: { onlyOncePrompt?: boolean }
): Promise<PushEnableResult> {
  if (typeof window === 'undefined') {
    return {
      permission: 'unsupported',
      tokenSaved: false,
      token: null,
      reason: 'not_supported',
      errorHi: 'यह डिवाइस Push Notification सपोर्ट नहीं करता।',
      errorEn: 'This device does not support push notifications.',
    };
  }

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
      return syncUserFcmTokenWithStatus(user, { forceSync: true });
    }
    return {
      permission: 'unsupported',
      tokenSaved: false,
      token: null,
      reason: 'not_supported',
      errorHi: 'यह ब्राउज़र Push Notification सपोर्ट नहीं करता।',
      errorEn: 'This browser does not support push notifications.',
    };
  }

  if (Notification.permission === 'granted') {
    return syncUserFcmTokenWithStatus(user, { forceSync: true });
  }

  if (Notification.permission === 'denied') {
    return {
      permission: 'denied',
      tokenSaved: false,
      token: null,
      reason: 'permission_denied',
      errorHi: 'ब्राउज़र में नोटिफ़िकेशन ब्लॉक हैं — साइट सेटिंग्स में Allow करें।',
      errorEn: 'Notifications are blocked — allow them in browser site settings.',
    };
  }

  if (options?.onlyOncePrompt) {
    try {
      if (window.localStorage.getItem(PERM_PROMPTED_KEY) === '1') {
        return {
          permission: Notification.permission,
          tokenSaved: false,
          token: null,
          reason: 'permission_dismissed',
        };
      }
      window.localStorage.setItem(PERM_PROMPTED_KEY, '1');
    } catch {
      // ignore
    }
  }

  // Call Notification.requestPermission() directly inside user gesture with NO prior await
  let permResult: NotificationPermission;
  try {
    permResult = await Notification.requestPermission();
  } catch {
    permResult = Notification.permission;
  }

  if (permResult === 'granted') {
    return syncUserFcmTokenWithStatus(user, { forceSync: true });
  }

  if (permResult === 'denied') {
    return {
      permission: 'denied',
      tokenSaved: false,
      token: null,
      reason: 'permission_denied',
      errorHi: 'आपने नोटिफ़िकेशन ब्लॉक कर दिया है — ब्राउज़र सेटिंग्स से Allow करें।',
      errorEn: 'Notification permission was blocked — allow it in browser settings.',
    };
  }

  return {
    permission: permResult,
    tokenSaved: false,
    token: null,
    reason: 'permission_dismissed',
    errorHi: 'नोटिफ़िकेशन अनुमति नहीं चुनी गई — दोबारा क्लिक करें।',
    errorEn: 'Notification permission was dismissed — click again to enable.',
  };
}

export async function requestPushPermissionAndSync(
  user: UserAccount | null,
  options?: { onlyOncePrompt?: boolean }
): Promise<NotificationPermission | 'unsupported'> {
  const res = await enablePushNotificationsWithStatus(user, options);
  return res.permission;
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

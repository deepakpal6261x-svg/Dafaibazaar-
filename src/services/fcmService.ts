import { deleteDoc, doc, setDoc } from 'firebase/firestore';
import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';
import {
  classifyFirestoreError,
  db,
  firebaseApp,
  getOptionalFirebaseAuthUid,
} from '../firebase';
import type { UserAccount } from '../types';
import { isNativeOrStandaloneApp } from '../utils/platform';
import { FIRESTORE_COLLECTIONS } from './firestoreService';

export type FcmPlatform = 'web' | 'android' | 'pwa';
export type PushEventType = 'new_order' | 'order_completed' | 'new_booking' | 'booking_completed';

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

export function detectDisplayMode():
  | 'standalone'
  | 'fullscreen'
  | 'minimal-ui'
  | 'window-controls-overlay'
  | 'browser' {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'browser';
  }
  if (window.matchMedia('(display-mode: standalone)').matches) return 'standalone';
  if (window.matchMedia('(display-mode: fullscreen)').matches) return 'fullscreen';
  if (window.matchMedia('(display-mode: minimal-ui)').matches) return 'minimal-ui';
  if (window.matchMedia('(display-mode: window-controls-overlay)').matches) {
    return 'window-controls-overlay';
  }
  return 'browser';
}

export function isStandaloneLaunch(): boolean {
  if (typeof window === 'undefined') return false;
  const dm = detectDisplayMode();
  return (
    dm !== 'browser' ||
    Boolean((navigator as unknown as { standalone?: boolean }).standalone) ||
    (typeof document !== 'undefined' && document.referrer.startsWith('android-app://')) ||
    isNativeOrStandaloneApp()
  );
}

export function getOpenInChromeUrl(): string {
  if (typeof window === 'undefined') return 'https://dafaibazaarhai.vercel.app/';
  const targetUrl =
    window.location.origin && /^https?:\/\//i.test(window.location.origin)
      ? window.location.href
      : 'https://dafaibazaarhai.vercel.app/';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isAndroid = /\bAndroid\b/i.test(ua);
  if (isAndroid && /^https:\/\//i.test(targetUrl)) {
    const stripped = targetUrl.replace(/^https:\/\//i, '');
    return `intent://${stripped}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(targetUrl)};end`;
  }
  return targetUrl;
}

function detectPushPlatform(): FcmPlatform {
  if (typeof window === 'undefined') return 'web';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const w = window as unknown as Record<string, any>;
  if (/DafaiBazaarApp\//i.test(ua) || w.DafaiBazaarPush?.isNativeWebView === true) {
    return 'android';
  }
  return isStandaloneLaunch() ? 'pwa' : 'web';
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
  firestorePath?: string;
  errorCode?: string;
  errorMessage?: string;
  authUid?: string | null;
  userId?: string;
  diagnostics?: PushEnvironmentDiagnostics;
}

export interface PushEnvironmentDiagnostics {
  isStandalone: boolean;
  displayMode: 'standalone' | 'fullscreen' | 'minimal-ui' | 'window-controls-overlay' | 'browser';
  hasNotificationApi: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNativeBridge: boolean;
  swReady: boolean;
  swScriptUrl: string | null;
  swScope: string | null;
  permission: NotificationPermission | 'unsupported';
  fcmSupported: boolean | null;
}

class FcmFirestoreSaveError extends Error {
  code: string;
  docPath: string;
  rawMessage: string;
  authUid: string | null;
  userId: string;

  constructor(params: {
    code: string;
    docPath: string;
    rawMessage: string;
    authUid: string | null;
    userId: string;
  }) {
    super(params.rawMessage);
    this.name = 'FcmFirestoreSaveError';
    this.code = params.code;
    this.docPath = params.docPath;
    this.rawMessage = params.rawMessage;
    this.authUid = params.authUid;
    this.userId = params.userId;
  }
}

function buildSanitizedFcmPayload(params: {
  docId: string;
  userId: string;
  token: string;
  platform: FcmPlatform;
  role?: string;
  includeRole?: boolean;
}): Record<string, string | boolean> {
  const rawPayload: Record<string, string | boolean | undefined> = {
    id: params.docId,
    userId: params.userId,
    token: params.token,
    platform: params.platform,
    enabled: true,
    updatedAt: new Date().toISOString(),
  };
  if (params.includeRole !== false && params.role) {
    rawPayload.role = params.role;
  }
  return Object.fromEntries(
    Object.entries(rawPayload).filter(([, value]) => value !== undefined && value !== '')
  ) as Record<string, string | boolean>;
}

async function waitForRegistrationActive(
  reg: ServiceWorkerRegistration,
  timeoutMs = 6000
): Promise<ServiceWorkerRegistration> {
  if (reg.active && reg.active.state === 'activated') {
    return reg;
  }
  const candidate = reg.installing || reg.waiting || reg.active;
  if (!candidate) {
    return reg;
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        candidate.removeEventListener('statechange', onStateChange);
        resolve(reg);
      }
    };
    const onStateChange = () => {
      if (candidate.state === 'activated' || candidate.state === 'redundant') {
        finish();
      }
    };
    const timer = window.setTimeout(finish, timeoutMs);
    candidate.addEventListener('statechange', onStateChange);
  });
}

async function resolveServiceWorkerRegistration(options?: {
  preferFirebaseSw?: boolean;
}): Promise<ServiceWorkerRegistration | undefined> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return undefined;
  }
  const standalone = options?.preferFirebaseSw ?? isStandaloneLaunch();
  try {
    // 1. Inspect already-registered workers first so we reuse an active one immediately
    const allRegs =
      typeof navigator.serviceWorker.getRegistrations === 'function'
        ? await navigator.serviceWorker.getRegistrations()
        : [];
    const activeFcmReg = allRegs.find(
      (r) =>
        Boolean(r.active) &&
        (r.active?.scriptURL || r.waiting?.scriptURL || r.installing?.scriptURL || '').includes(
          'firebase-messaging-sw.js'
        )
    );
    const activeRootReg =
      allRegs.find(
        (r) =>
          Boolean(r.active) &&
          (r.active?.scriptURL || r.waiting?.scriptURL || r.installing?.scriptURL || '').includes(
            '/sw.js'
          )
      ) || (await navigator.serviceWorker.getRegistration('/'));

    // In Standalone PWA mode, explicitly ensure firebase-messaging-sw.js is registered & active
    // under Firebase's dedicated push scope so it never conflicts with /sw.js at root '/'.
    if (standalone) {
      if (activeFcmReg) {
        return await waitForRegistrationActive(activeFcmReg, 6000);
      }
      try {
        const fcmReg = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
          scope: '/firebase-cloud-messaging-push-scope',
        });
        const readyFcmReg = await waitForRegistrationActive(fcmReg, 6000);
        if (readyFcmReg.active) {
          return readyFcmReg;
        }
      } catch (err) {
        console.warn(
          '[DafaiBazaar FCM] Standalone firebase-messaging-sw.js register failed, falling back to /sw.js:',
          err
        );
      }
      if (activeRootReg) {
        return await waitForRegistrationActive(activeRootReg, 6000);
      }
      const rootReg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      return await waitForRegistrationActive(rootReg, 6000);
    }

    // Non-standalone regular browser mode: keep existing /sw.js behavior untouched
    let reg = activeRootReg;
    if (!reg) {
      reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    }
    return await waitForRegistrationActive(reg, 5000);
  } catch (err) {
    console.error('[DafaiBazaar FCM] Service worker resolution failed:', err);
    return undefined;
  }
}

async function resolvePushPermissionState(
  swReg?: ServiceWorkerRegistration
): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined') return 'unsupported';
  if (typeof Notification !== 'undefined' && typeof Notification.permission === 'string') {
    return Notification.permission;
  }
  // Fallback check for standalone PWAs / installed contexts exposing PushManager without window.Notification
  if (swReg?.pushManager && typeof swReg.pushManager.permissionState === 'function') {
    try {
      const state = await swReg.pushManager.permissionState({ userVisibleOnly: true });
      if (state === 'granted' || state === 'denied') return state;
      if (state === 'prompt') return 'default';
    } catch {
      // ignore
    }
  }
  return 'unsupported';
}

export async function inspectPushDiagnostics(options?: {
  registerIfStandalone?: boolean;
}): Promise<PushEnvironmentDiagnostics> {
  if (typeof window === 'undefined') {
    return {
      isStandalone: false,
      displayMode: 'browser',
      hasNotificationApi: false,
      hasServiceWorker: false,
      hasPushManager: false,
      hasNativeBridge: false,
      swReady: false,
      swScriptUrl: null,
      swScope: null,
      permission: 'unsupported',
      fcmSupported: false,
    };
  }

  const standalone = isStandaloneLaunch();
  const displayMode = detectDisplayMode();
  const hasNotificationApi = typeof Notification !== 'undefined';
  const hasServiceWorker = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const hasPushManager = 'PushManager' in window;
  const w = window as unknown as Record<string, any>;
  const hasNativeBridge = Boolean(
    typeof w.DafaiBazaarPush?.getFcmToken === 'function' ||
      typeof w.DafaiBazaarPush?.requestNotificationPermission === 'function' ||
      w.DafaiBazaarPush?.isNativeWebView === true
  );

  let swReg: ServiceWorkerRegistration | undefined;
  if (hasServiceWorker) {
    if (standalone && options?.registerIfStandalone !== false) {
      swReg = await resolveServiceWorkerRegistration({ preferFirebaseSw: true });
    } else {
      try {
        const allRegs =
          typeof navigator.serviceWorker.getRegistrations === 'function'
            ? await navigator.serviceWorker.getRegistrations()
            : [];
        swReg =
          allRegs.find((r) =>
            (r.active?.scriptURL || r.waiting?.scriptURL || r.installing?.scriptURL || '').includes(
              'firebase-messaging-sw.js'
            )
          ) ||
          (await navigator.serviceWorker.getRegistration('/')) ||
          allRegs[0];
      } catch {
        swReg = undefined;
      }
    }
  }

  const swWorker = swReg?.active || swReg?.waiting || swReg?.installing || null;
  const swReady = Boolean(swReg?.active);
  const permission = await resolvePushPermissionState(swReg);
  let fcmSupported: boolean | null = null;
  try {
    fcmSupported = await isSupported();
  } catch {
    fcmSupported = false;
  }

  return {
    isStandalone: standalone,
    displayMode,
    hasNotificationApi,
    hasServiceWorker,
    hasPushManager,
    hasNativeBridge,
    swReady,
    swScriptUrl: swWorker?.scriptURL || null,
    swScope: swReg?.scope || null,
    permission,
    fcmSupported,
  };
}

async function persistFcmTokenToFirestore(
  user: UserAccount,
  token: string,
  options?: { forceSync?: boolean }
): Promise<{ saved: boolean; docPath: string; authUid: string | null; userId: string }> {
  const cleanToken = typeof token === 'string' ? token.trim() : '';
  const authUid = getOptionalFirebaseAuthUid();
  const effectiveUserId = String(user?.id || authUid || '').trim();
  const collectionName = FIRESTORE_COLLECTIONS.fcmTokens;

  if (!effectiveUserId) {
    const docPath = `${collectionName}/missing_user_id`;
    throw new FcmFirestoreSaveError({
      code: 'unauthenticated',
      docPath,
      rawMessage: 'User ID is missing (both app session user.id and auth.currentUser?.uid are empty).',
      authUid,
      userId: '',
    });
  }

  if (effectiveUserId.length > 120) {
    const docPath = `${collectionName}/invalid_user_id`;
    throw new FcmFirestoreSaveError({
      code: 'invalid-argument',
      docPath,
      rawMessage: `userId exceeds Firestore rules max length (${effectiveUserId.length} > 120).`,
      authUid,
      userId: effectiveUserId,
    });
  }

  if (cleanToken.length < 20) {
    const docPath = `${collectionName}/invalid_token`;
    throw new FcmFirestoreSaveError({
      code: 'invalid-argument',
      docPath,
      rawMessage: `FCM token is too short (${cleanToken.length} chars).`,
      authUid,
      userId: effectiveUserId,
    });
  }

  if (cleanToken.length > 512) {
    const docPath = `${collectionName}/invalid_token_length`;
    throw new FcmFirestoreSaveError({
      code: 'invalid-argument',
      docPath,
      rawMessage: `FCM token exceeds Firestore rules max length (${cleanToken.length} > 512).`,
      authUid,
      userId: effectiveUserId,
    });
  }

  const docId = `tok_${sanitizeDocIdPart(effectiveUserId)}_${hashTokenShort(cleanToken)}`;
  const docPath = `${collectionName}/${docId}`;
  const docRef = doc(db, collectionName, docId);
  const cached = loadCachedToken();
  const now = Date.now();

  if (
    !options?.forceSync &&
    cached &&
    cached.docId === docId &&
    cached.userId === effectiveUserId &&
    cached.token === cleanToken &&
    now - cached.syncedAt < TOKEN_REFRESH_INTERVAL_MS
  ) {
    return { saved: true, docPath, authUid, userId: effectiveUserId };
  }

  // If the user switched accounts or rotated token on this device, remove old binding first (best-effort)
  if (cached && cached.docId !== docId) {
    await deleteDoc(doc(db, collectionName, cached.docId)).catch(() => undefined);
  }

  const platform = detectPushPlatform();
  const cleanRole =
    typeof user?.role === 'string' && user.role.trim().length > 0
      ? user.role.trim().slice(0, 40)
      : undefined;

  const fullPayload = buildSanitizedFcmPayload({
    docId,
    userId: effectiveUserId,
    token: cleanToken,
    platform,
    role: cleanRole,
    includeRole: true,
  });

  // Safe write strategy:
  // 1) Primary: setDoc with { merge: true } (handles both create and update cleanly)
  // 2) Fallback 1: plain setDoc without merge option (in case of merge/precondition edge case)
  // 3) Fallback 2: minimal rules-compatible payload omitting optional role (on forceSync or role validation error)
  let lastError: unknown = null;
  const attempts: Array<{ label: string; run: () => Promise<void> }> = [
    {
      label: 'setDoc(merge:true)',
      run: () => setDoc(docRef, fullPayload, { merge: true }),
    },
    {
      label: 'setDoc(overwrite)',
      run: () => setDoc(docRef, fullPayload),
    },
  ];
  if (cleanRole) {
    const minimalPayload = buildSanitizedFcmPayload({
      docId,
      userId: effectiveUserId,
      token: cleanToken,
      platform,
      includeRole: false,
    });
    attempts.push({
      label: 'setDoc(minimal)',
      run: () => setDoc(docRef, minimalPayload),
    });
  }

  for (const attempt of attempts) {
    try {
      await attempt.run();
      saveCachedToken({
        docId,
        userId: effectiveUserId,
        token: cleanToken,
        syncedAt: now,
      });
      return { saved: true, docPath, authUid, userId: effectiveUserId };
    } catch (err) {
      lastError = err;
      const details = classifyFirestoreError(err, {
        operation: attempt.label,
        collectionName,
        docPath,
      });
      console.error('[DafaiBazaar FCM Save Attempt Failed]', {
        attempt: attempt.label,
        code: details.code,
        path: docPath,
        message: details.rawMessage,
        authUid,
        userId: effectiveUserId,
        role: cleanRole ?? null,
        platform,
        tokenLength: cleanToken.length,
        error: err,
      });
      // Only skip fallback attempts when network is completely offline/quota exhausted
      if (details.isOfflineOrUnavailable || details.code === 'resource-exhausted') {
        break;
      }
    }
  }

  const finalDetails = classifyFirestoreError(lastError, {
    operation: 'setDoc',
    collectionName,
    docPath,
  });
  console.error('[DafaiBazaar FCM Save Error]', {
    code: finalDetails.code,
    path: docPath,
    message: finalDetails.rawMessage,
    authUid,
    userId: effectiveUserId,
    role: cleanRole ?? null,
    platform,
    tokenLength: cleanToken.length,
    error: lastError,
  });
  throw new FcmFirestoreSaveError({
    code: finalDetails.code,
    docPath,
    rawMessage: finalDetails.rawMessage,
    authUid,
    userId: effectiveUserId,
  });
}

export async function syncUserFcmTokenWithStatus(
  user: UserAccount | null,
  options?: { forceSync?: boolean; providedToken?: string }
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
      const savedNative = await persistFcmTokenToFirestore(user, nativeToken, options);
      return {
        permission: typeof Notification === 'undefined' ? 'granted' : Notification.permission,
        tokenSaved: savedNative.saved,
        token: nativeToken,
        firestorePath: savedNative.docPath,
        authUid: savedNative.authUid,
        userId: savedNative.userId,
      };
    }
  } catch (err) {
    console.error('[DafaiBazaar FCM] Native token sync failed, continuing to Web Push:', err);
    // continue to Web Push / PWA FCM
  }

  // 2. Web / Android Chrome PWA / Standalone FCM via Firebase Messaging
  const standalone = isStandaloneLaunch();
  const swReg = await resolveServiceWorkerRegistration({ preferFirebaseSw: standalone });
  const resolvedPermission = await resolvePushPermissionState(swReg);
  let fcmSupported = false;
  try {
    fcmSupported = await isSupported();
  } catch {
    fcmSupported = false;
  }

  const baseDiagnostics: PushEnvironmentDiagnostics = {
    isStandalone: standalone,
    displayMode: detectDisplayMode(),
    hasNotificationApi: typeof Notification !== 'undefined',
    hasServiceWorker: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
    hasPushManager: typeof window !== 'undefined' && 'PushManager' in window,
    hasNativeBridge: Boolean(
      typeof (window as unknown as Record<string, any>).DafaiBazaarPush?.getFcmToken === 'function' ||
        typeof (window as unknown as Record<string, any>).DafaiBazaarPush?.requestNotificationPermission ===
          'function' ||
        (window as unknown as Record<string, any>).DafaiBazaarPush?.isNativeWebView === true
    ),
    swReady: Boolean(swReg?.active),
    swScriptUrl: swReg?.active?.scriptURL || swReg?.waiting?.scriptURL || swReg?.installing?.scriptURL || null,
    swScope: swReg?.scope || null,
    permission: resolvedPermission,
    fcmSupported,
  };

  if (resolvedPermission === 'unsupported') {
    console.error('[DafaiBazaar FCM Unsupported Environment]', baseDiagnostics);
    return {
      permission: 'unsupported',
      tokenSaved: false,
      token: null,
      reason: 'not_supported',
      diagnostics: baseDiagnostics,
      errorHi: standalone
        ? 'Standalone ऐप में Push API उपलब्ध नहीं है — कृपया दोबारा जांचें या Chrome में खोलकर Notification चालू करें।'
        : 'यह ब्राउज़र Push Notification सपोर्ट नहीं करता।',
      errorEn: standalone
        ? 'Push API is unavailable in this standalone app window — retry or open in Chrome to enable notifications.'
        : 'This browser does not support push notifications.',
    };
  }

  if (resolvedPermission === 'denied') {
    return {
      permission: 'denied',
      tokenSaved: false,
      token: null,
      reason: 'permission_denied',
      diagnostics: baseDiagnostics,
      errorHi: standalone
        ? 'Standalone ऐप में नोटिफ़िकेशन ब्लॉक हैं — ऐप/साइट सेटिंग्स में Allow करें या Chrome में खोलें।'
        : 'ब्राउज़र में नोटिफ़िकेशन ब्लॉक हैं — साइट सेटिंग्स में Allow करें।',
      errorEn: standalone
        ? 'Notifications are blocked in standalone mode — allow in app/site settings or open in Chrome.'
        : 'Notifications are blocked — allow them in browser site settings.',
    };
  }

  if (resolvedPermission !== 'granted') {
    return {
      permission: resolvedPermission,
      tokenSaved: false,
      token: null,
      reason: 'permission_dismissed',
      diagnostics: baseDiagnostics,
      errorHi: 'नोटिफ़िकेशन की अनुमति नहीं मिली।',
      errorEn: 'Notification permission was not granted.',
    };
  }

  let token = typeof options?.providedToken === 'string' ? options.providedToken.trim() : '';

  if (!token) {
    const vapidKey = getVapIdKey();
    if (!vapidKey) {
      return {
        permission: 'granted',
        tokenSaved: false,
        token: null,
        reason: 'missing_vapid_key',
        diagnostics: baseDiagnostics,
        errorHi: 'FCM VAPID Key उपलब्ध नहीं है — कृपया Vercel सेटिंग्स जांचें।',
        errorEn: 'FCM VAPID key is missing — please verify Vercel configuration.',
      };
    }

    if (!fcmSupported) {
      console.error('[DafaiBazaar FCM isSupported=false]', baseDiagnostics);
      return {
        permission: 'granted',
        tokenSaved: false,
        token: null,
        reason: 'not_supported',
        diagnostics: baseDiagnostics,
        errorHi: standalone
          ? 'Standalone मोड में FCM Web Push सपोर्ट नहीं मिला — Chrome में खोलकर चालू करें।'
          : 'यह ब्राउज़र या डिवाइस FCM Web Push सपोर्ट नहीं करता।',
        errorEn: standalone
          ? 'FCM web push is not supported in this standalone container — open in Chrome to enable.'
          : 'This browser or device does not support FCM web push.',
      };
    }

    if (!swReg) {
      return {
        permission: 'granted',
        tokenSaved: false,
        token: null,
        reason: 'sw_unavailable',
        diagnostics: baseDiagnostics,
        errorHi: standalone
          ? 'Standalone ऐप में firebase-messaging-sw.js तैयार नहीं हो सका — दोबारा जांचें या Chrome में खोलें।'
          : 'Service Worker तैयार नहीं हो सका — पेज रीलोड करके दोबारा प्रयास करें।',
        errorEn: standalone
          ? 'firebase-messaging-sw.js is not ready in standalone mode — retry or open in Chrome.'
          : 'Service worker is not ready — reload the page and try again.',
      };
    }

    try {
      const messaging = getMessaging(firebaseApp);
      token = await getToken(messaging, {
        vapidKey,
        serviceWorkerRegistration: swReg,
      });
    } catch (err) {
      const errObj = err as { code?: unknown; message?: unknown } | null | undefined;
      const errCode = typeof errObj?.code === 'string' ? errObj.code : 'unknown';
      const errMsg = err instanceof Error ? err.message : String(err || 'getToken failed');
      console.error('[DafaiBazaar FCM Token Error]', {
        code: errCode,
        message: errMsg,
        diagnostics: baseDiagnostics,
        error: err,
      });
      return {
        permission: 'granted',
        tokenSaved: false,
        token: null,
        reason: 'error',
        errorCode: errCode,
        errorMessage: errMsg,
        diagnostics: baseDiagnostics,
        errorHi: `FCM टोकन प्राप्त नहीं हो सका [${errCode}]: ${errMsg}`,
        errorEn: `Could not retrieve FCM token [${errCode}]: ${errMsg}`,
      };
    }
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
      tokenSaved: saved.saved,
      token,
      firestorePath: saved.docPath,
      authUid: saved.authUid,
      userId: saved.userId,
    };
  } catch (err) {
    if (err instanceof FcmFirestoreSaveError) {
      return {
        permission: 'granted',
        tokenSaved: false,
        token,
        reason: 'firestore_write_failed',
        firestorePath: err.docPath,
        errorCode: err.code,
        errorMessage: err.rawMessage,
        authUid: err.authUid,
        userId: err.userId,
        errorHi: `FCM टोकन मिला लेकिन Firestore में सेव नहीं हुआ [${err.code}] (${err.docPath}): ${err.rawMessage}`,
        errorEn: `FCM token received, but saving to Firestore failed [${err.code}] (${err.docPath}): ${err.rawMessage}`,
      };
    }
    const details = classifyFirestoreError(err, {
      operation: 'setDoc',
      collectionName: FIRESTORE_COLLECTIONS.fcmTokens,
    });
    const authUid = getOptionalFirebaseAuthUid();
    console.error('[DafaiBazaar FCM Save Unexpected Error]', {
      code: details.code,
      path: FIRESTORE_COLLECTIONS.fcmTokens,
      message: details.rawMessage,
      authUid,
      userId: user.id,
      error: err,
    });
    return {
      permission: 'granted',
      tokenSaved: false,
      token,
      reason: 'firestore_write_failed',
      firestorePath: FIRESTORE_COLLECTIONS.fcmTokens,
      errorCode: details.code,
      errorMessage: details.rawMessage,
      authUid,
      userId: user.id,
      errorHi: `FCM टोकन मिला लेकिन Firestore में सेव नहीं हुआ [${details.code}] (${FIRESTORE_COLLECTIONS.fcmTokens}): ${details.rawMessage}`,
      errorEn: `FCM token received, but saving to Firestore failed [${details.code}] (${FIRESTORE_COLLECTIONS.fcmTokens}): ${details.rawMessage}`,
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
    const standalone = isStandaloneLaunch();
    if (user) {
      return syncUserFcmTokenWithStatus(user, { forceSync: true });
    }
    const diag = await inspectPushDiagnostics({ registerIfStandalone: standalone });
    return {
      permission: diag.permission,
      tokenSaved: false,
      token: null,
      reason: 'not_supported',
      diagnostics: diag,
      errorHi: standalone
        ? 'Standalone ऐप में Push API उपलब्ध नहीं है — कृपया दोबारा जांचें या Chrome में खोलकर Notification चालू करें।'
        : 'यह ब्राउज़र Push Notification सपोर्ट नहीं करता।',
      errorEn: standalone
        ? 'Push API is unavailable in this standalone app window — retry or open in Chrome to enable notifications.'
        : 'This browser does not support push notifications.',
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
    const res = await fetch('/api/push/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify(params),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn('[DafaiBazaar Push] /api/push/notify failed:', {
        status: res.status,
        statusText: res.statusText,
        body: errText.slice(0, 300),
        params,
      });
      return;
    }
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      configured?: boolean;
      reason?: string;
      message?: string;
    } | null;
    if (data && data.ok === false) {
      console.warn('[DafaiBazaar Push] /api/push/notify returned ok=false:', {
        configured: data.configured,
        reason: data.reason,
        message: data.message,
        params,
      });
    }
  } catch (err) {
    console.warn('[DafaiBazaar Push] /api/push/notify fetch error:', err, params);
  }
}

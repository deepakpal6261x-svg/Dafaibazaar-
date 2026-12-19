import { initializeApp, getApps, getApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { getMessaging, getToken, isSupported } from 'firebase/messaging';

// Firebase region configured for DafaiBazaar Firestore instance
export const FIRESTORE_REGION = 'asia-south1';

// Direct Firebase client configuration for DafaiBazaar (no manual env-var setup required)
const DEFAULT_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCVw6X4HGUwYRVa8alr5eqg_rmxNWVJFCQ',
  authDomain: 'dafaibazaar.firebaseapp.com',
  projectId: 'dafaibazaar',
  storageBucket: 'dafaibazaar.firebasestorage.app',
  messagingSenderId: '573007691833',
  appId: '1:573007691833:web:2f482cb19ef61dda1b0de8',
  measurementId: 'G-N7Q2EWHE8J',
} as const;

function getOptionalOverride(suffix: string, fallback: string): string {
  const envMap = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const key = ['VITE', 'FIREBASE', suffix].join('_');
  const candidate = envMap?.[key];
  return typeof candidate === 'string' && candidate.trim().length > 0 ? candidate.trim() : fallback;
}

export const firebaseConfig: FirebaseOptions = {
  apiKey: getOptionalOverride('API_KEY', DEFAULT_FIREBASE_CONFIG.apiKey),
  authDomain: getOptionalOverride('AUTH_DOMAIN', DEFAULT_FIREBASE_CONFIG.authDomain),
  projectId: getOptionalOverride('PROJECT_ID', DEFAULT_FIREBASE_CONFIG.projectId),
  storageBucket: getOptionalOverride('STORAGE_BUCKET', DEFAULT_FIREBASE_CONFIG.storageBucket),
  messagingSenderId: getOptionalOverride(
    'MESSAGING_SENDER_ID',
    DEFAULT_FIREBASE_CONFIG.messagingSenderId
  ),
  appId: getOptionalOverride('APP_ID', DEFAULT_FIREBASE_CONFIG.appId),
  measurementId: getOptionalOverride('MEASUREMENT_ID', DEFAULT_FIREBASE_CONFIG.measurementId),
};

// Singleton modular Firebase v9+ initialization (prevents duplicate-app errors across reloads)
export const firebaseApp: FirebaseApp =
  getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const db: Firestore = getFirestore(firebaseApp);

export interface FirestoreErrorDetails {
  code: string;
  isPermissionDenied: boolean;
  isOfflineOrUnavailable: boolean;
  messageHi: string;
  messageEn: string;
  operation?: string;
  collectionName?: string;
  rawMessage: string;
}

/**
 * Normalizes any FirebaseError thrown by Firestore into a clear, actionable
 * bilingual error descriptor — especially for production-mode security rules.
 */
export function classifyFirestoreError(
  error: unknown,
  context?: { operation?: string; collectionName?: string }
): FirestoreErrorDetails {
  const errObj = error as { code?: unknown; message?: unknown } | null | undefined;
  const code = typeof errObj?.code === 'string' ? errObj.code : 'unknown';
  const rawMessage =
    typeof errObj?.message === 'string'
      ? errObj.message
      : error instanceof Error
      ? error.message
      : String(error || 'Unknown Firestore error');

  const isPermissionDenied =
    code === 'permission-denied' ||
    code === 'unauthenticated' ||
    /missing or insufficient permissions/i.test(rawMessage);

  const isOfflineOrUnavailable =
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    /client is offline|failed to get document because the client is offline/i.test(rawMessage);

  const target = context?.collectionName ? ` (${context.collectionName})` : '';

  if (isPermissionDenied) {
    return {
      code,
      isPermissionDenied: true,
      isOfflineOrUnavailable: false,
      operation: context?.operation,
      collectionName: context?.collectionName,
      rawMessage,
      messageHi: `Firebase Firestore सुरक्षा नियमों (Production Security Rules) ने डेटा पढ़ने/लिखने से रोक दिया${target}। कृपया Firebase Console → Firestore Database → Rules में DafaiBazaar के Security Rules प्रकाशित करें।`,
      messageEn: `Firestore production security rules blocked this request${target} (${code}). Please publish the DafaiBazaar Firestore Security Rules in Firebase Console → Firestore Database → Rules.`,
    };
  }

  if (isOfflineOrUnavailable) {
    return {
      code,
      isPermissionDenied: false,
      isOfflineOrUnavailable: true,
      operation: context?.operation,
      collectionName: context?.collectionName,
      rawMessage,
      messageHi: `Firebase Firestore सर्वर (${FIRESTORE_REGION}) अभी उपलब्ध नहीं है या इंटरनेट धीमा है। कृपया इंटरनेट जाँच कर पुनः प्रयास करें।`,
      messageEn: `Firebase Firestore (${FIRESTORE_REGION}) is currently unreachable or offline. Please check your connection and try again.`,
    };
  }

  if (code === 'resource-exhausted') {
    return {
      code,
      isPermissionDenied: false,
      isOfflineOrUnavailable: false,
      operation: context?.operation,
      collectionName: context?.collectionName,
      rawMessage,
      messageHi: 'Firebase Firestore की दैनिक कोटा सीमा पूरी हो गई है। कृपया थोड़ी देर बाद प्रयास करें।',
      messageEn: 'Firebase Firestore quota exceeded. Please try again later.',
    };
  }

  return {
    code,
    isPermissionDenied: false,
    isOfflineOrUnavailable: false,
    operation: context?.operation,
    collectionName: context?.collectionName,
    rawMessage,
    messageHi: `Firestore डेटाबेस त्रुटि${target}: ${rawMessage}`,
    messageEn: `Firestore database error${target}: ${rawMessage}`,
  };
  import { getMessaging, getToken, isSupported } from 'firebase/messaging';

export async function enableWebPushNotifications(): Promise<string | null> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return null;
  }

  const supported = await isSupported().catch(() => false);
  if (!supported) {
    return null;
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return null;
  }

  const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
  const messaging = getMessaging(firebaseApp);
  const vapidKey = (import.meta as unknown as { env?: Record<string, string> }).env
    ?.VITE_FIREBASE_VAPID_KEY;

  const token = await getToken(messaging, {
    vapidKey,
    serviceWorkerRegistration: registration,
  });

  return token || null;
}
}

export async function enableWebPushNotifications(): Promise<string | null> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return null;
  }

  const supported = await isSupported().catch(() => false);
  if (!supported) {
    return null;
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return null;
  }

  const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
  const messaging = getMessaging(firebaseApp);
  const vapidKey = (import.meta as unknown as { env?: Record<string, string> }).env
    ?.VITE_FIREBASE_VAPID_KEY;

  const token = await getToken(messaging, {
    vapidKey,
    serviceWorkerRegistration: registration,
  });

  return token || null;
}

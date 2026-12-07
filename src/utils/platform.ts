import { useEffect, useState } from 'react';

const NATIVE_APP_SESSION_KEY = 'dafaibazaar_native_app_mode';

function persistNativeSessionFlag() {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(NATIVE_APP_SESSION_KEY, '1');
    }
  } catch {
    // ignore storage restrictions
  }
}

/**
 * Detects whether DafaiBazaar is running inside a Native Android APK (WebView / TWA /
 * Capacitor / Cordova / APK wrapper) or an installed standalone app mode.
 * Returns false in regular web browsers so the manual "ऐप डाउनलोड करें" button
 * is shown strictly in web mode only, and never auto-triggers downloads.
 */
export function isNativeOrStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false;

  try {
    // 1. Persisted native-session flag (survives in-app reloads when referrer resets)
    try {
      if (window.sessionStorage.getItem(NATIVE_APP_SESSION_KEY) === '1') {
        return true;
      }
    } catch {
      // ignore storage restrictions
    }

    // 2. Explicit native/app launch query params
    const params = new URLSearchParams(window.location.search);
    const appFlag = (
      params.get('app') ||
      params.get('mode') ||
      params.get('source') ||
      ''
    ).toLowerCase();
    if (
      appFlag === 'android' ||
      appFlag === 'app' ||
      appFlag === 'native' ||
      appFlag === 'apk' ||
      params.get('native') === '1' ||
      params.get('standalone') === '1'
    ) {
      persistNativeSessionFlag();
      return true;
    }

    // 3. Standalone / TWA / Fullscreen app display modes
    if (
      typeof window.matchMedia === 'function' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches ||
        window.matchMedia('(display-mode: window-controls-overlay)').matches)
    ) {
      persistNativeSessionFlag();
      return true;
    }

    // 4. iOS standalone or Android Trusted Web Activity / Android App referrer
    if ((window.navigator as { standalone?: boolean }).standalone === true) {
      persistNativeSessionFlag();
      return true;
    }
    if (
      typeof document !== 'undefined' &&
      typeof document.referrer === 'string' &&
      document.referrer.toLowerCase().includes('android-app://')
    ) {
      persistNativeSessionFlag();
      return true;
    }

    // 5. Native Android / Hybrid JS bridge objects
    const win = window as unknown as Record<string, any>;
    if (
      Boolean(win.Capacitor?.isNativePlatform?.()) ||
      Boolean(win.cordova) ||
      Boolean(win.PhoneGap) ||
      Boolean(win.ReactNativeWebView) ||
      Boolean(win.Android) ||
      Boolean(win.AndroidInterface) ||
      Boolean(win.AndroidBridge) ||
      Boolean(win.AppInventor) ||
      Boolean(win.median) ||
      Boolean(win.gonative) ||
      Boolean(win.webkit?.messageHandlers)
    ) {
      persistNativeSessionFlag();
      return true;
    }

    // 6. Android WebView / APK wrapper User-Agent markers
    const ua = window.navigator.userAgent || '';
    const isAndroid = /\bAndroid\b/i.test(ua);
    if (
      isAndroid &&
      (/;\s*wv\)/i.test(ua) ||
        /\bwv\b/i.test(ua) ||
        /\bVersion\/\d+\.\d+\b/i.test(ua) ||
        /\bWebView\b/i.test(ua) ||
        /\bCrosswalk\b/i.test(ua))
    ) {
      persistNativeSessionFlag();
      return true;
    }
    if (
      /\b(DafaiBazaarApp|DafaiBazaar|Capacitor|Cordova|Median|GoNative|WebIntoApp|Website2APK|AppCreator|Kodular|Niotron|Sketchware)\b/i.test(
        ua
      )
    ) {
      persistNativeSessionFlag();
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

export function useIsNativeOrStandaloneApp(): boolean {
  const [isNative, setIsNative] = useState<boolean>(() => isNativeOrStandaloneApp());

  useEffect(() => {
    setIsNative(isNativeOrStandaloneApp());
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(display-mode: standalone)');
    const onChange = () => setIsNative(isNativeOrStandaloneApp());
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  return isNative;
}

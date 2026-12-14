import { useEffect, useRef } from 'react';

export const BACK_PRIORITY = {
  TAB: 10,
  CATEGORY: 20,
  SUBCATEGORY: 40,
  DETAIL: 60,
  MODAL: 100,
} as const;

interface BackHandlerEntry {
  id: number;
  priority: number;
  seq: number;
  onBack: () => void;
}

declare global {
  interface Window {
    __dafaibazaarHandleBack?: () => boolean;
    __dafaibazaarCanGoBack?: () => boolean;
  }
}

const handlers = new Map<number, BackHandlerEntry>();
let nextId = 1;
let nextSeq = 1;
let initialized = false;
let sentinelPushed = false;
let ignoreNextPopstate = false;
let cleanupTimer: number | null = null;

/**
 * Returns true strictly when running inside the native Android WebView APK
 * where MainActivity.java intercepts the hardware Back button directly and
 * calls window.__dafaibazaarHandleBack().
 * In that environment we avoid pushing synthetic history entries so that
 * webView.canGoBack() remains accurate when the user returns to the root screen.
 */
function isManagedAndroidWebView(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const ua = window.navigator.userAgent || '';
    if (/\bDafaiBazaarApp\b/i.test(ua)) return true;
    if (/\bAndroid\b/i.test(ua) && (/;\s*wv\)/i.test(ua) || /\bwv\b/i.test(ua))) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function isOnBackGuardState(): boolean {
  try {
    return Boolean(
      typeof window !== 'undefined' &&
        window.history.state &&
        (window.history.state as { __dafaibazaarBackGuard?: boolean }).__dafaibazaarBackGuard === true
    );
  } catch {
    return false;
  }
}

function pushBackGuardIfNeeded() {
  if (typeof window === 'undefined' || isManagedAndroidWebView()) return;
  if (cleanupTimer !== null) {
    window.clearTimeout(cleanupTimer);
    cleanupTimer = null;
  }
  if (handlers.size > 0 && !sentinelPushed) {
    try {
      window.history.pushState({ __dafaibazaarBackGuard: true }, '');
      sentinelPushed = true;
    } catch {
      // ignore restricted history environments
    }
  }
}

function scheduleBackGuardCleanup() {
  if (typeof window === 'undefined' || isManagedAndroidWebView()) return;
  if (cleanupTimer !== null) {
    window.clearTimeout(cleanupTimer);
    cleanupTimer = null;
  }
  if (handlers.size === 0 && sentinelPushed) {
    cleanupTimer = window.setTimeout(() => {
      cleanupTimer = null;
      if (handlers.size === 0 && sentinelPushed) {
        sentinelPushed = false;
        if (isOnBackGuardState()) {
          try {
            ignoreNextPopstate = true;
            window.history.back();
          } catch {
            ignoreNextPopstate = false;
          }
        }
      }
    }, 60);
  }
}

function getTopBackHandler(): BackHandlerEntry | null {
  let top: BackHandlerEntry | null = null;
  for (const entry of handlers.values()) {
    if (
      !top ||
      entry.priority > top.priority ||
      (entry.priority === top.priority && entry.seq > top.seq)
    ) {
      top = entry;
    }
  }
  return top;
}

export function handleAppBackPress(): boolean {
  const top = getTopBackHandler();
  if (!top) return false;
  top.onBack();
  return true;
}

function ensureBackNavigationInitialized() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.__dafaibazaarHandleBack = () => handleAppBackPress();
  window.__dafaibazaarCanGoBack = () => handlers.size > 0;

  window.addEventListener('popstate', () => {
    if (ignoreNextPopstate) {
      ignoreNextPopstate = false;
      return;
    }
    if (isManagedAndroidWebView()) return;

    sentinelPushed = false;
    if (handlers.size === 0) {
      return;
    }

    const remainingEstimate = handlers.size - 1;
    handleAppBackPress();

    if (remainingEstimate > 0) {
      try {
        window.history.pushState({ __dafaibazaarBackGuard: true }, '');
        sentinelPushed = true;
      } catch {
        // ignore restricted history environments
      }
    }
  });
}

/**
 * Registers a hardware/browser Back handler while `active` is true.
 * Higher `priority` closes first (e.g. MODAL > DETAIL > SUBCATEGORY > CATEGORY > TAB).
 * When no handlers are active (root Home/Welcome screen), Back behaves normally.
 */
export function useBackHandler(
  active: boolean,
  onBack: () => void,
  priority: number = BACK_PRIORITY.MODAL
): void {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    ensureBackNavigationInitialized();
    if (!active) return;

    const id = nextId++;
    const seq = nextSeq++;
    handlers.set(id, {
      id,
      priority,
      seq,
      onBack: () => onBackRef.current(),
    });
    pushBackGuardIfNeeded();

    return () => {
      handlers.delete(id);
      if (handlers.size === 0) {
        scheduleBackGuardCleanup();
      }
    };
  }, [active, priority]);
}
